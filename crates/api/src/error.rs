use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use race::Refused;
use serde_json::json;

#[derive(Debug, PartialEq)]
pub enum ApiError {
    Lap(Refused),
    /// The track's board is not open.
    Closed,
    Name,
    /// A description that is empty or too long.
    Text,
    NotFound,
    /// Seconds until this visitor may try again.
    TooMany(u64),
    Busy,
    Unavailable,
    Internal,
}

impl From<Refused> for ApiError {
    fn from(why: Refused) -> Self {
        Self::Lap(why)
    }
}

impl From<sqlx::Error> for ApiError {
    fn from(e: sqlx::Error) -> Self {
        // Database messages can quote the values sent, so only the kind is logged.
        let kind = match &e {
            sqlx::Error::Database(d) => d.code().map_or("database".into(), |c| c.into_owned()),
            sqlx::Error::PoolTimedOut => "timed out".into(),
            sqlx::Error::PoolClosed => "closed".into(),
            sqlx::Error::Io(e) => e.kind().to_string(),
            _ => "other".into(),
        };
        tracing::error!(kind, "database error");
        Self::Unavailable
    }
}

impl ApiError {
    pub fn reason(&self) -> &'static str {
        match self {
            Self::Lap(Refused::Malformed) => "malformed",
            Self::Lap(Refused::TooLong) => "too_long",
            Self::Lap(Refused::OldVersion) => "old_version",
            Self::Lap(Refused::NotFinished) => "not_finished",
            Self::Closed => "closed",
            Self::Name => "name",
            Self::Text => "text",
            Self::NotFound => "not_found",
            Self::TooMany(_) => "too_many",
            Self::Busy => "busy",
            Self::Unavailable => "unavailable",
            Self::Internal => "internal",
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, wait) = match self {
            Self::Lap(_) | Self::Closed | Self::Name | Self::Text => {
                (StatusCode::UNPROCESSABLE_ENTITY, None)
            }
            Self::NotFound => (StatusCode::NOT_FOUND, None),
            Self::TooMany(seconds) => (StatusCode::TOO_MANY_REQUESTS, Some(seconds)),
            Self::Busy => (StatusCode::SERVICE_UNAVAILABLE, Some(3)),
            Self::Unavailable => (StatusCode::SERVICE_UNAVAILABLE, Some(10)),
            Self::Internal => (StatusCode::INTERNAL_SERVER_ERROR, None),
        };
        let mut reply = (status, Json(json!({ "reason": self.reason() }))).into_response();
        if let Some(seconds) = wait {
            reply.headers_mut().insert(header::RETRY_AFTER, seconds.into());
        }
        reply
    }
}
