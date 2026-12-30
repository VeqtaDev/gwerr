//! Les voix : leur vie (attente, touche tenue, glissé) est commune ; leur timbre vient du synthé, de la FM ou
//! d'échantillons. Aucune allocation ici.
use crate::{
    fm::{FmParams, FmState},
    media::Shared,
    model::{SynthParams, Wave},
    sampler::{Grain, Patch, SamplerParams},
};
use std::{
    f32::consts::{PI, TAU},
    sync::Arc,
};

/// Ce qui donne son timbre à une piste jouée au clavier.
pub enum Tone {
    Synth(SynthParams),
    Fm(FmParams),
    Sampler(Arc<Patch>, SamplerParams),
}
impl Tone {
    /// La voix en cours peut-elle finir avec ce timbre-là ?
    pub fn carries_on(&self, before: &Tone) -> bool {
        match (self, before) {
            (Tone::Synth(_), Tone::Synth(_)) | (Tone::Fm(_), Tone::Fm(_)) => true,
            (Tone::Sampler(a, _), Tone::Sampler(b, _)) => Arc::ptr_eq(a, b),
            _ => false,
        }
    }
}

/// Un filtre à variable d'état.
#[derive(Clone, Copy, Default)]
pub struct Svf(f32, f32);
impl Svf {
    #[inline]
    pub fn low(&mut self, x: f32, g: f32, k: f32) -> f32 {
        let a = 1.0 / (1.0 + g * (g + k));
        let v3 = x - self.1;
        let v1 = a * self.0 + g * a * v3;
        let v2 = self.1 + g * v1;
        (self.0, self.1) = (2.0 * v1 - self.0, 2.0 * v2 - self.1);
        v2
    }
}
/// Les coefficients d'un passe-bas ; `resonance` de 0 à 1.
pub fn lowpass(cutoff: f32, resonance: f32, rate: f32) -> (f32, f32) {
    let cut = cutoff.clamp(20.0, (rate * 0.45).min(19_000.0));
    ((PI * cut / rate).tan(), 1.0 / (0.6 + resonance.clamp(0.0, 1.0) * 9.0))
}

const MOST_VOICES: usize = 7;
/// Le synthé à deux oscillateurs, dédoublés jusqu'à sept fois.
#[derive(Clone, Copy)]
struct Analog {
    level: f32,
    peaked: bool,
    /// L'enveloppe propre au filtre, quand il en a une.
    sweep: f32,
    phase: [(f32, f32); MOST_VOICES],
    sub: f32,
    noise: u32,
    time: f32,
    filter: [[Svf; 2]; 2],
}
impl Analog {
    fn new(seed: u64) -> Self {
        let mut noise = (seed as u32).wrapping_mul(0x9E37_79B9) | 1;
        // La première part toujours du même point : une basse attaque pareil à chaque note.
        let phase = std::array::from_fn(|i| if i == 0 { (0.0, 0.25) } else { (dice(&mut noise) * 0.5 + 0.5, dice(&mut noise) * 0.5 + 0.5) });
        Self { level: 0.0, peaked: false, sweep: 0.0, phase, sub: 0.0, noise, time: 0.0, filter: Default::default() }
    }

    fn run(&mut self, p: &SynthParams, key: f32, velocity: f32, released: bool, rate: f32, l: &mut [f32], r: &mut [f32]) -> bool {
        let seconds = 1.0 / rate;
        self.time += l.len() as f32 * seconds;
        let coef = |seconds: f32| 1.0 - (-1.0 / (seconds.max(0.0005) * rate)).exp();
        let attack = 1.0 / (p.attack.max(0.001) * rate);
        // Une exponentielle atteint 5 % en trois constantes de temps.
        let (decay, release, sweep) = (coef(p.decay / 3.0), coef(p.release / 3.0), coef(p.filter_decay / 3.0));
        let count = (p.voices.round() as usize).clamp(1, MOST_VOICES);
        let wobble = if p.vibrato > 0.0 { p.vibrato * ((self.time - 0.2) * 2.5).clamp(0.0, 1.0) * (self.time * 5.4 * TAU).sin() } else { 0.0 };
        let hz = 440.0 * 2f32.powf((key + wobble - 69.0) / 12.0);
        let mut set = [(0.0f32, 0.0f32, 0.0f32, 0.0f32); MOST_VOICES];
        for (i, s) in set[..count].iter_mut().enumerate() {
            let place = if count > 1 { i as f32 / (count - 1) as f32 * 2.0 - 1.0 } else { 0.0 };
            let own = hz * 2f32.powf(place * p.spread / 1200.0);
            let side = place * p.width * if i % 2 == 0 { 1.0 } else { -1.0 };
            *s = ((own / rate).min(0.45), (own * 2f32.powf(p.octave + p.detune / 1200.0) / rate).min(0.45), 1.0 - side.max(0.0), 1.0 + side.min(0.0));
        }
        let steady = 0.5 + 0.5 * velocity;
        let follow = if p.filter_decay > 0.0 { self.sweep } else { self.level };
        let (g, k) = lowpass(p.cutoff * 2f32.powf(p.env_amount * follow * steady), p.resonance, rate);
        let width = if p.pwm > 0.0 { 0.5 - 0.42 * p.pwm * (0.5 + 0.5 * (self.time * 0.9 * TAU).sin()) } else { 0.5 };
        let share = 1.0 / (count as f32).sqrt();
        let gain = velocity * 0.32;
        let push = 1.0 + p.drive * 11.0;
        let relief = gain * (1.0 + p.drive * 0.6) / (1.0 + p.drive * 2.2);
        let wide = count > 1 && p.width > 0.0;
        for (l, r) in l.iter_mut().zip(r) {
            if released {
                self.level -= self.level * release;
                if self.level < 0.0004 {
                    return false;
                }
            } else if !self.peaked {
                self.level += attack;
                if self.level >= 1.0 {
                    (self.level, self.peaked) = (1.0, true);
                }
            } else {
                self.level += (p.sustain - self.level) * decay;
            }
            if self.peaked { self.sweep -= self.sweep * sweep } else { self.sweep = self.level }
            let (mut x, mut y) = (0.0, 0.0);
            for (s, phase) in set[..count].iter().zip(&mut self.phase) {
                let v = osc(p.wave_a, phase.0, s.0, width) * (1.0 - p.mix) + osc(p.wave_b, phase.1, s.1, width) * p.mix;
                *phase = ((phase.0 + s.0).fract(), (phase.1 + s.1).fract());
                x += v * s.2;
                y += v * s.3;
            }
            (x, y) = (x * share, y * share);
            if p.sub > 0.0 {
                let v = (self.sub * TAU).sin() * p.sub;
                self.sub = (self.sub + set[0].0 * 0.5).fract();
                (x, y) = (x + v, y + v);
            }
            if p.noise > 0.0 {
                let v = dice(&mut self.noise) * p.noise;
                (x, y) = (x + v, y + v);
            }
            let mut shape = |ch: usize, x: f32| {
                let mut x = self.filter[ch][0].low(x, g, k);
                if p.steep {
                    x = self.filter[ch][1].low(x, g, 1.3);
                }
                if p.drive > 0.0 { (x * self.level * push).tanh() * relief } else { x * self.level * gain }
            };
            let a = shape(0, x);
            *l += a;
            *r += if wide { shape(1, y) } else { a };
        }
        true
    }
}

/// Entre −1 et 1.
fn dice(state: &mut u32) -> f32 {
    *state ^= *state << 13;
    *state ^= *state >> 17;
    *state ^= *state << 5;
    *state as f32 / u32::MAX as f32 * 2.0 - 1.0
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

/// `width` : la part haute d'un carré ; sa moyenne est retirée, sinon la pulsation pousserait la membrane.
fn osc(wave: Wave, t: f32, dt: f32, width: f32) -> f32 {
    match wave {
        Wave::Sine => (t * TAU).sin(),
        Wave::Triangle => 1.0 - 4.0 * (t - 0.5).abs(),
        Wave::Saw => 2.0 * t - 1.0 - blep(t, dt),
        Wave::Square => (if t < width { 1.0 } else { -1.0 }) + blep(t, dt) - blep((t + 1.0 - width).fract(), dt) + 1.0 - 2.0 * width,
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Life {
    Held,
    Released,
    Off,
}
#[derive(Clone, Copy)]
enum Body {
    Analog(Analog),
    Fm(FmState),
    Grain(Grain),
}

/// Réglages relus toutes les seize images, et à chaque événement.
const STRIDE: usize = 16;

pub struct SynthVoice {
    pub track: usize,
    pub pitch: u8,
    /// Le tour de la note : les zones d'un même coup ont le même.
    pub age: u64,
    /// Images avant le début de la note, dans le bloc en cours.
    pub wait: usize,
    /// Images avant le relâchement ; `None` : tant que la touche est tenue.
    pub hold: Option<u64>,
    velocity: f32,
    life: Life,
    body: Body,
    /// Coupée net par une autre note : images de fondu restantes.
    cut: Option<f32>,
    /// Hauteur jouée, en demi-tons : elle quitte `pitch` pendant un glissé.
    key: f32,
    /// Glissé en cours : arrivée, demi-tons par image, images restantes.
    slide: (f32, f32, u32),
    /// Glissé qui commence dans ce bloc : images à attendre, arrivée, durée.
    next: Option<(usize, f32, u32)>,
}

impl SynthVoice {
    pub fn silent() -> Self {
        Self { track: 0, pitch: 0, age: 0, wait: 0, hold: None, velocity: 0.0, life: Life::Off, body: Body::Fm(FmState::default()), cut: None, key: 0.0, slide: (0.0, 0.0, 0), next: None }
    }
    /// `zone` : celle de l'échantillonneur ; les autres timbres n'en ont pas.
    pub fn start(&mut self, tone: &Tone, zone: usize, track: usize, pitch: u8, velocity: f32, wait: usize, hold: Option<u64>, age: u64) {
        self.body = match (tone, &self.body) {
            // Une voix volée repart de son niveau actuel : pas de clic.
            (Tone::Synth(_), Body::Analog(a)) if self.life != Life::Off => Body::Analog(Analog { peaked: false, ..*a }),
            (Tone::Synth(_), _) => Body::Analog(Analog::new(age)),
            (Tone::Fm(_), _) => Body::Fm(FmState::default()),
            (Tone::Sampler(..), _) => Body::Grain(Grain::new(zone)),
        };
        (self.track, self.pitch, self.velocity, self.wait, self.hold, self.age) = (track, pitch, velocity, wait, hold, age);
        (self.key, self.slide, self.next, self.cut) = (pitch as f32, (0.0, 0.0, 0), None, None);
        self.life = Life::Held;
    }
    /// Glisse jusqu'à `goal` en `frames` images, après `wait` images du bloc.
    pub fn glide(&mut self, goal: f32, wait: usize, frames: u32) {
        self.next = Some((wait, goal, frames.max(1)));
    }
    pub fn active(&self) -> bool {
        self.life != Life::Off
    }
    pub fn releasing(&self) -> bool {
        self.life == Life::Released
    }
    pub fn release(&mut self) {
        if self.active() {
            (self.life, self.hold) = (Life::Released, None);
        }
    }
    pub fn kill(&mut self) {
        self.life = Life::Off;
    }
    /// La zone qu'elle joue, si elle en joue une.
    pub fn zone(&self) -> Option<usize> {
        match &self.body {
            Body::Grain(g) if self.active() => Some(g.zone),
            _ => None,
        }
    }
    pub fn choke(&mut self) {
        self.cut.get_or_insert(1.0);
    }

    pub fn render(&mut self, tone: &Tone, rate: f32, bend: f32, out_l: &mut [f32], out_r: &mut [f32]) {
        // La molette ne touche que les notes tenues au clavier.
        let bend = if self.hold.is_none() { bend } else { 0.0 };
        let n = out_l.len();
        let mut at = self.wait.min(n);
        self.wait -= at;
        if let Some(next) = &mut self.next {
            next.0 = next.0.saturating_sub(at);
        }
        let (mut l, mut r) = ([0.0f32; STRIDE], [0.0f32; STRIDE]);
        while at < n {
            let mut len = (n - at).min(STRIDE);
            match self.next {
                Some((0, goal, frames)) => {
                    self.slide = (goal, (goal - self.key) / frames as f32, frames);
                    self.next = None;
                }
                Some((wait, ..)) => len = len.min(wait),
                None => {}
            }
            match self.hold {
                Some(0) => self.release(),
                Some(h) => len = (len as u64).min(h) as usize,
                None => {}
            }
            if self.slide.2 > 0 {
                len = len.min(self.slide.2 as usize);
                self.slide.2 -= len as u32;
                self.key = if self.slide.2 == 0 { self.slide.0 } else { self.key + self.slide.1 * len as f32 };
            }
            let (l, r) = (&mut l[..len], &mut r[..len]);
            l.fill(0.0);
            r.fill(0.0);
            let (key, released) = (self.key + bend, self.life == Life::Released);
            let alive = match (&mut self.body, tone) {
                (Body::Analog(b), Tone::Synth(p)) => b.run(p, key, self.velocity, released, rate, l, r),
                (Body::Fm(b), Tone::Fm(p)) => b.run(p, key, self.velocity, released, rate, l, r),
                (Body::Grain(b), Tone::Sampler(patch, p)) => patch.zones.get(b.zone).is_some_and(|z| b.run(z, p, key, self.velocity, released, rate, l, r)),
                _ => false,
            };
            for (k, (a, b)) in l.iter().zip(r.iter()).enumerate() {
                let fade = self.cut.map_or(1.0, |c| (c - k as f32 / (0.005 * rate)).max(0.0));
                out_l[at + k] += a * fade;
                out_r[at + k] += b * fade;
            }
            if let Some(c) = &mut self.cut {
                *c -= len as f32 / (0.005 * rate);
            }
            if !alive || self.cut.is_some_and(|c| c <= 0.0) {
                self.life = Life::Off;
                return;
            }
            if let Some(next) = &mut self.next {
                next.0 -= len;
            }
            if let Some(h) = &mut self.hold {
                *h -= len as u64;
            }
            at += len;
        }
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
