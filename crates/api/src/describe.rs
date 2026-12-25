use std::sync::Arc;

use axum::body::to_bytes;
use axum::extract::{Request, State};
use axum::Json;
use race::settings::{SCENERY_NAMES, TIME_NAMES, WEATHER_NAMES};
use race::{read_description, Settings};
use serde_json::{json, Value};

use crate::error::ApiError;
use crate::limits::{visitor, Visit};
use crate::AppState;

const LONGEST: usize = 200;
const DAY: i64 = 86_400;

/// Turns a description into settings. It is never stored or logged.
pub async fn describe(
    State(state): State<Arc<AppState>>,
    request: Request,
) -> Result<Json<Value>, ApiError> {
    let (parts, body) = request.into_parts();
    state.visits.admit(visitor(&parts, &state.visitor_header), Visit::Read)?;
    // Two hundred characters fit easily, however they are written.
    let bytes = to_bytes(body, 4096).await.map_err(|_| ApiError::Text)?;
    let body: Value = serde_json::from_slice(&bytes).map_err(|_| ApiError::Text)?;
    let text = body["text"].as_str().map(str::trim).unwrap_or_default();
    if text.is_empty() || text.chars().count() > LONGEST {
        return Err(ApiError::Text);
    }
    let read = read_description(text);
    let chosen = match &state.ai {
        _ if read.left_over.is_empty() => Err("words"),
        Some(ai) => ai.choose(text, &read, (state.clock)() / DAY).await,
        None => Err("no_key"),
    };
    state.metrics.descriptions.with_label_values(&[chosen.err().unwrap_or("ai")]).inc();
    Ok(Json(json!({
        "settings": settings(&chosen.unwrap_or(read.settings)),
        "source": if chosen.is_ok() { "ai" } else { "words" },
        "left_over": read.left_over,
    })))
}

fn settings(s: &Settings) -> Value {
    json!({
        "scenery": SCENERY_NAMES[s.scenery as usize],
        "weather": WEATHER_NAMES[s.weather as usize],
        "time": TIME_NAMES[s.time as usize],
        "length": s.length,
        "hills": s.hills,
        "corners": s.corners,
        "width": s.width,
    })
}
