#![allow(dead_code)]

use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::Arc;

use api::{app, Config, ModelConfig};
use axum::body::{Body, Bytes};
use axum::http::{HeaderMap, HeaderName, Request};
use axum::Router;
use http_body_util::BodyExt;
use race::rival::{Driver, Skill};
use race::{build, CarKind, Lap, Mode, Phase, TrackCode, World, BUILT_IN, ENGINE_VERSION};
use serde_json::Value;
use sqlx::PgPool;
use testcontainers::core::{IntoContainerPort, WaitFor};
use testcontainers::runners::AsyncRunner;
use testcontainers::{ContainerAsync, GenericImage, ImageExt};
use tower::ServiceExt;

pub const DAY: i64 = 86_400;
/// 2027-01-10 at noon, UTC.
pub const NOON: i64 = 20_828 * DAY + DAY / 2;
pub const HARBOR: TrackCode = BUILT_IN[0].1;

pub struct Server {
    pub app: Router,
    pub pool: PgPool,
    pub now: Arc<AtomicI64>,
    _postgres: ContainerAsync<GenericImage>,
}

pub struct Reply {
    pub status: u16,
    pub headers: HeaderMap,
    pub body: Bytes,
}

impl Reply {
    pub fn json(&self) -> Value {
        serde_json::from_slice(&self.body).unwrap_or_else(|_| panic!("not JSON: {:?}", self.body))
    }
    pub fn reason(&self) -> String {
        self.json()["reason"].as_str().unwrap_or_default().to_owned()
    }
}

/// A server with its own empty database.
pub async fn server(replay_workers: usize, replay_queue: usize) -> Server {
    server_with(replay_workers, replay_queue, None).await
}

pub async fn server_with(
    replay_workers: usize,
    replay_queue: usize,
    model: Option<ModelConfig>,
) -> Server {
    let postgres = GenericImage::new("postgres", "19.0")
        .with_exposed_port(5432.tcp())
        .with_wait_for(WaitFor::message_on_stderr("listening on IPv4 address"))
        .with_env_var("POSTGRES_HOST_AUTH_METHOD", "trust")
        .start()
        .await
        .expect("Docker is running");
    let port = postgres.get_host_port_ipv4(5432).await.unwrap();
    let now = Arc::new(AtomicI64::new(NOON));
    let clock = now.clone();
    let (app, pool) = app(Config {
        database_url: format!("postgres://postgres@127.0.0.1:{port}/postgres"),
        allowed_origins: vec!["https://race.example".into()],
        visitor_header: HeaderName::from_static("x-visitor-address"),
        replay_workers,
        replay_queue,
        clock: Arc::new(move || clock.load(Ordering::Relaxed)),
        model,
        daily_descriptions: 5,
    })
    .await
    .unwrap();
    Server { app, pool, now, _postgres: postgres }
}

impl Server {
    pub async fn send(&self, request: Request<Body>) -> Reply {
        let (parts, body) = self.app.clone().oneshot(request).await.unwrap().into_parts();
        let body = body.collect().await.unwrap().to_bytes();
        Reply { status: parts.status.as_u16(), headers: parts.headers, body }
    }

    pub async fn get(&self, path: &str) -> Reply {
        self.send(Request::get(path).body(Body::empty()).unwrap()).await
    }

    /// Sends a lap as one of many players, each at their own address.
    pub async fn lap(&self, player: u8, bytes: Vec<u8>) -> Reply {
        self.send(lap_from(&key(player), &format!("203.0.113.{player}"), "38-15-42", bytes)).await
    }

    pub async fn board(&self, code: TrackCode) -> Vec<Value> {
        let reply = self.get(&format!("/v1/boards/{}", code.to_text())).await;
        assert_eq!(reply.status, 200);
        reply.json()["laps"].as_array().unwrap().clone()
    }
}

pub fn key(player: u8) -> String {
    format!("{player:064x}")
}

pub fn lap_from(key: &str, address: &str, name: &str, bytes: Vec<u8>) -> Request<Body> {
    Request::post("/v1/laps")
        .header("x-player-key", key)
        .header("x-player-name", name)
        .header("x-visitor-address", address)
        .body(bytes.into())
        .unwrap()
}

/// A whole lap by a computer driver.
pub fn drive(code: TrackCode, skill: f64) -> Lap {
    let track = build(&code);
    let mut driver = Driver::new(&track, CarKind::Heavy, Skill::even(skill), 0);
    let mut world = World::new(track, CarKind::Heavy, Mode::Trial, 0);
    let mut inputs = vec![];
    while world.phase() != Phase::Finished {
        let input = driver.input(world.cars(), 0);
        inputs.push(input);
        world.step(input);
    }
    Lap { version: ENGINE_VERSION, code, car: CarKind::Heavy, inputs }
}
