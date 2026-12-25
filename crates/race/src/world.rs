//! A race or time trial in progress.

use crate::adapt::{adapt, Change};
use crate::car::{Car, CarKind, DT};
use crate::lap::Input;
use crate::line::Line;
use crate::math::{cos, hash, sin};
use crate::rival::{Driver, Skill};
use crate::track::Track;
use std::sync::Arc;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Rivals {
    Easy,
    Medium,
    Hard,
    Adaptive,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    /// Five rivals and a standing start.
    Race { laps: u8, rivals: Rivals },
    /// One lap alone, from a rolling start before the line.
    Trial,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Phase {
    Countdown,
    Racing,
    Finished,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Happened {
    Contact,
    Barrier,
    Split,
    Finish,
    Reset,
}

#[derive(Clone, Copy, Debug)]
pub struct Event {
    pub kind: Happened,
    pub car: usize,
}

const COUNTDOWN: u32 = 2 * 120;
const RUN_UP: f64 = 40.0;
const ROLLING: f64 = 25.0;
/// A car is two circles, one towards each end. Two cars touch when any of
/// their circles are this close.
const TOUCH: f64 = 2.04;
const ENDS: [f64; 2] = [-1.05, 1.05];
/// Where each adaptive rival tries to be, in seconds ahead of the player, so
/// that they spread out around them.
const PLACES: [f64; 5] = [1.6, 0.8, 0.2, -0.6, -1.4];

pub struct World {
    track: Arc<Track>,
    cars: Vec<Car>,
    drivers: Vec<Driver>,
    trial: bool,
    laps: u8,
    adaptive: bool,
    /// How far ahead of the player each rival was at the last marker, in seconds.
    ahead: [f64; 5],
    changes: Vec<(u8, Change, bool)>,
    steps: u32,
    /// When the clock started, in engine steps.
    began: Option<f64>,
    events: Vec<Event>,
}

impl World {
    pub fn new(track: Track, car: CarKind, mode: Mode, seed: u32) -> World {
        let track = Arc::new(track);
        let (mut cars, mut drivers) = (vec![], vec![]);
        let (trial, laps) = match mode {
            Mode::Trial => {
                cars.push(Car::new(car, &track, -RUN_UP, 0.0, ROLLING));
                (true, 1)
            }
            Mode::Race { laps, rivals } => {
                let line = Arc::new(Line::new(&track));
                let (braking, rest) = match rivals {
                    Rivals::Easy => (0.46, 0.25),
                    Rivals::Medium => (0.68, 0.55),
                    Rivals::Hard => (0.93, 0.9),
                    Rivals::Adaptive => (0.5, 0.5),
                };
                // The player starts at the back.
                for i in 0..6usize {
                    let kind = if i == 0 { car } else { CarKind::ALL[(seed as usize + i) % 3] };
                    let row = if i == 0 { 5 } else { i - 1 };
                    let side = if row % 2 == 0 { -2.2 } else { 2.2 };
                    cars.push(Car::new(kind, &track, -6.0 - 7.0 * row as f64, side, 0.0));
                    let less = 0.02 * row as f64;
                    let skill =
                        Skill { braking: braking - less, line: rest - less, defence: rest - less };
                    let seed = seed.wrapping_add(i as u32);
                    drivers.push(Driver::on(track.clone(), line.clone(), kind, skill, seed));
                }
                (false, laps.max(1))
            }
        };
        World {
            track,
            cars,
            drivers,
            trial,
            laps,
            adaptive: matches!(mode, Mode::Race { rivals: Rivals::Adaptive, .. }),
            ahead: [0.0; 5],
            changes: vec![],
            steps: 0,
            began: None,
            events: vec![],
        }
    }

    /// Advances one sixtieth of a second.
    pub fn step(&mut self, input: Input) {
        self.events.clear();
        let counting = self.phase() == Phase::Countdown;
        let mut inputs = vec![Input::default(); self.cars.len()];
        if !counting {
            for (i, d) in self.drivers.iter_mut().enumerate() {
                if i > 0 || self.cars[0].finished.is_some() {
                    inputs[i] = d.input(&self.cars, i);
                }
                if self.cars[i].finished.is_some() {
                    inputs[i].gas /= 2;
                }
            }
            if self.cars[0].finished.is_none() {
                inputs[0] = input;
            } else if self.trial {
                inputs[0] = Input { brake: 120, ..Input::default() };
            }
        }
        for (i, input) in inputs.iter().enumerate() {
            if input.flags & Input::RESET != 0 && self.cars[i].held == 0 {
                self.cars[i].reset(&self.track);
                self.events.push(Event { kind: Happened::Reset, car: i });
            }
        }
        for _ in 0..2 {
            self.advance(&inputs);
        }
        let passed = |e: &Event| e.car == 0 && e.kind == Happened::Split;
        if self.adaptive && self.events.iter().any(passed) && self.cars[0].finished.is_none() {
            self.follow_the_player();
        }
    }

    /// After each of the player's sectors, rivals drive a little better or worse
    /// in the next one.
    fn follow_the_player(&mut self) {
        let me = &self.cars[0];
        let sector = me.splits.len();
        let last = me.splits[sector - 1] - if sector > 1 { me.splits[sector - 2] } else { 0 };
        let pace = self.track.length / 3.0 / (last as f64 / 1000.0);
        let mut total = [0.0; 3];
        for (i, place) in PLACES.into_iter().enumerate() {
            let ahead = (self.cars[i + 1].at - me.at) / pace;
            // Where the rival will be after the next sector if nothing changes.
            let next = if sector > 1 { 2.0 * ahead - self.ahead[i] } else { ahead };
            self.ahead[i] = ahead;
            let driver = &mut self.drivers[i + 1];
            let was = driver.skill();
            let now = adapt(was, next - place, sector as u8 - 1);
            driver.set_skill(now);
            total[0] += now.braking - was.braking;
            total[1] += now.line - was.line;
            total[2] += now.defence - was.defence;
        }
        // Only what the player could notice is worth telling.
        for (what, sum) in [Change::Braking, Change::Line, Change::Defence].into_iter().zip(total) {
            if sum.abs() / 5.0 >= 0.02 {
                self.changes.push((sector as u8, what, sum > 0.0));
            }
        }
    }

    fn advance(&mut self, inputs: &[Input]) {
        let weather = self.track.code.settings.weather;
        let before: Vec<f64> = self.cars.iter().map(|c| c.at).collect();
        for (i, car) in self.cars.iter_mut().enumerate() {
            if car.drive(&self.track, weather, inputs[i]).hit_barrier {
                self.events.push(Event { kind: Happened::Barrier, car: i });
            }
        }
        self.contacts();
        self.steps += 1;
        if !self.trial && self.steps == COUNTDOWN {
            self.began = Some(COUNTDOWN as f64);
        }
        for (i, was) in before.into_iter().enumerate() {
            self.time(i, was);
        }
    }

    /// Records the moment, within the step, that a car passed a marker.
    fn time(&mut self, i: usize, was: f64) {
        let car = &mut self.cars[i];
        let when = |marker: f64| {
            let part = (marker - was) / (car.at - was);
            self.steps as f64 - 1.0 + part.clamp(0.0, 1.0)
        };
        if self.trial && self.began.is_none() && car.at >= 0.0 {
            self.began = Some(when(0.0));
        }
        let Some(began) = self.began else { return };
        let marker = (car.splits.len() + 1) as f64 * self.track.length / 3.0;
        if car.finished.is_some() || car.at < marker {
            return;
        }
        let ms = ((when(marker) - began) * DT * 1000.0).round() as u32;
        car.splits.push(ms);
        car.lap = (car.splits.len() / 3) as u8;
        self.events.push(Event { kind: Happened::Split, car: i });
        if car.lap == self.laps {
            car.finished = Some(ms);
            self.events.push(Event { kind: Happened::Finish, car: i });
        }
    }

    fn contacts(&mut self) {
        for a in 0..self.cars.len() {
            for b in a + 1..self.cars.len() {
                if self.cars[a].finished.is_some() || self.cars[b].finished.is_some() {
                    continue;
                }
                let Some((dx, dz, long, apart)) = self.closest(a, b) else { continue };
                // Cars in exactly the same place part along set directions.
                let (nx, nz) = if long > 1e-6 {
                    (dx / long, dz / long)
                } else {
                    let turn = (a * 6 + b) as f64;
                    (cos(turn), sin(turn))
                };
                let push = (TOUCH - apart) / 2.0;
                let (u, v) = (self.cars[a].velocity, self.cars[b].velocity);
                let closing = (u[0] - v[0]) * nx + (u[1] - v[1]) * nz;
                let swap = 0.55 * closing.max(0.0);
                for (i, sign) in [(a, -1.0), (b, 1.0)] {
                    let car = &mut self.cars[i];
                    car.pos[0] += sign * push * nx;
                    car.pos[2] += sign * push * nz;
                    car.velocity[0] += sign * swap * nx;
                    car.velocity[1] += sign * swap * nz;
                    car.settle(&self.track);
                    car.keep_inside(&self.track);
                    if closing > 1.0 {
                        self.events.push(Event { kind: Happened::Contact, car: i });
                    }
                }
            }
        }
    }

    /// The two most overlapping circles of a pair of cars, if any touch: the way
    /// that parts them, its length, and how far apart they are. That is negative
    /// when they have already passed each other.
    fn closest(&self, a: usize, b: usize) -> Option<(f64, f64, f64, f64)> {
        let (p, q) = (&self.cars[a], &self.cars[b]);
        let (dx, dz) = (q.pos[0] - p.pos[0], q.pos[2] - p.pos[2]);
        let reach = TOUCH + 2.0 * ENDS[1];
        if dx * dx + dz * dz >= reach * reach {
            return None;
        }
        let (pc, ps, qc, qs) = (cos(p.heading), sin(p.heading), cos(q.heading), sin(q.heading));
        let mut best: Option<(f64, f64, f64, f64)> = None;
        for e in ENDS {
            for f in ENDS {
                let (x, z) = (dx + f * qc - e * pc, dz + f * qs - e * ps);
                let long = (x * x + z * z).sqrt();
                let sign = if x * dx + z * dz < 0.0 { -1.0 } else { 1.0 };
                if sign * long < best.map_or(TOUCH, |b| b.3) {
                    best = Some((sign * x, sign * z, long, sign * long));
                }
            }
        }
        best
    }

    /// The player first, then the rivals.
    pub fn cars(&self) -> &[Car] {
        &self.cars
    }

    pub fn track(&self) -> &Track {
        &self.track
    }

    /// How rivals changed: after which sector, counted from 1, what, and whether
    /// they became harder.
    pub fn changes(&self) -> Vec<(u8, Change, bool)> {
        self.changes.clone()
    }

    /// What happened during the last step.
    pub fn events(&self) -> &[Event] {
        &self.events
    }

    pub fn phase(&self) -> Phase {
        if self.cars[0].finished.is_some() {
            Phase::Finished
        } else if !self.trial && self.steps < COUNTDOWN {
            Phase::Countdown
        } else {
            Phase::Racing
        }
    }

    /// Milliseconds on the clock.
    pub fn clock(&self) -> u32 {
        let now = self.began.map_or(0.0, |b| (self.steps as f64 - b) * DT * 1000.0);
        self.cars[0].finished.unwrap_or(now as u32)
    }

    /// A fingerprint of everything that moves, for comparing runs.
    pub fn hash(&self) -> u64 {
        hash(self.cars.iter().flat_map(|c| {
            [c.pos[0], c.pos[1], c.pos[2], c.velocity[0], c.velocity[1], c.heading]
                .map(f64::to_bits)
        }))
    }

    /// Moves a car, for tests and demonstrations.
    pub fn put(&mut self, car: usize, at: f64, side: f64, speed: f64) {
        self.cars[car].place(&self.track, at, side, speed);
    }
}
