use std::sync::Arc;

use axum::extract::{Path, Request, State};
use axum::Json;
use race::{TrackCode, BUILT_IN, ENGINE_VERSION};
use serde_json::{json, Value};
use sqlx::{PgPool, Row};
use time::Date;

use crate::error::ApiError;
use crate::limits::{visitor, Visit};
use crate::AppState;

const DAY: i64 = 86_400;
const KEEP_DAYS: i64 = 30;
/// 2026-12-01, before the first daily track.
const FIRST_DAY: i64 = 20_788;

/// What kind of track a code names.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    BuiltIn,
    /// Days since 1970.
    Daily(i64),
    Custom,
}

impl Kind {
    pub fn of(code: &TrackCode, now: i64) -> Kind {
        if BUILT_IN.iter().any(|(_, c)| c == code) {
            return Kind::BuiltIn;
        }
        // Coming days count too, or laps could be prepared for them.
        let is_daily = |day: &i64| daily(*day).as_ref() == Some(code);
        (FIRST_DAY..=now / DAY + KEEP_DAYS + 1)
            .rev()
            .find(is_daily)
            .map_or(Kind::Custom, Kind::Daily)
    }

    /// A daily board stays open one day longer, for laps finished offline.
    pub fn closes(self) -> Option<i64> {
        match self {
            Kind::Daily(day) => Some((day + 2) * DAY),
            _ => None,
        }
    }

    pub fn open(self, now: i64) -> bool {
        match self {
            Kind::Daily(day) => now >= day * DAY && now < (day + 2) * DAY,
            _ => true,
        }
    }
}

fn daily(day: i64) -> Option<TrackCode> {
    // Julian days start 2,440,588 days before 1970.
    let date = Date::from_julian_day(day as i32 + 2_440_588).ok()?;
    Some(TrackCode::daily(date.year() as u16, date.month().into(), date.day()))
}

/// The best hundred laps on a built-in or daily track.
pub async fn board(
    State(state): State<Arc<AppState>>,
    Path(code): Path<String>,
    request: Request,
) -> Result<Json<Value>, ApiError> {
    let (parts, _) = request.into_parts();
    state.visits.admit(visitor(&parts, &state.visitor_header), Visit::Read)?;
    let code = TrackCode::parse(&code).ok_or(ApiError::NotFound)?;
    let kind = Kind::of(&code, (state.clock)());
    if kind == Kind::Custom {
        return Err(ApiError::NotFound);
    }
    let rows = sqlx::query(
        "SELECT id::text, name, car, ms, sectors, at, sample FROM laps
         WHERE track = $1 AND version = $2 ORDER BY ms, at, id LIMIT 100",
    )
    .bind(code.to_text())
    .bind(ENGINE_VERSION as i16)
    .fetch_all(&state.pool)
    .await?;
    let laps = rows
        .iter()
        .map(|row| {
            let name: Vec<i16> = row.try_get("name")?;
            let name =
                <[i16; 3]>::try_from(name).ok().and_then(|n| race::names::name(n.map(|v| v as u8)));
            Ok(json!({
                "id": row.try_get::<String, _>("id")?,
                "name": name.unwrap_or_default(),
                "car": row.try_get::<i16, _>("car")?,
                "ms": row.try_get::<i32, _>("ms")?,
                "sectors": row.try_get::<Vec<i32>, _>("sectors")?,
                "at": row.try_get::<i64, _>("at")?,
                "sample": row.try_get::<bool, _>("sample")?,
            }))
        })
        .collect::<Result<Vec<_>, sqlx::Error>>()?;
    Ok(Json(json!({
        "track": code.to_text(),
        "version": ENGINE_VERSION,
        "closes": kind.closes(),
        "laps": laps,
    })))
}

/// Removes laps that are too old to keep: on custom tracks all of them, on
/// daily tracks those outside the top ten.
pub async fn tidy(pool: &PgPool, now: i64) -> Result<u64, sqlx::Error> {
    let done = sqlx::query(
        "DELETE FROM laps WHERE (custom AND at < $1) OR id IN (
            SELECT id FROM (
                SELECT id, row_number() OVER (PARTITION BY track, version ORDER BY ms, at, id) AS place
                FROM laps WHERE day < $2
            ) AS old WHERE place > 10
        )",
    )
    .bind(now - KEEP_DAYS * DAY)
    .bind((now / DAY - KEEP_DAYS) as i32)
    .execute(pool)
    .await?;
    Ok(done.rows_affected())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn days_match_the_calendar() {
        assert_eq!(daily(FIRST_DAY), Some(TrackCode::daily(2026, 12, 1)));
        assert_eq!(daily(20_828), Some(TrackCode::daily(2027, 1, 10)));
        // No two days of ten years share a track.
        let mut codes: Vec<_> =
            (0..3650).filter_map(|d| Some(daily(FIRST_DAY + d)?.to_text())).collect();
        codes.sort();
        codes.dedup();
        assert_eq!(codes.len(), 3650);
    }
}
