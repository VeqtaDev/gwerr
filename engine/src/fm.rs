//! Le synthé FM : quatre opérateurs et huit montages, ceux de la puce YM2612 des Mega Drive.
use std::f32::consts::TAU;

#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Deserialize))]
pub struct FmOp {
    /// Fréquence, en multiples de la note.
    pub ratio: f32,
    /// Cents.
    pub detune: f32,
    pub level: f32,
    pub attack: f32,
    pub decay: f32,
    pub sustain: f32,
    pub release: f32,
    /// Combien la force du jeu compte pour lui, de 0 à 1.
    pub touch: f32,
}
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Deserialize))]
pub struct FmParams {
    /// De 0 à 7.
    pub algorithm: u8,
    /// Le premier opérateur se module lui-même.
    pub feedback: f32,
    /// Demi-tons.
    pub vibrato: f32,
    pub ops: [FmOp; 4],
}

/// Qui module qui : pour chaque opérateur, ceux qui le modulent ; puis ceux qu'on entend.
const WIRES: [([u8; 4], u8); 8] = [
    ([0, 0b0001, 0b0010, 0b0100], 0b1000),
    ([0, 0, 0b0011, 0b0100], 0b1000),
    ([0, 0, 0b0010, 0b0101], 0b1000),
    ([0, 0b0001, 0, 0b0110], 0b1000),
    ([0, 0b0001, 0, 0b0100], 0b1010),
    ([0, 0b0001, 0b0001, 0b0001], 0b1110),
    ([0, 0b0001, 0, 0], 0b1110),
    ([0, 0, 0, 0], 0b1111),
];

#[derive(Clone, Copy, Default)]
struct Op {
    phase: f32,
    level: f32,
    /// L'attaque est finie.
    peaked: bool,
}
#[derive(Clone, Copy, Default)]
pub struct FmState {
    ops: [Op; 4],
    last: (f32, f32),
    /// La part continue du son, qu'une modulation à la même hauteur fait naître.
    still: f32,
    time: f32,
}

/// La course d'un niveau couvre 48 dB.
fn loudness(level: f32) -> f32 {
    if level <= 0.001 { 0.0 } else { 10f32.powf((level.min(1.0) - 1.0) * 2.4) }
}

impl FmState {
    pub fn run(&mut self, p: &FmParams, key: f32, velocity: f32, released: bool, rate: f32, l: &mut [f32], r: &mut [f32]) -> bool {
        let (wires, heard) = WIRES[(p.algorithm & 7) as usize];
        let frames = l.len() as f32;
        self.time += frames / rate;
        let vibrato = if p.vibrato > 0.0 { p.vibrato * ((self.time - 0.25) * 2.0).clamp(0.0, 1.0) * (self.time * 5.6 * TAU).sin() } else { 0.0 };
        let hz = 440.0 * 2f32.powf((key + vibrato - 69.0) / 12.0);
        // Dans l'aigu, moins de modulation : le timbre reste doux et ne se replie pas.
        let dull = 2f32.powf((60.0 - key) / 28.0).clamp(0.12, 1.5);
        let (mut step, mut gain, mut slope, mut alive) = ([0.0f32; 4], [0.0f32; 4], [0.0f32; 4], false);
        for (i, o) in p.ops.iter().enumerate() {
            let s = &mut self.ops[i];
            step[i] = (hz * o.ratio * 2f32.powf(o.detune / 1200.0) / rate).min(0.49);
            let out = heard >> i & 1 == 1;
            let size = loudness(o.level) * (1.0 - o.touch * (1.0 - velocity)) * if out { 1.0 } else { 2.0 * dull };
            let before = s.level;
            let fall = |seconds: f32| (-frames / ((seconds / 3.0).max(0.0005) * rate)).exp();
            if released {
                s.level *= fall(o.release);
            } else if !s.peaked {
                s.level += frames / (o.attack.max(0.001) * rate);
                if s.level >= 1.0 {
                    (s.level, s.peaked) = (1.0, true);
                }
            } else {
                s.level = o.sustain + (s.level - o.sustain) * fall(o.decay);
            }
            (gain[i], slope[i]) = (before * size, (s.level - before) * size / frames);
            alive |= out && (s.level * size > 0.0002 || !(s.peaked || released));
        }
        let mix = 0.3 / (heard.count_ones() as f32).sqrt();
        let settle = 60.0 / rate;
        let feedback = p.feedback * p.feedback * 0.55;
        for (l, r) in l.iter_mut().zip(r) {
            let mut out = [0.0f32; 4];
            let mut sum = 0.0;
            for i in 0..4 {
                let push = if i == 0 { (self.last.0 + self.last.1) * 0.5 * feedback } else { (0..i).filter(|j| wires[i] >> j & 1 == 1).map(|j| out[j]).sum() };
                let wave = ((self.ops[i].phase + push) * TAU).sin();
                if i == 0 {
                    self.last = (wave, self.last.0);
                }
                out[i] = wave * gain[i];
                gain[i] += slope[i];
                self.ops[i].phase = (self.ops[i].phase + step[i]).fract();
                if heard >> i & 1 == 1 {
                    sum += out[i];
                }
            }
            self.still += (sum - self.still) * settle;
            let sum = (sum - self.still) * mix;
            *l += sum;
            *r += sum;
        }
        alive
    }
}
