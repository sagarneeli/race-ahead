//! How one car moves: an arcade model with an engine, brakes and one limit on
//! how hard the tires can push in any direction.

use crate::lap::Input;
use crate::math::{atan2, cos, sin, wrap};
use crate::settings::Weather;
use crate::track::{Point, Track};

/// Seconds per engine step.
pub const DT: f64 = 1.0 / 120.0;
/// Open ground between the road and the barrier. The rail is drawn here.
pub const VERGE: f64 = 3.2;
/// From the middle of a car to its nose, and to its doors.
const HALF_LONG: f64 = 1.95;
const HALF_WIDE: f64 = 1.05;
const GRAVITY: f64 = 9.81;
/// Nitro: how hard it pushes, in metres per second squared, and how much it
/// raises the top speed. It pushes the car itself, so tires do not limit it.
const BOOST: f64 = 8.0;
pub(crate) const BOOST_TOP: f64 = 1.15;
/// Seconds for a full tank to burn, to fill by itself, and to fill in a drift.
const BURN: f64 = 3.0;
const FILL: f64 = 28.0;
const FILL_DRIFTING: f64 = 5.0;
/// The least that lights it again.
const SPARK: f64 = 0.15;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum CarKind {
    Swift,
    Heavy,
    Loose,
}

/// What a car can do, in metres and seconds. Rivals use the same table.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Figures {
    pub top_speed: f64,
    pub push: f64,
    pub brake: f64,
    pub grip: f64,
}

impl CarKind {
    pub const ALL: [CarKind; 3] = [CarKind::Swift, CarKind::Heavy, CarKind::Loose];

    pub const fn figures(self) -> Figures {
        match self {
            CarKind::Swift => Figures { top_speed: 58.0, push: 10.5, brake: 17.0, grip: 15.0 },
            CarKind::Heavy => Figures { top_speed: 63.0, push: 10.0, brake: 16.0, grip: 14.4 },
            CarKind::Loose => Figures { top_speed: 56.0, push: 12.0, brake: 16.0, grip: 14.4 },
        }
    }

    /// The hardest the tires can push, in metres per second squared.
    pub fn grip(self, weather: Weather, on_road: bool) -> f64 {
        let wet = match weather {
            Weather::Clear | Weather::Fog => 1.0,
            Weather::Rain => 0.82,
            Weather::Snow => 0.66,
        };
        self.figures().grip * if on_road { wet } else { 0.6 * wet }
    }
}

#[derive(Clone, Debug)]
pub struct Car {
    pub kind: CarKind,
    pub pos: [f64; 3],
    /// Over the ground: x and z.
    pub velocity: [f64; 2],
    pub heading: f64,
    pub speed: f64,
    /// Sideways speed, positive to the right.
    pub slide: f64,
    /// Distance from the middle of the road, positive to the right.
    pub side: f64,
    pub on_road: bool,
    pub lap: u8,
    /// Metres since the start line, counting every lap. Negative before it.
    pub at: f64,
    /// Time at the end of each third of a lap, in milliseconds.
    pub splits: Vec<u32>,
    pub finished: Option<u32>,
    /// What is in the nitro tank, 0 to 1.
    pub nitro: f64,
    pub boosting: bool,
    /// The fastest the car may go now. It falls slowly after a boost.
    top: f64,
    /// Engine steps for which the car may not move.
    pub(crate) held: u32,
    pub(crate) near: usize,
    turns: i32,
    yaw: f64,
}

/// What a step did to a car.
#[derive(Default)]
pub(crate) struct Moved {
    pub hit_barrier: bool,
}

impl Car {
    pub(crate) fn new(kind: CarKind, track: &Track, at: f64, side: f64, speed: f64) -> Car {
        let mut car = Car {
            kind,
            pos: [0.0; 3],
            velocity: [0.0; 2],
            heading: 0.0,
            speed,
            slide: 0.0,
            side,
            on_road: true,
            lap: 0,
            at,
            splits: vec![],
            finished: None,
            nitro: 0.5,
            boosting: false,
            top: kind.figures().top_speed,
            held: 0,
            near: 0,
            turns: 0,
            yaw: 0.0,
        };
        car.place(track, at, side, speed);
        car
    }

    /// Puts the car on the road at the last point before `at`, facing forward.
    pub(crate) fn place(&mut self, track: &Track, at: f64, side: f64, speed: f64) {
        self.turns = (at / track.length).floor() as i32;
        let here = at - self.turns as f64 * track.length;
        self.near = track.points.partition_point(|p| p.at <= here).max(1) - 1;
        let p = &track.points[self.near];
        let (c, s) = (cos(p.heading), sin(p.heading));
        self.pos = [p.pos[0] - s * side, 0.0, p.pos[2] + c * side];
        self.velocity = [c * speed, s * speed];
        self.heading = p.heading;
        self.yaw = 0.0;
        self.settle(track);
    }

    /// How fast the car can turn at a speed, in radians per second.
    pub fn turning(speed: f64, grip: f64) -> f64 {
        (speed / 5.0).min(1.1 * grip / speed.max(1.0))
    }

    /// Grip falls a little with speed.
    pub fn grip_at(&self, weather: Weather, speed: f64) -> f64 {
        let fade = 1.0 - 0.15 * speed / self.kind.figures().top_speed;
        self.kind.grip(weather, self.on_road) * fade
    }

    pub(crate) fn drive(&mut self, track: &Track, weather: Weather, input: Input) -> Moved {
        if self.held > 0 {
            self.held -= 1;
            self.boosting = false;
            return Moved::default();
        }
        let f = self.kind.figures();
        let road = track.points[self.near];
        let grip = self.grip_at(weather, self.speed);
        let drifting = input.flags & Input::DRIFT != 0 && self.speed > 8.0;

        // Turning.
        let (c, s) = (cos(self.heading), sin(self.heading));
        let ahead = self.velocity[0] * c + self.velocity[1] * s;
        let steer = input.steer.max(-127) as f64 / 127.0;
        let most = Car::turning(ahead.abs(), grip) * if drifting { 1.5 } else { 1.0 };
        let want = steer * most * if ahead < 0.0 { -1.0 } else { 1.0 };
        self.yaw += (want - self.yaw) * 10.0 * DT;
        self.heading = wrap(self.heading + self.yaw * DT);

        // Engine, brakes and tires, seen from the turned car.
        let (c, s) = (cos(self.heading), sin(self.heading));
        let ahead = self.velocity[0] * c + self.velocity[1] * s;
        let across = self.velocity[1] * c - self.velocity[0] * s;
        let (gas, brake) = (input.gas as f64 / 255.0, input.brake as f64 / 255.0);
        let fast = ahead / f.top_speed;
        let mut along = gas * f.push;
        if ahead > 0.5 {
            along -= brake * f.brake;
        } else if ahead > -6.0 {
            along -= brake * 5.0;
        }
        let along = along.clamp(-grip, grip);
        let used = along / grip;
        let sideways =
            grip * (1.0 - used * used).max(0.2).sqrt() * if drifting { 0.6 } else { 1.0 };
        let resist = 0.3 + (f.push - 0.3) * fast * fast + if self.on_road { 0.0 } else { 3.0 };
        let along = along + self.burn(input, drifting && across.abs() > 1.0 && self.on_road);
        let mut new_ahead = ahead + along * DT;
        new_ahead -= (resist * DT).min(new_ahead.abs()).copysign(new_ahead);
        let new_across = across - (across.abs().min(sideways * DT)).copysign(across);

        self.velocity = [c * new_ahead - s * new_across, s * new_ahead + c * new_across];

        // Gravity on hills and banked corners. Resting cars stay put.
        let idle = input.gas == 0 && self.speed < 0.3;
        if idle && input.brake == 0 {
            self.velocity = [0.0; 2];
        } else {
            let (rc, rs) = (cos(road.heading), sin(road.heading));
            let (down, right) = (-GRAVITY * road.slope * DT, GRAVITY * sin(road.bank) * DT);
            // Tires hold a slow car against the bank.
            let right = right * (self.speed / 10.0).min(1.0);
            self.velocity[0] += rc * down - rs * right;
            self.velocity[1] += rs * down + rc * right;
        }
        self.cap_speed();
        self.pos[0] += self.velocity[0] * DT;
        self.pos[2] += self.velocity[1] * DT;
        self.settle(track);
        self.keep_inside(track)
    }

    /// Burns or fills the nitro tank, and gives the push.
    fn burn(&mut self, input: Input, sliding: bool) -> f64 {
        let asked = input.flags & Input::NITRO != 0 && input.brake == 0;
        self.boosting = asked && self.nitro > if self.boosting { 0.0 } else { SPARK };
        let normal = self.kind.figures().top_speed;
        if self.boosting {
            self.nitro = (self.nitro - DT / BURN).max(0.0);
            self.top = normal * BOOST_TOP;
            return BOOST;
        }
        let fill = if sliding { FILL_DRIFTING } else { FILL };
        self.nitro = (self.nitro + DT / fill).min(1.0);
        self.top = (self.top - 6.0 * DT).max(normal);
        0.0
    }

    fn cap_speed(&mut self) {
        let top = self.top;
        let v = self.velocity;
        let speed = (v[0] * v[0] + v[1] * v[1]).sqrt();
        if speed > top {
            self.velocity = v.map(|x| x * top / speed);
        }
    }

    /// Slides the car along the barrier when it reaches one.
    pub(crate) fn keep_inside(&mut self, track: &Track) -> Moved {
        let p = track.points[self.near];
        // A car across the road reaches further to the side than one along it.
        let off = self.heading - p.heading;
        let reach = HALF_LONG * sin(off).abs() + HALF_WIDE * cos(off).abs();
        let most = p.width / 2.0 + VERGE - reach;
        if self.side.abs() <= most {
            return Moved::default();
        }
        let (c, s) = (cos(p.heading), sin(p.heading));
        let sign = 1.0f64.copysign(self.side);
        let back = self.side.abs() - most;
        self.pos[0] += s * sign * back;
        self.pos[2] -= c * sign * back;
        let along = self.velocity[0] * c + self.velocity[1] * s;
        let out = (self.velocity[1] * c - self.velocity[0] * s) * sign;
        if out > 0.0 {
            // A square hit costs most. Rubbing along costs a little.
            let kept = 1.0 - (0.02 * out).min(0.4);
            let along = along * kept - (4.0 * DT).min(along.abs()).copysign(along);
            let out = -0.2 * out * sign;
            self.velocity = [along * c - out * s, along * s + out * c];
            // Barriers turn the nose back along the road.
            let off = wrap(p.heading - self.heading);
            if off.abs() < 1.5 {
                self.heading = wrap(self.heading + off * 0.03);
            }
        }
        self.settle(track);
        Moved { hit_barrier: out > 1.0 }
    }

    /// Works out where on the track the car is, from its position.
    pub(crate) fn settle(&mut self, track: &Track) {
        let n = track.points.len();
        let far = |p: &Point| {
            let (dx, dz) = (self.pos[0] - p.pos[0], self.pos[2] - p.pos[2]);
            dx * dx + dz * dz
        };
        // Only neighbours are tried, so the car can never jump to another
        // part of the track.
        let mut near = self.near;
        for step in [1, n - 1] {
            while far(&track.points[(near + step) % n]) < far(&track.points[near]) {
                near = (near + step) % n;
            }
        }
        if near + n / 2 < self.near {
            self.turns += 1;
        } else if self.near + n / 2 < near {
            self.turns -= 1;
        }
        self.near = near;

        let p = &track.points[near];
        let (c, s) = (cos(p.heading), sin(p.heading));
        let (dx, dz) = (self.pos[0] - p.pos[0], self.pos[2] - p.pos[2]);
        let along = (dx * c + dz * s).clamp(-1.2, 1.2);
        self.side = dz * c - dx * s;
        self.at = self.turns as f64 * track.length + p.at + along;
        self.on_road = self.side.abs() <= p.width / 2.0 + 0.5;
        let bank = sin(p.bank) / cos(p.bank);
        self.pos[1] = p.pos[1] + p.slope * along - self.side * bank;

        let v = self.velocity;
        self.speed = (v[0] * v[0] + v[1] * v[1]).sqrt();
        self.slide = v[1] * cos(self.heading) - v[0] * sin(self.heading);
    }

    /// Back on the road where the car is, never further on, and held still.
    pub(crate) fn reset(&mut self, track: &Track) {
        let at = self.at;
        self.place(track, at, 0.0, 0.0);
        self.held = 240;
    }

    /// Where a point in the world is, seen from the car, as an angle.
    pub(crate) fn angle_to(&self, x: f64, z: f64) -> f64 {
        wrap(atan2(z - self.pos[2], x - self.pos[0]) - self.heading)
    }
}
