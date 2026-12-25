//! The race engine: tracks, cars and laps. The same code runs in the browser
//! and in the server, and gives the same lap in both.

pub mod adapt;
pub mod car;
pub mod describe;
pub mod lap;
pub mod line;
pub mod math;
pub mod names;
pub mod rival;
pub mod settings;
pub mod track;
pub mod world;

pub use adapt::{adapt, Change};
pub use car::{Car, CarKind, Figures};
pub use describe::{read_description, Reading};
pub use lap::{replay, Input, Lap, LapTime, Refused, MAX_BYTES, MAX_TICKS};
pub use settings::{Scenery, Settings, Time, TrackCode, Weather, BUILT_IN};
pub use track::{build, Point, Track};
pub use world::{Event, Happened, Mode, Phase, Rivals, World};

/// Changes whenever driving or track building changes. Laps from another
/// version are not ranked.
pub const ENGINE_VERSION: u16 = 1;
