//! Measurements that are published or compared.
//!
//!   bench speed     how long an engine step and a replay take
//!   bench hashes    laps and fingerprints for tests/parity/compare.mjs
//!   bench laps DIR  laps for the server's load test, up to about 95 s long
//!   bench balance   average best laps of the three cars
//!   bench rivals --set tuning|final
//!                   races of three simulated people against adaptive and medium
//!                   rivals; final also writes results/rivals.json

use bench::players::{balance, race, spread, tracks, Outcome, Set, PEOPLE};
use race::rival::{Driver, Skill};
use race::*;
use std::time::Instant;

fn code(i: u32) -> TrackCode {
    let level = |k: u32| (i / 5u32.pow(k) % 5) as u8;
    let mut code = BUILT_IN[i as usize % 3].1;
    code.seed = i * 101;
    code.settings.weather =
        [Weather::Clear, Weather::Rain, Weather::Fog, Weather::Snow][(i % 4) as usize];
    code.settings.length = level(0);
    code.settings.corners = level(1);
    code
}

fn drive(code: TrackCode, car: CarKind, seed: u32) -> Lap {
    let track = build(&code);
    let mut driver = Driver::new(&track, car, Skill::even(0.8), seed);
    let mut world = World::new(track, car, Mode::Trial, 0);
    let mut inputs = vec![];
    while world.phase() != Phase::Finished {
        let input = driver.input(world.cars(), 0);
        inputs.push(input);
        world.step(input);
    }
    Lap { version: ENGINE_VERSION, code, car, inputs }
}

fn at(sorted: &[f64], part: f64) -> f64 {
    sorted[((sorted.len() as f64 * part) as usize).min(sorted.len() - 1)]
}

fn report(name: &str, mut times: Vec<f64>) {
    times.sort_by(f64::total_cmp);
    let [p50, p95, p99] = [0.5, 0.95, 0.99].map(|p| at(&times, p));
    println!("{name}: p50 {p50:.4} ms, p95 {p95:.4} ms, p99 {p99:.4} ms");
}

fn speed() {
    let mode = Mode::Race { laps: 9, rivals: Rivals::Hard };
    let mut world = World::new(build(&code(4)), CarKind::Swift, mode, 1);
    let mut steps = vec![];
    for i in 0..20_000 {
        let start = Instant::now();
        world.step(Input { steer: (i / 40 % 60) as i8 - 30, gas: 255, brake: 0, flags: 0 });
        steps.push(start.elapsed().as_secs_f64() * 1000.0);
    }
    report("step with six cars (1/60 s)", steps);

    let lap = drive(code(24), CarKind::Swift, 1);
    let seconds = lap.inputs.len() as f64 / 60.0;
    let replays = (0..200).map(|_| {
        let start = Instant::now();
        replay(&lap).unwrap();
        start.elapsed().as_secs_f64() * 1000.0
    });
    report(&format!("replay of a {seconds:.0} s lap, with the track"), replays.collect());
}

/// One line a run: code, car, laps, seed, the lap in hex, then a fingerprint
/// for every second.
fn hashes() {
    for i in 0..100 {
        let car = CarKind::ALL[i as usize % 3];
        let lap = drive(code(i), car, i);
        for (laps, mode) in
            [(0, Mode::Trial), (1, Mode::Race { laps: 1, rivals: Rivals::Adaptive })]
        {
            let mut world = World::new(build(&lap.code), car, mode, i);
            let mut out = format!("{} {} {laps} {i} ", lap.code.to_text(), car as u8);
            out.extend(lap.encode().iter().map(|b| format!("{b:02x}")));
            for (k, input) in lap.inputs.iter().enumerate() {
                world.step(*input);
                if k % 60 == 59 {
                    out += &format!(" {:016x}", world.hash());
                }
            }
            println!("{out}");
        }
    }
}

fn laps(dir: &str) {
    std::fs::create_dir_all(dir).unwrap();
    for i in 0..8u32 {
        let mut code = BUILT_IN[i as usize % 3].1;
        if i >= 3 {
            code.seed = i;
            code.settings.length = 4;
            code.settings.weather = Weather::Snow;
        }
        let lap = drive(code, CarKind::ALL[i as usize % 3], i);
        println!("{i}.lap: {} s", lap.inputs.len() / 60);
        std::fs::write(format!("{dir}/{i}.lap"), lap.encode()).unwrap();
    }
}

/// Publishes the final tracks once. Numbers are chosen on the tuning tracks.
fn rivals(set: Set) {
    let codes = tracks(set);
    let mut rows = vec![];
    for who in PEOPLE {
        for (level, rivals) in [("adaptive", Rivals::Adaptive), ("medium", Rivals::Medium)] {
            let out = spread(&codes, |i, code| race(*code, who, rivals, i as u32));
            let sorted = |f: fn(&Outcome) -> f64| {
                let mut v: Vec<f64> = out.iter().map(f).collect();
                v.sort_by(f64::total_cmp);
                v
            };
            let gaps = sorted(|o| o.gap);
            let places = sorted(|o| o.place as f64);
            let leads = out.iter().map(|o| o.lead_changes as f64).sum::<f64>() / out.len() as f64;
            let near = out.iter().filter(|o| o.gap < 3.0).count();
            rows.push(format!(
                "    {{ \"player\": \"{}\", \"rivals\": \"{level}\", \"races\": {}, \
                 \"medianGapSeconds\": {:.2}, \"p90GapSeconds\": {:.2}, \"underThreeSeconds\": {near}, \
                 \"medianPlace\": {}, \"averageLeadChanges\": {leads:.2} }}",
                who.name,
                out.len(),
                at(&gaps, 0.5),
                at(&gaps, 0.9),
                at(&places, 0.5),
            ));
        }
    }
    let name = if set == Set::Final { "final" } else { "tuning" };
    let json = format!(
        "{{\n  \"tracks\": \"{name}\",\n  \"engine\": {ENGINE_VERSION},\n  \"laps\": 3,\n  \"rows\": [\n{}\n  ]\n}}\n",
        rows.join(",\n")
    );
    print!("{json}");
    if set == Set::Final {
        std::fs::create_dir_all("results").unwrap();
        std::fs::write("results/rivals.json", json).unwrap();
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    match args[..] {
        ["speed"] => speed(),
        ["hashes"] => hashes(),
        ["laps", dir] => laps(dir),
        ["balance"] => {
            println!("average best laps, seconds: {:.3?}", balance(&tracks(Set::Tuning)[..60]))
        }
        ["rivals", "--set", "tuning"] => rivals(Set::Tuning),
        ["rivals", "--set", "final"] => rivals(Set::Final),
        _ => {
            eprintln!(
                "usage: bench speed | hashes | laps DIR | balance | rivals --set tuning|final"
            );
            std::process::exit(2);
        }
    }
}
