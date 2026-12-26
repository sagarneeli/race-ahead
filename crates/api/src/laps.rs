use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::body::{to_bytes, Bytes};
use axum::extract::{Path, Request, State};
use axum::http::{header, request::Parts};
use axum::response::IntoResponse;
use axum::{body::Body, Json};
use race::{replay, Lap, Refused, MAX_BYTES};
use serde_json::{json, Value};
use sqlx::{PgPool, Row};
use uuid::Uuid;

use crate::boards::Kind;
use crate::error::ApiError;
use crate::limits::{visitor, Visit};
use crate::players::{name, player};
use crate::AppState;

const UPLOAD: Duration = Duration::from_secs(15);
const BOARD_KEPT: i64 = 200;
const CUSTOM_KEPT: i64 = 1000;

pub async fn send(
    State(state): State<Arc<AppState>>,
    request: Request,
) -> Result<Json<Value>, ApiError> {
    // Counted before anything waits, so that a burst cannot slip through.
    let (parts, body) = request.into_parts();
    state.visits.admit(visitor(&parts, &state.visitor_header), Visit::Lap)?;
    let result = check(&state, parts, body).await;
    let outcome = result.as_ref().map_or_else(ApiError::reason, |_| "stored");
    state.metrics.laps.with_label_values(&[outcome]).inc();
    result.map(Json)
}

async fn check(state: &AppState, parts: Parts, body: Body) -> Result<Value, ApiError> {
    let now = (state.clock)();
    let player = player(&parts.headers)?;
    let name = name(&parts.headers)?;
    let bytes = upload(body).await?;
    let lap = Lap::decode(&bytes)?;
    let (code, car) = (lap.code, lap.car);
    let kind = Kind::of(&code, now);
    if !kind.open(now) {
        return Err(ApiError::Closed);
    }
    let seconds = state.metrics.replay_seconds.clone();
    let (time, bytes) = state
        .replays
        .run(move || {
            let clock = Instant::now();
            let time = replay(&lap);
            seconds.observe(clock.elapsed().as_secs_f64());
            // Encoded again, so that only what was replayed is stored.
            time.map(|t| (t, lap.encode()))
        })
        .await??;

    // One statement, so laps that arrive together cannot both win. The id stays
    // the same, so links to this player's ghost go on working.
    let (day, custom) = match kind {
        Kind::Daily(day) => (Some(day as i32), false),
        kind => (None, kind == Kind::Custom),
    };
    let track = code.to_text();
    sqlx::query(
        "INSERT INTO laps (track, version, day, custom, player, name, car, ms, sectors, inputs, at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (track, version, player) DO UPDATE SET
            name = excluded.name, car = excluded.car, ms = excluded.ms,
            sectors = excluded.sectors, inputs = excluded.inputs, at = excluded.at
         WHERE excluded.ms < laps.ms",
    )
    .bind(&track)
    .bind(race::ENGINE_VERSION as i16)
    .bind(day)
    .bind(custom)
    .bind(&player)
    .bind(name.map(i16::from).to_vec())
    .bind(car as i16)
    .bind(time.ms as i32)
    .bind(time.sectors.map(|s| s as i32).to_vec())
    .bind(bytes)
    .bind(now)
    .execute(&state.pool)
    .await?;
    let best = sqlx::query(
        "SELECT mine.id::text, mine.ms, (
            SELECT count(*) + 1 FROM laps AS other
            WHERE other.track = mine.track AND other.version = mine.version
            AND (other.ms, other.at, other.id) < (mine.ms, mine.at, mine.id)
         ) AS rank FROM laps AS mine WHERE track = $1 AND version = $2 AND player = $3",
    )
    .bind(&track)
    .bind(race::ENGINE_VERSION as i16)
    .bind(&player)
    .fetch_one(&state.pool)
    .await?;
    let rank: i64 = best.try_get("rank")?;
    let id: String = best.try_get("id")?;
    let removed = trim(&state.pool, &track, custom).await?;
    Ok(json!({
        // Too slow for a full board: ranked, but not kept.
        "id": (!removed.contains(&id)).then_some(id),
        "ms": time.ms,
        "sectors": time.sectors,
        "rank": (!custom).then_some(rank),
        "best": best.try_get::<i32, _>("ms")?,
    }))
}

/// The database is small, so a full board drops its slowest laps, and custom
/// tracks together drop their oldest. Says which laps went.
async fn trim(pool: &PgPool, track: &str, custom: bool) -> Result<Vec<String>, sqlx::Error> {
    let laps = if custom {
        sqlx::query_scalar(
            "DELETE FROM laps WHERE id IN (
                SELECT id FROM laps WHERE custom ORDER BY at DESC, id OFFSET $1
             ) RETURNING id::text",
        )
        .bind(CUSTOM_KEPT)
    } else {
        sqlx::query_scalar(
            "DELETE FROM laps WHERE id IN (
                SELECT id FROM laps WHERE track = $2 AND version = $3 ORDER BY ms, at, id OFFSET $1
             ) RETURNING id::text",
        )
        .bind(BOARD_KEPT)
        .bind(track)
        .bind(race::ENGINE_VERSION as i16)
    };
    laps.fetch_all(pool).await
}

async fn upload(body: Body) -> Result<Bytes, ApiError> {
    match tokio::time::timeout(UPLOAD, to_bytes(body, MAX_BYTES)).await {
        Ok(Ok(bytes)) => Ok(bytes),
        // More than the limit, or the connection broke and nobody hears this.
        Ok(Err(_)) => Err(Refused::TooLong.into()),
        Err(_) => Err(Refused::Malformed.into()),
    }
}

/// One stored lap, to race against.
pub async fn ghost(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    request: Request,
) -> Result<impl IntoResponse, ApiError> {
    let (parts, _) = request.into_parts();
    state.visits.admit(visitor(&parts, &state.visitor_header), Visit::Read)?;
    let id = Uuid::parse_str(&id).map_err(|_| ApiError::NotFound)?;
    let lap: Option<Vec<u8>> = sqlx::query_scalar("SELECT inputs FROM laps WHERE id = $1")
        .bind(id)
        .fetch_optional(&state.pool)
        .await?;
    Ok(([(header::CONTENT_TYPE, "application/octet-stream")], lap.ok_or(ApiError::NotFound)?))
}
