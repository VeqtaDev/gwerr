//! Les percussions d'usine : calculées au démarrage, donc rien à télécharger et aucune licence à respecter.
//! Chaque coup superpose des couches : un corps qui descend, des modes de peau ou de métal, du bruit filtré.
use crate::{acoustic::ring, media::Sample};
use std::f32::consts::TAU;

const RATE: f32 = 44_100.0;

/// Bruit blanc reproductible (xorshift).
struct Noise(u32);
impl Noise {
    fn next(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0 as f32 / u32::MAX as f32 * 2.0 - 1.0
    }
    fn between(&mut self, lo: f32, hi: f32) -> f32 {
        lo + (self.next() * 0.5 + 0.5) * (hi - lo)
    }
}

/// Filtre à variable d'état : (grave, bande, aigu).
#[derive(Default)]
struct Svf(f32, f32);
impl Svf {
    fn run(&mut self, x: f32, hz: f32, q: f32) -> (f32, f32, f32) {
        let g = (std::f32::consts::PI * hz / RATE).tan();
        let k = 1.0 / q;
        let a = 1.0 / (1.0 + g * (g + k));
        let v3 = x - self.1;
        let v1 = a * self.0 + g * a * v3;
        let v2 = self.1 + g * v1;
        self.0 = 2.0 * v1 - self.0;
        self.1 = 2.0 * v2 - self.1;
        (v2, v1, x - k * v1 - v2)
    }
}
#[derive(Clone, Copy)]
enum Band {
    Low,
    Mid,
    High,
}

/// Une descente exponentielle : 1 au départ, 37 % après `seconds`.
fn fall(t: f32, seconds: f32) -> f32 {
    (-t / seconds).exp()
}

/// Un son en train de se construire, couche par couche.
struct Hit([Vec<f32>; 2]);
impl Hit {
    fn new(seconds: f32) -> Self {
        let n = (seconds * RATE) as usize;
        Self([vec![0.0; n], vec![0.0; n]])
    }
    /// Une couche identique des deux côtés.
    fn both(mut self, mut f: impl FnMut(f32) -> f32) -> Self {
        let [l, r] = &mut self.0;
        for (i, (l, r)) in l.iter_mut().zip(r).enumerate() {
            let x = f(i as f32 / RATE);
            *l += x;
            *r += x;
        }
        self
    }
    /// Un corps dont la hauteur tombe : `drops` = (hertz en plus, durée de la chute).
    fn body(self, force: f32, base: f32, drops: &[(f32, f32)], shape: impl Fn(f32) -> f32) -> Self {
        let mut phase = 0.0f32;
        self.both(|t| {
            phase += (base + drops.iter().map(|(hz, s)| hz * fall(t, *s)).sum::<f32>()) / RATE;
            (phase * TAU).sin() * force * shape(t)
        })
    }
    /// Du bruit filtré. `wide` : de 0, au centre, à 1, un bruit différent par oreille.
    fn noise(mut self, seed: u32, force: f32, band: Band, hz: f32, q: f32, wide: f32, shape: impl Fn(f32) -> f32) -> Self {
        let mut n = Noise(seed);
        let mut f = [Svf::default(), Svf::default()];
        for i in 0..self.0[0].len() {
            let (mid, side) = (n.next(), n.next() * wide);
            let s = shape(i as f32 / RATE) * force;
            for (ch, f) in f.iter_mut().enumerate() {
                let (low, middle, high) = f.run(mid * (1.0 - wide * 0.4) + if ch == 0 { side } else { -side }, hz, q);
                self.0[ch][i] += s * match band { Band::Low => low, Band::Mid => middle, Band::High => high };
            }
        }
        self
    }
    /// Des modes tirés au sort entre deux fréquences : le métal d'une cymbale.
    fn metal(self, seed: u32, force: f32, count: usize, (lo, hi): (f32, f32), t60: f32) -> Self {
        let mut n = Noise(seed);
        let modes: Vec<_> = (0..count).map(|_| {
            let x = n.between(0.0, 1.0);
            let hz = lo * (hi / lo).powf(x);
            (hz, force * n.between(0.3, 1.0) / (count as f32).sqrt(), t60 * n.between(0.45, 1.25) * (1.25 - 0.6 * x), n.between(-0.8, 0.8))
        }).collect();
        self.modes(&modes)
    }
    fn modes(mut self, modes: &[(f32, f32, f32, f32)]) -> Self {
        let made = ring(self.0[0].len() as f32 / RATE, modes);
        for (to, from) in self.0.iter_mut().zip(&made) {
            to.iter_mut().zip(from).for_each(|(a, b)| *a += b);
        }
        self
    }
    /// Saturation douce : plus de corps à même crête.
    fn drive(mut self, push: f32) -> Self {
        let peak = self.0.iter().flatten().fold(1e-6f32, |m, x| m.max(x.abs()));
        self.0.iter_mut().flatten().for_each(|x| *x = (*x / peak * push).tanh());
        self
    }
    fn darken(mut self, hz: f32) -> Self {
        for side in &mut self.0 {
            let mut f = Svf::default();
            side.iter_mut().for_each(|x| *x = f.run(*x, hz, 0.7).0);
        }
        self
    }
    fn reversed(mut self) -> Self {
        self.0.iter_mut().for_each(|s| s.reverse());
        self
    }
    fn done(self, id: &str, name: &str) -> Sample {
        let peak = self.0.iter().flatten().fold(1e-6f32, |m, x| m.max(x.abs()));
        let (n, fade) = (self.0[0].len(), 0.006 * RATE);
        let [l, r] = self.0.map(|side| side.into_iter().enumerate().map(|(i, x)| x * 0.92 / peak * ((n - i) as f32 / fade).min(1.0)).collect());
        Sample::new(id, name, RATE as u32, l, r)
    }
}

/// Reste fort un instant, puis descend.
fn held(hold: f32, seconds: f32) -> impl Fn(f32) -> f32 {
    move |t| if t < hold { 1.0 } else { fall(t - hold, seconds) }
}
/// Des mains qui ne tapent pas tout à fait ensemble.
fn hands(at: [f32; 4], tail: f32) -> impl Fn(f32) -> f32 {
    move |t| at[..3].iter().map(|a| if t >= *a { fall(t - a, 0.0045) } else { 0.0 }).sum::<f32>() + if t > at[3] { 0.85 * fall(t - at[3], tail) } else { 0.0 }
}
fn skin(base: f32, force: f32, t60: f32) -> [(f32, f32, f32, f32); 5] {
    // Les rapports des modes d'une peau tendue.
    [(base, force, t60, 0.0), (base * 1.593, force * 0.5, t60 * 0.55, -0.25), (base * 2.136, force * 0.32, t60 * 0.4, 0.3), (base * 2.653, force * 0.2, t60 * 0.3, -0.35), (base * 3.156, force * 0.12, t60 * 0.22, 0.35)]
}

pub fn factory() -> Vec<Sample> {
    vec![
        Hit::new(0.75).body(1.0, 47.0, &[(105.0, 0.034), (620.0, 0.0042)], held(0.045, 0.15)).noise(7, 0.22, Band::Low, 3_800.0, 0.7, 0.0, |t| fall(t, 0.0035)).drive(1.7).done("kick", "Kick profond"),
        Hit::new(0.4).body(1.0, 58.0, &[(170.0, 0.02), (900.0, 0.003)], held(0.02, 0.066)).noise(9, 0.4, Band::Mid, 3_200.0, 0.8, 0.0, |t| fall(t, 0.0032)).drive(2.1).done("kick-dry", "Kick sec"),
        Hit::new(2.2).body(1.0, 43.6, &[(80.0, 0.03), (420.0, 0.0045)], held(0.1, 0.52)).noise(13, 0.12, Band::Low, 2_600.0, 0.7, 0.0, |t| fall(t, 0.004)).drive(1.45).done("kick-boom", "Kick 808"),
        Hit::new(0.55).body(1.0, 51.0, &[(235.0, 0.021), (500.0, 0.004)], held(0.03, 0.105)).noise(17, 0.5, Band::High, 2_400.0, 0.7, 0.0, |t| fall(t, 0.0024)).noise(18, 0.1, Band::Mid, 1_300.0, 1.0, 0.0, |t| fall(t, 0.02)).drive(2.6).done("kick-house", "Kick house"),
        Hit::new(0.6).body(0.8, 62.0, &[(46.0, 0.028)], held(0.012, 0.085)).modes(&skin(74.0, 0.24, 0.3)).noise(21, 0.65, Band::Mid, 2_900.0, 0.9, 0.05, |t| fall(t, 0.0045)).noise(22, 0.09, Band::Low, 420.0, 0.7, 0.8, |t| fall(t, 0.12)).drive(1.5).done("kick-live", "Grosse caisse"),
        Hit::new(0.5).body(1.0, 54.0, &[(95.0, 0.03)], held(0.02, 0.09)).noise(25, 0.5, Band::Low, 1_600.0, 0.8, 0.2, |t| fall(t, 0.018)).drive(3.2).darken(2_300.0).done("kick-dusty", "Kick poussiéreux"),

        Hit::new(0.5).body(0.75, 184.0, &[(110.0, 0.014)], |t| fall(t, 0.05)).modes(&skin(188.0, 0.2, 0.22)).noise(3, 0.85, Band::High, 1_900.0, 0.7, 0.35, |t| 0.6 * fall(t, 0.018) + 0.55 * fall(t, 0.085)).drive(1.6).done("snare", "Caisse claire"),
        Hit::new(0.42).body(0.55, 212.0, &[(170.0, 0.009)], |t| fall(t, 0.028)).noise(5, 1.0, Band::High, 3_300.0, 0.9, 0.3, |t| fall(t, 0.011) + 0.42 * fall(t, 0.07)).noise(6, 0.5, Band::Mid, 1_150.0, 1.3, 0.1, |t| fall(t, 0.02)).drive(2.4).done("snare-trap", "Caisse trap"),
        Hit::new(0.7).modes(&skin(172.0, 0.5, 0.34)).modes(&[(348.0, 0.16, 0.2, 0.1), (521.0, 0.1, 0.16, -0.2)]).body(0.4, 178.0, &[(60.0, 0.012)], |t| fall(t, 0.045)).noise(41, 0.62, Band::High, 1_500.0, 0.7, 0.45, |t| 0.8 * fall(t, 0.012) + 0.5 * fall(t, 0.11)).noise(42, 0.2, Band::Mid, 5_200.0, 0.8, 0.7, |t| fall(t, 0.16)).drive(1.35).done("snare-live", "Caisse acoustique"),
        Hit::new(0.36).body(0.6, 168.0, &[(70.0, 0.014)], |t| fall(t, 0.05)).noise(45, 0.8, Band::Mid, 1_900.0, 0.6, 0.25, |t| fall(t, 0.045)).drive(2.8).darken(4_200.0).done("snare-dusty", "Caisse feutrée"),
        Hit::new(0.5).noise(11, 1.0, Band::Mid, 1_180.0, 1.4, 0.25, hands([0.0, 0.0105, 0.0215, 0.031], 0.055)).noise(12, 0.35, Band::High, 3_000.0, 0.7, 0.5, hands([0.0, 0.0105, 0.0215, 0.031], 0.04)).drive(1.8).done("clap", "Clap"),
        Hit::new(0.9).noise(51, 0.9, Band::Mid, 1_450.0, 1.0, 0.9, hands([0.0, 0.014, 0.029, 0.038], 0.13)).noise(52, 0.4, Band::High, 4_200.0, 0.7, 1.0, hands([0.0, 0.012, 0.026, 0.038], 0.11)).drive(1.5).done("clap-wide", "Clap large"),
        Hit::new(0.3).noise(55, 1.0, Band::Mid, 2_350.0, 3.4, 0.3, hands([0.0, 0.006, 0.009, 0.011], 0.022)).modes(&[(1_720.0, 0.2, 0.05, 0.0), (2_610.0, 0.16, 0.05, 0.1)]).done("snap", "Claquement de doigts"),
        Hit::new(0.16).modes(&[(1_705.0, 0.8, 0.075, 0.0), (842.0, 0.6, 0.09, 0.0), (2_480.0, 0.4, 0.045, 0.2), (477.0, 0.35, 0.07, 0.0)]).noise(58, 0.3, Band::High, 3_000.0, 0.7, 0.1, |t| fall(t, 0.002)).drive(1.5).done("rim", "Rimshot"),

        Hit::new(0.17).metal(61, 0.75, 34, (3_300.0, 15_000.0), 0.1).noise(62, 0.7, Band::High, 7_600.0, 0.8, 0.35, |t| fall(t, 0.021)).done("hat-closed", "Charley fermé"),
        Hit::new(1.0).metal(61, 0.75, 44, (3_300.0, 15_000.0), 0.75).noise(64, 0.6, Band::High, 7_200.0, 0.8, 0.5, |t| 0.6 * fall(t, 0.03) + 0.6 * fall(t, 0.16)).done("hat-open", "Charley ouvert"),
        Hit::new(0.09).noise(65, 1.0, Band::High, 9_300.0, 1.3, 0.2, |t| fall(t, 0.0125)).metal(66, 0.45, 18, (6_000.0, 14_000.0), 0.045).drive(1.4).done("hat-trap", "Charley trap"),
        Hit::new(0.24).metal(71, 1.0, 60, (1_900.0, 14_500.0), 0.13).noise(72, 0.5, Band::High, 6_000.0, 0.7, 0.4, |t| fall(t, 0.03)).noise(73, 0.5, Band::Mid, 3_300.0, 1.2, 0.0, |t| fall(t, 0.002)).done("hat-live", "Charley acoustique"),
        Hit::new(1.3).metal(71, 1.0, 72, (1_900.0, 14_500.0), 1.1).noise(74, 0.45, Band::High, 6_000.0, 0.7, 0.6, |t| fall(t, 0.2)).done("hat-live-open", "Charley acoustique ouvert"),
        Hit::new(2.6).metal(75, 0.9, 70, (1_300.0, 13_000.0), 2.3).modes(&[(2_870.0, 0.3, 0.9, 0.0), (4_310.0, 0.24, 0.7, 0.2), (1_090.0, 0.12, 1.4, -0.2)]).noise(76, 0.4, Band::High, 6_500.0, 0.8, 0.5, |t| fall(t, 0.012)).done("ride", "Ride"),
        Hit::new(2.8).metal(57, 0.8, 90, (900.0, 15_000.0), 2.2).noise(78, 0.95, Band::High, 4_300.0, 0.7, 0.9, |t| 0.6 * fall(t, 0.09) + 0.55 * fall(t, 0.6)).done("crash", "Crash"),

        Hit::new(0.22).noise(23, 1.0, Band::Mid, 6_700.0, 1.1, 0.35, |t| (t / 0.026).min(1.0).powi(2) * fall((t - 0.026).max(0.0), 0.028)).done("shaker", "Shaker"),
        Hit::new(0.5).metal(81, 0.9, 26, (5_200.0, 13_500.0), 0.3).noise(82, 0.5, Band::High, 7_800.0, 0.9, 0.5, |t| fall(t, 0.012) + 0.55 * if t > 0.03 { fall(t - 0.03, 0.05) } else { 0.0 }).done("tambourine", "Tambourin"),
        Hit::new(0.95).body(0.9, 88.0, &[(52.0, 0.045)], |t| fall(t, 0.2)).modes(&skin(92.0, 0.22, 0.5)).noise(31, 0.3, Band::Mid, 1_900.0, 0.8, 0.1, |t| fall(t, 0.005)).drive(1.5).done("tom-low", "Tom grave"),
        Hit::new(0.75).body(0.9, 146.0, &[(80.0, 0.034)], |t| fall(t, 0.15)).modes(&skin(150.0, 0.22, 0.38)).noise(33, 0.3, Band::Mid, 2_300.0, 0.8, 0.1, |t| fall(t, 0.005)).drive(1.5).done("tom-high", "Tom aigu"),
        Hit::new(0.6).body(0.8, 196.0, &[(26.0, 0.02)], |t| fall(t, 0.12)).modes(&skin(199.0, 0.2, 0.26)).noise(35, 0.4, Band::Mid, 1_300.0, 1.2, 0.1, |t| fall(t, 0.006)).done("conga-low", "Conga grave"),
        Hit::new(0.4).body(0.75, 322.0, &[(40.0, 0.012)], |t| fall(t, 0.07)).modes(&skin(326.0, 0.24, 0.16)).noise(37, 0.6, Band::Mid, 2_600.0, 1.3, 0.1, |t| fall(t, 0.005)).done("conga-high", "Conga aiguë"),
        Hit::new(0.7).both({
            let mut f = Svf::default();
            move |t| f.run((t * 562.0 * TAU).sin().signum() + (t * 845.0 * TAU).sin().signum(), 2_400.0, 1.4).1 * (0.6 * fall(t, 0.031) + 0.4 * fall(t, 0.14))
        }).done("bell", "Cloche"),
        Hit::new(2.4).modes(&[(1_310.0, 0.3, 2.2, 0.0), (3_620.0, 0.5, 2.0, 0.3), (5_260.0, 0.45, 1.8, -0.3), (6_890.0, 0.35, 1.4, 0.4), (9_130.0, 0.25, 1.0, -0.4)]).noise(39, 0.2, Band::High, 6_000.0, 0.8, 0.2, |t| fall(t, 0.002)).done("triangle", "Triangle"),

        // De quoi lier les parties d'un morceau.
        Hit::new(4.0).noise(91, 0.8, Band::Mid, 5_200.0, 0.8, 1.0, |t| (t / 4.0).powi(3)).both({
            let mut phase = 0.0f32;
            move |t| { phase += 160.0 * 2f32.powf(t * 1.1) / RATE; (phase * TAU).sin() * 0.22 * (t / 4.0).powi(2) }
        }).done("riser", "Montée"),
        Hit::new(2.6).metal(57, 0.8, 90, (900.0, 15_000.0), 2.2).noise(78, 0.95, Band::High, 4_300.0, 0.7, 0.9, |t| 0.6 * fall(t, 0.09) + 0.55 * fall(t, 0.6)).reversed().done("crash-reverse", "Crash à l’envers"),
        Hit::new(3.4).body(1.0, 34.0, &[(80.0, 0.09)], |t| fall(t, 0.75)).noise(93, 0.8, Band::Low, 900.0, 0.8, 0.9, |t| fall(t, 0.35)).noise(94, 0.25, Band::High, 2_500.0, 0.7, 1.0, |t| fall(t, 0.5)).drive(1.8).done("impact", "Impact"),
        vinyl(),
    ]
}

/// Quatre secondes de disque usé : un souffle, et des craquements au hasard.
fn vinyl() -> Sample {
    let mut n = Noise(1_997);
    let mut hit = Hit::new(4.0).noise(95, 0.05, Band::Low, 2_600.0, 0.7, 0.8, |_| 1.0).noise(96, 0.09, Band::Low, 70.0, 0.9, 0.2, |_| 1.0);
    let len = hit.0[0].len();
    for _ in 0..70 {
        let (at, force, side) = (n.between(0.0, len as f32 - 200.0) as usize, n.between(0.05, 1.0).powi(3), n.between(0.2, 0.8));
        let (hz, lasts) = (n.between(1_800.0, 6_500.0), n.between(6.0, 40.0));
        for k in 0..160 {
            let x = (k as f32 * hz / RATE * TAU).sin() * (-(k as f32) / lasts).exp() * force * 0.7;
            hit.0[0][at + k] += x * side;
            hit.0[1][at + k] += x * (1.0 - side);
        }
    }
    hit.done("vinyl", "Disque qui craque")
}
