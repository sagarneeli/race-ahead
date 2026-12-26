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
const DAY: Duration = Duration::from_secs(86_400);

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub enum Visit {
    Lap,
    Read,
}

impl Visit {
    /// How many are allowed in how much time, shortest time first.
    fn limits(self) -> &'static [(Duration, usize)] {
        match self {
            Visit::Lap => &[(MINUTE, 20), (DAY, 200)],
            Visit::Read => &[(MINUTE, 120)],
        }
    }

    fn remembered(self) -> Duration {
        self.limits().last().map_or(MINUTE, |l| l.0)
    }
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
        self.admit_at(visitor, kind, Instant::now())
    }

    fn admit_at(&self, visitor: IpAddr, kind: Visit, now: Instant) -> Result<(), ApiError> {
        let age = |at: &Instant| now.duration_since(*at);
        let mut guard = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let (seen, swept) = &mut *guard;
        // Visitors who left are forgotten, checked once a minute.
        if !swept.as_ref().is_some_and(|at| age(at) < MINUTE) {
            seen.retain(|(_, kind), t| t.back().is_some_and(|at| age(at) < kind.remembered()));
            *swept = Some(now);
        }
        let times = seen.entry((visitor, kind)).or_default();
        while times.front().is_some_and(|at| age(at) >= kind.remembered()) {
            times.pop_front();
        }
        for (window, most) in kind.limits() {
            // The visit that must grow old before the next one fits.
            let oldest = times.len().checked_sub(*most).map(|i| age(&times[i]));
            if let Some(age) = oldest.filter(|age| age < window) {
                return Err(ApiError::TooMany((*window - age).as_secs() + 1));
            }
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_visitor_may_send_so_many_laps_a_day() {
        let (visits, start) = (Visits::default(), Instant::now());
        let me = IpAddr::from([10, 0, 0, 1]);
        let at = |i: u32| visits.admit_at(me, Visit::Lap, start + 4 * i * Duration::from_secs(1));
        for i in 0..200 {
            assert_eq!(at(i), Ok(()), "lap {i}");
        }
        assert_eq!(at(200), Err(ApiError::TooMany(86_400 - 800 + 1)));
        assert_eq!(visits.admit_at([10, 0, 0, 2].into(), Visit::Lap, start), Ok(()));
        assert_eq!(at(21_600), Ok(()), "a day after the first");
    }
}
