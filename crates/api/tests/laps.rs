mod common;

use std::sync::atomic::Ordering;

use axum::body::Body;
use axum::http::Request;
use common::*;
use futures_util::future::join_all;
use race::{replay, Input, Lap, TrackCode, MAX_BYTES, MAX_TICKS};
use serde_json::{json, Value};

const DAILY: (u16, u8, u8) = (2027, 1, 10);

fn daily() -> TrackCode {
    TrackCode::daily(DAILY.0, DAILY.1, DAILY.2)
}

#[tokio::test]
async fn a_real_lap_is_ranked_by_the_servers_time() {
    let s = server(2, 8).await;
    let (quick, slow) = (drive(HARBOR, 0.9), drive(HARBOR, 0.4));
    let truth = replay(&quick).unwrap();

    let reply = s.lap(1, slow.encode()).await;
    assert_eq!((reply.status, reply.json()["rank"].clone()), (200, json!(1)));
    let reply = s.lap(2, quick.encode()).await.json();
    assert_eq!(reply["ms"], truth.ms);
    assert_eq!(reply["best"], truth.ms);
    assert_eq!(reply["sectors"], json!(truth.sectors));
    assert_eq!(reply["rank"], 1);

    let board = s.get(&format!("/v1/boards/{}", HARBOR.to_text())).await.json();
    assert_eq!(board["track"], HARBOR.to_text());
    assert_eq!(board["version"], 1);
    assert_eq!(board["closes"], Value::Null);
    let laps = board["laps"].as_array().unwrap();
    assert_eq!(laps.len(), 2);
    assert_eq!(laps[0]["id"], reply["id"]);
    assert_eq!(laps[0]["name"], "Swift Heron 42");
    assert_eq!(laps[0]["car"], 1);
    assert_eq!(laps[0]["ms"], truth.ms);
    assert_eq!(laps[0]["at"], NOON);
    assert!(laps[1]["ms"].as_u64() > laps[0]["ms"].as_u64());

    let ghost = s.get(&format!("/v1/laps/{}", reply["id"].as_str().unwrap())).await;
    assert_eq!((ghost.status, ghost.body.to_vec()), (200, quick.encode()));
    for missing in ["/v1/laps/nonsense", "/v1/laps/00000000-0000-0000-0000-000000000000"] {
        assert_eq!(s.get(missing).await.status, 404);
    }
    assert_eq!(s.get("/v1/boards/nonsense").await.status, 404);
}

#[tokio::test]
async fn a_claimed_time_is_ignored() {
    let s = server(2, 8).await;
    let lap = drive(HARBOR, 0.6);
    let request = Request::post("/v1/laps?ms=1000")
        .header("x-player-key", key(1))
        .header("x-player-name", "0-0-0")
        .header("x-lap-time", "1000")
        .body(lap.encode().into())
        .unwrap();
    assert_eq!(s.send(request).await.json()["ms"], replay(&lap).unwrap().ms);
}

#[tokio::test]
async fn the_same_lap_twice_is_stored_once() {
    let s = server(2, 8).await;
    let lap = drive(HARBOR, 0.6).encode();
    let together = join_all((0..4).map(|_| s.lap(1, lap.clone()))).await;
    let later = s.lap(1, lap.clone()).await;
    for reply in &together {
        assert_eq!((reply.status, reply.json()), (200, later.json()));
    }
    assert_eq!(s.board(HARBOR).await.len(), 1);
}

#[tokio::test]
async fn only_a_better_lap_replaces_the_old_one() {
    let s = server(2, 8).await;
    let [slow, middle, quick] = [0.3, 0.6, 0.9].map(|skill| drive(HARBOR, skill));
    let best = replay(&quick).unwrap().ms;
    let first = s.lap(1, middle.encode()).await.json();
    let worse = s.lap(1, slow.encode()).await.json();
    assert_eq!(worse["best"], first["ms"]);
    assert!(worse["ms"].as_u64() > worse["best"].as_u64());

    join_all([&slow, &quick, &middle].map(|lap| s.lap(1, lap.encode()))).await;
    let board = s.board(HARBOR).await;
    assert_eq!((board.len(), board[0]["ms"].clone()), (1, json!(best)));
    // Links to this player's ghost go on working.
    assert_eq!(board[0]["id"], first["id"]);
}

#[tokio::test]
async fn each_reason_is_returned() {
    let s = server(2, 8).await;
    let good = drive(HARBOR, 0.6);
    let with = |change: fn(&mut Lap)| {
        let mut lap = good.clone();
        change(&mut lap);
        lap.encode()
    };
    let cases = [
        ("malformed", b"not a lap".to_vec()),
        ("malformed", with(|l| l.inputs.push(Input::default()))),
        ("too_long", vec![0; MAX_BYTES + 1]),
        ("too_long", with(|l| l.inputs = vec![Input::default(); MAX_TICKS + 1])),
        ("old_version", with(|l| l.version = 0)),
        ("not_finished", with(|l| l.inputs.truncate(100))),
        ("closed", with(|l| l.code = TrackCode::daily(2027, 1, 8))),
        ("closed", with(|l| l.code = TrackCode::daily(2027, 1, 11))),
    ];
    for (i, (reason, bytes)) in cases.into_iter().enumerate() {
        let reply = s.lap(i as u8 + 1, bytes).await;
        assert_eq!((reply.status, reply.reason().as_str()), (422, reason), "case {i}");
    }
    for name in ["99-0-0", "0-99-0", "0-0-100", "1-2", "1-2-3-4", "Rude", ""] {
        let reply = s.send(lap_from(&key(50), "203.0.113.50", name, good.encode())).await;
        assert_eq!((reply.status, reply.reason().as_str()), (422, "name"), "{name}");
    }
    for short in ["", "guessable"] {
        let reply = s.send(lap_from(short, "203.0.113.51", "1-2-3", good.encode())).await;
        assert_eq!((reply.status, reply.reason().as_str()), (422, "malformed"));
    }
    assert!(s.board(HARBOR).await.is_empty());
}

#[tokio::test]
async fn the_daily_board_closes_on_time() {
    let s = server(2, 8).await;
    let lap = drive(daily(), 0.6).encode();
    let midnight = (NOON / DAY + 2) * DAY;
    s.now.store(midnight - 1, Ordering::Relaxed);
    assert_eq!(s.lap(1, lap.clone()).await.status, 200);
    s.now.store(midnight, Ordering::Relaxed);
    let late = s.lap(2, lap).await;
    assert_eq!((late.status, late.reason().as_str()), (422, "closed"));

    let board = s.get(&format!("/v1/boards/{}", daily().to_text())).await.json();
    assert_eq!(board["closes"], midnight);
    assert_eq!(board["laps"].as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn custom_tracks_keep_ghosts_but_have_no_board() {
    let s = server(2, 8).await;
    let code = TrackCode { seed: 99, ..HARBOR };
    let lap = drive(code, 0.6).encode();
    let reply = s.lap(1, lap.clone()).await;
    assert_eq!((reply.status, reply.json()["rank"].clone()), (200, Value::Null));
    let ghost = s.get(&format!("/v1/laps/{}", reply.json()["id"].as_str().unwrap())).await;
    assert_eq!(ghost.body.to_vec(), lap);
    assert_eq!(s.get(&format!("/v1/boards/{}", code.to_text())).await.status, 404);
}

/// How many replays the server says it has started.
async fn replays(s: &Server) -> u32 {
    let text = String::from_utf8(s.get("/metrics").await.body.to_vec()).unwrap();
    let line = text.lines().find(|l| l.starts_with("replay_seconds_count")).unwrap();
    line.rsplit(' ').next().unwrap().parse().unwrap()
}

#[tokio::test]
async fn limits_hold_under_a_burst() {
    let s = server(2, 100).await;
    let lap = drive(HARBOR, 0.6).encode();
    // One visitor with many keys, moving around inside their own network.
    let burst = (0..40).map(|i| {
        let address = format!("2001:db8:1:2::{i:x}");
        s.send(lap_from(&key(i), &address, "1-2-3", lap.clone()))
    });
    let replies = join_all(burst).await;
    let refused: Vec<_> = replies.iter().filter(|r| r.status == 429).collect();
    assert_eq!(refused.len(), 20);
    assert!(refused.iter().all(|r| r.headers.contains_key("retry-after")));
    assert_eq!(replays(&s).await, 20);
    assert_eq!(s.lap(9, lap).await.status, 200, "others are not affected");
}

#[tokio::test]
async fn a_long_queue_says_busy() {
    let s = server(1, 2).await;
    let lap = drive(HARBOR, 0.6).encode();
    let laps = join_all((1..=12).map(|player| s.lap(player, lap.clone())));
    let board = format!("/v1/boards/{}", HARBOR.to_text());
    let (laps, health, board) = tokio::join!(laps, s.get("/healthz"), s.get(&board));
    let busy: Vec<_> = laps.iter().filter(|r| r.status == 503).collect();
    assert!(busy.len() >= 6, "{} busy", busy.len());
    assert!(busy.iter().all(|r| r.headers.contains_key("retry-after")));
    assert!(laps.iter().filter(|r| r.status == 200).count() >= 3);
    assert_eq!((health.status, board.status), (200, 200));
}

#[tokio::test]
async fn a_player_can_delete_only_their_own_laps() {
    let s = server(2, 8).await;
    let lap = drive(HARBOR, 0.6).encode();
    s.lap(1, lap.clone()).await;
    s.lap(1, drive(daily(), 0.6).encode()).await;
    s.lap(2, lap).await;
    let delete = |key: Option<String>| {
        let request = Request::delete("/v1/players/me");
        let request = key.into_iter().fold(request, |r, k| r.header("x-player-key", k));
        s.send(request.body(Body::empty()).unwrap())
    };
    assert_eq!(delete(None).await.status, 422);
    assert_eq!(delete(Some(key(3))).await.status, 204);
    assert_eq!(s.board(HARBOR).await.len(), 2);
    assert_eq!(delete(Some(key(1))).await.status, 204);
    assert_eq!((s.board(HARBOR).await.len(), s.board(daily()).await.len()), (1, 0));
}

#[tokio::test]
async fn old_laps_are_removed() {
    let s = server(1, 1).await;
    let today = NOON / DAY;
    let add = |track: &'static str, day: Option<i64>, custom: bool, at: i64| {
        let pool = s.pool.clone();
        async move {
            for i in 0..15i32 {
                let insert = "INSERT INTO laps
                    (track, version, day, custom, player, name, car, ms, sectors, inputs, at)
                    VALUES ($1, 1, $2, $3, $4, '{1,2,3}', 0, $5, '{1,2,3}', '', $6)";
                sqlx::query(insert)
                    .bind(track)
                    .bind(day.map(|d| d as i32))
                    .bind(custom)
                    .bind(vec![i as u8])
                    .bind(1000 + i)
                    .bind(at)
                    .execute(&pool)
                    .await
                    .unwrap();
            }
        }
    };
    add("daily-old", Some(today - 31), false, NOON - 31 * DAY).await;
    add("daily-new", Some(today - 30), false, NOON - 30 * DAY).await;
    add("custom-old", None, true, NOON - 30 * DAY - 1).await;
    add("custom-new", None, true, NOON - 30 * DAY + 1).await;
    add("built-in", None, false, NOON - 400 * DAY).await;
    assert_eq!(api::tidy(&s.pool, NOON).await.unwrap(), 20);
    let left: Vec<(String, i64, i32)> = sqlx::query_as(
        "SELECT track, count(*), max(ms) FROM laps GROUP BY track ORDER BY track COLLATE \"C\"",
    )
    .fetch_all(&s.pool)
    .await
    .unwrap();
    let row = |track: &str, count, slowest| (track.to_owned(), count, slowest);
    let kept = [("built-in", 15, 1014), ("custom-new", 15, 1014), ("daily-new", 15, 1014)];
    let mut want = kept.map(|(t, c, m)| row(t, c, m)).to_vec();
    want.push(row("daily-old", 10, 1009));
    assert_eq!(left, want);
}

/// Fills a track with other players' laps, each a millisecond slower and a second later.
async fn fill(s: &Server, track: String, custom: bool, count: i32) {
    sqlx::query(
        "INSERT INTO laps (track, version, custom, player, name, car, ms, sectors, inputs, at)
         SELECT $1, 1, $2, int4send(i), '{1,2,3}', 0, 1000 + i, '{1,2,3}', '', $4 - 5000 + i
         FROM generate_series(1, $3) AS i",
    )
    .bind(track)
    .bind(custom)
    .bind(count)
    .bind(NOON)
    .execute(&s.pool)
    .await
    .unwrap();
}

async fn stored(s: &Server) -> i64 {
    sqlx::query_scalar("SELECT count(*) FROM laps").fetch_one(&s.pool).await.unwrap()
}

#[tokio::test]
async fn a_board_keeps_only_its_best_laps() {
    let s = server(1, 4).await;
    fill(&s, HARBOR.to_text(), false, 250).await;
    let reply = s.lap(1, drive(HARBOR, 0.6).encode()).await;
    assert_eq!((reply.status, reply.json()["rank"].clone()), (200, json!(251)));
    assert_eq!(reply.json()["id"], Value::Null, "too slow to keep, so there is nothing to share");
    assert_eq!(stored(&s).await, 200);
    assert_eq!(s.board(HARBOR).await[0]["ms"], 1001);
}

#[tokio::test]
async fn only_the_newest_custom_laps_are_kept() {
    let s = server(1, 4).await;
    fill(&s, "custom".into(), true, 1200).await;
    let code = TrackCode { seed: 99, ..HARBOR };
    let reply = s.lap(1, drive(code, 0.6).encode()).await.json();
    let ghost = s.get(&format!("/v1/laps/{}", reply["id"].as_str().unwrap())).await;
    assert_eq!((ghost.status, stored(&s).await), (200, 1000));
}

#[tokio::test]
async fn only_the_games_own_pages_may_call_it() {
    let s = server(1, 1).await;
    let ask = |origin: &str| {
        let request = Request::options("/v1/laps")
            .header("origin", origin)
            .header("access-control-request-method", "POST")
            .header("access-control-request-headers", "x-player-key,x-player-name");
        s.send(request.body(Body::empty()).unwrap())
    };
    let allowed = "access-control-allow-origin";
    assert_eq!(ask("https://race.example").await.headers[allowed], "https://race.example");
    assert!(!ask("https://elsewhere.example").await.headers.contains_key(allowed));
}

#[tokio::test]
async fn sample_laps_say_that_they_are_samples() {
    let s = server(2, 8).await;
    s.lap(1, drive(HARBOR, 0.6).encode()).await;
    api::samples(&s.pool, true, NOON).await.unwrap();
    let first = s.board(HARBOR).await;
    // Starting again neither repeats them nor breaks links to their ghosts.
    api::samples(&s.pool, true, NOON + DAY).await.unwrap();
    assert_eq!(s.board(HARBOR).await, first);
    assert_eq!(first.iter().filter(|l| l["sample"] == true).count(), 3);
    assert_eq!(first.iter().filter(|l| l["sample"] == false).count(), 1);
    for (_, code) in race::BUILT_IN {
        for lap in s.board(code).await.iter().filter(|l| l["sample"] == true) {
            let ghost = s.get(&format!("/v1/laps/{}", lap["id"].as_str().unwrap())).await;
            let time = replay(&Lap::decode(&ghost.body).unwrap()).unwrap();
            assert_eq!(lap["ms"], time.ms);
        }
    }
    api::samples(&s.pool, false, NOON).await.unwrap();
    assert_eq!(s.board(HARBOR).await.len(), 1);
}
