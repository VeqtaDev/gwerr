//! Les voix : un synthé à deux oscillateurs et un lecteur d'échantillons. Aucune allocation ici.
use crate::{
    media::Shared,
    model::{SynthParams, Wave},
};
use std::f32::consts::{PI, TAU};

#[derive(Clone, Copy, PartialEq)]
enum Stage {
    Attack,
    Decay,
    Release,
    Off,
}

pub struct SynthVoice {
    pub track: usize,
    pub pitch: u8,
    pub age: u64,
    /// Images avant le début de la note, dans le bloc en cours.
    pub wait: usize,
    /// Images avant le relâchement ; `None` : tant que la touche est tenue.
    pub hold: Option<u64>,
    velocity: f32,
    stage: Stage,
    level: f32,
    phase: (f32, f32),
    ic: (f32, f32),
    /// Hauteur jouée, en demi-tons : elle quitte `pitch` pendant un glissé.
    key: f32,
    /// Glissé en cours : arrivée, demi-tons par image, images restantes.
    slide: (f32, f32, u32),
    /// Glissé qui commence dans ce bloc : images à attendre, arrivée, durée.
    next: Option<(usize, f32, u32)>,
}

impl SynthVoice {
    pub fn silent() -> Self {
        Self { track: 0, pitch: 0, age: 0, wait: 0, hold: None, velocity: 0.0, stage: Stage::Off, level: 0.0, phase: (0.0, 0.0), ic: (0.0, 0.0), key: 0.0, slide: (0.0, 0.0, 0), next: None }
    }
    pub fn start(&mut self, track: usize, pitch: u8, velocity: f32, wait: usize, hold: Option<u64>, age: u64) {
        // Une voix volée repart de son niveau actuel : pas de clic.
        if self.stage == Stage::Off {
            self.level = 0.0;
            self.ic = (0.0, 0.0);
            self.phase = (0.0, 0.25);
        }
        (self.track, self.pitch, self.velocity, self.wait, self.hold, self.age) = (track, pitch, velocity, wait, hold, age);
        (self.key, self.slide, self.next) = (pitch as f32, (0.0, 0.0, 0), None);
        self.stage = Stage::Attack;
    }
    /// Glisse jusqu'à `goal` en `frames` images, après `wait` images du bloc.
    pub fn glide(&mut self, goal: f32, wait: usize, frames: u32) {
        self.next = Some((wait, goal, frames.max(1)));
    }
    pub fn active(&self) -> bool {
        self.stage != Stage::Off
    }
    pub fn releasing(&self) -> bool {
        self.stage == Stage::Release
    }
    pub fn release(&mut self) {
        if self.active() {
            self.stage = Stage::Release;
            self.hold = None;
        }
    }
    pub fn kill(&mut self) {
        self.stage = Stage::Off;
    }

    pub fn render(&mut self, p: &SynthParams, rate: f32, bend: f32, out_l: &mut [f32], out_r: &mut [f32]) {
        // La molette ne touche que les notes tenues au clavier.
        let bend = if self.hold.is_none() { bend } else { 0.0 };
        let spread = 2f32.powf(p.octave + p.detune / 1200.0);
        let steps = |key: f32| {
            let hz = 440.0 * 2f32.powf((key + bend - 69.0) / 12.0);
            ((hz / rate).min(0.45), (hz * spread / rate).min(0.45))
        };
        let (mut step_a, mut step_b) = steps(self.key);
        let coef = |seconds: f32| 1.0 - (-1.0 / (seconds.max(0.0005) * rate)).exp();
        let attack = 1.0 / (p.attack.max(0.001) * rate);
        // Une exponentielle atteint 5 % en trois constantes de temps.
        let (decay, release) = (coef(p.decay / 3.0), coef(p.release / 3.0));
        let k = 1.0 / (0.6 + p.resonance.clamp(0.0, 1.0) * 9.0);
        let gain = self.velocity * 0.32;
        let (mut g, mut a) = (0.0, 0.0);
        let from = self.wait.min(out_l.len());
        self.wait -= from;
        if let Some(next) = &mut self.next {
            next.0 = next.0.saturating_sub(from);
        }
        for (n, (l, r)) in out_l[from..].iter_mut().zip(&mut out_r[from..]).enumerate() {
            match &mut self.next {
                Some((0, goal, frames)) => {
                    self.slide = (*goal, (*goal - self.key) / *frames as f32, *frames);
                    self.next = None;
                }
                Some((wait, ..)) => *wait -= 1,
                None => {}
            }
            if self.slide.2 > 0 {
                self.slide.2 -= 1;
                self.key = if self.slide.2 == 0 { self.slide.0 } else { self.key + self.slide.1 };
                if n % 16 == 0 || self.slide.2 == 0 {
                    (step_a, step_b) = steps(self.key);
                }
            }
            if let Some(h) = &mut self.hold {
                if *h == 0 {
                    self.release();
                } else {
                    *h -= 1;
                }
            }
            match self.stage {
                Stage::Attack => {
                    self.level += attack;
                    if self.level >= 1.0 {
                        self.level = 1.0;
                        self.stage = Stage::Decay;
                    }
                }
                Stage::Decay => self.level += (p.sustain - self.level) * decay,
                Stage::Release => {
                    self.level -= self.level * release;
                    if self.level < 0.0004 {
                        self.stage = Stage::Off;
                        return;
                    }
                }
                Stage::Off => return,
            }
            // Le filtre bouge lentement : ses coefficients se recalculent toutes les 16 images.
            if n % 16 == 0 {
                let cut = (p.cutoff * 2f32.powf(p.env_amount * self.level * (0.5 + 0.5 * self.velocity))).clamp(20.0, (rate * 0.45).min(19_000.0));
                g = (PI * cut / rate).tan();
                a = 1.0 / (1.0 + g * (g + k));
            }
            let x = osc(p.wave_a, self.phase.0, step_a) * (1.0 - p.mix) + osc(p.wave_b, self.phase.1, step_b) * p.mix;
            self.phase.0 = (self.phase.0 + step_a).fract();
            self.phase.1 = (self.phase.1 + step_b).fract();
            let v3 = x - self.ic.1;
            let v1 = a * self.ic.0 + g * a * v3;
            let v2 = self.ic.1 + g * v1;
            self.ic = (2.0 * v1 - self.ic.0, 2.0 * v2 - self.ic.1);
            let y = v2 * self.level * gain;
            *l += y;
            *r += y;
        }
    }
}

/// Arrondit les sauts du signal pour éviter le repliement.
fn blep(t: f32, dt: f32) -> f32 {
    if t < dt {
        let x = t / dt;
        x + x - x * x - 1.0
    } else if t > 1.0 - dt {
        let x = (t - 1.0) / dt;
        x * x + x + x + 1.0
    } else {
        0.0
    }
}

fn osc(wave: Wave, t: f32, dt: f32) -> f32 {
    match wave {
        Wave::Sine => (t * TAU).sin(),
        Wave::Triangle => 1.0 - 4.0 * (t - 0.5).abs(),
        Wave::Saw => 2.0 * t - 1.0 - blep(t, dt),
        Wave::Square => (if t < 0.5 { 1.0 } else { -1.0 }) + blep(t, dt) - blep((t + 0.5).fract(), dt),
    }
}

pub struct SampleVoice {
    /// `None` : écoute d'un son de la bibliothèque, hors piste.
    pub track: Option<usize>,
    pub sample: Option<Shared>,
    pub pad: u8,
    pub wait: usize,
    pub pos: f64,
    pub speed: f64,
    pub gain: f32,
    /// Fondu de coupure (charley fermé qui coupe l'ouvert) : 1 = pas coupé.
    pub fade: f32,
    pub cut: bool,
}

impl SampleVoice {
    pub fn silent() -> Self {
        Self { track: None, sample: None, pad: 0, wait: 0, pos: 0.0, speed: 1.0, gain: 0.0, fade: 1.0, cut: false }
    }
    pub fn render(&mut self, rate: f32, out_l: &mut [f32], out_r: &mut [f32]) {
        let Some(s) = &self.sample else { return };
        let step = self.speed * s.rate as f64 / rate as f64;
        let from = self.wait.min(out_l.len());
        self.wait -= from;
        let mut done = false;
        for (l, r) in out_l[from..].iter_mut().zip(&mut out_r[from..]) {
            if self.cut {
                self.fade -= 1.0 / (0.006 * rate);
            }
            if self.pos + 1.0 >= s.left.len() as f64 || self.fade <= 0.0 {
                done = true;
                break;
            }
            let (a, b) = s.at(self.pos);
            *l += a * self.gain * self.fade;
            *r += b * self.gain * self.fade;
            self.pos += step;
        }
        if done {
            self.sample = None; // la bibliothèque garde le son : rien n'est libéré ici
        }
    }
}
