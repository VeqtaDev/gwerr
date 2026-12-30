//! Un instrument fait d'échantillons : des zones de touches et de vélocité, jouées selon les règles SoundFont 2.
use crate::synth::{lowpass, Svf};
use std::{f32::consts::TAU, sync::Arc};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Loop {
    None,
    Always,
    /// Boucle tant que la touche est tenue, puis finit l'échantillon.
    Held,
}

/// Durées en secondes. `sustain` : niveau tenu, de 0 à 1.
#[derive(Clone, Copy, Debug)]
pub struct Env {
    pub delay: f32,
    pub attack: f32,
    pub hold: f32,
    pub decay: f32,
    pub sustain: f32,
    pub release: f32,
}
impl Env {
    pub const FLAT: Env = Env { delay: 0.0, attack: 0.0, hold: 0.0, decay: 0.0, sustain: 1.0, release: 0.05 };
}
/// Une oscillation lente. `pitch` en demi-tons, `volume` en décibels, `cutoff` en octaves.
#[derive(Clone, Copy, Debug, Default)]
pub struct Lfo {
    pub delay: f32,
    pub hz: f32,
    pub pitch: f32,
    pub volume: f32,
    pub cutoff: f32,
}

#[derive(Clone, Debug)]
pub struct Zone {
    pub keys: (u8, u8),
    pub vels: (u8, u8),
    pub data: Arc<Vec<i16>>,
    /// Début, fin, début et fin de boucle, en images de `data`.
    pub span: (usize, usize),
    pub turn: (usize, usize),
    pub looping: Loop,
    pub rate: f32,
    /// La touche où l'échantillon sonne à sa propre vitesse ; les centièmes sont des cents.
    pub root: f32,
    /// Demi-tons par touche : 1, sauf pour un son qui ne suit pas le clavier.
    pub scale: f32,
    /// Une zone peut jouer toujours la même touche, ou la même force.
    pub fixed: (Option<u8>, Option<u8>),
    pub gain: f32,
    pub pan: f32,
    pub env: Env,
    /// L'enveloppe de modulation, et ce qu'elle bouge : demi-tons, octaves de filtre.
    pub shape: Env,
    pub bends: (f32, f32),
    /// Octaves que le filtre perd quand on joue doucement.
    pub soft: f32,
    pub cutoff: f32,
    pub resonance: f32,
    pub lfo: Lfo,
    pub vibrato: Lfo,
    /// Une note coupe celles de la même classe ; 0 : aucune.
    pub class: u16,
}

pub struct Patch {
    pub zones: Vec<Zone>,
}
impl Patch {
    pub fn matching(&self, pitch: u8, velocity: f32) -> impl Iterator<Item = usize> + '_ {
        let v = (velocity * 127.0).round().clamp(1.0, 127.0) as u8;
        self.zones.iter().enumerate().filter(move |(_, z)| (z.keys.0..=z.keys.1).contains(&pitch) && (z.vels.0..=z.vels.1).contains(&v)).map(|(i, _)| i)
    }
}

/// Les retouches de la piste, par-dessus ce que dit l'instrument.
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Deserialize))]
pub struct SamplerParams {
    /// Secondes d'attaque en plus.
    pub attack: f32,
    /// Durée du relâchement, multipliée.
    pub release: f32,
    pub cutoff: f32,
    /// Demi-tons.
    pub tune: f32,
}

#[derive(Clone, Copy, PartialEq)]
enum Step {
    Delay,
    Attack,
    Hold,
    Decay,
    Release,
}
/// Montée droite, descentes en décibels : 100 dB en `decay` ou `release` secondes.
#[derive(Clone, Copy)]
struct Run {
    step: Step,
    level: f32,
    left: f32,
}
impl Run {
    const START: Run = Run { step: Step::Delay, level: 0.0, left: -1.0 };

    /// Avance de `seconds` et rend le niveau atteint.
    fn advance(&mut self, e: &Env, seconds: f32) -> f32 {
        if self.left < 0.0 {
            self.left = e.delay;
        }
        let mut t = seconds;
        loop {
            match self.step {
                Step::Delay | Step::Hold => {
                    if self.left > t {
                        self.left -= t;
                        break;
                    }
                    t -= self.left;
                    self.step = if self.step == Step::Delay { Step::Attack } else { Step::Decay };
                    self.left = 0.0;
                }
                Step::Attack => {
                    let rise = (1.0 - self.level) * e.attack;
                    if rise > t {
                        self.level += t / e.attack;
                        break;
                    }
                    (t, self.level, self.left, self.step) = (t - rise, 1.0, e.hold, Step::Hold);
                }
                Step::Decay => {
                    self.level = if e.decay > 0.0 { (self.level * 10f32.powf(-5.0 * t / e.decay)).max(e.sustain) } else { e.sustain };
                    break;
                }
                Step::Release => {
                    self.level = if e.release > 0.0 { self.level * 10f32.powf(-5.0 * t / e.release) } else { 0.0 };
                    break;
                }
            }
        }
        self.level
    }
}

/// Ce qu'une voix retient d'une zone en train de jouer.
#[derive(Clone, Copy)]
pub struct Grain {
    pub zone: usize,
    pos: f64,
    time: f32,
    volume: Run,
    shape: Run,
    gain: f32,
    filter: [Svf; 2],
}
impl Grain {
    pub fn new(zone: usize) -> Self {
        Self { zone, pos: 0.0, time: 0.0, volume: Run::START, shape: Run::START, gain: 0.0, filter: Default::default() }
    }

    /// Joue quelques images ; `false` quand il n'y a plus rien à entendre.
    pub fn run(&mut self, z: &Zone, p: &SamplerParams, key: f32, velocity: f32, released: bool, rate: f32, l: &mut [f32], r: &mut [f32]) -> bool {
        if released && self.volume.step != Step::Release {
            (self.volume.step, self.shape.step) = (Step::Release, Step::Release);
        }
        let seconds = l.len() as f32 / rate;
        self.time += seconds;
        let env = Env { attack: z.env.attack + p.attack, release: (z.env.release * p.release).max(0.006), ..z.env };
        let level = self.volume.advance(&env, seconds);
        let shape = if z.bends == (0.0, 0.0) { 0.0 } else { self.shape.advance(&z.shape, seconds) };
        let wave = |lfo: &Lfo| if lfo.hz > 0.0 && self.time > lfo.delay { ((self.time - lfo.delay) * lfo.hz * TAU).sin() } else { 0.0 };
        let (slow, vibrato) = (wave(&z.lfo), wave(&z.vibrato));
        let force = z.fixed.1.map_or(velocity, |v| v as f32 / 127.0);
        let played = z.fixed.0.map_or(key, |k| k as f32);
        let semitones = (played - z.root) * z.scale + p.tune + shape * z.bends.0 + slow * z.lfo.pitch + vibrato * z.vibrato.pitch;
        // Un fichier abîmé peut demander n'importe quelle hauteur.
        let semitones = semitones.clamp(-120.0, 96.0);
        let step = 2f64.powf(semitones as f64 / 12.0) * z.rate as f64 / rate as f64;
        let goal = level * force * force * z.gain * 10f32.powf((slow * z.lfo.volume).clamp(-96.0, 12.0) / 20.0);
        let cut = (z.cutoff * 2f32.powf(shape * z.bends.1 + slow * z.lfo.cutoff - z.soft * (1.0 - force))).min(p.cutoff);
        let filtered = cut < 18_000f32.min(rate * 0.42);
        let (g, k) = if filtered { lowpass(cut, z.resonance, rate) } else { (0.0, 1.0) };
        let angle = (z.pan.clamp(-1.0, 1.0) + 1.0) * std::f32::consts::FRAC_PI_4;
        let (left, right) = (angle.cos() * std::f32::consts::SQRT_2, angle.sin() * std::f32::consts::SQRT_2);

        let turn = z.turn.1.saturating_sub(z.turn.0);
        let looping = turn > 1 && match z.looping {
            Loop::None => false,
            Loop::Always => true,
            Loop::Held => !released,
        };
        let (from, end) = z.span;
        // Au bord de la boucle, la courbe se lit de l'autre côté : le raccord ne s'entend pas.
        let at = |i: usize| {
            let i = if looping && i >= z.turn.1 { z.turn.0 + (i - z.turn.1) % turn } else { i };
            if i < end { z.data[i] as f32 } else { 0.0 }
        };
        let slope = (goal - self.gain) / l.len() as f32;
        for (l, r) in l.iter_mut().zip(r) {
            let i = from + self.pos as usize;
            if i >= end && !looping {
                return false;
            }
            let t = (self.pos.fract()) as f32;
            let (a, b, c, d) = (if i > from { at(i - 1) } else { 0.0 }, at(i), at(i + 1), at(i + 2));
            // Courbe d'Hermite entre quatre points.
            let (c1, c2, c3) = (0.5 * (c - a), a - 2.5 * b + 2.0 * c - 0.5 * d, 0.5 * (d - a) + 1.5 * (b - c));
            let mut x = (((c3 * t + c2) * t + c1) * t + b) / 32_768.0;
            if filtered {
                x = self.filter[0].low(x, g, k);
            }
            self.gain += slope;
            x *= self.gain;
            *l += x * left;
            *r += x * right;
            self.pos += step;
            if looping && from as f64 + self.pos >= z.turn.1 as f64 {
                self.pos -= ((from as f64 + self.pos - z.turn.1 as f64) / turn as f64).floor() * turn as f64 + turn as f64;
            }
        }
        level > 1e-5 || self.volume.step == Step::Delay || self.volume.step == Step::Attack
    }
}
