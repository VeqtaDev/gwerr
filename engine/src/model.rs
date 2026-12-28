//! Le projet tel que l'interface l'envoie. Les temps sont en noires (« beats »), les gains linéaires.
#[cfg(feature = "serde")]
use serde::Deserialize;

/// Une piste occupe la case `id` du moteur : l'interface donne toujours le plus petit numéro libre.
pub const MAX_TRACKS: usize = 64;
pub const MAX_BUSES: usize = 8;

#[derive(Clone, Debug)]
#[cfg_attr(feature = "serde", derive(Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "camelCase"))]
pub struct Project {
    pub bpm: f64,
    #[cfg_attr(feature = "serde", serde(default))]
    pub looping: bool,
    #[cfg_attr(feature = "serde", serde(default))]
    pub loop_start: f64,
    #[cfg_attr(feature = "serde", serde(default))]
    pub loop_end: f64,
    #[cfg_attr(feature = "serde", serde(default))]
    pub metronome: bool,
    #[cfg_attr(feature = "serde", serde(default = "one"))]
    pub master: f32,
    pub tracks: Vec<Track>,
    #[cfg_attr(feature = "serde", serde(default))]
    pub buses: Vec<Bus>,
}

/// Une tranche où passent plusieurs pistes : saturation, égaliseur, compresseur, puis la sortie.
#[derive(Clone, Debug)]
#[cfg_attr(feature = "serde", derive(Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "camelCase"))]
pub struct Bus {
    pub id: usize,
    pub volume: f32,
    pub pan: f32,
    pub mute: bool,
    pub eq_low: f32,
    pub eq_mid: f32,
    pub eq_high: f32,
    /// Saturation et compression, de 0 à 1.
    pub drive: f32,
    pub squeeze: f32,
    pub reverb: f32,
    pub delay: f32,
    #[cfg_attr(feature = "serde", serde(default))]
    pub automation: Vec<Lane>,
    /// Plugins d'effet, avant les réglages du bus.
    #[cfg_attr(feature = "serde", serde(default))]
    pub effects: Vec<Slot>,
}
/// Un plugin posé dans le projet. Son nom, son fichier et ses réglages regardent l'hôte, pas le moteur.
#[derive(Clone, Debug)]
#[cfg_attr(feature = "serde", derive(Deserialize))]
pub struct Slot {
    pub id: String,
    pub on: bool,
}
/// Une copie du son d'une piste, dosée, vers un bus.
#[derive(Clone, Copy, Debug)]
#[cfg_attr(feature = "serde", derive(Deserialize))]
pub struct Send {
    pub bus: usize,
    pub amount: f32,
}

#[derive(Clone, Debug)]
#[cfg_attr(feature = "serde", derive(Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "camelCase"))]
pub struct Track {
    pub id: usize,
    pub instrument: Instrument,
    pub volume: f32,
    pub pan: f32,
    pub mute: bool,
    pub solo: bool,
    pub eq_low: f32,
    pub eq_mid: f32,
    pub eq_high: f32,
    pub reverb: f32,
    pub delay: f32,
    /// Ampli guitare, avant l'égaliseur.
    #[cfg_attr(feature = "serde", serde(default))]
    pub amp: Option<Amp>,
    #[cfg_attr(feature = "serde", serde(default))]
    pub input: Option<Input>,
    #[cfg_attr(feature = "serde", serde(default))]
    pub automation: Vec<Lane>,
    /// Le bus où la piste sort ; aucun : la sortie générale.
    #[cfg_attr(feature = "serde", serde(default))]
    pub output: Option<usize>,
    #[cfg_attr(feature = "serde", serde(default))]
    pub sends: Vec<Send>,
    /// Plugins d'effet, après l'ampli et avant l'égaliseur.
    #[cfg_attr(feature = "serde", serde(default))]
    pub effects: Vec<Slot>,
    pub clips: Vec<Clip>,
}

/// Une courbe qui fait bouger un réglage pendant le morceau.
#[derive(Clone, Debug)]
#[cfg_attr(feature = "serde", derive(Deserialize))]
pub struct Lane {
    pub param: Param,
    pub points: Vec<Point>,
}
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "camelCase"))]
pub enum Param {
    Volume,
    Pan,
    Reverb,
    Delay,
    Cutoff,
    /// Les deux effets d'un bus.
    Drive,
    Squeeze,
}
/// `value` : la course du réglage, de 0 à 1, telle qu'on la dessine.
#[derive(Clone, Copy, Debug)]
#[cfg_attr(feature = "serde", derive(Deserialize))]
pub struct Point {
    pub beat: f64,
    pub value: f32,
}

/// Réglages de 0 à 1 ; les trois tonalités sont neutres à 0,5.
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(Deserialize))]
pub struct Amp {
    pub gate: f32,
    pub drive: f32,
    pub bass: f32,
    pub middle: f32,
    pub treble: f32,
    pub cabinet: bool,
    pub level: f32,
}

/// Ce qu'une piste audio prend sur la carte son.
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(Deserialize))]
pub struct Input {
    /// 0 : entrée 1, 1 : entrée 2, 2 : les deux en stéréo.
    pub channel: u8,
    /// S'entendre jouer.
    pub monitor: bool,
}

#[derive(Clone, Debug)]
#[cfg_attr(feature = "serde", derive(Deserialize))]
#[cfg_attr(feature = "serde", serde(tag = "kind", rename_all = "camelCase"))]
pub enum Instrument {
    Drums { pads: Vec<Pad> },
    Synth { params: SynthParams },
    Plugin { plugin: Slot },
    Audio,
}

#[derive(Clone, Debug)]
#[cfg_attr(feature = "serde", derive(Deserialize))]
pub struct Pad {
    pub sound: String,
    pub gain: f32,
    pub tune: f32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "camelCase"))]
pub enum Wave {
    Sine,
    Triangle,
    Saw,
    Square,
}

#[derive(Clone, Copy, Debug)]
#[cfg_attr(feature = "serde", derive(Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "camelCase"))]
pub struct SynthParams {
    pub wave_a: Wave,
    pub wave_b: Wave,
    /// 0 : seulement A, 1 : seulement B.
    pub mix: f32,
    /// Écart entre A et B, en cents.
    pub detune: f32,
    /// Octave de B par rapport à A.
    pub octave: f32,
    pub cutoff: f32,
    pub resonance: f32,
    /// Ouverture du filtre par l'enveloppe, en octaves.
    pub env_amount: f32,
    pub attack: f32,
    pub decay: f32,
    pub sustain: f32,
    pub release: f32,
}

#[derive(Clone, Debug)]
#[cfg_attr(feature = "serde", derive(Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "camelCase"))]
pub struct Clip {
    pub start: f64,
    pub length: f64,
    #[cfg_attr(feature = "serde", serde(default))]
    pub offset: f64,
    /// Longueur du motif, répété tant que le clip continue.
    #[cfg_attr(feature = "serde", serde(default))]
    pub pattern: f64,
    #[cfg_attr(feature = "serde", serde(default))]
    pub notes: Vec<Note>,
    #[cfg_attr(feature = "serde", serde(default))]
    pub sample: Option<String>,
    /// Le tempo du son : il est étiré pour suivre celui du projet. Aucun : il garde sa vitesse.
    #[cfg_attr(feature = "serde", serde(default))]
    pub tempo: Option<f64>,
    /// Hauteur du son en demi-tons, sans changer sa durée.
    #[cfg_attr(feature = "serde", serde(default))]
    pub tune: f64,
    #[cfg_attr(feature = "serde", serde(default))]
    pub muted: bool,
}

#[derive(Clone, Copy, Debug)]
#[cfg_attr(feature = "serde", derive(Deserialize))]
pub struct Note {
    pub start: f64,
    pub length: f64,
    pub pitch: u8,
    pub velocity: f32,
    /// Ne se joue pas : tire la note tenue la plus proche jusqu'à cette hauteur.
    #[cfg_attr(feature = "serde", serde(default))]
    pub slide: bool,
}

#[cfg(feature = "serde")]
fn one() -> f32 {
    1.0
}
