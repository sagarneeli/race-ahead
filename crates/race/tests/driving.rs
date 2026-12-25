use race::rival::{Driver, Skill};
use race::*;

fn code(i: u32) -> TrackCode {
    let level = |k: u32| (i / 5u32.pow(k) % 5) as u8;
    let weather = [Weather::Clear, Weather::Rain, Weather::Fog, Weather::Snow][(i % 4) as usize];
    let settings = Settings {
        weather,
        length: level(0).min(2),
        hills: level(1),
        corners: level(2),
        width: level(3),
        ..BUILT_IN[0].1.settings
    };
    TrackCode { seed: i * 31, settings }
}

fn random_input(r: &mut math::Rng) -> Input {
    Input {
        steer: r.bits() as i8,
        gas: r.bits() as u8,
        brake: if r.below(4) == 0 { r.bits() as u8 } else { 0 },
        flags: (r.below(6) == 0) as u8,
    }
}

const CARS: [CarKind; 3] = [CarKind::Swift, CarKind::Heavy, CarKind::Loose];
const GAS: Input = Input { steer: 0, gas: 255, brake: 0, flags: 0 };

#[test]
fn cars_respect_their_limits() {
    for i in 0..60 {
        let kind = CARS[i as usize % 3];
        let mut w = World::new(build(&code(i)), kind, Mode::Trial, i);
        let mut r = math::Rng::new(i as u64, 9);
        let mut held = GAS;
        let mut before = w.cars()[0].velocity;
        for t in 0..3600 {
            if t % 20 == 0 {
                held = random_input(&mut r);
            }
            w.step(held);
            let v = w.cars()[0].velocity;
            assert!(w.cars()[0].speed <= kind.figures().top_speed + 1e-9);
            let change = ((v[0] - before[0]).powi(2) + (v[1] - before[1]).powi(2)).sqrt() * 60.0;
            let edge = w.track().points[0].width / 2.0 + 3.2;
            let hit = w.cars()[0].side.abs() > edge - 2.5; // rubbing the barrier
                                                           // Tires, plus gravity on slopes and banks, plus drag at top speed.
            let most = kind.figures().grip + 9.81 * 0.24 + kind.figures().push;
            assert!(hit || change <= most, "{i}: {change} m/s2 at step {t}, limit {most}");
            before = v;
        }
    }
}

#[test]
fn weather_changes_grip_as_promised() {
    let g = |w| CarKind::Swift.grip(w, true);
    assert_eq!(g(Weather::Fog), g(Weather::Clear));
    assert!(g(Weather::Rain) < g(Weather::Clear) && g(Weather::Snow) < g(Weather::Rain));
    assert!(CarKind::Swift.grip(Weather::Clear, false) < g(Weather::Rain));
}

#[test]
fn the_car_stays_on_the_ground() {
    for i in 0..200 {
        let track = build(&code(i));
        let mut w = World::new(track.clone(), CarKind::Loose, Mode::Trial, i);
        let mut r = math::Rng::new(i as u64, 4);
        for t in 0..1200 {
            let input = if t % 3 == 0 { random_input(&mut r) } else { GAS };
            w.step(input);
            let car = &w.cars()[0];
            let near =
                |p: &&Point| (p.pos[0] - car.pos[0]).powi(2) + (p.pos[2] - car.pos[2]).powi(2);
            let p = track.points.iter().min_by(|a, b| near(a).total_cmp(&near(b))).unwrap();
            let side = car.side.abs();
            assert!(side <= p.width / 2.0 + 3.0 + 0.3, "{i}: {side} m from the middle");
            let most = side * 0.125 + 0.13 * 1.5 + 0.1;
            let off = (car.pos[1] - p.pos[1]).abs();
            assert!(off <= most, "{i}: {off} m off the ground, {side} from the middle");
        }
    }
}

#[test]
fn no_part_of_a_car_goes_through_the_rail() {
    // The rail stands 3.2 m from the road. A car is 3.9 m by 2.1 m.
    let mut rubbed = 0;
    for i in 0..60 {
        let track = build(&code(i));
        let mut w = World::new(track.clone(), CARS[i as usize % 3], Mode::Trial, i);
        let mut r = math::Rng::new(i as u64, 12);
        let mut held = GAS;
        for t in 0..1800 {
            if t % 30 == 0 {
                held = random_input(&mut r);
            }
            w.step(held);
            let car = &w.cars()[0];
            let near =
                |p: &&Point| (p.pos[0] - car.pos[0]).powi(2) + (p.pos[2] - car.pos[2]).powi(2);
            let p = track.points.iter().min_by(|a, b| near(a).total_cmp(&near(b))).unwrap();
            let off = car.heading - p.heading;
            let reach = car.side.abs() + 1.95 * off.sin().abs() + 1.05 * off.cos().abs();
            let rail = p.width / 2.0 + 3.2;
            assert!(reach <= rail + 0.1, "{i}: {} m through the rail at {t}", reach - rail);
            rubbed += (reach > rail - 0.05) as u32;
        }
    }
    assert!(rubbed > 100, "the cars hardly met a rail: {rubbed}");
}

const NITRO: Input = Input { steer: 0, gas: 255, brake: 0, flags: Input::NITRO };

fn alone(speed: f64) -> World {
    let mut w = World::new(build(&BUILT_IN[0].1), CarKind::Swift, Mode::Trial, 0);
    w.put(0, 0.0, 0.0, speed);
    w
}

#[test]
fn nitro_pushes_hard_then_runs_out() {
    let (mut with, mut without) = (alone(30.0), alone(30.0));
    for _ in 0..60 {
        with.step(NITRO);
        without.step(GAS);
    }
    let gain = with.cars()[0].speed - without.cars()[0].speed;
    assert!(gain > 5.0, "one second of nitro gives {gain} m/s");
    let top = CarKind::Swift.figures().top_speed;
    let (mut fastest, mut burning) = (0.0f64, 60);
    while with.cars()[0].boosting {
        with.step(NITRO);
        fastest = fastest.max(with.cars()[0].speed);
        burning += 1;
        assert!(burning < 200, "half a tank lasts {burning} ticks");
    }
    assert!(burning > 75, "half a tank lasts only {burning} ticks");
    assert!(fastest <= top * 1.15 + 1e-9);
    // An empty tank gives nothing until it has filled a little.
    with.step(NITRO);
    assert!(!with.cars()[0].boosting);
}

#[test]
fn nitro_comes_back_and_drifting_earns_it_faster() {
    let earned = |input: Input| {
        let mut w = alone(30.0);
        while w.cars()[0].nitro > 0.05 && w.cars()[0].at < 400.0 {
            w.step(NITRO);
        }
        w.put(0, 0.0, 0.0, 30.0);
        let before = w.cars()[0].nitro;
        for _ in 0..60 {
            w.step(input);
        }
        w.cars()[0].nitro - before
    };
    let (rest, drift) = (earned(GAS), earned(Input { steer: 100, flags: Input::DRIFT, ..GAS }));
    assert!(rest > 0.02 && drift > rest * 2.0, "driving {rest}, drifting {drift}");
}

#[test]
fn the_brake_stops_nitro() {
    let mut w = alone(40.0);
    w.step(NITRO);
    assert!(w.cars()[0].boosting);
    w.step(Input { brake: 255, ..NITRO });
    assert!(!w.cars()[0].boosting);
}

#[test]
fn rivals_use_nitro() {
    let mode = Mode::Race { laps: 1, rivals: Rivals::Hard };
    let mut w = World::new(build(&BUILT_IN[0].1), CarKind::Swift, mode, 1);
    let mut used = [false; 6];
    for _ in 0..60 * 40 {
        w.step(Input::default());
        w.cars().iter().zip(&mut used).for_each(|(c, u)| *u |= c.boosting);
    }
    assert_eq!(used, [false, true, true, true, true, true]);
}

#[test]
fn contacts_separate_cars() {
    let mode = Mode::Race { laps: 1, rivals: Rivals::Medium };
    let mut w = World::new(build(&code(3)), CarKind::Swift, mode, 1);
    for car in 0..6 {
        w.put(car, 200.0, 0.0, 0.0);
    }
    for _ in 0..60 {
        w.step(Input::default()); // still counting down, so nobody drives
    }
    for a in 0..6 {
        assert!(w.cars()[a].speed < 0.5, "car {a} was thrown at {}", w.cars()[a].speed);
        for b in 0..a {
            let (p, q) = (w.cars()[a].pos, w.cars()[b].pos);
            let apart = ((p[0] - q[0]).powi(2) + (p[2] - q[2]).powi(2)).sqrt();
            assert!(apart > 2.0, "cars {a} and {b} are {apart} m apart");
        }
    }
}

#[test]
fn cars_touch_where_their_bodies_are() {
    let mode = Mode::Race { laps: 1, rivals: Rivals::Medium };
    let apart = |ahead: f64, beside: f64| {
        let mut w = World::new(build(&code(3)), CarKind::Swift, mode, 1);
        w.put(0, 200.0, -beside / 2.0, 0.0);
        w.put(1, 200.0 + ahead, beside / 2.0, 0.0);
        for _ in 0..60 {
            w.step(Input::default());
        }
        let (p, q) = (w.cars()[0].pos, w.cars()[1].pos);
        ((p[0] - q[0]).powi(2) + (p[2] - q[2]).powi(2)).sqrt()
    };
    let gap = apart(3.0, 0.0);
    assert!(gap > 4.0, "one car sits inside the back of another, {gap} m apart");
    assert!((apart(0.0, 2.2) - 2.2).abs() < 0.1, "cars side by side have room");
}

#[test]
fn a_bump_never_adds_energy() {
    let mode = Mode::Race { laps: 1, rivals: Rivals::Medium };
    let mut w = World::new(build(&code(3)), CarKind::Swift, mode, 1);
    w.put(0, 100.0, 0.0, 40.0);
    w.put(1, 101.0, 0.5, 5.0);
    let energy = |w: &World| w.cars()[..2].iter().map(|c| c.speed * c.speed).sum::<f64>();
    let before = energy(&w);
    w.step(Input::default());
    assert!(energy(&w) < before, "{} from {before}", energy(&w));
}

#[test]
fn shortcuts_do_not_count() {
    for i in 0..60 {
        let track = build(&code(i));
        for steer in [-127, -40, 40, 127] {
            let mut w = World::new(track.clone(), CarKind::Swift, Mode::Trial, 0);
            let (mut travelled, mut last) = (0.0f64, w.cars()[0].pos);
            for _ in 0..3600 {
                w.step(Input { steer, ..GAS });
                let p = w.cars()[0].pos;
                travelled += ((p[0] - last[0]).powi(2) + (p[2] - last[2]).powi(2)).sqrt();
                last = p;
                if w.phase() == Phase::Finished {
                    assert!(travelled > track.length * 0.8, "{i}: a lap in {travelled} m");
                    break;
                }
            }
        }
    }
}

#[test]
fn driving_back_over_the_line_is_not_a_lap() {
    let track = build(&code(7));
    let mut w = World::new(track, CarKind::Swift, Mode::Trial, 0);
    w.put(0, 5.0, 0.0, 0.0);
    for _ in 0..600 {
        w.step(Input { brake: 255, ..Input::default() }); // reverses
    }
    for _ in 0..600 {
        w.step(GAS);
    }
    assert_eq!((w.phase(), w.cars()[0].lap), (Phase::Racing, 0));
}

#[test]
fn reset_always_helps() {
    for i in 0..1000 {
        let mut w = World::new(build(&code(i % 100)), CARS[i as usize % 3], Mode::Trial, i);
        let mut r = math::Rng::new(i as u64, 5);
        for _ in 0..r.below(900) {
            w.step(random_input(&mut r));
        }
        if w.phase() == Phase::Finished {
            continue;
        }
        let before = w.cars()[0].at;
        w.step(Input { flags: 2, ..Input::default() });
        let car = &w.cars()[0];
        assert!(car.on_road && car.speed == 0.0, "{i}");
        assert!(car.at <= before + 1e-9, "{i}: moved ahead from {before} to {}", car.at);
        let from = car.at;
        for _ in 0..115 {
            w.step(GAS);
        }
        assert_eq!(w.cars()[0].at, from, "{i}: held for two seconds");
        for _ in 0..60 {
            w.step(GAS);
        }
        assert!(w.cars()[0].at > from + 1.0, "{i}: faces forward and drives on");
    }
}

#[test]
fn rivals_finish() {
    for i in 0..300 {
        let track = build(&code(i));
        let kind = CARS[i as usize % 3];
        let level = [Rivals::Easy, Rivals::Medium, Rivals::Hard][(i / 7 % 3) as usize];
        let mut me = Driver::new(&track, kind, Skill::even(0.5), i);
        let mut w = World::new(track, kind, Mode::Race { laps: 1, rivals: level }, i);
        let mut ticks = 0;
        while w.cars().iter().any(|c| c.finished.is_none()) {
            let input = me.input(w.cars(), 0);
            w.step(input);
            ticks += 1;
            assert!(
                ticks < 60 * 200,
                "{i}: {:?}",
                w.cars().iter().map(|c| c.at).collect::<Vec<_>>()
            );
        }
    }
}

#[test]
fn harder_rivals_are_faster() {
    let mut total = [0u64; 3];
    for i in 0..20 {
        for (k, skill) in [0.2, 0.5, 0.9].into_iter().enumerate() {
            let track = build(&code(i));
            let mut d = Driver::new(&track, CarKind::Swift, Skill::even(skill), i);
            let mut w = World::new(track, CarKind::Swift, Mode::Trial, i);
            while w.phase() != Phase::Finished {
                let input = d.input(w.cars(), 0);
                w.step(input);
            }
            total[k] += w.cars()[0].finished.unwrap() as u64;
        }
    }
    assert!(total[0] > total[1] * 103 / 100 && total[1] > total[2] * 103 / 100, "{total:?}");
}
