use std::io::{Read, Write};
use std::net::{Ipv6Addr, SocketAddr, TcpStream};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use api::{app, samples, tidy, Config, Failure, ModelConfig};
use tokio::signal::unix::{signal, SignalKind};
use tracing_subscriber::EnvFilter;

const DAY: Duration = Duration::from_secs(86_400);

fn setting(name: &str, default: &str) -> String {
    std::env::var(name).ok().filter(|v| !v.is_empty()).unwrap_or_else(|| default.to_owned())
}

fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs() as i64
}

fn main() -> Result<(), Failure> {
    let port: u16 = setting("PORT", "8080").parse()?;
    if std::env::args().nth(1).as_deref() == Some("healthcheck") {
        return healthcheck(port);
    }
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
    tracing_subscriber::fmt().json().with_env_filter(filter).init();
    let key = setting("OPENROUTER_API_KEY", "");
    let model = (!key.is_empty()).then(|| ModelConfig {
        url: setting("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1"),
        key,
        models: setting("OPENROUTER_MODEL", "z-ai/glm-5.3:free,google/gemma-4-31b-it:free")
            .split(',')
            .map(|m| m.trim().to_owned())
            .collect(),
    });
    let config = Config {
        database_url: std::env::var("DATABASE_URL").map_err(|_| "DATABASE_URL is not set")?,
        // The last two are the Android and iOS apps.
        allowed_origins: setting(
            "ALLOWED_ORIGINS",
            "http://localhost:5173,http://localhost:3000,https://localhost,capacitor://localhost",
        )
        .split(',')
        .map(|o| o.trim().to_owned())
        .collect(),
        visitor_header: setting("VISITOR_HEADER", "x-visitor-address").parse()?,
        // One for each processor core. More would only take turns and make everyone wait.
        replay_workers: setting("REPLAY_WORKERS", "1").parse()?,
        replay_queue: setting("REPLAY_QUEUE", "8").parse()?,
        clock: Arc::new(now),
        model,
        daily_descriptions: setting("DESCRIBE_DAILY_LIMIT", "5").parse()?,
    };
    serve(port, config)
}

#[tokio::main]
async fn serve(port: u16, config: Config) -> Result<(), Failure> {
    let (app, pool) = app(config).await?;
    samples(&pool, setting("SAMPLE_LAPS", "0") == "1", now()).await?;
    // The free server sleeps, so old laps are removed on start and then daily.
    tokio::spawn(async move {
        let mut daily = tokio::time::interval(DAY);
        loop {
            daily.tick().await;
            match tidy(&pool, now()).await {
                Ok(removed) => tracing::info!(removed, "old laps"),
                Err(_) => tracing::error!("old laps were not removed"),
            }
        }
    });
    let address = SocketAddr::from((Ipv6Addr::UNSPECIFIED, port));
    let listener = tokio::net::TcpListener::bind(address).await?;
    tracing::info!(port, "ready");
    let mut terminate = signal(SignalKind::terminate())?;
    let stop = async move {
        tokio::select! {
            _ = terminate.recv() => {}
            _ = tokio::signal::ctrl_c() => {}
        }
    };
    axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>())
        .with_graceful_shutdown(stop)
        .await?;
    Ok(())
}

/// The container has no shell or curl, so the server checks itself.
fn healthcheck(port: u16) -> Result<(), Failure> {
    let mut stream = TcpStream::connect(("localhost", port))?;
    stream.set_read_timeout(Some(Duration::from_secs(2)))?;
    stream.write_all(b"GET /healthz HTTP/1.0\r\nHost: localhost\r\n\r\n")?;
    let mut reply = String::new();
    stream.read_to_string(&mut reply)?;
    if reply.split_whitespace().nth(1) == Some("200") {
        Ok(())
    } else {
        Err("unhealthy".into())
    }
}
