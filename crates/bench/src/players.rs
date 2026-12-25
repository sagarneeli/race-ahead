//! Simulated people, the tracks they race on, and what is measured.

use race::rival::{Driver, Skill};
use race::*;
use std::collections::VecDeque;

/// Tracks for choosing numbers, and tracks for the published results.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Set {
    Tuning,
    Final,
}

/// A hundred tracks of every kind.
pub fn tracks(set: Set) -> Vec<TrackCode> {
    let first = match set {
        Set::Tuning => 0,
        Set::Final => 1_000,
    };
    (0..100).map(|i| track(first + i)).collect()
}

fn track(i: u32) -> TrackCode {
    let mut r = math::Rng::new(i as u64, 77);
    let mut code = BUILT_IN[r.below(3) as usize].1;
    code.settings.weather =
        [Weather::Clear, Weather::Rain, Weather::Fog, Weather::Snow][r.below(4) as usize];
    code.settings.length = r.below(5) as u8;
    code.settings.corners = r.below(5) as u8;
    code.settings.hills = r.below(5) as u8;
    code.settings.width = r.below(5) as u8;
    code.seed = 7_001 * i + 13;
    code
}

/// Someone at the controls. They see what happened a moment ago, brake at
/// their own point, and do not steer exactly where they mean to.
pub struct Person {
    driver: Driver,
    late: VecDeque<Input>,
    error: f64,
    drift: f64,
    chance: math::Rng,
}

#[derive(Clone, Copy, Debug)]
pub struct Habits {
    pub name: &'static str,
    /// Reaction time in sixtieths of a second.
    pub delay: usize,
    pub braking: f64,
    pub line: f64,
    /// How far steering wanders, as a part of full lock.
    pub error: f64,
}

pub const PEOPLE: [Habits; 3] = [
    Habits { name: "slow", delay: 15, braking: 0.43, line: 0.2, error: 0.3 },
    Habits { name: "average", delay: 11, braking: 0.68, line: 0.5, error: 0.16 },
    Habits { name: "fast", delay: 7, braking: 0.89, line: 0.85, error: 0.06 },
];

impl Person {
    pub fn new(track: &Track, car: CarKind, h: Habits, seed: u32) -> Person {
        let skill = Skill { braking: h.braking, line: h.line, defence: 0.3 };
        Person {
            driver: Driver::new(track, car, skill, seed),
            late: VecDeque::from(vec![Input::default(); h.delay]),
            error: h.error,
            drift: 0.0,
            chance: math::Rng::new(seed as u64, 78),
        }
    }

    pub fn input(&mut self, cars: &[Car]) -> Input {
        self.late.push_back(self.driver.input(cars, 0));
        let mut now = self.late.pop_front().unwrap();
        // The error changes slowly, as a hand does.
        self.drift += (self.chance.range(-1.0, 1.0) * 6.0 - self.drift) * 0.04;
        now.steer = (now.steer as f64 + self.drift * self.error * 127.0).clamp(-127.0, 127.0) as i8;
        now
    }
}

/// How a race went for the player.
#[derive(Clone, Copy, Debug)]
pub struct Outcome {
    /// Seconds to the nearest rival at the finish.
    pub gap: f64,
    pub place: usize,
    pub lead_changes: u32,
}

pub fn race(code: TrackCode, who: Habits, rivals: Rivals, seed: u32) -> Outcome {
    let track = build(&code);
    let car = CarKind::ALL[seed as usize % 3];
    let mut person = Person::new(&track, car, who, seed);
    let mut w = World::new(track, car, Mode::Race { laps: 3, rivals }, seed);
    let (mut leader, mut lead_changes) = (1, 0);
    let mut after = 0;
    // Rivals still on the road get a minute to come in.
    while after < 60 * 60 && w.cars().iter().any(|c| c.finished.is_none()) {
        let input = person.input(w.cars());
        w.step(input);
        if w.phase() == Phase::Finished {
            after += 1;
            continue;
        }
        let cars = w.cars();
        let first = (0..6).max_by(|a, b| cars[*a].at.total_cmp(&cars[*b].at)).unwrap();
        // Two metres clear, or cars side by side would count again and again.
        if first != leader && cars[first].at > cars[leader].at + 2.0 {
            leader = first;
            lead_changes += 1;
        }
    }
    let cars = w.cars();
    let mine = cars[0].finished.unwrap() as f64 / 1000.0;
    let others: Vec<f64> =
        cars[1..].iter().map(|c| c.finished.map_or(mine + 60.0, |t| t as f64 / 1000.0)).collect();
    Outcome {
        gap: others.iter().map(|t| (t - mine).abs()).fold(f64::INFINITY, f64::min),
        place: 1 + others.iter().filter(|t| **t < mine).count(),
        lead_changes,
    }
}

/// The best lap of a car on a track by a very good driver, in milliseconds.
pub fn best_lap(code: &TrackCode, car: CarKind) -> u32 {
    let track = build(code);
    let lap = |skill: f64| {
        let mut driver = Driver::new(&track, car, Skill::even(skill), 0);
        let mut w = World::new(track.clone(), car, Mode::Trial, 0);
        while w.phase() != Phase::Finished {
            let input = driver.input(w.cars(), 0);
            w.step(input);
        }
        w.clock()
    };
    [0.85, 0.92, 1.0].into_iter().map(lap).min().unwrap()
}

/// Runs `work` for every item on all processors, and keeps the order.
pub fn spread<T: Sync, R: Send>(items: &[T], work: impl Fn(usize, &T) -> R + Sync) -> Vec<R> {
    let threads = std::thread::available_parallelism().map_or(4, |n| n.get());
    let mut out: Vec<(usize, R)> = std::thread::scope(|s| {
        let work = &work;
        let hands: Vec<_> = (0..threads)
            .map(|t| {
                s.spawn(move || {
                    let mine = items.iter().enumerate().skip(t).step_by(threads);
                    mine.map(|(i, x)| (i, work(i, x))).collect::<Vec<_>>()
                })
            })
            .collect();
        hands.into_iter().flat_map(|h| h.join().unwrap()).collect()
    });
    out.sort_by_key(|(i, _)| *i);
    out.into_iter().map(|(_, r)| r).collect()
}

/// Average best laps of the three cars over some tracks, in seconds.
pub fn balance(codes: &[TrackCode]) -> [f64; 3] {
    let laps = spread(codes, |_, code| CarKind::ALL.map(|car| best_lap(code, car) as f64 / 1000.0));
    [0, 1, 2].map(|k| laps.iter().map(|l| l[k]).sum::<f64>() / laps.len() as f64)
}
