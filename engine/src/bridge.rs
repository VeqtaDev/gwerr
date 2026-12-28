//! Relie deux cartes son. Leurs horloges ne sont jamais tout à fait d'accord : sans correction, le tampon
//! se vide ou déborde au bout de quelques minutes. La lecture accélère ou ralentit donc d'un rien (0,5 % au plus).
use rtrb::{Consumer, Producer, RingBuffer};

pub type Frame = (f32, f32);

pub struct Reader {
    ring: Consumer<Frame>,
    ratio: f64,
    /// Réserve visée, en images de la source.
    target: f64,
    fill: f64,
    primed: bool,
    at: f64,
    last: [Frame; 4],
}

/// `target` : la réserve gardée d'avance, donc le retard ajouté, en images de la source.
pub fn bridge(from_rate: f32, to_rate: f32, target: usize) -> (Producer<Frame>, Reader) {
    let (writer, ring) = RingBuffer::new((target * 8).max(16_384));
    (writer, Reader { ring, ratio: from_rate as f64 / to_rate as f64, target: target as f64, fill: target as f64, primed: false, at: 0.0, last: [(0.0, 0.0); 4] })
}

fn curve([a, b, c, d]: [f32; 4], t: f32) -> f32 {
    let (m, n) = ((c - a) * 0.5, (d - b) * 0.5);
    let (u, v) = (2.0 * (b - c) + m + n, 3.0 * (c - b) - 2.0 * m - n);
    ((u * t + v) * t + m) * t + b
}

impl Reader {
    /// Remplit les deux canaux ; du silence tant que la réserve n'est pas faite.
    pub fn fill(&mut self, l: &mut [f32], r: &mut [f32]) {
        let ready = self.ring.slots();
        if !self.primed {
            if (ready as f64) < self.target.max(l.len() as f64 * self.ratio + 4.0) {
                l.fill(0.0);
                r.fill(0.0);
                return;
            }
            self.primed = true;
            self.fill = self.target;
        }
        // Un gros retard (PC en veille, fenêtre déplacée) se rattrape d'un coup.
        if ready as f64 > self.target * 4.0 + l.len() as f64 * self.ratio * 2.0 {
            for _ in 0..ready - self.target as usize {
                let _ = self.ring.pop();
            }
        }
        self.fill += (self.ring.slots() as f64 - self.fill) * 0.02;
        let lean = ((self.fill - self.target) / self.target).clamp(-1.0, 1.0) * 0.005;
        let step = self.ratio * (1.0 + lean);
        for (l, r) in l.iter_mut().zip(r) {
            self.at += step;
            while self.at >= 1.0 {
                self.at -= 1.0;
                self.last.rotate_left(1);
                self.last[3] = match self.ring.pop() {
                    Ok(f) => f,
                    Err(_) => {
                        self.primed = false;
                        (0.0, 0.0)
                    }
                };
            }
            *l = curve(self.last.map(|f| f.0), self.at as f32);
            *r = curve(self.last.map(|f| f.1), self.at as f32);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Une minute entre deux cartes à 44,1 et 48 kHz dont l'une va 0,1 % trop vite.
    #[test]
    fn two_clocks_that_disagree_never_run_dry() {
        for drift in [0.999, 1.001] {
            let (mut w, mut r) = bridge(44_100.0, 48_000.0, 1_024);
            let (mut owed, mut n, mut holes, mut started) = (0.0f64, 0u64, 0, false);
            let mut heard = Vec::new();
            for turn in 0..60 * 48_000 / 480 {
                owed += 441.0 * drift;
                while owed >= 1.0 {
                    owed -= 1.0;
                    let x = (n as f32 * 441.0 / 44_100.0 * std::f32::consts::TAU).sin();
                    n = (n + 1) % 100;
                    w.push((x, -x)).expect("le tampon déborde");
                }
                let (mut a, mut b) = ([0.0; 480], [0.0; 480]);
                r.fill(&mut a, &mut b);
                started |= r.primed;
                holes += (started && !r.primed) as u32;
                if turn > 5_900 {
                    heard.extend(a);
                }
            }
            assert_eq!(holes, 0, "dérive {drift}");
            // La hauteur est restée juste : 441 Hz donnent 441 montées par seconde.
            let rises = heard.windows(2).filter(|w| w[0] < 0.0 && w[1] >= 0.0).count() as f64 / (heard.len() as f64 / 48_000.0);
            assert!((rises - 441.0).abs() < 3.0, "{rises} Hz");
        }
    }

    #[test]
    fn silence_until_there_is_something_to_play() {
        let (_w, mut r) = bridge(48_000.0, 48_000.0, 256);
        let (mut a, mut b) = ([1.0; 64], [1.0; 64]);
        r.fill(&mut a, &mut b);
        assert_eq!((a, b), ([0.0; 64], [0.0; 64]));
    }
}
