//! A fixed random generator and angle helpers.
//!
//! Sines and cosines come from `libm`, because the system's versions differ
//! between native code and WebAssembly. Square roots are exact in both.

pub use libm::{atan2, cos, sin};

/// The angle folded into -π..π.
pub fn wrap(a: f64) -> f64 {
    let t = std::f64::consts::TAU;
    a - t * ((a + t / 2.0) / t).floor()
}

/// PCG32: small, fast and identical everywhere.
#[derive(Clone, Debug)]
pub struct Rng(u64);

impl Rng {
    /// `stream` keeps independent uses of one seed apart.
    pub fn new(seed: u64, stream: u64) -> Rng {
        let mut r = Rng(seed ^ stream.wrapping_mul(0x9E37_79B9_7F4A_7C15));
        r.bits();
        r.bits();
        r
    }
    pub fn bits(&mut self) -> u32 {
        let s = self.0;
        self.0 = s.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
        ((((s >> 18) ^ s) >> 27) as u32).rotate_right((s >> 59) as u32)
    }
    /// 0.0 up to but not including 1.0.
    pub fn unit(&mut self) -> f64 {
        self.bits() as f64 / 4_294_967_296.0
    }
    pub fn range(&mut self, low: f64, high: f64) -> f64 {
        low + (high - low) * self.unit()
    }
    pub fn below(&mut self, n: u32) -> u32 {
        (self.unit() * n as f64) as u32
    }
}

/// FNV-1a over 64-bit words, for comparing runs.
pub fn hash(words: impl Iterator<Item = u64>) -> u64 {
    words.fold(0xcbf2_9ce4_8422_2325, |h, w| (h ^ w).wrapping_mul(0x0000_0100_0000_01b3))
}
