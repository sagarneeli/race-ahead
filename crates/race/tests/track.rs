use race::*;
use std::collections::HashSet;

fn all_settings(i: u32) -> Settings {
    let level = |k: u32| (i / 5u32.pow(k) % 5) as u8;
    Settings {
        scenery: [Scenery::Coast, Scenery::Forest, Scenery::Mountain][(i % 3) as usize],
        weather: [Weather::Clear, Weather::Rain, Weather::Fog, Weather::Snow][(i % 4) as usize],
        time: [Time::Day, Time::Dusk, Time::Night][(i / 3 % 3) as usize],
        length: level(0),
        hills: level(1),
        corners: level(2),
        width: level(3),
    }
}

fn gap(a: &Point, b: &Point) -> f64 {
    ((a.pos[0] - b.pos[0]).powi(2) + (a.pos[2] - b.pos[2]).powi(2)).sqrt()
}

/// Radius of the circle through three points about 6 m apart, measured from
/// positions rather than from the track's own curve values.
fn radius(t: &Track, i: usize) -> f64 {
    let n = t.points.len();
    let (a, b, c) = (&t.points[i], &t.points[(i + 3) % n], &t.points[(i + 6) % n]);
    let area = ((b.pos[0] - a.pos[0]) * (c.pos[2] - a.pos[2])
        - (b.pos[2] - a.pos[2]) * (c.pos[0] - a.pos[0]))
        .abs()
        / 2.0;
    gap(a, b) * gap(b, c) * gap(a, c) / (4.0 * area).max(1e-9)
}

fn tightest(t: &Track) -> f64 {
    (0..t.points.len()).map(|i| radius(t, i)).fold(f64::MAX, f64::min)
}

fn climb(t: &Track) -> f64 {
    t.points.windows(2).map(|w| (w[1].pos[1] - w[0].pos[1]).max(0.0)).sum()
}

fn fingerprint(t: &Track) -> u64 {
    math::hash(t.points.iter().flat_map(|p| p.pos.map(f64::to_bits)))
}

#[test]
fn every_track_can_be_driven() {
    for i in 0..2000 {
        let code = TrackCode { seed: i * 7919, settings: all_settings(i) };
        let t = build(&code);
        let n = t.points.len();
        assert!(n > 300, "{i}: only {n} points");
        for k in 0..n {
            let (a, b) = (&t.points[k], &t.points[(k + 1) % n]);
            let step = gap(a, b);
            assert!((1.8..2.2).contains(&step), "{i}: a step of {step} at {k} of {n}");
            let slope = (b.pos[1] - a.pos[1]).abs() / step;
            assert!(slope <= 0.12, "{i}: slope {slope}");
            assert!((b.at - a.at - 2.0).abs() < 0.2 || k == n - 1, "{i}: distances");
        }
        assert!(tightest(&t) >= 12.0, "{i}: corner radius {}", tightest(&t));
        for a in (0..n).step_by(2) {
            for b in (a + 21..n).step_by(2) {
                if n - (b - a) > 20 {
                    let apart = gap(&t.points[a], &t.points[b]);
                    let road = (t.points[a].width + t.points[b].width) / 2.0;
                    assert!(apart > road + 2.0, "{i}: road {apart} m from itself at {a} and {b}");
                }
            }
        }
    }
}

#[test]
fn the_start_is_nearly_straight() {
    for i in 0..300 {
        let t = build(&TrackCode { seed: i, settings: all_settings(i * 13) });
        let n = t.points.len();
        let turn: f64 = (0..45).map(|k| t.points[(n - 15 + k) % n].curve * 2.0).sum();
        assert!(turn.abs() < 0.9, "{i}: turns {turn} around the start");
    }
}

#[test]
fn settings_matter() {
    let average = |set: &dyn Fn(&mut Settings, u8), of: &dyn Fn(&Track) -> f64| -> Vec<f64> {
        (0..5)
            .map(|level| {
                (0..40)
                    .map(|seed| {
                        let mut settings = all_settings(0);
                        (settings.length, settings.hills, settings.corners) = (2, 2, 2);
                        set(&mut settings, level);
                        of(&build(&TrackCode { seed, settings }))
                    })
                    .sum::<f64>()
                    / 40.0
            })
            .collect()
    };
    let rises = |v: &[f64]| v.windows(2).all(|w| w[1] > w[0] * 1.05);
    let length = average(&|s, l| s.length = l, &|t| t.length);
    let hills = average(&|s, l| s.hills = l, &climb);
    let corners = average(&|s, l| s.corners = 4 - l, &tightest);
    let width = average(&|s, l| s.width = l, &|t| t.points[0].width);
    for v in [&length, &hills, &corners, &width] {
        assert!(rises(v), "{v:?}");
    }
}

#[test]
fn same_code_same_track() {
    let code = TrackCode { seed: 42, settings: all_settings(311) };
    assert_eq!(fingerprint(&build(&code)), fingerprint(&build(&code)));
}

#[test]
fn codes_survive_a_round_trip() {
    for i in 0..5000u32 {
        let code = TrackCode { seed: i.wrapping_mul(859_433), settings: all_settings(i) };
        let text = code.to_text();
        assert_eq!(TrackCode::parse(&text), Some(code), "{text}");
        assert_eq!(TrackCode::parse(&text.to_uppercase()), Some(code), "{text}");
    }
}

#[test]
fn bad_codes_are_refused() {
    let good = TrackCode { seed: 1, settings: all_settings(1) }.to_text();
    let long = format!("{good}0");
    for bad in ["", "abc", &long, "!!!!!!!!!!", "zzzzzzzzzz", "ééééé", &good[1..]] {
        assert_eq!(TrackCode::parse(bad), None, "{bad}");
    }
    // One code has one spelling, so boards cannot be split.
    let mut spellings = HashSet::new();
    for i in 0..5000 {
        spellings.insert(TrackCode { seed: i, settings: all_settings(i) }.to_text());
    }
    assert_eq!(spellings.len(), 5000);
}

#[test]
fn daily_tracks_differ() {
    let days = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    let mut seen = HashSet::new();
    for (m, n) in days.iter().enumerate() {
        for d in 1..=*n {
            seen.insert(fingerprint(&build(&TrackCode::daily(2028, m as u8 + 1, d))));
        }
    }
    assert_eq!(seen.len(), 366);
    assert_eq!(TrackCode::daily(2027, 1, 1), TrackCode::daily(2027, 1, 1));
}

#[test]
fn built_in_tracks_never_change() {
    let got: Vec<String> =
        BUILT_IN.iter().map(|(n, c)| format!("{n} {:016x}", fingerprint(&build(c)))).collect();
    // If this fails on purpose, raise ENGINE_VERSION.
    assert_eq!(
        got,
        [
            "Harbor Loop 546ce96e98ba12a7",
            "Pine Switchbacks 02b87d711d5766c2",
            "Summit Pass 6e551bbdaad41a2f"
        ]
    );
}
