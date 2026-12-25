//! How rivals follow the player's pace. Only how well they drive changes. Their
//! cars stay the same.

use crate::rival::Skill;

/// The most a value may move after one sector.
const MOST: f64 = 0.1;

/// What about a rival's driving changed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Change {
    Braking,
    Line,
    Defence,
}

/// The skill for the next sector. `gap_seconds` is how far the rival is ahead of
/// where it should be, next to the player. `sector` counts from 0 at the start.
pub fn adapt(current: Skill, gap_seconds: f64, sector: u8) -> Skill {
    // The first sector is mostly the start and the crowd, so it says less.
    let trust = if sector == 0 { 0.5 } else { 1.0 };
    let step = |rate: f64| (-gap_seconds * rate * trust).clamp(-MOST, MOST);
    let moved = |value: f64, rate: f64| (value + step(rate)).clamp(0.0, 1.0);
    Skill {
        braking: moved(current.braking, 0.05),
        line: moved(current.line, 0.05),
        defence: moved(current.defence, 0.03),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::*;

    fn values(s: Skill) -> [f64; 3] {
        [s.braking, s.line, s.defence]
    }

    #[test]
    fn adapts_gently() {
        for level in [0.0, 0.03, 0.5, 0.98, 1.0] {
            for sector in 0..12 {
                for gap in [-900.0, -3.0, -0.2, 0.0, 0.2, 3.0, 900.0] {
                    let was = Skill::even(level);
                    let now = adapt(was, gap, sector);
                    for (a, b) in values(was).into_iter().zip(values(now)) {
                        assert!((a - b).abs() <= 0.1 + 1e-12 && (0.0..=1.0).contains(&b));
                    }
                }
            }
        }
    }

    #[test]
    fn eases_off_and_pushes() {
        let was = Skill::even(0.5);
        let (behind, ahead) = (adapt(was, 4.0, 2), adapt(was, -4.0, 2));
        assert!(behind.braking < 0.5 && behind.line < 0.5 && behind.defence < 0.5);
        assert!(ahead.braking > 0.5 && ahead.line > 0.5 && ahead.defence > 0.5);
        assert_eq!(adapt(was, 0.0, 2), was);
    }

    /// A whole race with a player of this skill.
    fn race(rivals: Rivals, level: f64) -> World {
        let track = build(&BUILT_IN[0].1);
        let mut player = rival::Driver::new(&track, CarKind::Swift, Skill::even(level), 3);
        let mut w = World::new(track, CarKind::Swift, Mode::Race { laps: 3, rivals }, 4);
        while w.phase() != Phase::Finished {
            let input = player.input(w.cars(), 0);
            w.step(input);
        }
        w
    }

    #[test]
    fn a_race_adapts_both_ways() {
        let easier = race(Rivals::Adaptive, 0.0).changes();
        let harder = race(Rivals::Adaptive, 1.0).changes();
        assert!(easier.iter().any(|c| c.1 == Change::Braking && !c.2), "{easier:?}");
        assert!(harder.iter().any(|c| c.1 == Change::Braking && c.2), "{harder:?}");
        // The last sector ends the race, so nothing changes after it.
        assert!(easier.iter().chain(&harder).all(|c| (1..9).contains(&c.0)));
        assert!(race(Rivals::Medium, 0.0).changes().is_empty());
    }

    #[test]
    fn adapting_never_changes_the_car() {
        let bytes = |k: CarKind| {
            let f = k.figures();
            [f.top_speed, f.push, f.brake, f.grip].map(f64::to_bits)
        };
        let (adaptive, fixed) = (race(Rivals::Adaptive, 1.0), race(Rivals::Medium, 1.0));
        assert!(!adaptive.changes().is_empty());
        for (a, b) in adaptive.cars().iter().zip(fixed.cars()) {
            assert_eq!(a.kind, b.kind);
            assert_eq!(bytes(a.kind), bytes(b.kind));
        }
        for rival in &adaptive.cars()[1..] {
            let same = World::new(build(&BUILT_IN[0].1), rival.kind, Mode::Trial, 0);
            assert_eq!(bytes(rival.kind), bytes(same.cars()[0].kind));
            let grip = |c: &Car| c.kind.grip(Weather::Rain, true).to_bits();
            assert_eq!(grip(rival), grip(&same.cars()[0]));
        }
    }
}
