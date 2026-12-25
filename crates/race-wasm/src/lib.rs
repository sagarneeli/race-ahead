//! The race engine for the browser.

use race::line::Line;
use race::rival::{Driver, Skill};
use race::*;
use wasm_bindgen::prelude::*;

fn track_from(code: &str) -> Result<Track, JsError> {
    TrackCode::parse(code).map(|c| build(&c)).ok_or_else(|| JsError::new("not a track code"))
}

#[wasm_bindgen]
pub struct Game {
    world: World,
    lap: Option<Lap>,
}

#[wasm_bindgen]
impl Game {
    /// `laps` 0 is a time trial. `rivals` is easy, medium, hard, adaptive.
    #[wasm_bindgen(constructor)]
    pub fn new(code: &str, car: u8, laps: u8, rivals: u8, seed: u32) -> Result<Game, JsError> {
        let track = track_from(code)?;
        let car = *CarKind::ALL.get(car as usize).ok_or_else(|| JsError::new("no such car"))?;
        let levels = [Rivals::Easy, Rivals::Medium, Rivals::Hard, Rivals::Adaptive];
        let rivals = *levels.get(rivals as usize).ok_or_else(|| JsError::new("no such level"))?;
        let mode = if laps == 0 { Mode::Trial } else { Mode::Race { laps, rivals } };
        let lap = (laps == 0).then(|| Lap {
            version: ENGINE_VERSION,
            code: track.code,
            car,
            inputs: vec![],
        });
        Ok(Game { world: World::new(track, car, mode, seed), lap })
    }

    /// One sixtieth of a second.
    pub fn step(&mut self, steer: i8, gas: u8, brake: u8, flags: u8) {
        let input = Input { steer, gas, brake, flags: flags & Input::FLAGS };
        if let Some(lap) = &mut self.lap {
            if self.world.phase() != Phase::Finished && lap.inputs.len() <= MAX_TICKS {
                lap.inputs.push(input);
            }
        }
        self.world.step(input);
    }

    /// Twelve numbers a car: x, height, z, heading, slope, bank, speed, slide,
    /// side, metres driven, nitro left, and 1 while it burns.
    pub fn view(&self) -> Vec<f32> {
        let points = &self.world.track().points;
        let numbers = |c: &Car| {
            let i = points.partition_point(|p| p.at <= c.at.rem_euclid(self.world.track().length));
            let p = &points[i.max(1) - 1];
            let [x, y, z] = c.pos;
            let burning = c.boosting as u8 as f64;
            let (slope, bank) = (p.slope, p.bank);
            [x, y, z, c.heading, slope, bank, c.speed, c.slide, c.side, c.at, c.nitro, burning]
        };
        self.world.cars().iter().flat_map(numbers).map(|v| v as f32).collect()
    }

    /// What happened in the last step: kind times 256, plus the car.
    pub fn events(&self) -> Vec<u32> {
        self.world.events().iter().map(|e| (e.kind as u32) << 8 | e.car as u32).collect()
    }

    /// 0 counting down, 1 racing, 2 finished.
    pub fn phase(&self) -> u8 {
        self.world.phase() as u8
    }

    pub fn clock(&self) -> u32 {
        self.world.clock()
    }

    /// Times at the end of each third of a lap.
    pub fn splits(&self, car: usize) -> Vec<u32> {
        self.world.cars()[car].splits.clone()
    }

    /// The recorded time trial, ready to send. Empty in a race.
    pub fn lap(&self) -> Vec<u8> {
        self.lap.as_ref().map(Lap::encode).unwrap_or_default()
    }

    /// The driving line, two numbers a track point: its distance from the
    /// middle of the road, and a speed that is safe there for this car.
    pub fn guide(&self) -> Vec<f32> {
        let track = self.world.track();
        let line = Line::new(track);
        let driver = Driver::new(track, self.world.cars()[0].kind, Skill::even(0.64), 0);
        let rows = line.side.iter().zip(driver.speeds());
        rows.flat_map(|(side, speed)| [*side as f32, *speed as f32]).collect()
    }

    /// How rivals changed, three numbers each: after which sector, what (0
    /// braking, 1 line, 2 defence), and 1 if they became harder.
    pub fn changes(&self) -> Vec<u8> {
        let row = |(sector, what, harder)| [sector, what as u8, harder as u8];
        self.world.changes().into_iter().flat_map(row).collect()
    }

    pub fn hash(&self) -> u64 {
        self.world.hash()
    }
}

/// Eight numbers a point: x, height, z, heading, slope, bank, width, curve.
#[wasm_bindgen(js_name = trackPoints)]
pub fn track_points(code: &str) -> Result<Vec<f32>, JsError> {
    let row =
        |p: &Point| [p.pos[0], p.pos[1], p.pos[2], p.heading, p.slope, p.bank, p.width, p.curve];
    Ok(track_from(code)?.points.iter().flat_map(row).map(|v| v as f32).collect())
}

/// What common words say about a track: seven numbers in the order of the
/// settings, how many of the words were understood, and the words left over.
#[wasm_bindgen(js_name = readDescription)]
pub fn read_words(text: &str) -> Vec<JsValue> {
    let read = read_description(text);
    let s = read.settings;
    let choices =
        [s.scenery as u8, s.weather as u8, s.time as u8, s.length, s.hills, s.corners, s.width];
    let mut out: Vec<JsValue> = choices.into_iter().map(JsValue::from).collect();
    out.push(JsValue::from(read.understood.len()));
    out.extend(read.left_over.iter().map(|w| JsValue::from_str(w)));
    out
}

/// The code of a track with these seven settings, in the same order.
#[wasm_bindgen(js_name = codeOf)]
pub fn code_of(settings: &[u8], seed: u32) -> Option<String> {
    let [scenery, weather, time, length, hills, corners, width] = *settings else { return None };
    if [length, hills, corners, width].iter().any(|v| *v > 4) {
        return None;
    }
    let settings = Settings {
        scenery: Scenery::named(settings::SCENERY_NAMES.get(scenery as usize)?)?,
        weather: Weather::named(settings::WEATHER_NAMES.get(weather as usize)?)?,
        time: Time::named(settings::TIME_NAMES.get(time as usize)?)?,
        length,
        hills,
        corners,
        width,
    };
    Some(TrackCode { seed, settings }.to_text())
}

#[wasm_bindgen(js_name = dailyCode)]
pub fn daily_code(year: u16, month: u8, day: u8) -> String {
    TrackCode::daily(year, month, day).to_text()
}

/// Name and code of each built-in track, one after the other.
#[wasm_bindgen(js_name = builtIn)]
pub fn built_in() -> Vec<String> {
    BUILT_IN.iter().flat_map(|(name, code)| [name.to_string(), code.to_text()]).collect()
}

/// The player name for three numbers, if they make one.
#[wasm_bindgen(js_name = playerName)]
pub fn player_name(a: u8, b: u8, n: u8) -> Option<String> {
    names::name([a, b, n])
}

/// What a sent lap is: its track code and car, then its time and three sectors
/// in milliseconds. Of a lap from another version only the code is given,
/// because it would come out differently now.
#[wasm_bindgen(js_name = lapAbout)]
pub fn lap_about(bytes: &[u8]) -> Result<Vec<JsValue>, JsError> {
    let refused = |e: Refused| JsError::new(&format!("{e:?}"));
    let lap = match Lap::decode(bytes) {
        Err(Refused::OldVersion) => {
            let code = std::str::from_utf8(&bytes[4..14]).ok().and_then(TrackCode::parse);
            return Ok(vec![code.ok_or_else(|| refused(Refused::Malformed))?.to_text().into()]);
        }
        lap => lap.map_err(refused)?,
    };
    let t = replay(&lap).map_err(refused)?;
    let mut out = vec![lap.code.to_text().into(), JsValue::from(lap.car as u8)];
    out.extend([t.ms, t.sectors[0], t.sectors[1], t.sectors[2]].map(JsValue::from));
    Ok(out)
}

/// Drives a sent lap again: its inputs as steer, gas, brake, flags.
#[wasm_bindgen(js_name = lapInputs)]
pub fn lap_inputs(bytes: &[u8]) -> Result<Vec<i32>, JsError> {
    let lap = Lap::decode(bytes).map_err(|e| JsError::new(&format!("{e:?}")))?;
    let row = |i: &Input| [i.steer as i32, i.gas as i32, i.brake as i32, i.flags as i32];
    Ok(lap.inputs.iter().flat_map(row).collect())
}
