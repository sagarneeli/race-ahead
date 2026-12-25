//! Computer drivers. They press the same pedals as the player and are given
//! no help: skill only changes how well they drive.

use crate::car::{Car, CarKind, BOOST_TOP};
use crate::lap::Input;
use crate::line::Line;
use crate::math::{cos, sin, Rng};
use crate::settings::Weather;
use crate::track::{Track, SPACING};
use std::f64::consts::TAU;
use std::sync::Arc;

/// Each goes from 0 to 1.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Skill {
    /// How late they brake and how fast they take corners.
    pub braking: f64,
    /// How close they stay to the racing line.
    pub line: f64,
    /// How firmly they cover the side a faster car is trying.
    pub defence: f64,
}

impl Skill {
    pub const fn even(v: f64) -> Skill {
        Skill { braking: v, line: v, defence: v }
    }
}

#[derive(Clone, Debug)]
pub struct Driver {
    track: Arc<Track>,
    line: Arc<Line>,
    weather: Weather,
    kind: CarKind,
    skill: Skill,
    /// The fastest safe speed at each point.
    speed: Vec<f64>,
    phase: f64,
    shift: f64,
    stuck: i32,
}

impl Driver {
    pub fn new(track: &Track, kind: CarKind, skill: Skill, seed: u32) -> Driver {
        Driver::on(Arc::new(track.clone()), Arc::new(Line::new(track)), kind, skill, seed)
    }

    pub(crate) fn on(
        track: Arc<Track>,
        line: Arc<Line>,
        kind: CarKind,
        skill: Skill,
        seed: u32,
    ) -> Driver {
        let weather = track.code.settings.weather;
        let phase = Rng::new(seed as u64, 6).range(0.0, TAU);
        let mut d = Driver {
            track,
            line,
            weather,
            kind,
            skill,
            speed: vec![],
            phase,
            shift: 0.0,
            stuck: 0,
        };
        d.set_skill(skill);
        d
    }

    pub fn skill(&self) -> Skill {
        self.skill
    }

    /// The fastest safe speed at each track point, braking in time for the next
    /// corner.
    pub fn speeds(&self) -> &[f64] {
        &self.speed
    }

    pub fn set_skill(&mut self, skill: Skill) {
        self.skill = skill;
        let f = self.kind.figures();
        let brave = 0.60 + 0.35 * skill.braking;
        // The grip a driver of this skill dares to use at a speed.
        let grip = self.kind.grip(self.weather, true) * brave * brave;
        let dares = |speed: f64| grip * (1.0 - 0.15 * speed / f.top_speed);
        let n = self.line.curve.len();
        self.speed = (self.line.curve.iter())
            .map(|c| {
                let flat_out = (dares(f.top_speed * 0.6) / c.abs().max(1e-6)).sqrt();
                // Nitro can take a car past its own top speed.
                let top = f.top_speed * BOOST_TOP;
                (dares(flat_out.min(top)) / c.abs().max(1e-6)).sqrt().min(top)
            })
            .collect();
        // Slow down in time for the next corner. What the tires spend on
        // turning is not there for braking, and hills help or hurt.
        for i in (0..2 * n).rev() {
            let next = self.speed[(i + 1) % n];
            let turning = next * next * self.line.curve[i % n].abs();
            let most = dares(next);
            let brakes = (most * most - turning * turning).max(0.0).sqrt().min(f.brake) * 0.9;
            let slowing = (brakes + 9.81 * self.track.points[i % n].slope).max(1.0);
            let fastest = (next * next + 2.0 * slowing * SPACING).sqrt();
            self.speed[i % n] = self.speed[i % n].min(fastest);
        }
    }

    pub fn input(&mut self, cars: &[Car], me: usize) -> Input {
        let car = &cars[me];
        let n = self.track.points.len();
        let look = 5.0 + 0.4 * car.speed;
        let i = (car.near + (look / SPACING) as usize) % n;
        let p = &self.track.points[i];

        // Worse drivers wander, and use less of the road.
        let wander = (1.0 - self.skill.line) * 1.4 * sin(car.at / 55.0 + self.phase);
        let mut side = self.line.side[i] * (0.4 + 0.6 * self.skill.line) + wander;
        let mut limit = self.speed[(car.near + (car.speed * 0.12 / SPACING) as usize) % n];

        let mut shift: f64 = 0.0;
        for (k, other) in cars.iter().enumerate() {
            if k == me || other.finished.is_some() {
                continue;
            }
            let gap = other.at - car.at;
            let beside = other.side - car.side;
            if gap > 0.0 && gap < 8.0 + 0.5 * car.speed && beside.abs() < 2.8 {
                // Pass on the side with more room.
                let left = other.side > 0.0;
                shift = if left { other.side - 3.0 - side } else { other.side + 3.0 - side };
                if gap < 5.0 && beside.abs() < 2.0 {
                    limit = limit.min((other.speed - 0.5).max(4.0));
                }
            } else if gap < -3.0 && gap > -14.0 && other.speed > car.speed && shift == 0.0 {
                shift = (other.side - side).clamp(-2.0, 2.0) * self.skill.defence;
            }
        }
        self.shift += (shift - self.shift) * 0.08;
        let most = p.width / 2.0 - 1.3;
        side = (side + self.shift).clamp(-most, most);

        let (x, z) = (p.pos[0] - sin(p.heading) * side, p.pos[2] + cos(p.heading) * side);
        let away =
            ((x - car.pos[0]) * (x - car.pos[0]) + (z - car.pos[2]) * (z - car.pos[2])).sqrt();
        let turn = 2.0 * sin(car.angle_to(x, z)) / away.max(3.0) * car.speed.max(2.0);
        let most = Car::turning(car.speed.max(2.0), car.grip_at(self.weather, car.speed));
        let steer = (turn / most * 127.0).clamp(-127.0, 127.0) as i8;

        let over = car.speed - limit;
        let (gas, brake) = if over > 0.0 {
            (0, (over * 90.0).min(255.0) as u8)
        } else {
            ((-over * 160.0).min(255.0) as u8, 0)
        };

        self.stuck = if car.speed < 1.5 { self.stuck + 1 } else { 0 };
        let flags = if self.stuck > 240 {
            self.stuck = -120;
            Input::RESET
        } else {
            0
        };
        // Nitro is for the way out of a corner and for straights. Better
        // drivers use it more often.
        let ready = car.boosting || car.nitro > 0.95 - 0.6 * self.skill.line;
        let clear = over < -6.0 && car.speed > 15.0 && steer.abs() < 60;
        let nitro = if ready && clear && flags == 0 { Input::NITRO } else { 0 };
        Input { steer, gas, brake, flags: flags | nitro }
    }
}
