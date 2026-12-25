use std::sync::Arc;
use std::time::Instant;

use axum::extract::{MatchedPath, Request, State};
use axum::http::header;
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use prometheus::{
    Histogram, HistogramOpts, HistogramVec, IntCounterVec, Opts, Registry, TextEncoder,
};

use crate::AppState;

pub struct Metrics {
    registry: Registry,
    requests: IntCounterVec,
    request_seconds: HistogramVec,
    /// Laps sent, by what became of them.
    pub laps: IntCounterVec,
    pub replay_seconds: Histogram,
    /// Descriptions read by "ai", or why common words were used.
    pub descriptions: IntCounterVec,
}

impl Metrics {
    pub fn new() -> Self {
        let seconds = vec![0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0];
        let requests = IntCounterVec::new(
            Opts::new("http_requests_total", "Requests by route and status."),
            &["route", "status"],
        )
        .expect("valid metric");
        let request_seconds = HistogramVec::new(
            HistogramOpts::new("http_request_seconds", "Time to answer, by route.")
                .buckets(seconds.clone()),
            &["route"],
        )
        .expect("valid metric");
        let laps =
            IntCounterVec::new(Opts::new("laps_total", "Laps sent, by outcome."), &["outcome"])
                .expect("valid metric");
        let replay_seconds = Histogram::with_opts(
            HistogramOpts::new("replay_seconds", "Time to replay a lap.").buckets(seconds),
        )
        .expect("valid metric");
        let descriptions = IntCounterVec::new(
            Opts::new("descriptions_total", "Track descriptions, by how they were read."),
            &["outcome"],
        )
        .expect("valid metric");
        let registry = Registry::new();
        registry.register(Box::new(descriptions.clone())).expect("registered once");
        registry.register(Box::new(requests.clone())).expect("registered once");
        registry.register(Box::new(request_seconds.clone())).expect("registered once");
        registry.register(Box::new(laps.clone())).expect("registered once");
        registry.register(Box::new(replay_seconds.clone())).expect("registered once");
        Self { registry, requests, request_seconds, laps, replay_seconds, descriptions }
    }
}

pub async fn show(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let text = TextEncoder::new().encode_to_string(&state.metrics.registry.gather());
    ([(header::CONTENT_TYPE, "text/plain; version=0.0.4")], text.unwrap_or_default())
}

/// Counts and logs each request by its route, never by its address, key or path.
pub async fn record(State(state): State<Arc<AppState>>, request: Request, next: Next) -> Response {
    // Unknown paths share one label, so strangers cannot create endless metrics.
    let route = request
        .extensions()
        .get::<MatchedPath>()
        .map_or_else(|| "unknown".to_owned(), |p| p.as_str().to_owned());
    let clock = Instant::now();
    let response = next.run(request).await;
    let status = response.status().as_u16();
    let seconds = clock.elapsed().as_secs_f64();
    state.metrics.requests.with_label_values(&[route.as_str(), &status.to_string()]).inc();
    state.metrics.request_seconds.with_label_values(&[route.as_str()]).observe(seconds);
    tracing::info!(route, status, ms = seconds * 1000.0, "request");
    response
}
