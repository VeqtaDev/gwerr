//! Les instruments d'usine : piano, guitares, cordes, voix… calculés par des modèles physiques, donc rien à télécharger
//! et aucune licence à respecter. Chacun se calcule la première fois qu'on le demande, puis reste en mémoire.
//!
//! Trois recettes : des modes qui résonnent (piano, marimba), une corde qui boucle sur elle-même (guitares, basses),
//! et un spectre élargi puis retourné en son (PADsynth : cordes, voix, orgue), qui boucle sans raccord.
use crate::sampler::{Env, Lfo, Loop, Patch, Zone};
use std::{
    f32::consts::{PI, TAU},
    sync::{Arc, OnceLock},
};

/// Le nom sous lequel un projet les désigne.
pub const FONT: &str = "gwerr";
const RATE: f32 = 44_100.0;
const COUNT: usize = 21;
static SHELF: [OnceLock<Arc<Patch>>; COUNT] = [const { OnceLock::new() }; COUNT];

pub fn patch(program: u16) -> Option<Arc<Patch>> {
    SHELF.get(program as usize).map(|cell| cell.get_or_init(|| Arc::new(Patch { zones: make(program) })).clone())
}

fn hertz(key: f32) -> f32 {
    440.0 * 2f32.powf((key - 69.0) / 12.0)
}
fn key_of(hz: f32) -> f32 {
    69.0 + 12.0 * (hz / 440.0).log2()
}

/// Hasard reproductible, entre 0 et 1.
struct Dice(u32);
impl Dice {
    fn next(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0 as f32 / u32::MAX as f32
    }
    fn noise(&mut self) -> f32 {
        self.next() * 2.0 - 1.0
    }
}

/// Un son calculé à une hauteur, en stéréo.
struct Take {
    root: f32,
    sides: [Vec<f32>; 2],
    looping: bool,
}

/// Ce que toutes les zones d'un instrument ont en commun.
#[derive(Clone, Copy)]
struct Feel {
    level: f32,
    env: Env,
    cutoff: f32,
    soft: f32,
    shape: Env,
    open: f32,
    lfo: Lfo,
    vibrato: Lfo,
}
impl Feel {
    fn new(level: f32, release: f32) -> Self {
        Self { level, env: Env { release, ..Env::FLAT }, cutoff: 20_000.0, soft: 0.0, shape: Env::FLAT, open: 0.0, lfo: Lfo::default(), vibrato: Lfo::default() }
    }
}

/// La force entendue : la fenêtre de 60 ms la plus forte, graves en retrait comme à l'oreille.
fn loudness(take: &Take) -> f32 {
    let (mut heard, mut low) = (0.0f32, [0.0f32; 2]);
    let window = (RATE * 0.06) as usize;
    for (a, b) in take.sides[0].chunks(window).zip(take.sides[1].chunks(window)).take(25) {
        let mut sum = 0.0;
        for (side, x) in [a, b].into_iter().enumerate() {
            for v in x {
                low[side] += (v - low[side]) * 0.03;
                sum += (v - low[side] * 0.75).powi(2);
            }
        }
        heard = heard.max((sum / (2 * a.len()) as f32).sqrt());
    }
    heard.max(1e-6)
}

/// Range chaque prise sur les touches les plus proches de la sienne, toutes à la même force.
fn spread(takes: Vec<Take>, feel: Feel) -> Vec<Zone> {
    let roots: Vec<f32> = takes.iter().map(|t| t.root).collect();
    let mut zones = Vec::with_capacity(takes.len() * 2);
    for (i, take) in takes.into_iter().enumerate() {
        let low = if i == 0 { 0 } else { ((roots[i - 1] + roots[i]) / 2.0).floor() as u8 + 1 };
        let high = roots.get(i + 1).map_or(127, |next| ((roots[i] + next) / 2.0).floor() as u8);
        let force = loudness(&take);
        let peak = take.sides.iter().flatten().fold(1e-6f32, |m, x| m.max(x.abs()));
        for (side, x) in take.sides.iter().enumerate() {
            let data: Vec<i16> = x.iter().map(|v| (v / peak * 32_000.0) as i16).collect();
            let n = data.len();
            zones.push(Zone {
                keys: (low, high),
                vels: (0, 127),
                data: Arc::new(data),
                span: (0, n),
                turn: (0, n),
                looping: if take.looping { Loop::Always } else { Loop::None },
                rate: RATE,
                root: take.root,
                scale: 1.0,
                fixed: (None, None),
                gain: feel.level * peak / force * 0.1 * std::f32::consts::FRAC_1_SQRT_2,
                pan: side as f32 * 2.0 - 1.0,
                env: feel.env,
                shape: feel.shape,
                bends: (0.0, feel.open),
                soft: feel.soft,
                cutoff: feel.cutoff,
                resonance: 0.012,
                lfo: feel.lfo,
                vibrato: feel.vibrato,
                class: 0,
            });
        }
    }
    zones
}

/* ---------- Des modes qui résonnent ---------- */

/// Fréquence, force, secondes pour perdre 60 dB, place de −1 à 1.
type Mode = (f32, f32, f32, f32);

pub fn ring(seconds: f32, modes: &[Mode]) -> [Vec<f32>; 2] {
    let n = (seconds * RATE) as usize;
    let mut sides = [vec![0.0f32; n], vec![0.0f32; n]];
    for &(hz, force, t60, place) in modes.iter().filter(|m| m.0 < RATE * 0.44 && m.0 > 10.0) {
        let w = (TAU * hz / RATE) as f64;
        let fall = 10f64.powf(-3.0 / (t60 as f64 * RATE as f64));
        let (a, b) = (2.0 * fall * w.cos(), -fall * fall);
        // Deux valeurs suffisent à lancer une sinusoïde amortie, qui part de zéro.
        let (mut y1, mut y2) = (0.0f64, -(force as f64) * w.sin() / fall);
        let lasts = ((t60 * 1.6 * RATE) as usize).min(n);
        let angle = (place + 1.0) * PI / 4.0;
        let (l, r) = (angle.cos() * 1.414, angle.sin() * 1.414);
        let [left, right] = &mut sides;
        for (x, y) in left[..lasts].iter_mut().zip(&mut right[..lasts]) {
            let v = a * y1 + b * y2;
            (y1, y2) = (v, y1);
            *x += v as f32 * l;
            *y += v as f32 * r;
        }
    }
    sides
}
/// Un souffle court, filtré : le marteau, la mailloche, l'ongle.
fn knock(sides: &mut [Vec<f32>; 2], force: f32, hz: f32, seconds: f32, dice: &mut Dice) {
    let k = 1.0 - (-TAU * hz / RATE).exp();
    for side in sides {
        let (mut a, mut b) = (0.0, 0.0);
        for (i, x) in side.iter_mut().take((seconds * 6.0 * RATE) as usize).enumerate() {
            let t = i as f32 / RATE;
            a += (dice.noise() - a) * k;
            b += (a - b) * k;
            *x += b * force * (-t / seconds).exp() * (t / 0.0008).min(1.0);
        }
    }
}
/// La fin d'une prise coupée descend doucement.
fn settle(sides: &mut [Vec<f32>; 2], share: f32) {
    for side in sides {
        let n = side.len();
        let from = (n as f32 * (1.0 - share)) as usize;
        for (i, x) in side[from..].iter_mut().enumerate() {
            let t = i as f32 / (n - from) as f32;
            *x *= (1.0 - t) * (1.0 - t);
        }
    }
}

fn piano_take(key: f32) -> Take {
    let mut dice = Dice(0x51_7c_c1 + key as u32 * 7_919);
    let f0 = hertz(key);
    // La raideur de la corde écarte ses harmoniques, surtout dans l'aigu.
    let stiff = 2.2e-4 * 2f32.powf(((key - 48.0) / 11.0).max(-0.5));
    let lasts = (15.0 * 2f32.powf(-(key - 30.0) / 21.0)).clamp(0.7, 16.0);
    let hammer = 1_500.0 + f0 * 1.9;
    let mut modes: Vec<Mode> = Vec::new();
    for n in 1..90 {
        let n = n as f32;
        let hz = n * f0 * (1.0 + stiff * n * n).sqrt();
        if hz > 16_000.0 {
            break;
        }
        // Le marteau frappe au huitième de la corde ; la table d'harmonie rend mal les graves extrêmes.
        let force = ((n * PI * 0.121).sin().abs() + 0.06) / n.powf(0.62) * (-hz / hammer).exp() * (hz * hz / (hz * hz + 75.0 * 75.0)) * (0.75 + 0.5 * dice.next());
        let t = lasts / (1.0 + 0.3 * (n - 1.0).powf(1.05));
        let place = dice.noise() * 0.45;
        // Deux ou trois cordes à peine désaccordées : l'attaque s'éteint vite, la résonance reste et respire.
        let drift = 2f32.powf(dice.noise() * 0.55 / 1200.0);
        modes.push((hz, force * 0.72, t * 0.42, place));
        modes.push((hz * drift, force * 0.36, t * 1.35, -place));
        if key > 34.0 {
            modes.push((hz / drift, force * 0.2, t * 0.95, place * 0.4));
        }
    }
    for (hz, force) in [(88.0, 0.05), (131.0, 0.06), (203.0, 0.05), (322.0, 0.035)] {
        modes.push((hz, force, 0.22, dice.noise() * 0.6));
    }
    let mut sides = ring((lasts * 0.8).clamp(1.2, 8.0), &modes);
    knock(&mut sides, 0.35 + (key - 60.0).max(0.0) * 0.012, 900.0 + key * 14.0, 0.006, &mut dice);
    settle(&mut sides, 0.35);
    Take { root: key, sides, looping: false }
}
fn grand() -> Vec<Zone> {
    let takes = (0..16).map(|i| piano_take(24.0 + i as f32 * 5.5)).collect();
    spread(takes, Feel { cutoff: 13_000.0, soft: 3.0, ..Feel::new(1.7, 0.5) })
}

/// Une lame ou une languette : ses modes, en multiples de la note.
fn bars(range: (f32, f32, f32), modes: impl Fn(f32) -> Vec<(f32, f32, f32)>, tap: (f32, f32, f32), feel: Feel) -> Vec<Zone> {
    let (mut key, end, by) = range;
    let mut takes = Vec::new();
    while key <= end {
        let mut dice = Dice(0x2f_61 + key as u32 * 104_729);
        let f0 = hertz(key);
        let list: Vec<Mode> = modes(key).into_iter().map(|(ratio, force, t)| (f0 * ratio, force, t, dice.noise() * 0.3)).collect();
        let longest = list.iter().fold(0.0f32, |m, x| m.max(x.2));
        let mut sides = ring((longest * 1.05).min(7.0), &list);
        knock(&mut sides, tap.0, tap.1, tap.2, &mut dice);
        settle(&mut sides, 0.3);
        takes.push(Take { root: key, sides, looping: false });
        key += by;
    }
    spread(takes, feel)
}

/* ---------- Une corde qui boucle ---------- */

#[derive(Clone, Copy)]
struct Str {
    /// Où on la pince, de 0 à 0,5.
    pluck: f32,
    /// L'éclat du doigt ou du médiator, en hertz.
    bright: f32,
    /// Part de bruit dans l'attaque.
    grit: f32,
    /// Secondes pour perdre 60 dB, à la hauteur de la 60.
    lasts: f32,
    /// À quel point les aigus s'éteignent avant le reste.
    damp: f32,
    /// Où le micro écoute la corde ; 0 : la caisse, pas un micro.
    pickup: f32,
}
fn string(key: f32, s: Str, body: &[(f32, f32, f32)], side: u32) -> Vec<f32> {
    let mut dice = Dice(0x9e_37 + key as u32 * 1_299_709 + side * 77);
    let f0 = hertz(key) * 2f32.powf(if side == 0 { -0.35 } else { 0.35 } / 1200.0);
    let period = RATE / f0;
    let lasts = s.lasts * 2f32.powf(-(key - 60.0) / 26.0);
    let damp = (s.damp * 196.0 / f0).clamp(0.004, 0.5);
    let keep = 10f32.powf(-3.0 * period / (lasts * RATE));
    // Le tour de boucle : des images entières, une fraction, et le retard du filtre.
    let whole = ((period - damp - 0.5).floor() as usize).max(2);
    let part = period - damp - whole as f32;
    let all = (1.0 - part) / (1.0 + part);
    // L'attaque : une impulsion adoucie et un peu de bruit, pincées à un endroit de la corde.
    let k = 1.0 - (-TAU * s.bright / RATE).exp();
    let (mut a, mut b) = (0.0f32, 0.0f32);
    let raw: Vec<f32> = (0..whole).map(|i| {
        let x = if i == 0 { (whole as f32).sqrt() } else { 0.0 } + dice.noise() * s.grit;
        a += (x - a) * k;
        b += (a - b) * k;
        b
    }).collect();
    let at = ((whole as f32 * s.pluck * if side == 0 { 1.0 } else { 0.93 }) as usize).max(1);
    let mut line: Vec<f32> = (0..whole).map(|i| raw[i] - raw[(i + whole - at) % whole]).collect();
    let mean = line.iter().sum::<f32>() / whole as f32;
    line.iter_mut().for_each(|x| *x -= mean);
    let n = ((lasts * 0.9).clamp(0.6, 7.0) * RATE) as usize;
    let (mut i, mut last, mut memory) = (0, 0.0f32, (0.0f32, 0.0f32));
    let mut out: Vec<f32> = (0..n).map(|_| {
        let x = line[i];
        let soft = (x * (1.0 - damp) + last * damp) * keep;
        last = x;
        let y = all * soft + memory.0 - all * memory.1;
        memory = (soft, y);
        line[i] = y;
        i = (i + 1) % whole;
        x
    }).collect();
    if s.pickup > 0.0 {
        let late = ((period * s.pickup) as usize).max(1);
        for i in (late..n).rev() {
            out[i] -= out[i - late] * 0.85;
        }
    }
    if !body.is_empty() {
        let dry = out.clone();
        for &(hz, force, q) in body {
            let hz = hz * if side == 0 { 1.0 } else { 1.035 };
            let w = TAU * hz / RATE;
            let r = (-w / (2.0 * q)).exp();
            let (c1, c2, gain) = (2.0 * r * w.cos(), -r * r, (1.0 - r) * force);
            let (mut y1, mut y2) = (0.0f32, 0.0f32);
            for (o, x) in out.iter_mut().zip(&dry) {
                let y = c1 * y1 + c2 * y2 + x * gain;
                (y1, y2) = (y, y1);
                *o += y;
            }
        }
    }
    out
}
fn strings(range: (f32, f32, f32), s: Str, body: &[(f32, f32, f32)], feel: Feel) -> Vec<Zone> {
    let (mut key, end, by) = range;
    let mut takes = Vec::new();
    while key <= end {
        let mut sides = [string(key, s, body, 0), string(key, s, body, 1)];
        settle(&mut sides, 0.3);
        takes.push(Take { root: key, sides, looping: false });
        key += by;
    }
    spread(takes, feel)
}
const GUITAR: [(f32, f32, f32); 5] = [(102.0, 2.2, 14.0), (204.0, 1.9, 16.0), (392.0, 1.2, 14.0), (560.0, 0.7, 12.0), (1_020.0, 0.5, 8.0)];
const FIDDLE: [(f32, f32, f32); 5] = [(275.0, 2.4, 12.0), (460.0, 2.2, 12.0), (720.0, 1.4, 10.0), (1_180.0, 1.0, 8.0), (2_600.0, 0.8, 4.0)];
const DOUBLE: [(f32, f32, f32); 4] = [(62.0, 2.2, 9.0), (104.0, 2.4, 10.0), (190.0, 1.4, 9.0), (420.0, 0.7, 7.0)];

/* ---------- Un spectre élargi ---------- */

const SIZE: usize = 1 << 17;

/// Transformée rapide, sur place : parties réelles et imaginaires.
fn fourier(re: &mut [f32], im: &mut [f32]) {
    let n = re.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j |= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    let mut len = 2;
    while len <= n {
        let half = len / 2;
        let turns: Vec<(f32, f32)> = (0..half).map(|k| { let a = std::f64::consts::TAU * k as f64 / len as f64; (a.cos() as f32, a.sin() as f32) }).collect();
        for from in (0..n).step_by(len) {
            for (k, &(c, s)) in turns.iter().enumerate() {
                let (a, b) = (from + k, from + k + half);
                let (x, y) = (re[b] * c - im[b] * s, re[b] * s + im[b] * c);
                (re[b], im[b]) = (re[a] - x, im[a] - y);
                (re[a], im[a]) = (re[a] + x, im[a] + y);
            }
        }
        len *= 2;
    }
}

/// `partials` : rang (pas forcément entier), force. `blur` : la largeur de chaque harmonique, en cents ; `air` : un souffle sous le tout.
fn pad_take(key: f32, partials: &[(f32, f32)], blur: f32, colour: impl Fn(f32) -> f32, air: f32) -> Take {
    let mut dice = Dice(0x7f_4a_7c + key as u32 * 15_485_863);
    let bin = RATE / SIZE as f32;
    // La note tombe pile sur une case : ses harmoniques aussi, et la boucle est parfaite.
    let f0 = (hertz(key) / bin).round() * bin;
    let mut force = vec![0.0f32; SIZE / 2];
    for &(rank, level) in partials {
        let hz = f0 * rank;
        if hz > 17_500.0 {
            continue;
        }
        let level = level * colour(hz);
        let width = (2f32.powf(blur / 1200.0) - 1.0) * f0 * rank.powf(0.9) / bin;
        let at = (hz / bin).round();
        if width < 0.6 {
            force[at as usize] += level * 1.8;
            continue;
        }
        let reach = (width * 3.0).ceil();
        for i in -reach as i32..=reach as i32 {
            let k = at as i32 + i;
            if k > 0 && (k as usize) < force.len() {
                let x = i as f32 / width;
                force[k as usize] += level * (-x * x).exp() / width.sqrt();
            }
        }
    }
    if air > 0.0 {
        let step = (f0 / bin).max(1.0);
        for (k, f) in force.iter_mut().enumerate().skip(40) {
            let hz = k as f32 * bin;
            *f += air * colour(hz) / step.sqrt() * (hz / 900.0).min(1.0) * (-hz / 7_000.0).exp();
        }
    }
    // Deux tirages de phases : un pour chaque oreille, calculés d'un coup.
    let (mut re, mut im) = (vec![0.0f32; SIZE], vec![0.0f32; SIZE]);
    for (k, &f) in force.iter().enumerate().skip(1).filter(|(_, f)| **f > 1e-7) {
        let (a, b) = (dice.next() * TAU, dice.next() * TAU);
        let (l, r) = ((a.cos() * f, a.sin() * f), (b.cos() * f, b.sin() * f));
        (re[k], im[k]) = (l.0 - r.1, l.1 + r.0);
        (re[SIZE - k], im[SIZE - k]) = (l.0 + r.1, r.0 - l.1);
    }
    fourier(&mut re, &mut im);
    Take { root: key_of(f0), sides: [re, im], looping: true }
}
fn pads(range: (f32, f32, f32), take: impl Fn(f32) -> Take, feel: Feel) -> Vec<Zone> {
    let (from, end, by) = range;
    let n = ((end - from) / by) as usize + 1;
    spread((0..n).map(|i| take(from + i as f32 * by)).collect(), feel)
}
fn harmonics(slope: f32) -> Vec<(f32, f32)> {
    (1..160).map(|n| (n as f32, (n as f32).powf(-slope))).collect()
}
/// Des bosses autour de quelques fréquences : (hertz, largeur, décibels).
fn formants(hz: f32, list: &[(f32, f32, f32)], floor: f32) -> f32 {
    list.iter().map(|(at, width, db)| 10f32.powf(db / 20.0) / (1.0 + ((hz - at) / width).powi(2))).sum::<f32>() + floor
}

/* ---------- La liste ---------- */

fn make(program: u16) -> Vec<Zone> {
    let slow = |attack: f32, release: f32| Env { attack, release, ..Env::FLAT };
    match program {
        0 => grand(),
        1 => grand().into_iter().map(|z| Zone { cutoff: 1_900.0, soft: 1.8, gain: z.gain * 1.25, env: Env { attack: 0.006, release: 0.7, ..z.env }, ..z }).collect(),
        // Un orgue à tirettes, et sa cabine qui tourne.
        2 => pads((36.0, 96.0, 6.0), |k| pad_take(k, &[(0.5, 0.75), (1.0, 1.0), (1.5, 0.6), (2.0, 0.62), (3.0, 0.42), (4.0, 0.36), (5.0, 0.12), (6.0, 0.16), (8.0, 0.22)], 0.0, |hz| 1.0 / (1.0 + (hz / 5_200.0).powi(2)), 0.0), Feel { env: slow(0.006, 0.09), lfo: Lfo { delay: 0.0, hz: 6.3, pitch: 0.07, volume: 1.1, cutoff: 0.0 }, ..Feel::new(1.0, 0.09) }),
        // Trois anches par note, dont deux à côté : le vibrato des bals musette.
        3 => pads((41.0, 95.0, 6.0), |k| {
            let reed: Vec<(f32, f32)> = (1..70).flat_map(|n| { let n = n as f32; let f = n.powf(-0.85) * if n as i32 % 2 == 0 { 0.7 } else { 1.0 }; [(n, f), (n * 2f32.powf(13.0 / 1200.0), f * 0.7), (n * 2f32.powf(-11.0 / 1200.0), f * 0.6)] }).collect();
            pad_take(k, &reed, 0.0, |hz| formants(hz, &[(620.0, 400.0, 0.0), (1_700.0, 700.0, -4.0), (3_300.0, 900.0, -11.0)], 0.04), 0.004)
        }, Feel { env: slow(0.035, 0.16), ..Feel::new(0.9, 0.16) }),
        4 => strings((40.0, 88.0, 4.0), Str { pluck: 0.24, bright: 1_700.0, grit: 0.22, lasts: 3.4, damp: 0.24, pickup: 0.0 }, &GUITAR, Feel { cutoff: 9_000.0, soft: 2.4, ..Feel::new(1.45, 0.35) }),
        5 => strings((40.0, 88.0, 4.0), Str { pluck: 0.14, bright: 6_000.0, grit: 0.3, lasts: 5.0, damp: 0.055, pickup: 0.0 }, &GUITAR, Feel { cutoff: 14_000.0, soft: 2.4, ..Feel::new(1.25, 0.4) }),
        6 => strings((28.0, 67.0, 3.0), Str { pluck: 0.2, bright: 1_500.0, grit: 0.12, lasts: 5.5, damp: 0.13, pickup: 0.16 }, &[], Feel { cutoff: 5_000.0, soft: 2.2, ..Feel::new(1.8, 0.25) }),
        7 => strings((28.0, 67.0, 3.0), Str { pluck: 0.33, bright: 700.0, grit: 0.35, lasts: 1.9, damp: 0.4, pickup: 0.0 }, &DOUBLE, Feel { cutoff: 4_200.0, soft: 2.0, ..Feel::new(2.0, 0.3) }),
        8 => strings((30.0, 98.0, 4.0), Str { pluck: 0.42, bright: 2_600.0, grit: 0.1, lasts: 5.0, damp: 0.11, pickup: 0.0 }, &[(160.0, 1.0, 8.0), (310.0, 0.8, 8.0), (640.0, 0.5, 6.0)], Feel { cutoff: 9_000.0, soft: 2.0, ..Feel::new(1.35, 1.6) }),
        // Un pupitre de cordes : chaque harmonique floue comme douze archets, colorée par la caisse.
        9 => pads((31.0, 97.0, 6.0), |k| pad_take(k, &harmonics(1.0), 24.0, |hz| formants(hz, &[(290.0, 130.0, 0.0), (480.0, 200.0, 1.0), (980.0, 500.0, -3.0), (2_700.0, 1_300.0, -4.0)], 0.08) * (-hz / 9_000.0).exp(), 0.012), Feel { env: slow(0.16, 0.75), cutoff: 7_500.0, soft: 1.6, vibrato: Lfo { delay: 0.3, hz: 5.3, pitch: 0.05, ..Lfo::default() }, ..Feel::new(1.05, 0.75) }),
        10 => strings((36.0, 96.0, 4.0), Str { pluck: 0.3, bright: 1_900.0, grit: 0.5, lasts: 0.85, damp: 0.3, pickup: 0.0 }, &FIDDLE, Feel { cutoff: 7_000.0, soft: 2.2, ..Feel::new(1.8, 0.35) }),
        11 => pads((41.0, 89.0, 6.0), |k| {
            let low = k < 56.0;
            pad_take(k, &harmonics(0.75), 30.0, move |hz| if low { formants(hz, &[(640.0, 90.0, 0.0), (1_060.0, 110.0, -4.0), (2_600.0, 180.0, -15.0), (3_100.0, 220.0, -17.0)], 0.012) } else { formants(hz, &[(840.0, 110.0, 0.0), (1_190.0, 130.0, -3.0), (2_850.0, 200.0, -17.0), (3_900.0, 260.0, -20.0)], 0.012) }, 0.015)
        }, Feel { env: slow(0.22, 0.9), vibrato: Lfo { delay: 0.4, hz: 4.9, pitch: 0.06, ..Lfo::default() }, ..Feel::new(0.95, 0.9) }),
        12 => pads((41.0, 89.0, 6.0), |k| pad_take(k, &harmonics(1.15), 26.0, |hz| formants(hz, &[(370.0, 130.0, 0.0), (780.0, 130.0, -9.0), (2_650.0, 220.0, -28.0)], 0.02), 0.02), Feel { env: slow(0.18, 0.8), vibrato: Lfo { delay: 0.4, hz: 4.7, pitch: 0.06, ..Lfo::default() }, ..Feel::new(1.0, 0.8) }),
        // Le timbre s'ouvre avec le souffle.
        13 => pads((36.0, 90.0, 6.0), |k| pad_take(k, &harmonics(0.42), 11.0, |hz| formants(hz, &[(620.0, 500.0, 0.0), (1_400.0, 900.0, -1.0)], 0.25) / (1.0 + (hz / 3_800.0).powi(2)), 0.006), Feel { env: slow(0.035, 0.22), cutoff: 900.0, soft: 1.2, open: 2.7, shape: Env { delay: 0.0, attack: 0.07, hold: 0.02, decay: 1.6, sustain: 0.62, release: 0.4 }, vibrato: Lfo { delay: 0.45, hz: 5.2, pitch: 0.06, ..Lfo::default() }, ..Feel::new(1.0, 0.22) }),
        14 => pads((55.0, 97.0, 6.0), |k| pad_take(k, &[(1.0, 1.0), (2.0, 0.42), (3.0, 0.2), (4.0, 0.075), (5.0, 0.04), (6.0, 0.018)], 3.0, |_| 1.0, 0.09), Feel { env: slow(0.055, 0.18), soft: 0.6, cutoff: 9_000.0, vibrato: Lfo { delay: 0.35, hz: 5.1, pitch: 0.13, volume: 0.0, cutoff: 0.0 }, lfo: Lfo { delay: 0.35, hz: 5.1, volume: 0.9, ..Lfo::default() }, ..Feel::new(0.95, 0.18) }),
        15 => bars((36.0, 96.0, 5.0), |k| { let t = 1.5 * 2f32.powf(-(k - 48.0) / 16.0); vec![(1.0, 1.0, t), (3.93, 0.3, t * 0.28), (9.5, 0.12, t * 0.1), (1.003, 0.25, t * 1.1)] }, (1.1, 900.0, 0.005), Feel { cutoff: 11_000.0, soft: 2.2, ..Feel::new(1.7, 1.2) }),
        16 => bars((41.0, 96.0, 5.0), |k| { let t = 6.5 * 2f32.powf(-(k - 60.0) / 24.0); vec![(1.0, 1.0, t), (1.0015, 0.3, t * 0.8), (4.0, 0.22, t * 0.35), (10.2, 0.06, t * 0.1)] }, (0.25, 1_500.0, 0.004), Feel { lfo: Lfo { delay: 0.0, hz: 5.0, volume: 1.8, ..Lfo::default() }, cutoff: 12_000.0, soft: 2.0, ..Feel::new(1.35, 1.0) }),
        17 => bars((48.0, 96.0, 5.0), |k| { let t = 2.4 * 2f32.powf(-(k - 60.0) / 20.0); vec![(1.0, 1.0, t), (1.002, 0.35, t * 0.7), (5.9, 0.16, t * 0.22), (16.4, 0.05, t * 0.08), (2.0, 0.07, t * 0.5)] }, (0.7, 2_200.0, 0.003), Feel { cutoff: 9_000.0, soft: 1.8, ..Feel::new(1.6, 1.1) }),
        18 => bars((55.0, 103.0, 5.0), |k| { let t = 4.2 * 2f32.powf(-(k - 72.0) / 22.0); vec![(1.0, 0.8, t), (1.0012, 0.3, t * 0.8), (2.0, 0.24, t * 0.6), (3.01, 0.18, t * 0.4), (5.4, 0.15, t * 0.25), (8.9, 0.07, t * 0.12)] }, (0.35, 5_000.0, 0.002), Feel::new(1.25, 1.8)),
        19 => pads((36.0, 96.0, 6.0), |k| pad_take(k, &[(1.0, 1.0), (2.0, 0.7), (3.0, 0.22), (4.0, 0.5), (6.0, 0.25), (8.0, 0.3), (12.0, 0.14), (16.0, 0.12), (24.0, 0.05)], 14.0, |hz| (-hz / 7_000.0).exp(), 0.02), Feel { env: slow(0.5, 2.2), ..Feel::new(1.0, 2.2) }),
        20 => strings((40.0, 88.0, 4.0), Str { pluck: 0.17, bright: 4_200.0, grit: 0.2, lasts: 7.5, damp: 0.05, pickup: 0.27 }, &[], Feel { cutoff: 7_500.0, soft: 1.8, ..Feel::new(1.35, 0.25) }),
        _ => Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sampler::{Grain, SamplerParams};

    /// La hauteur jouée, par autocorrélation affinée.
    fn pitch(x: &[f32], near: f32, rate: f32) -> f32 {
        let score = |lag: f32| {
            let (i, t) = (lag as usize, lag.fract());
            x[..x.len() - i - 2].iter().enumerate().map(|(n, v)| v * (x[n + i] * (1.0 - t) + x[n + i + 1] * t)).sum::<f32>()
        };
        let best = (-60..=60).map(|c| rate / (near * 2f32.powf(c as f32 / 1200.0))).max_by(|a, b| score(*a).total_cmp(&score(*b))).unwrap();
        rate / best
    }

    #[test]
    fn every_instrument_sounds_in_tune_on_every_key() {
        for program in 0..COUNT as u16 {
            let p = patch(program).unwrap();
            for key in [40u8, 55, 60, 67, 79] {
                let near = hertz(key as f32);
                let mut out = vec![0.0f32; 24_000];
                let zones: Vec<usize> = p.matching(key, 0.8).collect();
                assert_eq!(zones.len(), 2, "{program} touche {key}");
                for zone in zones {
                    let mut g = Grain::new(zone);
                    for part in out.chunks_mut(16) {
                        let mut r = [0.0; 16];
                        let n = part.len();
                        g.run(&p.zones[zone], &SamplerParams { attack: 0.0, release: 1.0, cutoff: 20_000.0, tune: 0.0 }, key as f32, 0.8, false, 48_000.0, part, &mut r[..n]);
                    }
                }
                let peak = out.iter().fold(0.0f32, |m, x| m.max(x.abs()));
                assert!((0.02..1.2).contains(&peak), "{program} touche {key} : crête {peak}");
                let cents = 1200.0 * (pitch(&out[4_800..14_400], near, 48_000.0) / near).log2();
                assert!(cents.abs() < 14.0, "{program} touche {key} : {cents} cents");
            }
        }
        assert!(patch(COUNT as u16).is_none());
    }
}
