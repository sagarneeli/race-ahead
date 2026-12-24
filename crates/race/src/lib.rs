//! The race engine: tracks, cars and laps. The same code runs in the browser
//! and in the server, and gives the same lap in both.

pub mod math;
pub mod settings;
pub mod track;

pub use settings::{Scenery, Settings, Time, TrackCode, Weather, BUILT_IN};
pub use track::{build, Point, Track};

/// Changes whenever driving or track building changes. Laps from another
/// version are not ranked.
pub const ENGINE_VERSION: u16 = 1;
