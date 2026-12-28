//! Ce qu'un clavier, un pad ou un pédalier MIDI envoie.

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Midi {
    On { pitch: u8, velocity: f32 },
    Off { pitch: u8 },
    /// Pédale de maintien.
    Pedal(bool),
    /// Molette de hauteur, en demi-tons.
    Bend(f32),
}

pub fn parse(bytes: &[u8]) -> Option<Midi> {
    let (&status, data) = bytes.split_first()?;
    let (a, b) = (*data.first()? & 127, data.get(1).copied().unwrap_or(0) & 127);
    match status & 0xf0 {
        0x90 if b > 0 => Some(Midi::On { pitch: a, velocity: b as f32 / 127.0 }),
        // Beaucoup de claviers relâchent avec une frappe de force nulle.
        0x80 | 0x90 => Some(Midi::Off { pitch: a }),
        0xb0 if a == 64 => Some(Midi::Pedal(b >= 64)),
        0xe0 => Some(Midi::Bend((((b as i32) << 7 | a as i32) - 8_192) as f32 / 8_192.0 * 2.0)),
        _ => None,
    }
}

/// Le pad de la boîte à rythmes que vise une note (norme General MIDI, dans l'ordre des pads d'usine).
pub fn pad(pitch: u8) -> Option<u8> {
    Some(match pitch {
        36 => 0,
        35 => 1,
        38 | 40 => 2,
        39 => 3,
        37 => 4,
        42 | 44 => 5,
        46 => 6,
        69 | 70 => 7,
        41 | 43 | 45 => 8,
        47 | 48 | 50 => 9,
        53 | 56 => 10,
        49 | 51 | 57 => 11,
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_understands_what_keyboards_send() {
        assert_eq!(parse(&[0x93, 60, 127]), Some(Midi::On { pitch: 60, velocity: 1.0 }));
        assert_eq!(parse(&[0x90, 60, 0]), Some(Midi::Off { pitch: 60 }));
        assert_eq!(parse(&[0x80, 60, 64]), Some(Midi::Off { pitch: 60 }));
        assert_eq!(parse(&[0xb0, 64, 127]), Some(Midi::Pedal(true)));
        assert_eq!(parse(&[0xe0, 0, 64]), Some(Midi::Bend(0.0)));
        assert_eq!(parse(&[0xe0, 0, 0]), Some(Midi::Bend(-2.0)));
        for noise in [&[][..], &[0x90], &[0xf8], &[0xfe, 0], &[0xb0, 1, 20]] {
            assert_eq!(parse(noise), None, "{noise:?}");
        }
    }
}
