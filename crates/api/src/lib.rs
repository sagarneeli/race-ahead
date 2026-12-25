//! The leaderboard server. It replays every lap and trusts only its own time.

mod ai;
mod boards;
mod describe;
mod error;
mod laps;
mod limits;
mod metrics;
mod players;
mod samples;

use std::sync::Arc;
use std::time::Duration;

use axum::http::{header, HeaderName, HeaderValue, Method};
use axum::routing::{delete, get, post};
use axum::{middleware, Json, Router};
use serde_json::{json, Value};
use sqlx::postgres::PgPoolOptions;
use sqlx::PgPool;
use tower_http::cors::CorsLayer;

pub use boards::tidy;
pub use samples::samples;

use ai::Ai;
use error::ApiError;
use limits::{Replays, Visits};
use metrics::Metrics;

pub struct Config {
    pub database_url: String,
    pub allowed_origins: Vec<String>,
    /// Holds the visitor's address. The proxy in front must always overwrite it.
    pub visitor_header: HeaderName,
    /// How many laps may be replayed at once, and how many more may wait.
    pub replay_workers: usize,
    pub replay_queue: usize,
    /// Seconds since 1970.
    pub clock: Arc<dyn Fn() -> i64 + Send + Sync>,
    /// Without this, descriptions are read by common words only.
    pub model: Option<ModelConfig>,
    /// Descriptions the model may read in a day, across all visitors.
    pub daily_descriptions: u32,
}

pub struct ModelConfig {
    pub url: String,
    pub key: String,
    /// Tried in order when one is unavailable.
    pub models: Vec<String>,
}

pub type Failure = Box<dyn std::error::Error + Send + Sync>;

pub(crate) struct AppState {
    pool: PgPool,
    visitor_header: HeaderName,
    visits: Visits,
    replays: Replays,
    metrics: Metrics,
    ai: Option<Ai>,
    clock: Arc<dyn Fn() -> i64 + Send + Sync>,
}

pub async fn app(config: Config) -> Result<(Router, PgPool), Failure> {
    // The database sleeps when idle and takes a moment to wake.
    let pool = PgPoolOptions::new()
        .max_connections(5)
        .acquire_timeout(Duration::from_secs(10))
        .connect(&config.database_url)
        .await?;
    sqlx::migrate!().run(&pool).await?;
    let origins = config
        .allowed_origins
        .iter()
        .map(|o| o.parse())
        .collect::<Result<Vec<HeaderValue>, _>>()?;
    let cors = CorsLayer::new()
        .allow_origin(origins)
        .allow_methods([Method::GET, Method::POST, Method::DELETE])
        .allow_headers([header::CONTENT_TYPE, players::KEY, players::NAME])
        .expose_headers([header::RETRY_AFTER])
        .max_age(Duration::from_secs(3600));
    let state = Arc::new(AppState {
        pool: pool.clone(),
        visitor_header: config.visitor_header,
        visits: Visits::default(),
        replays: Replays::new(config.replay_workers, config.replay_queue),
        metrics: Metrics::new(),
        ai: config.model.map(|m| Ai::new(m, config.daily_descriptions)),
        clock: config.clock,
    });
    let router = Router::new()
        .route("/healthz", get(health))
        .route("/metrics", get(metrics::show))
        .route("/v1/boards/{code}", get(boards::board))
        .route("/v1/laps", post(laps::send))
        .route("/v1/laps/{id}", get(laps::ghost))
        .route("/v1/players/me", delete(players::forget))
        .route("/v1/tracks/describe", post(describe::describe))
        .fallback(|| async { ApiError::NotFound })
        .layer(middleware::from_fn_with_state(state.clone(), metrics::record))
        .layer(cors)
        .with_state(state);
    Ok((router, pool))
}

/// Does not ask the database, so that checks never keep it awake.
async fn health() -> Json<Value> {
    Json(json!({ "status": "ok", "engine": race::ENGINE_VERSION }))
}
