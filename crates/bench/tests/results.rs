use bench::players::*;
use std::collections::HashSet;

#[test]
fn tuning_and_final_tracks_do_not_overlap() {
    let [a, b] = [Set::Tuning, Set::Final]
        .map(|s| tracks(s).iter().map(|c| c.to_text()).collect::<HashSet<String>>());
    assert_eq!((a.len(), b.len()), (100, 100));
    assert!(a.is_disjoint(&b));
}

#[test]
fn cars_are_balanced() {
    let laps = balance(&tracks(Set::Tuning)[..60]);
    let (low, high) = laps.iter().fold((f64::MAX, 0.0f64), |(l, h), t| (l.min(*t), h.max(*t)));
    assert!(high / low < 1.01, "average best laps {laps:?}");
}
