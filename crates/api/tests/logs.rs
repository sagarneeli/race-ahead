//! Alone in its file because log capture is shared by every test in a process.

mod common;

use std::io::Write;
use std::sync::{Arc, Mutex};

use common::*;

#[derive(Clone, Default)]
struct Log(Arc<Mutex<Vec<u8>>>);

impl Write for Log {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend(bytes);
        Ok(bytes.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

#[tokio::test]
async fn nothing_private_is_logged() {
    let log = Log::default();
    let writer = log.clone();
    let subscriber = tracing_subscriber::fmt()
        .json()
        .with_max_level(tracing::Level::TRACE)
        .with_writer(move || writer.clone())
        .finish();
    let _guard = tracing::subscriber::set_default(subscriber);

    let s = server(1, 1).await;
    let lap = drive(HARBOR, 0.6).encode();
    let id = s.lap(77, lap).await.json()["id"].as_str().unwrap().to_owned();
    s.lap(77, b"nonsense".to_vec()).await;
    s.get(&format!("/v1/laps/{id}")).await;
    let words = axum::http::Request::post("/v1/tracks/describe");
    let words = s.send(words.body(r#"{"text":"grandmother's snowy lane"}"#.into()).unwrap()).await;
    assert_eq!(words.status, 200);
    // The database goes away, so that errors are logged too.
    s.pool.close().await;
    assert_eq!(s.lap(77, drive(HARBOR, 0.7).encode()).await.status, 503);
    let metrics = String::from_utf8(s.get("/metrics").await.body.to_vec()).unwrap();
    assert!(metrics.contains(r#"http_requests_total{route="/v1/laps",status="200"} 1"#));

    let text = String::from_utf8(log.0.lock().unwrap().clone()).unwrap();
    assert!(text.contains("/v1/laps") && text.contains("200"));
    for private in
        [key(77).as_str(), "203.0.113.77", "Swift Heron", "38-15-42", id.as_str(), "grandmother"]
    {
        assert!(!text.contains(private) && !metrics.contains(private), "{private} was logged");
    }
}
