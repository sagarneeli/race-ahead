use race::rival::{Driver, Skill};
use race::*;

/// A lap driven by the computer, with a little noise so inputs vary.
fn drive(i: u32) -> (Lap, u32) {
    let mut code = BUILT_IN[i as usize % 3].1;
    code.seed = i;
    code.settings.length = (i % 3) as u8;
    code.settings.weather = [Weather::Clear, Weather::Rain, Weather::Snow][(i / 3 % 3) as usize];
    let car = [CarKind::Swift, CarKind::Heavy, CarKind::Loose][(i / 2 % 3) as usize];
    let track = build(&code);
    let mut d = Driver::new(&track, car, Skill::even(0.7), i);
    let mut r = math::Rng::new(i as u64, 77);
    let mut w = World::new(track, car, Mode::Trial, 0);
    let mut inputs = vec![];
    while w.phase() != Phase::Finished {
        let mut input = d.input(w.cars(), 0);
        input.steer = input.steer.saturating_add(r.below(7) as i8 - 3);
        inputs.push(input);
        w.step(input);
    }
    let lap = Lap { version: ENGINE_VERSION, code, car, inputs };
    (lap, w.cars()[0].finished.unwrap())
}

#[test]
fn replay_gives_the_same_time() {
    for i in 0..200 {
        let (lap, ms) = drive(i);
        let bytes = lap.encode();
        assert!(bytes.len() < 64 * 1024);
        let got = replay(&Lap::decode(&bytes).unwrap()).unwrap();
        assert_eq!(got.ms, ms);
        assert_eq!(got.sectors.iter().sum::<u32>(), ms);
        assert!(got.sectors.iter().all(|s| *s > 1000), "{:?}", got.sectors);
    }
}

#[test]
fn the_longest_wildest_lap_fits() {
    let (mut lap, _) = drive(1);
    lap.inputs = (0..MAX_TICKS)
        .map(|i| Input { steer: (i % 251) as i8, gas: (i % 249) as u8, brake: 0, flags: 0 })
        .collect();
    assert!(lap.encode().len() <= MAX_BYTES);
    assert_eq!(Lap::decode(&lap.encode()).unwrap(), lap);
}

#[test]
fn changed_laps_do_not_pass() {
    let (lap, ms) = drive(5);
    let changed = |f: &dyn Fn(&mut Lap)| {
        let mut l = lap.clone();
        f(&mut l);
        Lap::decode(&l.encode()).and_then(|l| replay(&l)).map(|t| t.ms)
    };
    assert_eq!(changed(&|_| ()), Ok(ms));
    assert_eq!(changed(&|l| l.inputs.truncate(200)), Err(Refused::NotFinished));
    assert_eq!(changed(&|l| l.inputs.clear()), Err(Refused::NotFinished));
    assert_eq!(changed(&|l| l.inputs.push(Input::default())), Err(Refused::Malformed));
    assert_eq!(changed(&|l| l.version += 1), Err(Refused::OldVersion));
    assert_eq!(changed(&|l| l.inputs[3].flags = 9), Err(Refused::Malformed));
    let too_many = |l: &mut Lap| l.inputs = vec![Input::default(); MAX_TICKS + 1];
    assert_eq!(changed(&too_many), Err(Refused::TooLong));

    let good = lap.encode();
    assert_eq!(Lap::decode(&good[..good.len() - 1]).err(), Some(Refused::Malformed));
    assert_eq!(Lap::decode(&vec![0; MAX_BYTES + 1]).err(), Some(Refused::TooLong));
    assert_eq!(Lap::decode(&[]).err(), Some(Refused::Malformed));
}

#[test]
fn random_bytes_never_panic() {
    let (lap, _) = drive(2);
    let good = lap.encode();
    let mut r = math::Rng::new(3, 3);
    for i in 0..10_000 {
        let bytes: Vec<u8> = if i % 2 == 0 {
            (0..r.below(200)).map(|_| r.bits() as u8).collect()
        } else {
            let mut b = good.clone();
            for _ in 0..1 + r.below(4) {
                let at = r.below(b.len() as u32) as usize;
                b[at] = r.bits() as u8;
            }
            b
        };
        if let Ok(lap) = Lap::decode(&bytes) {
            // Replaying builds a track, so only some are taken that far.
            if i % 20 == 1 {
                let _ = replay(&lap);
            }
        }
    }
}

/// Everyone starts at the same place and speed, so a longer run at the line
/// must cost at least the time that it takes.
#[test]
fn backing_up_first_never_helps() {
    for (_, code) in BUILT_IN {
        for car in CarKind::ALL {
            let lap = |back: usize| {
                let track = build(&code);
                let mut d = Driver::new(&track, car, Skill::even(0.9), 1);
                let mut w = World::new(track, car, Mode::Trial, 0);
                let mut ticks = 0;
                while w.phase() != Phase::Finished {
                    let input = if ticks < back {
                        Input { brake: 255, ..Input::default() }
                    } else {
                        let nitro = if ticks < back + 300 { Input::NITRO } else { 0 };
                        let input = d.input(w.cars(), 0);
                        Input { flags: input.flags | nitro, ..input }
                    };
                    w.step(input);
                    ticks += 1;
                }
                w.cars()[0].finished.unwrap()
            };
            let straight = lap(0);
            for back in [120, 240, 360, 600] {
                assert!(lap(back) > straight, "{code:?} {car:?}: {back} ticks back");
            }
        }
    }
}
