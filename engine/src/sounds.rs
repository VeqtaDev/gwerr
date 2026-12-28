//! Les sons d'usine : calculés au démarrage, donc rien à télécharger et aucune licence à respecter.
use crate::media::Sample;
use std::f32::consts::TAU;

const RATE: f32 = 48_000.0;

/// Bruit blanc reproductible (xorshift).
struct Noise(u32);
impl Noise {
    fn next(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0 as f32 / u32::MAX as f32 * 2.0 - 1.0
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

fn make(id: &str, name: &str, seconds: f32, mut f: impl FnMut(f32) -> f32) -> Sample {
    let n = (seconds * RATE) as usize;
    let mut data: Vec<f32> = (0..n).map(|i| f(i as f32 / RATE)).collect();
    let peak = data.iter().fold(1e-6f32, |m, x| m.max(x.abs()));
    let fade = (0.004 * RATE) as usize;
    for (i, x) in data.iter_mut().enumerate() {
        *x *= 0.9 / peak * ((n - i) as f32 / fade as f32).min(1.0);
    }
    Sample::new(id, name, RATE as u32, data.clone(), data)
}

fn kick(id: &str, name: &str, base: f32, sweep: f32, decay: f32, click: f32) -> Sample {
    let (mut phase, mut noise) = (0.0f32, Noise(7));
    make(id, name, decay * 5.0, |t| {
        phase += (base + sweep * (-t * 38.0).exp()) / RATE;
        let body = (phase * TAU).sin() * (-t / decay).exp();
        (body * 1.6).tanh() + noise.next() * click * (-t * 420.0).exp()
    })
}

fn hat(id: &str, name: &str, decay: f32) -> Sample {
    let (mut noise, mut f) = (Noise(99), Svf::default());
    make(id, name, decay * 6.0, |t| {
        let metal: f32 = [2_053.0f32, 3_079.0, 3_697.0, 4_159.0, 5_441.0, 6_133.0].iter().map(|h| (t * h * TAU).sin().signum()).sum();
        f.run(metal * 0.16 + noise.next() * 0.6, 8_200.0, 0.9).2 * (-t / decay).exp()
    })
}

fn tom(id: &str, name: &str, base: f32) -> Sample {
    let (mut phase, mut noise) = (0.0f32, Noise(31));
    make(id, name, 0.7, |t| {
        phase += base * (1.0 + 0.7 * (-t * 22.0).exp()) / RATE;
        (phase * TAU).sin() * (-t * 7.0).exp() + noise.next() * 0.12 * (-t * 60.0).exp()
    })
}

pub fn factory() -> Vec<Sample> {
    let snare = {
        let (mut n, mut f, mut p) = (Noise(3), Svf::default(), 0.0f32);
        make("snare", "Caisse claire", 0.42, move |t| {
            p += (182.0 + 90.0 * (-t * 60.0).exp()) / RATE;
            (p * TAU).sin() * 0.7 * (-t * 22.0).exp() + f.run(n.next(), 2_600.0, 0.7).2 * 0.8 * (-t * 15.0).exp()
        })
    };
    let clap = {
        let (mut n, mut f) = (Noise(11), Svf::default());
        make("clap", "Clap", 0.45, move |t| {
            let burst = |at: f32| if t >= at { (-(t - at) * 210.0).exp() } else { 0.0 };
            let env = burst(0.0) + burst(0.011) + burst(0.022) + if t > 0.03 { 0.8 * (-(t - 0.03) * 13.0).exp() } else { 0.0 };
            f.run(n.next(), 1_250.0, 1.5).1 * env
        })
    };
    let rim = make("rim", "Rimshot", 0.12, |t| {
        ((t * 1_720.0 * TAU).sin() + 0.7 * (t * 842.0 * TAU).sin()) * (-t * 68.0).exp()
    });
    let shaker = {
        let (mut n, mut f) = (Noise(23), Svf::default());
        make("shaker", "Shaker", 0.2, move |t| f.run(n.next(), 6_400.0, 1.2).1 * (t / 0.028).min(1.0) * (-(t - 0.028).max(0.0) * 34.0).exp())
    };
    let bell = {
        let mut f = Svf::default();
        make("bell", "Cloche", 0.6, move |t| {
            f.run((t * 562.0 * TAU).sin().signum() + (t * 845.0 * TAU).sin().signum(), 2_400.0, 1.4).1 * (0.6 * (-t * 32.0).exp() + 0.4 * (-t * 7.0).exp())
        })
    };
    let crash = {
        let (mut n, mut f) = (Noise(57), Svf::default());
        make("crash", "Crash", 2.4, move |t| {
            let metal: f32 = [1_013.0f32, 1_487.0, 2_311.0, 3_389.0, 4_733.0].iter().map(|h| (t * h * TAU).sin().signum()).sum();
            f.run(n.next() * 0.8 + metal * 0.1, 4_800.0, 0.7).2 * (-t * 1.9).exp()
        })
    };
    vec![
        kick("kick", "Kick profond", 46.0, 190.0, 0.17, 0.25),
        kick("kick-dry", "Kick sec", 58.0, 260.0, 0.075, 0.6),
        snare,
        clap,
        rim,
        hat("hat-closed", "Charley fermé", 0.032),
        hat("hat-open", "Charley ouvert", 0.17),
        shaker,
        tom("tom-low", "Tom grave", 92.0),
        tom("tom-high", "Tom aigu", 148.0),
        bell,
        crash,
    ]
}
