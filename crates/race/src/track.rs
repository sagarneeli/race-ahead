//! Builds the road: a closed loop that never meets itself, with corners the
//! cars can take. The result depends only on the track's code.

use crate::math::{atan2, cos, sin, wrap, Rng};
use crate::settings::TrackCode;
use std::f64::consts::TAU;

/// Metres between points.
pub const SPACING: f64 = 2.0;

/// One place on the middle of the road. Positions are x, height, z.
#[derive(Clone, Copy, Debug)]
pub struct Point {
    pub pos: [f64; 3],
    /// Direction of travel: x is its cosine and z its sine.
    pub heading: f64,
    /// Height gained per metre.
    pub slope: f64,
    /// Sideways tilt in radians, positive when the right side is lower.
    pub bank: f64,
    pub width: f64,
    /// Turn per metre in radians, positive to the right.
    pub curve: f64,
    /// Metres from the start line.
    pub at: f64,
}

#[derive(Clone, Debug)]
pub struct Track {
    pub code: TrackCode,
    pub points: Vec<Point>,
    pub length: f64,
}

type Flat = [f64; 2];

// Indexed by the settings, 0 to 4.
const LENGTH: [f64; 5] = [900.0, 1400.0, 1900.0, 2400.0, 2900.0];
const TIGHTEST: [f64; 5] = [60.0, 42.0, 30.0, 21.0, 15.0];
const STEEPEST: [f64; 5] = [0.01, 0.035, 0.06, 0.085, 0.112];
const WIDTH: [f64; 5] = [10.0, 11.5, 13.0, 14.5, 16.0];

pub fn build(code: &TrackCode) -> Track {
    let s = &code.settings;
    let mut r = Rng::new(code.seed as u64, 2);
    let (length, tightest, width) =
        (LENGTH[s.length as usize], TIGHTEST[s.corners as usize], WIDTH[s.width as usize]);
    // Each failed try is a little rounder than the last, so this ends: a
    // circle always fits.
    let mut spread = 0.45 + 0.1 * s.corners as f64;
    let mut flat = loop {
        let ring = ring(&mut r, 7 + 2 * s.corners as usize, spread);
        if let Some(line) = round_corners(even(&ring, length), length, tightest) {
            if stays_apart(&line, width) {
                break line;
            }
        }
        spread *= 0.93;
    };
    if r.unit() < 0.5 {
        flat.reverse();
    }
    let flat = from_straightest(flat);
    let heights = heights(&mut r, flat.len(), STEEPEST[s.hills as usize]);
    finish(*code, flat, heights, width)
}

/// Uneven points around a circle, joined by a smooth closed curve, then
/// twisted and stretched so that it looks like a circuit and not a blob.
fn ring(r: &mut Rng, corners: usize, spread: f64) -> Vec<Flat> {
    let knots: Vec<Flat> = (0..corners)
        .map(|i| {
            let a = (i as f64 + r.range(-0.3, 0.3)) / corners as f64 * TAU;
            let far = 1.0 - spread * r.unit();
            [far * cos(a), far * sin(a)]
        })
        .collect();
    // Less uneven tries are also less twisted.
    let twist = r.range(1.0, 2.6) * spread * if r.unit() < 0.5 { -1.0 } else { 1.0 };
    let (squash, turn) = (1.0 - spread.min(0.6) * r.range(0.5, 1.0), r.range(0.0, TAU));
    let n = knots.len();
    let mut line = Vec::with_capacity(n * 40);
    for i in 0..n {
        let k = |d: usize| knots[(i + n + d - 1) % n];
        let (a, b, c, d) = (k(0), k(1), k(2), k(3));
        for step in 0..40 {
            let t = step as f64 / 40.0;
            let along = |x: usize| {
                b[x] + 0.5
                    * t
                    * (c[x] - a[x]
                        + t * (2.0 * a[x] - 5.0 * b[x] + 4.0 * c[x] - d[x]
                            + t * (3.0 * (b[x] - c[x]) + d[x] - a[x])))
            };
            let (x, y) = (along(0), along(1));
            let far = (x * x + y * y).sqrt();
            let a = atan2(y, x) + twist * (1.0 - far) + turn;
            line.push([far * cos(a), far * sin(a) * squash]);
        }
    }
    line
}

fn distance(a: Flat, b: Flat) -> f64 {
    ((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1])).sqrt()
}

/// The same loop with evenly spaced points, scaled to `length`.
fn even(line: &[Flat], length: f64) -> Vec<Flat> {
    let n = line.len();
    let total: f64 = (0..n).map(|i| distance(line[i], line[(i + 1) % n])).sum();
    let count = (length / SPACING).round() as usize;
    let (step, scale) = (total / count as f64, length / total);
    let mut out = Vec::with_capacity(count);
    let (mut i, mut passed) = (0, 0.0);
    for k in 0..count {
        let want = k as f64 * step;
        while i + 1 < n && passed + distance(line[i], line[i + 1]) < want {
            passed += distance(line[i], line[i + 1]);
            i += 1;
        }
        let (a, b) = (line[i], line[(i + 1) % n]);
        let t = ((want - passed) / distance(a, b).max(1e-12)).min(1.0);
        out.push([(a[0] + t * (b[0] - a[0])) * scale, (a[1] + t * (b[1] - a[1])) * scale]);
    }
    out
}

/// Turn per metre at a point, from the points three steps either side.
fn curve(line: &[Flat], i: usize) -> f64 {
    let n = line.len();
    let (a, b, c) = (line[(i + n - 3) % n], line[i], line[(i + 3) % n]);
    let before = atan2(b[1] - a[1], b[0] - a[0]);
    let after = atan2(c[1] - b[1], c[0] - b[0]);
    wrap(after - before) / (3.0 * SPACING)
}

/// Smooths the loop until no corner is tighter than allowed.
fn round_corners(mut line: Vec<Flat>, length: f64, tightest: f64) -> Option<Vec<Flat>> {
    for _ in 0..120 {
        if (0..line.len()).all(|i| curve(&line, i).abs() <= 1.0 / tightest) {
            return Some(line);
        }
        for _ in 0..10 {
            let n = line.len();
            line = (0..n)
                .map(|i| {
                    let (a, b, c) = (line[(i + n - 1) % n], line[i], line[(i + 1) % n]);
                    [0, 1].map(|x| (a[x] + 2.0 * b[x] + c[x]) / 4.0)
                })
                .collect();
        }
        line = even(&line, length);
    }
    None
}

/// Whether the road keeps clear of itself, with room for the verge.
fn stays_apart(line: &[Flat], width: f64) -> bool {
    let n = line.len();
    (0..n).step_by(2).all(|a| {
        (a + 21..n)
            .step_by(2)
            .all(|b| n - (b - a) <= 20 || distance(line[a], line[b]) > width + 6.0)
    })
}

/// Moves the start line to the straightest stretch.
fn from_straightest(mut line: Vec<Flat>) -> Vec<Flat> {
    let n = line.len();
    let turns: Vec<f64> = (0..n).map(|i| curve(&line, i).abs()).collect();
    let bend = |s: usize| (0..45).map(|k| turns[(s + n - 15 + k) % n]).sum::<f64>();
    let bends: Vec<f64> = (0..n).map(bend).collect();
    let best = (0..n).fold(0, |b, i| if bends[i] < bends[b] { i } else { b });
    line.rotate_left(best);
    line
}

/// Smooth hills whose steepest part has the given slope.
fn heights(r: &mut Rng, n: usize, steepest: f64) -> Vec<f64> {
    let waves: Vec<(f64, f64, f64)> =
        (2..=5).map(|k| (k as f64, r.range(0.4, 1.0) / k as f64, r.range(0.0, TAU))).collect();
    let height =
        |i: usize| waves.iter().map(|(k, a, p)| a * sin(k * TAU * i as f64 / n as f64 + p)).sum();
    let mut out: Vec<f64> = (0..n).map(height).collect();
    let slope = (0..n).map(|i| (out[(i + 1) % n] - out[i]).abs() / SPACING).fold(0.0, f64::max);
    let low = out.iter().copied().fold(f64::MAX, f64::min);
    for h in &mut out {
        *h = (*h - low) * steepest / slope;
    }
    out
}

fn finish(code: TrackCode, flat: Vec<Flat>, heights: Vec<f64>, width: f64) -> Track {
    let n = flat.len();
    let mut at = 0.0;
    let points = (0..n)
        .map(|i| {
            let (before, after) = ((i + n - 1) % n, (i + 1) % n);
            let (a, b, c) = (flat[before], flat[i], flat[after]);
            let turn = curve(&flat, i);
            let point = Point {
                pos: [b[0], heights[i], b[1]],
                heading: atan2(c[1] - a[1], c[0] - a[0]),
                slope: (heights[after] - heights[before]) / distance(a, c),
                bank: (turn * 5.0).clamp(-0.12, 0.12),
                width,
                curve: turn,
                at,
            };
            at += distance(b, c);
            point
        })
        .collect();
    Track { code, points, length: at }
}
