//! Ampli guitare : porte de bruit, saturation, tonalité, baffle. Tout se passe sur le fil audio, sans allocation.
use crate::{
    fx::{high_pass, low_pass, peak, shelf, Biquad},
    model::Amp,
};

/// ln(cosh x), sans dépassement pour les grands x.
fn ln_cosh(x: f64) -> f64 {
    x.abs() + (-2.0 * x.abs()).exp().ln_1p() - std::f64::consts::LN_2
}

#[derive(Clone, Copy, Default)]
struct Side {
    last: f64,
    area: f64,
    dc: f32,
}
impl Side {
    /// Saturation anticrénelée par primitive : la moyenne exacte de tanh entre deux échantillons.
    #[inline]
    fn saturate(&mut self, x: f64) -> f32 {
        let (area, step) = (ln_cosh(x), x - self.last);
        let y = if step.abs() < 1e-4 { ((x + self.last) * 0.5).tanh() } else { (area - self.area) / step };
        (self.last, self.area) = (x, area);
        y as f32
    }
}

#[derive(Clone, Copy)]
pub struct AmpUnit {
    set: Option<(Amp, f32)>,
    tight: Biquad,
    tone: [Biquad; 3],
    cabinet: [Biquad; 4],
    sides: [Side; 2],
    envelope: f32,
    open: f32,
}
impl Default for AmpUnit {
    fn default() -> Self {
        Self { set: None, tight: Biquad::default(), tone: Default::default(), cabinet: Default::default(), sides: Default::default(), envelope: 0.0, open: 0.0 }
    }
}

/// Au centre du bouton la bande est neutre ; aux extrêmes, ±12 dB.
fn swing(v: f32) -> f32 {
    (v.clamp(0.0, 1.0) - 0.5) * 24.0
}

impl AmpUnit {
    fn tune(&mut self, p: &Amp, rate: f32) {
        if self.set == Some((*p, rate)) {
            return;
        }
        self.set = Some((*p, rate));
        self.tight.c = high_pass(90.0, 0.707, rate);
        self.tone[0].c = shelf(150.0, swing(p.bass), rate, 1.0);
        self.tone[1].c = peak(700.0, swing(p.middle), 0.7, rate);
        self.tone[2].c = shelf(2_800.0, swing(p.treble), rate, -1.0);
        // Un haut-parleur de 12 pouces : rien sous 75 Hz, une bosse à 2,6 kHz, plus grand-chose après 5 kHz.
        self.cabinet[0].c = high_pass(75.0, 0.9, rate);
        self.cabinet[1].c = peak(2_600.0, 3.5, 1.1, rate);
        self.cabinet[2].c = low_pass(4_800.0, 0.6, rate);
        self.cabinet[3].c = low_pass(5_200.0, 0.8, rate);
    }

    pub fn run(&mut self, p: &Amp, rate: f32, l: &mut [f32], r: &mut [f32]) {
        self.tune(p, rate);
        let drive = p.drive.clamp(0.0, 1.0);
        let gain = 10f32.powf(drive * 46.0 / 20.0);
        // Plus on sature, plus le son est comprimé : on compense pour garder le même volume.
        let makeup = p.level * 0.9 / (1.0 + drive * 1.6);
        let threshold = if p.gate > 0.001 { 10f32.powf((-75.0 + p.gate * 45.0) / 20.0) } else { 0.0 };
        let fall = 1.0 - (-1.0 / (0.05 * rate)).exp();
        let (opening, closing) = (1.0 - (-1.0 / (0.001 * rate)).exp(), 1.0 - (-1.0 / (0.06 * rate)).exp());
        for (a, b) in l.iter_mut().zip(r) {
            let level = a.abs().max(b.abs());
            self.envelope = if level > self.envelope { level } else { self.envelope + (level - self.envelope) * fall };
            let goal = if self.envelope >= threshold { 1.0 } else { 0.0 };
            self.open += (goal - self.open) * if goal > self.open { opening } else { closing };
            for (ch, x) in [a, b].into_iter().enumerate() {
                let side = &mut self.sides[ch];
                // Le léger décalage rend la saturation asymétrique, comme une lampe ; le continu est retiré ensuite.
                let mut y = side.saturate((self.tight.run(ch, *x) * self.open * gain + 0.12 * drive) as f64);
                side.dc += (y - side.dc) * (30.0 / rate);
                y -= side.dc;
                y = self.tone.iter_mut().fold(y, |y, f| f.run(ch, y));
                if p.cabinet {
                    y = self.cabinet.iter_mut().fold(y, |y, f| f.run(ch, y));
                }
                *x = y * makeup;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f32 = 48_000.0;
    const AMP: Amp = Amp { gate: 0.0, drive: 0.6, bass: 0.5, middle: 0.5, treble: 0.5, cabinet: true, level: 0.8 };

    fn sine(hz: f32, gain: f32, n: usize) -> Vec<f32> {
        (0..n).map(|i| (i as f32 * hz / RATE * std::f32::consts::TAU).sin() * gain).collect()
    }
    fn run(p: &Amp, x: &[f32]) -> Vec<f32> {
        let mut unit = AmpUnit::default();
        let (mut l, mut r) = (x.to_vec(), x.to_vec());
        l.chunks_mut(256).zip(r.chunks_mut(256)).for_each(|(l, r)| unit.run(p, RATE, l, r));
        assert_eq!(l, r);
        assert!(l.iter().all(|v| v.is_finite() && v.abs() < 1.5));
        l
    }
    fn rms(x: &[f32]) -> f32 {
        (x.iter().map(|v| v * v).sum::<f32>() / x.len() as f32).sqrt()
    }
    /// Force d'une fréquence dans le signal.
    fn tone(x: &[f32], hz: f32) -> f32 {
        let (s, c) = x.iter().enumerate().fold((0.0, 0.0), |(s, c), (i, v)| {
            let a = i as f32 * hz / RATE * std::f32::consts::TAU;
            (s + v * a.sin(), c + v * a.cos())
        });
        2.0 * (s * s + c * c).sqrt() / x.len() as f32
    }

    #[test]
    fn more_drive_adds_harmonics_at_a_similar_volume() {
        let x = sine(220.0, 0.2, 48_000);
        let (clean, dirty) = (run(&Amp { drive: 0.0, ..AMP }, &x), run(&Amp { drive: 0.9, ..AMP }, &x));
        let ratio = |y: &[f32]| tone(&y[24_000..], 660.0) / tone(&y[24_000..], 220.0);
        assert!(ratio(&clean) < 0.01, "clair : {}", ratio(&clean));
        assert!(ratio(&dirty) > 0.15, "saturé : {}", ratio(&dirty));
        assert!(rms(&dirty[24_000..]) < rms(&clean[24_000..]) * 6.0);
    }

    #[test]
    fn the_gate_silences_hum_and_lets_the_guitar_through() {
        let p = Amp { gate: 0.5, ..AMP };
        let hum = run(&p, &sine(50.0, 0.001, 48_000));
        assert!(rms(&hum[24_000..]) < 1e-4);
        assert!(rms(&run(&p, &sine(220.0, 0.1, 48_000))[24_000..]) > 0.05);
    }

    #[test]
    fn the_cabinet_removes_fizz() {
        let x = sine(9_000.0, 0.2, 48_000);
        let (with, without) = (run(&AMP, &x), run(&Amp { cabinet: false, ..AMP }, &x));
        assert!(rms(&with[24_000..]) < rms(&without[24_000..]) * 0.2);
    }
}
