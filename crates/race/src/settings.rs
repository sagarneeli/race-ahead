//! What a track is made from, and the short code that names it.

use crate::math::Rng;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Scenery {
    Coast,
    Forest,
    Mountain,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Weather {
    Clear,
    Rain,
    Fog,
    Snow,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Time {
    Day,
    Dusk,
    Night,
}

/// The last four go from 0 to 4: shorter to longer, flat to hilly, sweeping to
/// tight, narrow to wide.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Settings {
    pub scenery: Scenery,
    pub weather: Weather,
    pub time: Time,
    pub length: u8,
    pub hills: u8,
    pub corners: u8,
    pub width: u8,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct TrackCode {
    pub seed: u32,
    pub settings: Settings,
}

/// Letters and digits that are hard to confuse (Crockford's base 32).
const LETTERS: &[u8; 32] = b"0123456789abcdefghjkmnpqrstvwxyz";
const SCENERY: [Scenery; 3] = [Scenery::Coast, Scenery::Forest, Scenery::Mountain];
const WEATHER: [Weather; 4] = [Weather::Clear, Weather::Rain, Weather::Fog, Weather::Snow];
const TIME: [Time; 3] = [Time::Day, Time::Dusk, Time::Night];
/// The names of the choices, in the order above.
pub const SCENERY_NAMES: [&str; 3] = ["coast", "forest", "mountain"];
pub const WEATHER_NAMES: [&str; 4] = ["clear", "rain", "fog", "snow"];
pub const TIME_NAMES: [&str; 3] = ["day", "dusk", "night"];

impl Scenery {
    pub fn named(name: &str) -> Option<Scenery> {
        SCENERY_NAMES.iter().position(|n| *n == name).map(|i| SCENERY[i])
    }
}
impl Weather {
    pub fn named(name: &str) -> Option<Weather> {
        WEATHER_NAMES.iter().position(|n| *n == name).map(|i| WEATHER[i])
    }
}
impl Time {
    pub fn named(name: &str) -> Option<Time> {
        TIME_NAMES.iter().position(|n| *n == name).map(|i| TIME[i])
    }
}

impl TrackCode {
    /// Ten characters: 18 bits of settings, then the seed.
    pub fn to_text(&self) -> String {
        let s = &self.settings;
        let mut bits = 0u64;
        let parts = [
            (s.scenery as u64, 2),
            (s.weather as u64, 2),
            (s.time as u64, 2),
            (s.length as u64, 3),
            (s.hills as u64, 3),
            (s.corners as u64, 3),
            (s.width as u64, 3),
            (self.seed as u64, 32),
        ];
        for (value, size) in parts {
            bits = bits << size | value;
        }
        (0..10).rev().map(|i| LETTERS[(bits >> (5 * i) & 31) as usize] as char).collect()
    }

    pub fn parse(text: &str) -> Option<TrackCode> {
        if text.len() != 10 {
            return None;
        }
        let mut bits = 0u64;
        for c in text.bytes() {
            let c = c.to_ascii_lowercase();
            bits = bits << 5 | LETTERS.iter().position(|l| *l == c)? as u64;
        }
        let field = |shift: u32, size: u32| (bits >> shift & ((1 << size) - 1)) as usize;
        let level = |shift| Some(field(shift, 3) as u8).filter(|v| *v <= 4);
        Some(TrackCode {
            seed: bits as u32,
            settings: Settings {
                scenery: *SCENERY.get(field(48, 2))?,
                weather: WEATHER[field(46, 2)],
                time: *TIME.get(field(44, 2))?,
                length: level(41)?,
                hills: level(38)?,
                corners: level(35)?,
                width: level(32)?,
            },
        })
    }

    /// The track that everyone gets on a date (UTC).
    pub fn daily(year: u16, month: u8, day: u8) -> TrackCode {
        let date = year as u64 * 10_000 + month as u64 * 100 + day as u64;
        let mut r = Rng::new(date, 1);
        TrackCode {
            seed: r.bits(),
            settings: Settings {
                scenery: SCENERY[r.below(3) as usize],
                weather: WEATHER[r.below(4) as usize],
                time: TIME[r.below(3) as usize],
                length: 1 + r.below(3) as u8,
                hills: r.below(5) as u8,
                corners: r.below(5) as u8,
                width: 1 + r.below(4) as u8,
            },
        }
    }
}

pub const BUILT_IN: [(&str, TrackCode); 3] = [
    (
        "Harbor Loop",
        TrackCode {
            seed: 1,
            settings: Settings {
                scenery: Scenery::Coast,
                weather: Weather::Clear,
                time: Time::Day,
                length: 1,
                hills: 1,
                corners: 1,
                width: 3,
            },
        },
    ),
    (
        "Pine Switchbacks",
        TrackCode {
            seed: 8,
            settings: Settings {
                scenery: Scenery::Forest,
                weather: Weather::Rain,
                time: Time::Dusk,
                length: 2,
                hills: 2,
                corners: 3,
                width: 2,
            },
        },
    ),
    (
        "Summit Pass",
        TrackCode {
            seed: 0,
            settings: Settings {
                scenery: Scenery::Mountain,
                weather: Weather::Clear,
                time: Time::Night,
                length: 3,
                hills: 4,
                corners: 4,
                width: 1,
            },
        },
    ),
];
