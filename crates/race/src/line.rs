//! The racing line: the smoothest path through the road's corners.

use crate::math::{atan2, cos, sin, wrap};
use crate::track::Track;

#[derive(Clone, Debug)]
pub struct Line {
    /// Distance from the middle of the road at each track point.
    pub side: Vec<f64>,
    /// How tightly the line turns there, per metre.
    pub curve: Vec<f64>,
}

impl Line {
    pub fn new(track: &Track) -> Line {
        let p = &track.points;
        let n = p.len();
        let right: Vec<[f64; 2]> = p.iter().map(|p| [-sin(p.heading), cos(p.heading)]).collect();
        let place = |i: usize, side: f64| {
            [p[i].pos[0] + right[i][0] * side, p[i].pos[2] + right[i][1] * side]
        };
        let mut side = vec![0.0; n];
        // Pulls the line straight like a rubber band, first over long
        // stretches and then over short ones.
        for reach in [16, 8, 4] {
            for _ in 0..60 {
                for i in 0..n {
                    let (j, k) = ((i + n - reach) % n, (i + reach) % n);
                    let (a, b, c) = (place(j, side[j]), place(i, side[i]), place(k, side[k]));
                    let pull = ((a[0] + c[0]) / 2.0 - b[0]) * right[i][0]
                        + ((a[1] + c[1]) / 2.0 - b[1]) * right[i][1];
                    let most = p[i].width / 2.0 - 1.6;
                    side[i] = (side[i] + 0.5 * pull).clamp(-most, most);
                }
            }
        }
        let at: Vec<[f64; 2]> = (0..n).map(|i| place(i, side[i])).collect();
        let curve = (0..n)
            .map(|i| {
                let (a, b, c) = (at[(i + n - 4) % n], at[i], at[(i + 4) % n]);
                let (u, v) = ([b[0] - a[0], b[1] - a[1]], [c[0] - b[0], c[1] - b[1]]);
                let long = (u[0] * u[0] + u[1] * u[1]).sqrt() + (v[0] * v[0] + v[1] * v[1]).sqrt();
                wrap(atan2(v[1], v[0]) - atan2(u[1], u[0])) / (long / 2.0)
            })
            .collect();
        Line { side, curve }
    }
}
