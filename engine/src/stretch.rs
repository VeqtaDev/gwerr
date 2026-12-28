//! Étirer un son sans toucher à sa hauteur, ou changer sa hauteur sans toucher à sa durée.
//! Le son est relu par grains ; chacun part de l'endroit qui ressemble le plus à la suite du précédent (WSOLA).
//! Tout se calcule en jouant, sans allocation : bouger un réglage ne fait rien attendre.
use crate::media::Sample;

/// En secondes : durée d'un grain, fondu entre deux grains, distance de recherche de chaque côté.
const GRAIN: f64 = 0.045;
const FADE: f64 = 0.010;
const SEEK: f64 = 0.012;
/// La recherche regarde d'abord un point sur quatre, puis affine.
const COARSE: isize = 4;

/// Ce qui désigne un clip en train de jouer : piste, début, décalage, son.
pub type Key = (usize, u64, u64, usize);

#[derive(Clone, Copy)]
pub struct Stretcher {
    pub key: Option<Key>,
    /// Dernier bloc où il a servi : le plus ancien est repris quand il en manque un.
    pub seen: u64,
    turn: i64,
    /// Où le grain en cours et le précédent commencent dans le fichier.
    now: f64,
    before: f64,
}

impl Stretcher {
    pub fn idle() -> Self {
        Self { key: None, seen: 0, turn: i64::MIN / 2, now: 0.0, before: 0.0 }
    }

    /// Celui qui suit déjà ce clip, sinon le plus ancien, remis à neuf.
    pub fn pick(all: &mut [Self], key: Key, turn: u64) -> &mut Self {
        let i = all.iter().position(|s| s.key == Some(key)).unwrap_or_else(|| {
            let i = (0..all.len()).min_by_key(|&i| all[i].seen).unwrap_or(0);
            all[i] = Self { key: Some(key), ..Self::idle() };
            i
        });
        all[i].seen = turn;
        &mut all[i]
    }

    /// L'image à `at` dans le son étiré ; `speed` : ce que le fichier avance quand le son étiré avance de 1.
    #[inline]
    pub fn frame(&mut self, s: &Sample, at: f64, speed: f64) -> (f32, f32) {
        let grain = (GRAIN * s.rate as f64).round();
        let turn = (at / grain).floor() as i64;
        if turn != self.turn {
            self.before = if turn == self.turn + 1 { self.now } else { (turn - 1) as f64 * grain * speed };
            self.now = if turn <= 0 { 0.0 } else { align(s, self.before + grain, turn as f64 * grain * speed) };
            self.turn = turn;
        }
        let t = at - turn as f64 * grain;
        let a = read(s, self.now + t);
        let fade = FADE * s.rate as f64;
        if turn <= 0 || t >= fade {
            return a;
        }
        let (b, f) = (read(s, self.before + grain + t), (t / fade) as f32);
        (b.0 + (a.0 - b.0) * f, b.1 + (a.1 - b.1) * f)
    }
}

fn read(s: &Sample, pos: f64) -> (f32, f32) {
    if pos < 0.0 { (0.0, 0.0) } else { s.at(pos) }
}

/// Près de `goal`, l'endroit du fichier qui prolonge le mieux ce qui se joue à `next`.
fn align(s: &Sample, next: f64, goal: f64) -> f64 {
    let (from, near) = (next.round() as isize, goal.round() as isize);
    let (fade, seek) = ((FADE * s.rate as f64) as isize, (SEEK * s.rate as f64) as isize);
    let mono = |i: isize| usize::try_from(i).ok().and_then(|i| Some(s.left.get(i)? + s.right.get(i)?)).unwrap_or(0.0);
    let likeness = |lag: isize, step: isize| {
        let (mut dot, mut energy) = (0.0f32, 1e-9f32);
        let mut j = 0;
        while j < fade {
            let b = mono(near + lag + j);
            dot += mono(from + j) * b;
            energy += b * b;
            j += step;
        }
        dot / energy.sqrt()
    };
    let mut best = (likeness(0, COARSE), 0);
    for lag in (-seek..=seek).step_by(COARSE as usize) {
        let v = likeness(lag, COARSE);
        if v > best.0 {
            best = (v, lag);
        }
    }
    let rough = best.1;
    best.0 = likeness(rough, 1);
    for lag in rough - COARSE + 1..rough + COARSE {
        let v = likeness(lag, 1);
        if v > best.0 {
            best = (v, lag);
        }
    }
    // Le reste de l'arrondi est gardé : à vitesse normale, le grain suivant est la suite exacte.
    (near + best.1) as f64 + next - from as f64
}
