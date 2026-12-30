//! Effets : égaliseur trois bandes, réverbération, écho, limiteur.
use std::f32::consts::PI;

#[derive(Clone, Copy, Default)]
pub struct Biquad {
    pub c: [f32; 5],
    z: [[f32; 2]; 2],
}
impl Biquad {
    #[inline]
    pub fn run(&mut self, ch: usize, x: f32) -> f32 {
        let [b0, b1, b2, a1, a2] = self.c;
        let z = &mut self.z[ch];
        let y = b0 * x + z[0];
        z[0] = b1 * x - a1 * y + z[1];
        z[1] = b2 * x - a2 * y;
        y
    }
}

/// Grave à 120 Hz, médium à 1 kHz, aigu à 7 kHz (formules RBJ).
#[derive(Clone, Copy)]
pub struct Eq {
    bands: [Biquad; 3],
    set: [f32; 4],
}
impl Default for Eq {
    fn default() -> Self {
        Self { bands: Default::default(), set: [f32::NAN; 4] }
    }
}
impl Eq {
    pub fn tune(&mut self, low: f32, mid: f32, high: f32, rate: f32) {
        if self.set == [low, mid, high, rate] {
            return;
        }
        self.set = [low, mid, high, rate];
        self.bands[0].c = shelf(120.0, low, rate, 1.0);
        self.bands[2].c = shelf(7_000.0, high, rate, -1.0);
        self.bands[1].c = peak(1_000.0, mid, 0.7, rate);
    }
    pub fn flat(&self) -> bool {
        self.set[..3] == [0.0; 3]
    }
    #[inline]
    pub fn run(&mut self, ch: usize, x: f32) -> f32 {
        self.bands.iter_mut().fold(x, |x, b| b.run(ch, x))
    }
}

/// Cloche autour de `hz`.
pub fn peak(hz: f32, db: f32, q: f32, rate: f32) -> [f32; 5] {
    let (a, w) = (10f32.powf(db / 40.0), 2.0 * PI * hz / rate);
    let alpha = w.sin() / (2.0 * q);
    let a0 = 1.0 + alpha / a;
    [(1.0 + alpha * a) / a0, -2.0 * w.cos() / a0, (1.0 - alpha * a) / a0, -2.0 * w.cos() / a0, (1.0 - alpha / a) / a0]
}

pub fn low_pass(hz: f32, q: f32, rate: f32) -> [f32; 5] {
    let w = 2.0 * PI * hz / rate;
    let (cos, alpha) = (w.cos(), w.sin() / (2.0 * q));
    let (a0, b) = (1.0 + alpha, (1.0 - cos) / 2.0);
    [b / a0, 2.0 * b / a0, b / a0, -2.0 * cos / a0, (1.0 - alpha) / a0]
}

pub fn high_pass(hz: f32, q: f32, rate: f32) -> [f32; 5] {
    let w = 2.0 * PI * hz / rate;
    let (cos, alpha) = (w.cos(), w.sin() / (2.0 * q));
    let (a0, b) = (1.0 + alpha, (1.0 + cos) / 2.0);
    [b / a0, -2.0 * b / a0, b / a0, -2.0 * cos / a0, (1.0 - alpha) / a0]
}

/// Plateau grave (`s` = 1) ou aigu (`s` = -1).
pub fn shelf(hz: f32, db: f32, rate: f32, s: f32) -> [f32; 5] {
    let (a, w) = (10f32.powf(db / 40.0), 2.0 * PI * hz / rate);
    let (cos, beta) = (w.cos() * s, 2.0 * a.sqrt() * w.sin() * std::f32::consts::FRAC_1_SQRT_2);
    let a0 = (a + 1.0) + (a - 1.0) * cos + beta;
    [
        a * ((a + 1.0) - (a - 1.0) * cos + beta) / a0,
        s * 2.0 * a * ((a - 1.0) - (a + 1.0) * cos) / a0,
        a * ((a + 1.0) - (a - 1.0) * cos - beta) / a0,
        s * -2.0 * ((a - 1.0) + (a + 1.0) * cos) / a0,
        ((a + 1.0) + (a - 1.0) * cos - beta) / a0,
    ]
}

struct Line {
    buf: Vec<f32>,
    at: usize,
    low: f32,
}
impl Line {
    fn new(len: usize) -> Self {
        Self { buf: vec![0.0; len.max(1)], at: 0, low: 0.0 }
    }
    #[inline]
    fn comb(&mut self, x: f32, feedback: f32, damp: f32) -> f32 {
        let y = self.buf[self.at];
        self.low = y + (self.low - y) * damp;
        self.buf[self.at] = x + self.low * feedback;
        self.at = (self.at + 1) % self.buf.len();
        y
    }
    #[inline]
    fn allpass(&mut self, x: f32) -> f32 {
        let y = self.buf[self.at];
        self.buf[self.at] = x + y * 0.5;
        self.at = (self.at + 1) % self.buf.len();
        y - x
    }
}

/// Réverbération de Schroeder-Moorer (réglages publics de Freeverb).
pub struct Reverb {
    combs: [Vec<Line>; 2],
    passes: [Vec<Line>; 2],
}
impl Reverb {
    pub fn new(rate: f32) -> Self {
        let line = |len: usize, ch: usize| Line::new(((len + ch * 23) as f32 * rate / 44_100.0) as usize);
        let combs = |ch| [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map(|l| line(l, ch)).into_iter().collect();
        let passes = |ch| [556, 441, 341, 225].map(|l| line(l, ch)).into_iter().collect();
        Self { combs: [combs(0), combs(1)], passes: [passes(0), passes(1)] }
    }
    #[inline]
    pub fn run(&mut self, l: f32, r: f32) -> (f32, f32) {
        let x = (l + r) * 0.018;
        let mut out = [0.0; 2];
        for ch in 0..2 {
            let y: f32 = self.combs[ch].iter_mut().map(|c| c.comb(x, 0.87, 0.28)).sum();
            out[ch] = self.passes[ch].iter_mut().fold(y, |y, p| p.allpass(y));
        }
        (out[0], out[1])
    }
}

/// Écho croisé à la croche pointée.
pub struct Echo {
    buf: Vec<(f32, f32)>,
    at: usize,
    low: (f32, f32),
}
impl Echo {
    pub fn new(rate: f32) -> Self {
        Self { buf: vec![(0.0, 0.0); (rate * 2.5) as usize], at: 0, low: (0.0, 0.0) }
    }
    #[inline]
    pub fn run(&mut self, l: f32, r: f32, delay: usize) -> (f32, f32) {
        let n = self.buf.len();
        let y = self.buf[(self.at + n - delay.clamp(1, n - 1)) % n];
        self.low = (self.low.0 + (y.0 - self.low.0) * 0.45, self.low.1 + (y.1 - self.low.1) * 0.45);
        self.buf[self.at] = ((l + r) * 0.5 + self.low.1 * 0.42, self.low.0 * 0.9);
        self.at = (self.at + 1) % n;
        y
    }
}

/// Saturation douce : le son s'épaissit sans que le niveau s'envole.
#[inline]
pub fn drive(x: f32, amount: f32) -> f32 {
    let g = 1.0 + 11.0 * amount;
    x + ((x * g).tanh() / g.powf(0.7) - x) * (amount * 4.0).min(1.0)
}

/// Compresseur d'un seul bouton : plus il tourne, plus il serre, et il rend la moitié du niveau perdu.
#[derive(Clone, Copy, Default)]
pub struct Squeeze(f32);
impl Squeeze {
    #[inline]
    pub fn run(&mut self, l: f32, r: f32, amount: f32, rate: f32) -> (f32, f32) {
        let peak = l.abs().max(r.abs());
        let seconds = if peak > self.0 { 0.008 } else { 0.12 };
        self.0 += (peak - self.0) / (seconds * rate);
        let (threshold, slope) = (-6.0 - 24.0 * amount, 1.0 - 1.0 / (1.0 + 7.0 * amount));
        let over = (20.0 * self.0.max(1e-6).log10() - threshold).max(0.0);
        let gain = 10f32.powf((-over * slope - threshold * slope * 0.5) / 20.0);
        (l * gain, r * gain)
    }
}

/// Garde la sortie sous 0 dB : descend d'un coup, remonte en douceur.
pub struct Limiter(f32);
impl Limiter {
    pub fn new() -> Self {
        Self(1.0)
    }
    #[inline]
    pub fn run(&mut self, l: f32, r: f32, rate: f32) -> (f32, f32) {
        const CEILING: f32 = 0.97;
        self.0 += (1.0 - self.0) / (0.12 * rate);
        let peak = l.abs().max(r.abs());
        if peak * self.0 > CEILING {
            self.0 = CEILING / peak;
        }
        (l * self.0, r * self.0)
    }
}

/// Trois lectures d'une même ligne à retard, qui dérivent chacune de leur côté : le son s'élargit.
#[derive(Clone)]
pub struct Chorus {
    line: Vec<f32>,
    at: usize,
    turn: f32,
    amount: f32,
}
const CHORUS: usize = 4_096;
impl Chorus {
    pub fn new() -> Self {
        Self { line: vec![0.0; CHORUS], at: 0, turn: 0.0, amount: 0.0 }
    }
    pub fn run(&mut self, amount: f32, rate: f32, l: &mut [f32], r: &mut [f32]) {
        if amount <= 0.0 && self.amount < 1e-4 {
            return;
        }
        let glide = 1.0 - (-1.0 / (0.02 * rate)).exp();
        for (l, r) in l.iter_mut().zip(r) {
            self.amount += (amount - self.amount) * glide;
            self.turn = (self.turn + 0.55 / rate).fract();
            self.line[self.at] = (*l + *r) * 0.5;
            let tap = |shift: f32| {
                // Une sinusoïde approchée par deux paraboles : assez douce, et légère.
                let t = (self.turn + shift).fract() * 2.0 - 1.0;
                let wave = 4.0 * t * (1.0 - t.abs());
                let late = ((0.0105 + 0.0032 * wave) * rate).min(CHORUS as f32 - 2.0);
                let (whole, part) = (late as usize, late.fract());
                let read = |d: usize| self.line[(self.at + CHORUS - d) % CHORUS];
                read(whole) + (read(whole + 1) - read(whole)) * part
            };
            let (a, b, c) = (tap(0.0), tap(0.333), tap(0.667));
            self.at = (self.at + 1) % CHORUS;
            let (wet, dry) = (self.amount * 0.62, 1.0 - self.amount * 0.3);
            *l = *l * dry + (a + 0.5 * b) * wet;
            *r = *r * dry + (c + 0.5 * b) * wet;
        }
    }
}
