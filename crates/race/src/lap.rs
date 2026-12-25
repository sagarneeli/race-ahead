//! A recorded lap: what the driver pressed, and nothing about the result.

use crate::car::CarKind;
use crate::settings::TrackCode;
use crate::track::build;
use crate::world::{Mode, Phase, World};
use crate::ENGINE_VERSION;

/// What is pressed for one sixtieth of a second.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Input {
    /// Left to right. -128 counts as -127, so both sides are equal.
    pub steer: i8,
    pub gas: u8,
    pub brake: u8,
    pub flags: u8,
}

impl Input {
    pub const DRIFT: u8 = 1;
    pub const RESET: u8 = 2;
    pub const NITRO: u8 = 4;
    /// Every flag there is. A lap with any other is refused.
    pub const FLAGS: u8 = 7;
}

/// Five minutes.
pub const MAX_TICKS: usize = 5 * 60 * 60;
pub const MAX_BYTES: usize = 64 * 1024;
const MARK: [u8; 2] = *b"RA";
const HEADER: usize = 2 + 2 + 10 + 1;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Lap {
    pub version: u16,
    pub code: TrackCode,
    pub car: CarKind,
    pub inputs: Vec<Input>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refused {
    Malformed,
    TooLong,
    OldVersion,
    NotFinished,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct LapTime {
    pub ms: u32,
    pub sectors: [u32; 3],
}

impl Lap {
    /// Each entry says which of the four values changed, for how many ticks
    /// they then hold (1 to 16), and the new values.
    pub fn encode(&self) -> Vec<u8> {
        let mut out = Vec::from(MARK);
        out.extend(self.version.to_le_bytes());
        out.extend(self.code.to_text().bytes());
        out.push(self.car as u8);
        let mut held = [0u8; 4];
        let mut i = 0;
        while i < self.inputs.len() {
            let now = self.inputs[i];
            let same = self.inputs[i..].iter().take(16).take_while(|x| **x == now).count();
            let values = [now.steer as u8, now.gas, now.brake, now.flags];
            let changed = (0..4).filter(|k| values[*k] != held[*k]);
            let mask = changed.clone().fold(0u8, |m, k| m | 1 << k);
            out.push(mask | (same as u8 - 1) << 4);
            out.extend(changed.map(|k| values[k]));
            held = values;
            i += same;
        }
        out
    }

    pub fn decode(bytes: &[u8]) -> Result<Lap, Refused> {
        if bytes.len() > MAX_BYTES {
            return Err(Refused::TooLong);
        }
        if bytes.len() < HEADER || bytes[..2] != MARK {
            return Err(Refused::Malformed);
        }
        let version = u16::from_le_bytes([bytes[2], bytes[3]]);
        if version != ENGINE_VERSION {
            return Err(Refused::OldVersion);
        }
        let code = std::str::from_utf8(&bytes[4..14]).ok().and_then(TrackCode::parse);
        let car = CarKind::ALL.get(bytes[14] as usize);
        let (Some(code), Some(car)) = (code, car) else {
            return Err(Refused::Malformed);
        };
        let mut inputs = Vec::new();
        let mut held = [0u8; 4];
        let mut rest = bytes[HEADER..].iter();
        while let Some(entry) = rest.next() {
            for (k, value) in held.iter_mut().enumerate() {
                if entry & 1 << k != 0 {
                    *value = *rest.next().ok_or(Refused::Malformed)?;
                }
            }
            let [steer, gas, brake, flags] = held;
            if flags > Input::FLAGS {
                return Err(Refused::Malformed);
            }
            let input = Input { steer: steer as i8, gas, brake, flags };
            inputs.extend(std::iter::repeat_n(input, (entry >> 4) as usize + 1));
            if inputs.len() > MAX_TICKS {
                return Err(Refused::TooLong);
            }
        }
        Ok(Lap { version, code, car: *car, inputs })
    }
}

/// Drives the lap again and times it. Nothing about the result is taken from
/// whoever sent it.
pub fn replay(lap: &Lap) -> Result<LapTime, Refused> {
    if lap.version != ENGINE_VERSION {
        return Err(Refused::OldVersion);
    }
    let mut world = World::new(build(&lap.code), lap.car, Mode::Trial, 0);
    for (i, input) in lap.inputs.iter().enumerate() {
        world.step(*input);
        if world.phase() == Phase::Finished {
            // Anything after the finish was added later.
            if i + 1 != lap.inputs.len() {
                return Err(Refused::Malformed);
            }
            let s = &world.cars()[0].splits;
            return Ok(LapTime { ms: s[2], sectors: [s[0], s[1] - s[0], s[2] - s[1]] });
        }
    }
    Err(Refused::NotFinished)
}
