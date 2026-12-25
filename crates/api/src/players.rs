use std::sync::Arc;

use axum::extract::{Request, State};
use axum::http::{HeaderMap, HeaderName, StatusCode};
use race::Refused;
use sha2::{Digest, Sha256};

use crate::error::ApiError;
use crate::limits::{visitor, Visit};
use crate::AppState;

pub const KEY: HeaderName = HeaderName::from_static("x-player-key");
pub const NAME: HeaderName = HeaderName::from_static("x-player-name");

/// The hash of the player's key: 32 random bytes made on their device, written
/// as 64 hex digits. Being random, it needs no slow hash.
pub fn player(headers: &HeaderMap) -> Result<Vec<u8>, ApiError> {
    let key = headers.get(KEY).map_or(&b""[..], |v| v.as_bytes());
    if key.len() != 64 || !key.iter().all(u8::is_ascii_hexdigit) {
        return Err(Refused::Malformed.into());
    }
    Ok(Sha256::digest(key.to_ascii_lowercase()).to_vec())
}

/// Three numbers with dashes between them.
pub fn name(headers: &HeaderMap) -> Result<[u8; 3], ApiError> {
    let text = headers.get(NAME).and_then(|v| v.to_str().ok()).unwrap_or_default();
    let parts: Option<Vec<u8>> = text.split('-').map(|n| n.parse().ok()).collect();
    let parts: [u8; 3] = parts.and_then(|p| p.try_into().ok()).ok_or(ApiError::Name)?;
    race::names::name(parts).map(|_| parts).ok_or(ApiError::Name)
}

/// Deletes every lap of the player who holds the key.
pub async fn forget(
    State(state): State<Arc<AppState>>,
    request: Request,
) -> Result<StatusCode, ApiError> {
    let (parts, _) = request.into_parts();
    state.visits.admit(visitor(&parts, &state.visitor_header), Visit::Read)?;
    let player = player(&parts.headers)?;
    sqlx::query("DELETE FROM laps WHERE player = $1").bind(player).execute(&state.pool).await?;
    Ok(StatusCode::NO_CONTENT)
}
