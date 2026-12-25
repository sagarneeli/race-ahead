//! Keeps one visitor, or many slow laps, from holding up everyone else.

use std::collections::{HashMap, VecDeque};
use std::net::{IpAddr, Ipv6Addr, SocketAddr};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use axum::extract::ConnectInfo;
use axum::http::request::Parts;
use axum::http::HeaderName;
use tokio::sync::{OwnedSemaphorePermit, Semaphore};

use crate::error::ApiError;

const MINUTE: Duration = Duration::from_secs(60);
const LAPS_A_MINUTE: usize = 20;
const READS_A_MINUTE: usize = 120;

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub enum Visit {
    Lap,
    Read,
}

/// One IPv6 visitor usually owns a whole /64, so those addresses count as one.
pub fn visitor(parts: &Parts, header: &HeaderName) -> IpAddr {
    let named = parts.headers.get(header).and_then(|v| v.to_str().ok()?.trim().parse().ok());
    let direct = parts.extensions.get::<ConnectInfo<SocketAddr>>().map(|c| c.0.ip());
    match named.or(direct).unwrap_or(Ipv6Addr::UNSPECIFIED.into()).to_canonical() {
        IpAddr::V6(v6) => Ipv6Addr::from_bits(v6.to_bits() & (u128::MAX << 64)).into(),
        v4 => v4,
    }
}

type Seen = HashMap<(IpAddr, Visit), VecDeque<Instant>>;

/// Counted in memory only. A restart forgets it, and nothing is logged.
#[derive(Default)]
pub struct Visits(Mutex<(Seen, Option<Instant>)>);

impl Visits {
    pub fn admit(&self, visitor: IpAddr, kind: Visit) -> Result<(), ApiError> {
        let most = match kind {
            Visit::Lap => LAPS_A_MINUTE,
            Visit::Read => READS_A_MINUTE,
        };
        let now = Instant::now();
        let recent = |at: &Instant| now.duration_since(*at) < MINUTE;
        let mut guard = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let (seen, swept) = &mut *guard;
        // Visitors who left are forgotten once a minute.
        if !swept.as_ref().is_some_and(recent) {
            seen.retain(|_, times| times.back().is_some_and(recent));
            *swept = Some(now);
        }
        let times = seen.entry((visitor, kind)).or_default();
        while times.front().is_some_and(|at| !recent(at)) {
            times.pop_front();
        }
        if times.len() >= most {
            let wait = MINUTE.saturating_sub(now.duration_since(times[0]));
            return Err(ApiError::TooMany(wait.as_secs() + 1));
        }
        times.push_back(now);
        Ok(())
    }
}

/// Replays laps a few at a time, with a short line of waiting ones.
pub struct Replays {
    line: Arc<Semaphore>,
    working: Arc<Semaphore>,
}

impl Replays {
    pub fn new(workers: usize, queue: usize) -> Self {
        Self {
            line: Arc::new(Semaphore::new(workers + queue)),
            working: Arc::new(Semaphore::new(workers)),
        }
    }

    /// The places are held until the work ends, even if the visitor leaves.
    pub async fn run<T: Send + 'static>(
        &self,
        work: impl FnOnce() -> T + Send + 'static,
    ) -> Result<T, ApiError> {
        let place = self.line.clone().try_acquire_owned().map_err(|_| ApiError::Busy)?;
        let turn = self.working.clone().acquire_owned().await.map_err(|_| ApiError::Internal)?;
        let held: [OwnedSemaphorePermit; 2] = [place, turn];
        let job = tokio::task::spawn_blocking(move || {
            let _held = held;
            work()
        });
        job.await.map_err(|_| ApiError::Internal)
    }
}
