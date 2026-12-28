//! Accordeur : la hauteur d'une corde jouée seule (méthode YIN), de la basse 5 cordes à l'aigu de la guitare.

/// Images nécessaires pour entendre un si grave (31 Hz) à 48 kHz.
pub const WINDOW: usize = 4_096;

pub fn pitch(x: &[f32], rate: f32) -> Option<f32> {
    let longest = (rate / 29.0) as usize;
    let shortest = (rate / 1_400.0) as usize;
    let span = x.len().checked_sub(longest + 1)?;
    let loud = x.iter().fold(0.0f32, |m, v| m.max(v.abs()));
    if loud < 0.004 || span < longest {
        return None;
    }
    // Différence entre le son et lui-même décalé, rapportée à sa moyenne : elle plonge à chaque période.
    let mut gaps = vec![1.0f32; longest + 1];
    let mut sum = 0.0f32;
    for lag in 1..=longest {
        let gap: f32 = x[..span].iter().zip(&x[lag..]).map(|(a, b)| (a - b) * (a - b)).sum();
        sum += gap;
        gaps[lag] = gap * lag as f32 / sum.max(1e-12);
    }
    let mut lag = (shortest..longest).find(|&i| gaps[i] < 0.15)?;
    while lag + 1 < longest && gaps[lag + 1] < gaps[lag] {
        lag += 1;
    }
    // Le creux exact tombe entre deux échantillons.
    let (a, b, c) = (gaps[lag - 1], gaps[lag], gaps[lag + 1]);
    let bend = a - 2.0 * b + c;
    let shift = if bend.abs() > 1e-9 { (a - c) / (2.0 * bend) } else { 0.0 };
    Some(rate / (lag as f32 + shift.clamp(-1.0, 1.0)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_reads_every_open_string_within_two_cents() {
        // Si grave d'une basse, mi grave, puis les cordes de la guitare.
        for hz in [30.87f32, 41.2, 82.41, 110.0, 146.83, 196.0, 246.94, 329.63, 880.0] {
            let string: Vec<f32> = (0..WINDOW).map(|i| {
                let t = i as f32 / 48_000.0;
                (1..6).map(|h| (t * hz * h as f32 * std::f32::consts::TAU + h as f32).sin() / h as f32).sum::<f32>() * 0.1
            }).collect();
            let heard = pitch(&string, 48_000.0).unwrap_or_else(|| panic!("{hz} Hz pas entendu"));
            let cents = 1_200.0 * (heard / hz).log2();
            assert!(cents.abs() < 2.0, "{hz} Hz lu {heard} ({cents} centièmes)");
        }
    }

    #[test]
    fn it_stays_quiet_on_silence_and_noise() {
        assert_eq!(pitch(&[0.0; WINDOW], 48_000.0), None);
        let mut seed = 1u32;
        let noise: Vec<f32> = (0..WINDOW).map(|_| { seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223); (seed >> 16) as f32 / 65_536.0 - 0.5 }).collect();
        assert_eq!(pitch(&noise, 48_000.0), None);
    }
}
