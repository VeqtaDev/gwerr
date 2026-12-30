//! Le moteur : transport, notes, pistes, mixage. `render` tourne sur le fil audio et n'alloue jamais.
use crate::{
    amp::AmpUnit,
    bridge::Frame,
    acoustic,
    fx::{self, Chorus, Echo, Eq, Limiter, Reverb, Squeeze},
    media::{Sample, Shared},
    midi::{self, Midi},
    model::{Amp, Input, Instrument, Lane, Note, Param, Project, Slot, MAX_BUSES, MAX_TRACKS},
    plugin::{Cue, Line, Moment, Rig, Rigs, Signal, MOST},
    sampler::Patch,
    sf2::Font,
    stretch::Stretcher,
    synth::{SampleVoice, SynthVoice, Tone},
    tuner,
};
use rtrb::Producer;
use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicBool, AtomicU32, AtomicU64, AtomicUsize, Ordering::Relaxed},
        Arc,
    },
};

const BLOCK: usize = MOST;
/// Gestes envoyés aux plugins en un bloc, et notes qu'ils tiennent.
const MAX_CUES: usize = 2_048;
const MAX_HELD: usize = 1_024;
const SYNTH_VOICES: usize = 96;
const SAMPLE_VOICES: usize = 48;
/// Clips étirés qui peuvent jouer en même temps sans se gêner.
const STRETCHERS: usize = 64;
/// Une mesure de clics avant une prise.
const COUNT_IN: f64 = 4.0;
/// Notes gardées par prise : la liste est réservée d'avance pour ne rien allouer en jouant.
const MAX_NOTES: usize = 16_384;

/// Ce que l'interface lit pendant que le son joue.
pub struct Status {
    pub playing: AtomicBool,
    beat: AtomicU64,
    /// Les pistes, puis les bus.
    pub peaks: [AtomicU32; MAX_TRACKS + MAX_BUSES],
    pub master: [AtomicU32; 2],
    pub recording: AtomicBool,
    /// Temps de décompte restants avant la prise.
    pub count: AtomicU32,
    pub input: [AtomicU32; 2],
    /// Les dernières images des deux entrées, pour l'accordeur.
    scope: Box<[AtomicU32]>,
    scope_at: AtomicUsize,
}
impl Status {
    pub fn new() -> Self {
        Self { playing: AtomicBool::new(false), beat: AtomicU64::new(0), peaks: std::array::from_fn(|_| AtomicU32::new(0)), master: std::array::from_fn(|_| AtomicU32::new(0)), recording: AtomicBool::new(false), count: AtomicU32::new(0), input: std::array::from_fn(|_| AtomicU32::new(0)), scope: (0..tuner::WINDOW).map(|_| AtomicU32::new(0)).collect(), scope_at: AtomicUsize::new(0) }
    }
    /// Copie l'entrée récente, la plus ancienne image d'abord.
    pub fn listen(&self, out: &mut Vec<f32>) {
        let at = self.scope_at.load(Relaxed);
        out.clear();
        out.extend((0..self.scope.len()).map(|i| f32::from_bits(self.scope[(at + i) % self.scope.len()].load(Relaxed))));
    }
    pub fn beat(&self) -> f64 {
        f64::from_bits(self.beat.load(Relaxed))
    }
    /// Lit une crête et la remet à zéro.
    pub fn take(cell: &AtomicU32) -> f32 {
        f32::from_bits(cell.swap(0, Relaxed))
    }
    fn raise(cell: &AtomicU32, v: f32) {
        // Les flottants positifs se comparent comme leurs bits.
        cell.fetch_max(v.to_bits(), Relaxed);
    }
}

struct Event {
    beat: f64,
    length: f64,
    pitch: u8,
    velocity: f32,
}
/// La note `key`, déjà en train de jouer, glisse jusqu'à `to`.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Glide {
    beat: f64,
    length: f64,
    key: u8,
    to: u8,
}
struct Region {
    start: f64,
    end: f64,
    offset: f64,
    sample: Shared,
    /// Ce que le fichier avance par rapport au morceau, et le rapport de hauteur.
    speed: f64,
    tune: f64,
}
struct PadSound {
    sample: Option<Shared>,
    gain: f32,
    speed: f64,
    /// Un son de charley coupe les autres charleys de la piste.
    hat: bool,
}
enum Source {
    Drums(Vec<PadSound>),
    Keys(Tone),
    Plugin(Arc<Rig>),
    Audio,
}
/// Courbes triées, jamais vides.
type Lanes = Vec<(Param, Vec<(f64, f32)>)>;
struct CompiledTrack {
    slot: usize,
    source: Source,
    gain: f32,
    audible: bool,
    pan: (f32, f32),
    eq: [f32; 3],
    reverb: f32,
    delay: f32,
    chorus: f32,
    amp: Option<Amp>,
    input: Option<Input>,
    lanes: Lanes,
    /// Le bus où elle sort ; aucun : la sortie générale.
    output: Option<usize>,
    /// Part envoyée vers chaque bus, sa sortie comprise.
    sends: [f32; MAX_BUSES],
    events: Vec<Event>,
    glides: Vec<Glide>,
    regions: Vec<Region>,
    effects: Vec<Arc<Rig>>,
    /// Ce qui manque à cette piste pour tomber en même temps que la plus en retard.
    line: Option<Line>,
}
struct CompiledBus {
    slot: usize,
    gain: f32,
    pan: (f32, f32),
    mute: bool,
    lanes: Lanes,
    eq: [f32; 3],
    drive: f32,
    squeeze: f32,
    reverb: f32,
    delay: f32,
    effects: Vec<Arc<Rig>>,
    line: Option<Line>,
}

/// Les effets allumés et chargés, et le retard qu'ils ajoutent.
fn chain(slots: &[Slot], rigs: &Rigs) -> (Vec<Arc<Rig>>, usize) {
    let on: Vec<_> = slots.iter().filter(|s| s.on).filter_map(|s| rigs.get(&s.id).cloned()).collect();
    let late = on.iter().map(|r| r.delay()).sum();
    (on, late)
}

/// Sépare les notes jouées des glissés. Un glissé tire la note tenue la plus proche, et la prolonge jusqu'à sa propre
/// fin ; sans note à tirer, il se joue comme une note ordinaire.
fn slides(notes: &[Note], pattern: f64) -> (Vec<Note>, Vec<Glide>) {
    // Chaque note jouée, la hauteur où elle en est, et le dernier glissé qui l'a prise.
    let mut played: Vec<(Note, u8, f64)> = notes.iter().filter(|n| !n.slide && n.start < pattern).map(|n| (*n, n.pitch, f64::NEG_INFINITY)).collect();
    let mut pulls: Vec<&Note> = notes.iter().filter(|n| n.slide && n.start < pattern).collect();
    pulls.sort_by(|a, b| a.start.total_cmp(&b.start).then(a.pitch.cmp(&b.pitch)));
    let mut glides = Vec::new();
    for s in pulls {
        let held = |p: &&mut (Note, u8, f64)| p.0.start <= s.start + 1e-6 && p.0.start + p.0.length >= s.start - 0.02 && p.2 < s.start - 1e-6;
        match played.iter_mut().filter(held).min_by_key(|p| p.1.abs_diff(s.pitch)) {
            Some(p) => {
                glides.push(Glide { beat: s.start, length: s.length, key: p.0.pitch, to: s.pitch });
                p.0.length = p.0.length.max(s.start + s.length - p.0.start);
                (p.1, p.2) = (s.pitch, s.start);
            }
            None => played.push((*s, s.pitch, f64::NEG_INFINITY)),
        }
    }
    (played.into_iter().map(|p| p.0).collect(), glides)
}

/// Balance à puissance constante, neutre au centre.
fn balance(pan: f32) -> (f32, f32) {
    let angle = (pan.clamp(-1.0, 1.0) + 1.0) * std::f32::consts::FRAC_PI_4;
    (angle.cos() * std::f32::consts::SQRT_2, angle.sin() * std::f32::consts::SQRT_2)
}

/// La hauteur d'une courbe à cet instant : droite entre deux points, plate avant le premier et après le dernier.
fn follow(points: &[(f64, f32)], beat: f64) -> f32 {
    let k = points.partition_point(|p| p.0 <= beat);
    if k == 0 {
        return points[0].1;
    }
    let a = points[k - 1];
    let Some(b) = points.get(k) else { return a.1 };
    a.1 + (b.1 - a.1) * ((beat - a.0) / (b.0 - a.0)) as f32
}

fn lanes(from: &[Lane]) -> Lanes {
    from.iter().filter(|l| !l.points.is_empty()).map(|l| {
        let mut points: Vec<_> = l.points.iter().map(|p| (p.beat, p.value.clamp(0.0, 1.0))).collect();
        points.sort_by(|a, b| a.0.total_cmp(&b.0));
        (l.param, points)
    }).collect()
}

/// Les réglages d'une tranche, piste ou bus, à un instant du morceau.
struct Mix {
    gain: f32,
    pan: (f32, f32),
    reverb: f32,
    delay: f32,
    cutoff: Option<f32>,
    drive: f32,
    squeeze: f32,
}
impl Mix {
    /// Les courbes prennent la main sur les boutons ; couper la tranche l'emporte sur tout.
    fn at(mut self, lanes: &Lanes, beat: f64, audible: bool) -> Self {
        for (param, points) in lanes {
            let v = follow(points, beat);
            // Les mêmes courses que les potentiomètres (types.ts, automation.ts).
            match param {
                Param::Volume => self.gain = 2.0 * v * v * v,
                Param::Pan => self.pan = balance(v * 2.0 - 1.0),
                Param::Reverb => self.reverb = v,
                Param::Delay => self.delay = v,
                Param::Cutoff => self.cutoff = Some(40.0 * 450f32.powf(v)),
                Param::Drive => self.drive = v,
                Param::Squeeze => self.squeeze = v,
            }
        }
        if !audible {
            self.gain = 0.0;
        }
        self
    }
    fn sides(&self) -> (f32, f32) {
        (self.gain * self.pan.0, self.gain * self.pan.1)
    }
}
impl CompiledTrack {
    fn mix(&self, beat: f64) -> Mix {
        Mix { gain: self.gain, pan: self.pan, reverb: self.reverb, delay: self.delay, cutoff: None, drive: 0.0, squeeze: 0.0 }.at(&self.lanes, beat, self.audible)
    }
}
impl CompiledBus {
    fn mix(&self, beat: f64) -> Mix {
        Mix { gain: self.gain, pan: self.pan, reverb: self.reverb, delay: self.delay, cutoff: None, drive: self.drive, squeeze: self.squeeze }.at(&self.lanes, beat, !self.mute)
    }
}

/// Où trouver les sons et les instruments qu'un projet nomme.
pub trait Stock {
    fn sound(&self, id: &str) -> Option<Shared>;
    /// Sans soundfont : seulement les instruments d'usine.
    fn patch(&self, font: &str, _bank: u16, program: u16) -> Option<Arc<Patch>> {
        if font == acoustic::FONT { acoustic::patch(program) } else { None }
    }
}
impl Stock for HashMap<String, Shared> {
    fn sound(&self, id: &str) -> Option<Shared> {
        self.get(id).cloned()
    }
}
impl Stock for (&HashMap<String, Shared>, &HashMap<String, Arc<Font>>) {
    fn sound(&self, id: &str) -> Option<Shared> {
        self.0.get(id).cloned()
    }
    fn patch(&self, font: &str, bank: u16, program: u16) -> Option<Arc<Patch>> {
        self.1.get(font).map_or_else(|| self.0.patch(font, bank, program), |f| f.patch(bank, program))
    }
}

/// Le projet préparé hors du fil audio : tout est trié et résolu.
pub struct Compiled {
    bpm: f64,
    cycle: Option<(f64, f64)>,
    metronome: bool,
    master: f32,
    tracks: Vec<CompiledTrack>,
    buses: Vec<CompiledBus>,
    /// Fin du dernier clip, en noires.
    pub end: f64,
    /// Ce qui va droit à la sortie attend les bus.
    line: Option<Line>,
    /// Retard total que les plugins ajoutent, en images.
    pub late: usize,
}

impl Compiled {
    pub fn empty() -> Self {
        Self { bpm: 120.0, cycle: None, metronome: false, master: 1.0, tracks: Vec::new(), buses: Vec::new(), end: 0.0, line: None, late: 0 }
    }

    /// Sans plugins : leurs pistes se taisent, leurs effets laissent passer.
    pub fn new(p: &Project, sounds: &impl Stock) -> Self {
        Self::with(p, sounds, &Rigs::new())
    }

    pub fn with(p: &Project, sounds: &impl Stock, rigs: &Rigs) -> Self {
        let solo = p.tracks.iter().any(|t| t.solo);
        let mut end = 0.0f64;
        let bpm = p.bpm.clamp(20.0, 400.0);
        // Le retard de chaque bus, puis de chaque piste, dans l'ordre où ils sont rangés.
        let (mut late_buses, mut late_tracks) = (Vec::new(), Vec::new());
        let mut buses: Vec<_> = p.buses.iter().filter(|b| b.id < MAX_BUSES).map(|b| {
            let (effects, late) = chain(&b.effects, rigs);
            late_buses.push(late);
            CompiledBus { slot: b.id, gain: b.volume.clamp(0.0, 2.0), pan: balance(b.pan), mute: b.mute, lanes: lanes(&b.automation), eq: [b.eq_low, b.eq_mid, b.eq_high], drive: b.drive.clamp(0.0, 1.0), squeeze: b.squeeze.clamp(0.0, 1.0), reverb: b.reverb, delay: b.delay, effects, line: None }
        }).collect();
        let mut tracks: Vec<_> = p.tracks.iter().filter(|t| t.id < MAX_TRACKS).map(|t| {
            let (mut events, mut glides, mut regions) = (Vec::new(), Vec::new(), Vec::new());
            let sings = matches!(t.instrument, Instrument::Synth { .. } | Instrument::Fm { .. } | Instrument::Sampler { .. });
            for c in t.clips.iter().filter(|c| !c.muted) {
                end = end.max(c.start + c.length);
                if let Some(sample) = c.sample.as_ref().and_then(|s| sounds.sound(s)) {
                    regions.push(Region { start: c.start, end: c.start + c.length, offset: c.offset, sample, speed: c.tempo.filter(|t| *t > 0.0).map_or(1.0, |t| bpm / t), tune: 2f64.powf(c.tune / 12.0) });
                }
                let pattern = if c.pattern > 0.01 { c.pattern } else { c.length.max(0.01) };
                let (notes, pulls) = if sings { slides(&c.notes, pattern) } else { (c.notes.clone(), Vec::new()) };
                let mut base = -c.offset;
                while base < c.length {
                    for n in notes.iter().filter(|n| n.start < pattern) {
                        let at = base + n.start;
                        if at >= 0.0 && at < c.length {
                            events.push(Event { beat: c.start + at, length: n.length.min(c.length - at), pitch: n.pitch, velocity: n.velocity.clamp(0.0, 1.0) });
                        }
                    }
                    glides.extend(pulls.iter().map(|g| Glide { beat: base + g.beat, ..*g }).filter(|g| g.beat >= 0.0 && g.beat < c.length).map(|g| Glide { beat: c.start + g.beat, ..g }));
                    base += pattern;
                }
            }
            events.sort_by(|a, b| a.beat.total_cmp(&b.beat));
            glides.sort_by(|a, b| a.beat.total_cmp(&b.beat));
            // Un bus supprimé rend la piste à la sortie générale.
            let output = t.output.filter(|o| buses.iter().any(|b| b.slot == *o));
            let mut sends = [0.0; MAX_BUSES];
            for s in t.sends.iter().filter(|s| s.bus < MAX_BUSES && Some(s.bus) != output) {
                sends[s.bus] = s.amount.clamp(0.0, 1.0);
            }
            if let Some(o) = output {
                sends[o] = 1.0;
            }
            let source = match &t.instrument {
                Instrument::Drums { pads } => Source::Drums(pads.iter().map(|p| PadSound { sample: sounds.sound(&p.sound), gain: p.gain, speed: 2f64.powf(p.tune as f64 / 12.0), hat: p.sound.starts_with("hat-") }).collect()),
                Instrument::Synth { params } => Source::Keys(Tone::Synth(*params)),
                Instrument::Fm { params } => Source::Keys(Tone::Fm(*params)),
                // Un instrument introuvable se tait, comme un son perdu.
                Instrument::Sampler { font, bank, program, params } => sounds.patch(font, *bank, *program).map_or(Source::Audio, |p| Source::Keys(Tone::Sampler(p, *params))),
                Instrument::Plugin { plugin } => rigs.get(&plugin.id).filter(|_| plugin.on).map_or(Source::Audio, |r| Source::Plugin(r.clone())),
                Instrument::Audio => Source::Audio,
            };
            let (effects, mut late) = chain(&t.effects, rigs);
            if let Source::Plugin(r) = &source {
                late += r.delay();
            }
            late_tracks.push(late);
            let audible = !t.mute && (!solo || t.solo);
            CompiledTrack {
                slot: t.id,
                source,
                gain: if audible { t.volume.clamp(0.0, 2.0) } else { 0.0 },
                audible,
                pan: balance(t.pan),
                lanes: lanes(&t.automation),
                eq: [t.eq_low, t.eq_mid, t.eq_high],
                reverb: t.reverb,
                delay: t.delay,
                chorus: t.chorus.clamp(0.0, 1.0),
                amp: t.amp,
                input: t.input,
                output,
                sends,
                events,
                glides,
                regions,
                effects,
                line: None,
            }
        }).collect();
        let (most_bus, most_track) = (late_buses.iter().copied().max().unwrap_or(0), late_tracks.iter().copied().max().unwrap_or(0));
        buses.iter_mut().zip(late_buses).for_each(|(b, late)| b.line = Line::new(most_bus - late));
        tracks.iter_mut().zip(late_tracks).for_each(|(t, late)| t.line = Line::new(most_track - late));
        Self {
            bpm,
            cycle: (p.looping && p.loop_end - p.loop_start > 0.05).then_some((p.loop_start, p.loop_end)),
            metronome: p.metronome,
            master: p.master.clamp(0.0, 2.0),
            tracks,
            buses,
            end,
            line: Line::new(most_bus),
            late: most_bus + most_track,
        }
    }
}

pub enum Message {
    Project(Box<Compiled>),
    Play,
    Pause,
    Seek(f64),
    NoteOn { track: usize, pitch: u8, velocity: f32 },
    NoteOff { track: usize, pitch: u8 },
    Audition(Arc<Sample>),
    /// Fait entendre un instrument à part du morceau, à la place du précédent ; aucun : silence.
    Demo(Option<Box<Demo>>),
    /// La piste que le clavier MIDI joue.
    Target(Option<usize>),
    Midi(Midi),
    /// Lance une prise après une mesure de décompte ; `Pause` la termine.
    Record(Box<Take>),
}

/// Une note jouée pendant une prise. Longueur négative : la touche est encore tenue.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Played {
    pub track: usize,
    pub start: f64,
    pub length: f64,
    pub pitch: u8,
    pub velocity: f32,
}

/// Préparée hors du fil audio, remplie par lui, puis rendue.
pub struct Take {
    /// Noire de la première image enregistrée.
    pub from: f64,
    pub to: f64,
    pub notes: Vec<Played>,
    tape: Option<Producer<Frame>>,
}
impl Take {
    pub fn new(tape: Option<Producer<Frame>>) -> Self {
        Self { from: 0.0, to: 0.0, notes: Vec::with_capacity(MAX_NOTES), tape }
    }
    fn press(&mut self, note: Played) {
        if self.notes.len() < MAX_NOTES {
            self.notes.push(note);
        }
    }
    fn lift(&mut self, track: usize, pitch: u8, beat: f64) {
        if let Some(n) = self.notes.iter_mut().rev().find(|n| n.length < 0.0 && n.track == track && n.pitch == pitch) {
            n.length = (beat - n.start).max(0.02);
        }
    }
}

/// Ce que le fil audio rend, à libérer ou à lire ailleurs.
pub enum Returned {
    Project(Box<Compiled>),
    Take(Box<Take>),
    Demo(Box<Demo>),
}

/// Un instrument qu'on essaie avant de le choisir. Il a son propre petit moteur : ni la lecture, ni les pistes, ni les
/// effets du morceau n'en savent rien.
pub struct Demo {
    engine: Engine,
    /// Images restantes.
    left: usize,
    fade: f32,
}
impl Demo {
    pub fn new(mut compiled: Compiled, rate: f32) -> Box<Self> {
        compiled.cycle = None;
        compiled.metronome = false;
        let seconds = compiled.end * 60.0 / compiled.bpm + 2.5;
        let mut engine = Engine::new(rate, Arc::new(Status::new()));
        engine.handle(Message::Project(Box::new(compiled)));
        engine.settle(0.0);
        engine.handle(Message::Play);
        Box::new(Self { engine, left: (seconds * rate as f64) as usize, fade: 1.0 })
    }
    /// `going` : il s'efface parce qu'un autre prend sa place.
    fn add(&mut self, going: bool, l: &mut [f32], r: &mut [f32]) {
        if self.left == 0 || self.fade <= 0.0 {
            return;
        }
        let n = l.len();
        self.left = self.left.saturating_sub(n);
        let (silence, mut a, mut b, mut c) = ([0.0; BLOCK], [0.0; BLOCK], [0.0; BLOCK], [0.0; BLOCK]);
        self.engine.block([&silence[..n]; 2], &mut a[..n], &mut b[..n], &mut c[..n]);
        let step = if going { 1.0 / (0.012 * self.engine.rate) } else { 0.0 };
        for k in 0..n {
            self.fade = (self.fade - step).max(0.0);
            l[k] += a[k] * self.fade;
            r[k] += b[k] * self.fade;
        }
    }
}

/// Ce qu'une piste garde d'un bloc à l'autre.
#[derive(Clone, Copy, Default)]
struct Strip {
    amp: AmpUnit,
    eq: Eq,
    gain: (f32, f32),
    sends: (f32, f32),
    /// Part qui va droit à la sortie générale, puis vers chaque bus.
    direct: f32,
    buses: [f32; MAX_BUSES],
}
#[derive(Clone, Copy, Default)]
struct BusStrip {
    eq: Eq,
    squeeze: Squeeze,
    gain: (f32, f32),
    sends: (f32, f32),
    /// Saturation et compression, qui suivent leur bouton sans à-coup.
    feel: (f32, f32),
}

/// Une note qu'un plugin tient. `left` : images avant de la lâcher ; aucune : elle est tenue à la main.
#[derive(Clone, Copy)]
struct Held {
    track: usize,
    pitch: u8,
    left: Option<u64>,
}

pub struct Engine {
    rate: f32,
    /// Ce que les plugins doivent savoir au prochain bloc, piste par piste.
    cues: Vec<(usize, Signal)>,
    signals: Vec<Signal>,
    held: Vec<Held>,
    project: Box<Compiled>,
    status: Arc<Status>,
    playing: bool,
    beat: f64,
    clock: u64,
    synths: Vec<SynthVoice>,
    samples: Vec<SampleVoice>,
    strips: Vec<Strip>,
    choruses: Vec<Chorus>,
    /// L'instrument à l'essai, et celui qu'il vient de remplacer.
    demo: Option<Box<Demo>>,
    leaving: Option<Box<Demo>>,
    buses: Vec<BusStrip>,
    stretchers: Vec<Stretcher>,
    /// Blocs joués, pour savoir quel étireur ne sert plus.
    turn: u64,
    reverb: Reverb,
    echo: Echo,
    limiter: Limiter,
    click: (f32, f32, usize),
    target: Option<usize>,
    pedal: bool,
    /// Touches relâchées pendant que la pédale les tient.
    waiting: [bool; 128],
    bend: f32,
    take: Option<Box<Take>>,
    count: f64,
}

impl Engine {
    pub fn new(rate: f32, status: Arc<Status>) -> Self {
        Self {
            rate,
            cues: Vec::with_capacity(MAX_CUES),
            signals: Vec::with_capacity(MAX_CUES),
            held: Vec::with_capacity(MAX_HELD),
            project: Box::new(Compiled::empty()),
            status,
            playing: false,
            beat: 0.0,
            clock: 0,
            synths: (0..SYNTH_VOICES).map(|_| SynthVoice::silent()).collect(),
            samples: (0..SAMPLE_VOICES).map(|_| SampleVoice::silent()).collect(),
            strips: vec![Strip::default(); MAX_TRACKS],
            choruses: vec![Chorus::new(); MAX_TRACKS],
            demo: None,
            leaving: None,
            buses: vec![BusStrip::default(); MAX_BUSES],
            stretchers: vec![Stretcher::idle(); STRETCHERS],
            turn: 0,
            reverb: Reverb::new(rate),
            echo: Echo::new(rate),
            limiter: Limiter::new(),
            click: (0.0, 0.0, 0),
            target: None,
            pedal: false,
            waiting: [false; 128],
            bend: 0.0,
            take: None,
            count: 0.0,
        }
    }

    /// Nouvelle carte son : tout ce qui dépend de la fréquence repart à neuf (hors du fil audio).
    pub fn set_rate(&mut self, rate: f32) {
        if rate != self.rate {
            self.rate = rate;
            self.reverb = Reverb::new(rate);
            self.echo = Echo::new(rate);
            (self.demo, self.leaving) = (None, None);
        }
    }

    /// Les gains partent de zéro : on les pose avant la première image.
    fn settle(&mut self, from: f64) {
        for t in &self.project.tracks {
            let mix = t.mix(from);
            let strip = &mut self.strips[t.slot];
            (strip.gain, strip.sends) = (mix.sides(), (mix.reverb, mix.delay));
            (strip.direct, strip.buses) = (if t.output.is_some() { 0.0 } else { 1.0 }, t.sends);
        }
        for b in &self.project.buses {
            let mix = b.mix(from);
            let strip = &mut self.buses[b.slot];
            (strip.gain, strip.sends, strip.feel) = (mix.sides(), (mix.reverb, mix.delay), (mix.drive, mix.squeeze));
        }
    }

    /// Applique un message ; rend ce qui doit être libéré ou lu ailleurs que sur le fil audio.
    pub fn handle(&mut self, m: Message) -> Option<Returned> {
        let mut back = None;
        match m {
            Message::Project(p) => {
                let mut old = std::mem::replace(&mut self.project, p);
                self.hand_over(&mut old);
                for v in self.synths.iter_mut().filter(|v| v.active()) {
                    let tone = |p: &'_ Compiled| p.tracks.iter().position(|t| t.slot == v.track);
                    let same = match (tone(&self.project).map(|i| &self.project.tracks[i].source), tone(&old).map(|i| &old.tracks[i].source)) {
                        (Some(Source::Keys(now)), Some(Source::Keys(before))) => now.carries_on(before),
                        _ => false,
                    };
                    if !same {
                        v.kill();
                    }
                }
                return Some(Returned::Project(old));
            }
            Message::Play => self.playing = true,
            Message::Pause => {
                self.playing = false;
                self.hush();
                back = self.end_take();
            }
            Message::Seek(b) => {
                self.beat = b.max(0.0);
                self.hush();
            }
            Message::NoteOn { track, pitch, velocity } => self.press(track, pitch, velocity),
            Message::NoteOff { track, pitch } => self.lift(track, pitch),
            Message::Target(track) => {
                if self.target != track {
                    self.synths.iter_mut().filter(|v| v.hold.is_none()).for_each(|v| v.release());
                    self.drop_held(|h| h.left.is_none());
                }
                self.target = track;
            }
            Message::Midi(m) => self.midi(m),
            Message::Record(mut take) => {
                back = self.end_take();
                (take.from, take.to) = (self.beat, self.beat);
                self.hush();
                self.count = COUNT_IN;
                self.take = Some(take);
                self.playing = true;
            }
            Message::Demo(next) => {
                let old = std::mem::replace(&mut self.demo, next);
                back = std::mem::replace(&mut self.leaving, old).map(Returned::Demo);
            }
            Message::Audition(s) => {
                self.samples.iter_mut().filter(|v| v.sample.is_some() && v.track.is_none()).for_each(|v| v.cut = true);
                if let Some(v) = self.samples.iter_mut().find(|v| v.sample.is_none()) {
                    *v = SampleVoice { sample: Some(s), gain: 0.8, ..SampleVoice::silent() };
                }
            }
        }
        self.publish();
        back
    }

    /// Le nouveau projet reprend le son retenu ; un plugin qui quitte sa piste lâche ses notes.
    fn hand_over(&mut self, old: &mut Compiled) {
        Line::inherit(&mut self.project.line, &mut old.line);
        for o in &mut old.buses {
            if let Some(b) = self.project.buses.iter_mut().find(|b| b.slot == o.slot) {
                Line::inherit(&mut b.line, &mut o.line);
            }
        }
        for o in &mut old.tracks {
            let now = self.project.tracks.iter_mut().find(|t| t.slot == o.slot);
            let same = matches!((&o.source, now.as_ref().map(|t| &t.source)), (Source::Plugin(a), Some(Source::Plugin(b))) if Arc::ptr_eq(a, b));
            if let Some(t) = now {
                Line::inherit(&mut t.line, &mut o.line);
            }
            if let (Source::Plugin(rig), false) = (&o.source, same) {
                self.held.retain(|h| h.track != o.slot);
                if let Ok(mut unit) = rig.unit.try_lock() {
                    unit.quiet();
                }
            }
        }
    }

    fn cue(&mut self, track: usize, at: usize, cue: Cue) {
        // Un relâchement passe toujours : une note ne reste jamais coincée.
        let room = if matches!(cue, Cue::Off { .. }) { MAX_CUES } else { MAX_CUES - MAX_HELD };
        if self.cues.len() < room {
            let order = self.cues.len();
            self.cues.push((track, Signal { at, cue, order }));
        }
    }

    fn drop_held(&mut self, which: impl Fn(&Held) -> bool) {
        let mut i = 0;
        while i < self.held.len() {
            if which(&self.held[i]) {
                let h = self.held.swap_remove(i);
                self.cue(h.track, 0, Cue::Off { pitch: h.pitch });
            } else {
                i += 1;
            }
        }
    }

    /// Une note pour le plugin de cette piste. La même, encore tenue, est d'abord lâchée.
    fn hold(&mut self, track: usize, pitch: u8, velocity: f32, wait: usize, hold: Option<u64>) {
        if let Some(i) = self.held.iter().position(|h| h.track == track && h.pitch == pitch) {
            let h = self.held.swap_remove(i);
            self.cue(track, h.left.map_or(wait, |l| wait.min(l as usize)), Cue::Off { pitch });
        }
        if self.held.len() < MAX_HELD {
            self.held.push(Held { track, pitch, left: hold.map(|h| wait as u64 + h.max(1)) });
            self.cue(track, wait, Cue::On { pitch, velocity });
        }
    }

    fn end_take(&mut self) -> Option<Returned> {
        let mut take = self.take.take()?;
        self.count = 0.0;
        take.to = self.beat;
        for n in take.notes.iter_mut().filter(|n| n.length < 0.0) {
            n.length = (self.beat - n.start).max(0.02);
        }
        Some(Returned::Take(take))
    }

    fn press(&mut self, track: usize, pitch: u8, velocity: f32) {
        self.trigger(track, pitch, velocity, 0, None);
        // Une note un peu en avance sur le premier temps compte pour lui.
        if let Some(take) = self.take.as_mut().filter(|_| self.count < 0.3) {
            take.press(Played { track, start: self.beat, length: -1.0, pitch, velocity });
        }
    }

    fn lift(&mut self, track: usize, pitch: u8) {
        self.synths.iter_mut().filter(|v| v.track == track && v.pitch == pitch && v.hold.is_none()).for_each(|v| v.release());
        self.drop_held(|h| h.track == track && h.pitch == pitch && h.left.is_none());
        if let Some(take) = &mut self.take {
            take.lift(track, pitch, self.beat);
        }
    }

    fn midi(&mut self, m: Midi) {
        let Some(track) = self.target else { return };
        // Une boîte à rythmes compte ses pads ; un clavier envoie des notes.
        let drums = self.project.tracks.iter().any(|t| t.slot == track && matches!(t.source, Source::Drums(_)));
        let key = |pitch| if drums { midi::pad(pitch) } else { Some(pitch) };
        match m {
            Midi::On { pitch, velocity } => {
                if let Some(p) = key(pitch) {
                    self.waiting[p as usize & 127] = false;
                    self.press(track, p, velocity);
                }
            }
            Midi::Off { pitch } => {
                if let Some(p) = key(pitch) {
                    if self.pedal {
                        self.waiting[p as usize & 127] = true;
                    } else {
                        self.lift(track, p);
                    }
                }
            }
            Midi::Pedal(down) => {
                self.pedal = down;
                for p in 0..128u8 {
                    if !down && std::mem::take(&mut self.waiting[p as usize]) {
                        self.lift(track, p);
                    }
                }
            }
            Midi::Bend(semitones) => {
                self.bend = semitones;
                self.cue(track, 0, Cue::Bend(semitones));
            }
        }
    }

    fn hush(&mut self) {
        self.synths.iter_mut().for_each(|v| v.release());
        self.samples.iter_mut().for_each(|v| v.cut = true);
        self.drop_held(|_| true);
    }

    fn publish(&self) {
        self.status.playing.store(self.playing, Relaxed);
        self.status.beat.store(self.beat.to_bits(), Relaxed);
        self.status.recording.store(self.take.is_some(), Relaxed);
        self.status.count.store(self.count.ceil() as u32, Relaxed);
    }

    fn trigger(&mut self, slot: usize, pitch: u8, velocity: f32, wait: usize, hold: Option<u64>) {
        let Some(t) = self.project.tracks.iter().find(|t| t.slot == slot) else { return };
        self.clock += 1;
        match &t.source {
            Source::Keys(tone) => {
                let mut start = |zone| {
                    // Voix libre, sinon la plus ancienne, en prenant d'abord celles qui s'éteignent.
                    let v = self.synths.iter_mut().min_by_key(|v| (v.active(), !v.releasing(), v.age)).unwrap();
                    v.start(tone, zone, slot, pitch, velocity, wait, hold, self.clock);
                };
                let Tone::Sampler(patch, _) = tone else { return start(0) };
                patch.matching(pitch, velocity).take(16).for_each(&mut start);
                // Un son d'une classe exclusive coupe les autres : charley fermé et ouvert.
                for v in self.synths.iter_mut().filter(|v| v.track == slot && v.age != self.clock) {
                    let class = |i: usize| patch.zones.get(i).map_or(0, |z| z.class);
                    if v.zone().is_some_and(|z| class(z) != 0 && patch.matching(pitch, velocity).any(|n| class(n) == class(z))) {
                        v.choke();
                    }
                }
            }
            Source::Drums(pads) => {
                let Some((pad, Some(sample))) = pads.get(pitch as usize).map(|p| (p, p.sample.clone())) else { return };
                let (gain, speed) = (pad.gain * velocity, pad.speed);
                for v in self.samples.iter_mut().filter(|v| v.track == Some(slot)) {
                    if v.pad == pitch || (pad.hat && pads.get(v.pad as usize).is_some_and(|p| p.hat)) {
                        v.cut = true;
                    }
                }
                if let Some(v) = self.samples.iter_mut().find(|v| v.sample.is_none()) {
                    *v = SampleVoice { track: Some(slot), sample: Some(sample), pad: pitch, wait, pos: 0.0, speed, gain, fade: 1.0, cut: false };
                }
            }
            Source::Plugin(_) => self.hold(slot, pitch, velocity, wait, hold),
            Source::Audio => {}
        }
    }

    /// Remplit deux canaux de même longueur, sans entrée, clics compris.
    pub fn render(&mut self, left: &mut [f32], right: &mut [f32]) {
        let (silence, mut click) = ([0.0; BLOCK], [0.0; BLOCK]);
        for (l, r) in left.chunks_mut(BLOCK).zip(right.chunks_mut(BLOCK)) {
            let n = l.len();
            self.block([&silence[..n]; 2], l, r, &mut click[..n]);
            for ((l, r), c) in l.iter_mut().zip(r).zip(&click) {
                (*l, *r) = ((*l + c).clamp(-1.0, 1.0), (*r + c).clamp(-1.0, 1.0));
            }
        }
        self.publish();
    }

    /// Avec la carte son : `input` entre, le métronome sort à part pour ne jamais partir en direct.
    pub fn render_live(&mut self, input: [&[f32]; 2], left: &mut [f32], right: &mut [f32], click: &mut [f32]) {
        let mut at = 0;
        for ((l, r), c) in left.chunks_mut(BLOCK).zip(right.chunks_mut(BLOCK)).zip(click.chunks_mut(BLOCK)) {
            let n = l.len();
            self.block([&input[0][at..at + n], &input[1][at..at + n]], l, r, c);
            at += n;
        }
        self.publish();
    }

    fn block(&mut self, input: [&[f32]; 2], out_l: &mut [f32], out_r: &mut [f32], click: &mut [f32]) {
        let n = out_l.len();
        // Les courbes d'automation se lisent là où est la tête, même à l'arrêt.
        let here = self.beat;
        let mut scope = self.status.scope_at.load(Relaxed);
        for (a, b) in input[0].iter().zip(input[1]) {
            // L'accordeur écoute la prise où la guitare est branchée.
            self.status.scope[scope].store((a + b).to_bits(), Relaxed);
            scope = (scope + 1) % self.status.scope.len();
        }
        self.status.scope_at.store(scope, Relaxed);
        for ch in 0..2 {
            Status::raise(&self.status.input[ch], input[ch].iter().fold(0.0, |m, x| m.max(x.abs())));
        }
        out_l.fill(0.0);
        out_r.fill(0.0);
        // Morceaux de bloc entre deux retours de boucle : (image, noire, durée en images).
        let mut parts = [(0usize, 0.0f64, 0usize); 8];
        let mut count = 0;
        let per_frame = self.project.bpm / 60.0 / self.rate as f64;
        if self.playing {
            let mut at = 0;
            if self.count > 0.0 {
                let left = (self.count / per_frame).ceil() as usize;
                at = left.min(n);
                let from = COUNT_IN - self.count;
                let b = (from - 1e-9).ceil();
                if b < (from + at as f64 * per_frame).min(COUNT_IN) - 1e-9 {
                    self.knock(b == 0.0, ((b - from).max(0.0) / per_frame) as usize);
                }
                self.count = if left <= n { 0.0 } else { self.count - at as f64 * per_frame };
            }
            while at < n && count < parts.len() {
                let mut len = n - at;
                if let Some((start, end)) = self.project.cycle.filter(|_| self.take.is_none()) {
                    if self.beat < end {
                        let left = ((end - self.beat) / per_frame).ceil() as usize;
                        if left <= len {
                            len = left.max(1);
                            parts[count] = (at, self.beat, len);
                            self.beat = start;
                            count += 1;
                            at += len;
                            continue;
                        }
                    }
                }
                parts[count] = (at, self.beat, len);
                self.beat += len as f64 * per_frame;
                count += 1;
                at += len;
            }
        }
        let parts = &parts[..count];
        for &(at, from, len) in parts {
            self.schedule(at, from, from + len as f64 * per_frame, per_frame);
            if let Some(tape) = self.take.as_mut().and_then(|t| t.tape.as_mut()) {
                for k in at..at + len {
                    // Un disque trop lent perd des images plutôt que de bloquer le son.
                    let _ = tape.push((input[0][k], input[1][k]));
                }
            }
        }

        // Les notes qui finissent dans ce bloc.
        let mut i = 0;
        while i < self.held.len() {
            let Held { track, pitch, left } = self.held[i];
            match left {
                Some(left) if left < n as u64 => {
                    self.held.swap_remove(i);
                    self.cue(track, left as usize, Cue::Off { pitch });
                    continue;
                }
                Some(left) => self.held[i].left = Some(left - n as u64),
                None => {}
            }
            i += 1;
        }
        let moment = Moment { playing: self.playing && self.count <= 0.0, recording: self.take.is_some(), beat: here, bpm: self.project.bpm, cycle: self.project.cycle };

        self.turn += 1;
        let mut sends = [[0.0f32; BLOCK]; 4];
        let mut lanes = [[[0.0f32; BLOCK]; 2]; MAX_BUSES];
        for i in 0..self.project.tracks.len() {
            let (mut l, mut r) = ([0.0f32; BLOCK], [0.0f32; BLOCK]);
            let (l, r) = (&mut l[..n], &mut r[..n]);
            let t = &mut self.project.tracks[i];
            let mix = t.mix(here);
            if let Source::Plugin(rig) = &t.source {
                self.signals.clear();
                self.signals.extend(self.cues.iter().filter(|c| c.0 == t.slot).map(|c| c.1));
                self.signals.sort_unstable_by_key(|s| (s.at, s.order));
                rig.run(&moment, &self.signals, l, r);
            }
            if let Source::Keys(tone) = &mut t.source {
                let set = match tone {
                    Tone::Synth(p) => Some(&mut p.cutoff),
                    Tone::Sampler(_, p) => Some(&mut p.cutoff),
                    Tone::Fm(_) => None,
                };
                // La courbe du filtre le mène ; sans courbe, il reste à son bouton.
                if let (Some(cutoff), Some(v)) = (set, mix.cutoff) {
                    *cutoff = v;
                }
                for v in self.synths.iter_mut().filter(|v| v.track == t.slot && v.active()) {
                    v.render(tone, self.rate, self.bend, l, r);
                }
            }
            for v in self.samples.iter_mut().filter(|v| v.track == Some(t.slot)) {
                v.render(self.rate, l, r);
            }
            for &(at, from, len) in parts {
                for region in &t.regions {
                    if from >= region.end || from + len as f64 * per_frame <= region.start {
                        continue;
                    }
                    let grains = region.stretched().then(|| Stretcher::pick(&mut self.stretchers, (t.slot, region.start.to_bits(), region.offset.to_bits(), Arc::as_ptr(&region.sample) as usize), self.turn));
                    region.render(grains, from, per_frame, self.rate, &mut l[at..at + len], &mut r[at..at + len]);
                }
            }
            if let Some(i) = t.input.filter(|i| i.monitor) {
                let picks = match i.channel {
                    0 => [0, 0],
                    1 => [1, 1],
                    _ => [0, 1],
                };
                for k in 0..n {
                    l[k] += input[picks[0]][k];
                    r[k] += input[picks[1]][k];
                }
            }
            let strip = &mut self.strips[t.slot];
            if let Some(amp) = &t.amp {
                strip.amp.run(amp, self.rate, l, r);
            }
            self.choruses[t.slot].run(t.chorus, self.rate, l, r);
            for rig in &t.effects {
                rig.run(&moment, &[], l, r);
            }
            strip.eq.tune(t.eq[0], t.eq[1], t.eq[2], self.rate);
            let flat = strip.eq.flat();
            let goal = mix.sides();
            let glide = 1.0 - (-1.0 / (0.008 * self.rate)).exp();
            let mut peak = 0.0f32;
            for k in 0..n {
                let (mut a, mut b) = (l[k], r[k]);
                if !flat {
                    (a, b) = (strip.eq.run(0, a), strip.eq.run(1, b));
                }
                strip.gain.0 += (goal.0 - strip.gain.0) * glide;
                strip.gain.1 += (goal.1 - strip.gain.1) * glide;
                (a, b) = (a * strip.gain.0, b * strip.gain.1);
                peak = peak.max(a.abs()).max(b.abs());
                if let Some(line) = &mut t.line {
                    (a, b) = line.run(a, b);
                }
                strip.direct += (if t.output.is_some() { 0.0 } else { 1.0 } - strip.direct) * glide;
                out_l[k] += a * strip.direct;
                out_r[k] += b * strip.direct;
                for bus in &self.project.buses {
                    let part = &mut strip.buses[bus.slot];
                    *part += (t.sends[bus.slot] - *part) * glide;
                    lanes[bus.slot][0][k] += a * *part;
                    lanes[bus.slot][1][k] += b * *part;
                }
                strip.sends.0 += (mix.reverb - strip.sends.0) * glide;
                strip.sends.1 += (mix.delay - strip.sends.1) * glide;
                sends[0][k] += a * strip.sends.0;
                sends[1][k] += b * strip.sends.0;
                sends[2][k] += a * strip.sends.1;
                sends[3][k] += b * strip.sends.1;
            }
            Status::raise(&self.status.peaks[t.slot], peak);
        }

        let glide = 1.0 - (-1.0 / (0.008 * self.rate)).exp();
        self.cues.clear();
        if let Some(line) = &mut self.project.line {
            for (l, r) in out_l.iter_mut().zip(out_r.iter_mut()) {
                (*l, *r) = line.run(*l, *r);
            }
        }
        for bus in &mut self.project.buses {
            let [l, r] = &mut lanes[bus.slot];
            for rig in &bus.effects {
                rig.run(&moment, &[], &mut l[..n], &mut r[..n]);
            }
            let strip = &mut self.buses[bus.slot];
            let mix = bus.mix(here);
            let goal = mix.sides();
            strip.eq.tune(bus.eq[0], bus.eq[1], bus.eq[2], self.rate);
            let flat = strip.eq.flat();
            let mut peak = 0.0f32;
            for k in 0..n {
                let (mut a, mut b) = (lanes[bus.slot][0][k], lanes[bus.slot][1][k]);
                strip.feel.0 += (mix.drive - strip.feel.0) * glide;
                strip.feel.1 += (mix.squeeze - strip.feel.1) * glide;
                if strip.feel.0 > 1e-4 {
                    (a, b) = (fx::drive(a, strip.feel.0), fx::drive(b, strip.feel.0));
                }
                if !flat {
                    (a, b) = (strip.eq.run(0, a), strip.eq.run(1, b));
                }
                if strip.feel.1 > 1e-4 {
                    (a, b) = strip.squeeze.run(a, b, strip.feel.1, self.rate);
                }
                strip.gain.0 += (goal.0 - strip.gain.0) * glide;
                strip.gain.1 += (goal.1 - strip.gain.1) * glide;
                (a, b) = (a * strip.gain.0, b * strip.gain.1);
                peak = peak.max(a.abs()).max(b.abs());
                if let Some(line) = &mut bus.line {
                    (a, b) = line.run(a, b);
                }
                out_l[k] += a;
                out_r[k] += b;
                strip.sends.0 += (mix.reverb - strip.sends.0) * glide;
                strip.sends.1 += (mix.delay - strip.sends.1) * glide;
                sends[0][k] += a * strip.sends.0;
                sends[1][k] += b * strip.sends.0;
                sends[2][k] += a * strip.sends.1;
                sends[3][k] += b * strip.sends.1;
            }
            Status::raise(&self.status.peaks[MAX_TRACKS + bus.slot], peak);
        }

        for v in self.samples.iter_mut().filter(|v| v.track.is_none()) {
            v.render(self.rate, out_l, out_r);
        }
        if let Some(d) = &mut self.demo {
            d.add(false, out_l, out_r);
        }
        if let Some(d) = &mut self.leaving {
            d.add(true, out_l, out_r);
        }
        let delay = (0.75 / per_frame) as usize;
        let mut peak = (0.0f32, 0.0f32);
        for k in 0..n {
            let e = self.echo.run(sends[2][k], sends[3][k], delay);
            let v = self.reverb.run(sends[0][k] + e.0 * 0.15, sends[1][k] + e.1 * 0.15);
            let m = self.project.master;
            click[k] = self.tick();
            let (l, r) = self.limiter.run((out_l[k] + v.0 + e.0) * m, (out_r[k] + v.1 + e.1) * m, self.rate);
            (out_l[k], out_r[k]) = (l, r);
            peak = (peak.0.max(l.abs()), peak.1.max(r.abs()));
        }
        Status::raise(&self.status.master[0], peak.0);
        Status::raise(&self.status.master[1], peak.1);
    }

    /// Lance ce qui commence dans [from, to[.
    fn schedule(&mut self, at: usize, from: f64, to: f64, per_frame: f64) {
        for i in 0..self.project.tracks.len() {
            let slot = self.project.tracks[i].slot;
            let mut k = self.project.tracks[i].events.partition_point(|e| e.beat < from - 1e-9);
            while let Some(e) = self.project.tracks[i].events.get(k).filter(|e| e.beat < to - 1e-9) {
                let wait = at + ((e.beat - from).max(0.0) / per_frame) as usize;
                let hold = (e.length / per_frame) as u64;
                let (pitch, velocity) = (e.pitch, e.velocity);
                self.trigger(slot, pitch, velocity, wait, Some(hold));
                k += 1;
            }
            let glides = &self.project.tracks[i].glides;
            let first = glides.partition_point(|g| g.beat < from - 1e-9);
            for g in glides[first..].iter().take_while(|g| g.beat < to - 1e-9) {
                // La touche tenue à la main n'est jamais tirée : seulement la note du morceau, la plus récente.
                let held = |v: &SynthVoice| v.active() && v.track == slot && v.pitch == g.key && v.hold.is_some();
                let Some(age) = self.synths.iter().filter(|v| held(v)).map(|v| v.age).max() else { continue };
                // Une note d'échantillonneur peut tenir en plusieurs voix : elles glissent ensemble.
                for v in self.synths.iter_mut().filter(|v| held(v) && v.age == age) {
                    v.glide(g.to as f32, at + ((g.beat - from).max(0.0) / per_frame) as usize, (g.length / per_frame) as u32);
                }
            }
        }
        if self.project.metronome {
            let b = (from - 1e-9).ceil();
            if b < to - 1e-9 {
                self.knock((b as i64).rem_euclid(4) == 0, at + ((b - from).max(0.0) / per_frame) as usize);
            }
        }
    }

    fn knock(&mut self, strong: bool, wait: usize) {
        // Le clic attend, comme tout le reste, le plugin le plus en retard.
        self.click = (0.0, if strong { 1_760.0 } else { 1_174.0 }, wait + self.project.late + 1);
    }

    #[inline]
    fn tick(&mut self) -> f32 {
        let (t, hz, wait) = &mut self.click;
        if *wait > 1 {
            *wait -= 1;
            return 0.0;
        }
        if *wait == 0 || *t > 0.06 {
            return 0.0;
        }
        let y = (*t * *hz * std::f32::consts::TAU).sin() * (-*t * 70.0).exp() * 0.35;
        *t += 1.0 / self.rate;
        y
    }
}

impl Region {
    fn stretched(&self) -> bool {
        (self.speed - 1.0).abs() > 1e-6 || (self.tune - 1.0).abs() > 1e-6
    }

    /// Lit directement à la position du transport : déplacer la tête de lecture suffit, sans voix à relancer.
    fn render(&self, mut grains: Option<&mut Stretcher>, from: f64, per_frame: f64, rate: f32, l: &mut [f32], r: &mut [f32]) {
        let edge = 0.003 * rate as f64;
        let ratio = self.sample.rate as f64 / rate as f64;
        for (k, (l, r)) in l.iter_mut().zip(r).enumerate() {
            let beat = from + k as f64 * per_frame;
            if beat < self.start || beat >= self.end {
                continue;
            }
            // Fondus de 3 ms aux bords : une coupe ne claque pas.
            let (a, b) = ((beat - self.start) / per_frame, (self.end - beat) / per_frame);
            let fade = (if self.offset > 0.0 { a / edge } else { 1.0 }).min(b / edge).min(1.0) as f32;
            let at = (beat - self.start + self.offset) / per_frame * ratio;
            let s = match &mut grains {
                // Plus aigu : le son étiré d'autant est relu plus vite.
                Some(g) => g.frame(&self.sample, at * self.tune, self.speed / self.tune),
                None => self.sample.at(at),
            };
            *l += s.0 * fade;
            *r += s.1 * fade;
        }
    }
}

/// Un extrait pris là où il se passe le plus de choses : (seconde de départ, images).
pub fn excerpt(compiled: Compiled, rate: u32, seconds: f64) -> (f64, Vec<Frame>) {
    let span = seconds * compiled.bpm / 60.0;
    let weigh = |from: f64| {
        let to = from + span;
        compiled.tracks.iter().filter(|t| t.gain > 0.0).map(|t| {
            let heard: f64 = t.regions.iter().map(|r| (r.end.min(to) - r.start.max(from)).max(0.0)).sum();
            // Chaque piste pèse autant, qu'elle ait dix notes ou mille.
            let hits = t.events.iter().filter(|e| e.beat >= from && e.beat < to).count() as f64;
            (heard * 4.0 + hits).sqrt()
        }).sum::<f64>()
    };
    let last = ((compiled.end - span) / 4.0).ceil().max(0.0) as usize;
    let from = (0..=last).map(|bar| bar as f64 * 4.0).fold((0.0, -1.0), |best, b| { let w = weigh(b); if w > best.1 { (b, w) } else { best } }).0;
    let (start, length) = (from * 60.0 / compiled.bpm, ((compiled.end - from) * 60.0 / compiled.bpm).clamp(0.0, seconds));
    let mut frames = Bounce::new(compiled, rate, from, length).all();
    let (n, fade) = (frames.len(), (rate as usize * 2 / 5).max(1));
    for (i, f) in frames.iter_mut().enumerate() {
        let g = (i.min(n - 1 - i) as f32 / fade as f32).min(1.0);
        *f = (f.0 * g, f.1 * g);
    }
    (start, frames)
}

/// Rend tout le morceau d'un coup, avec la queue des effets.
pub fn bounce(compiled: Compiled, rate: u32) -> Vec<Frame> {
    Bounce::whole(compiled, rate).all()
}

/// Un rendu qui avance par morceaux : on montre où il en est, et on peut l'arrêter.
pub struct Bounce {
    engine: Engine,
    /// Images de retard des plugins, à jeter au début.
    skip: usize,
    total: usize,
    out: Vec<Frame>,
}
impl Bounce {
    pub fn whole(compiled: Compiled, rate: u32) -> Self {
        let seconds = compiled.end * 60.0 / compiled.bpm + 3.0;
        Self::new(compiled, rate, 0.0, seconds)
    }

    fn new(mut compiled: Compiled, rate: u32, from: f64, seconds: f64) -> Self {
        compiled.cycle = None;
        compiled.metronome = false;
        let skip = compiled.late;
        let mut engine = Engine::new(rate as f32, Arc::new(Status::new()));
        engine.handle(Message::Project(Box::new(compiled)));
        engine.handle(Message::Seek(from));
        engine.handle(Message::Play);
        engine.settle(from);
        let total = (seconds * rate as f64) as usize;
        Self { engine, skip, total, out: Vec::with_capacity(total) }
    }

    /// Rend environ `frames` images de plus ; dit la part déjà faite, 1 quand c'est fini.
    pub fn step(&mut self, frames: usize) -> f64 {
        let goal = (self.out.len() + frames).min(self.total);
        let (mut l, mut r) = ([0.0; BLOCK], [0.0; BLOCK]);
        while self.skip > 0 {
            let n = self.skip.min(BLOCK);
            self.engine.render(&mut l[..n], &mut r[..n]);
            self.skip -= n;
        }
        while self.out.len() < goal {
            let n = (self.total - self.out.len()).min(BLOCK);
            self.engine.render(&mut l[..n], &mut r[..n]);
            self.out.extend(l[..n].iter().copied().zip(r[..n].iter().copied()));
        }
        if self.out.len() >= self.total { 1.0 } else { self.out.len() as f64 / self.total as f64 }
    }

    pub fn all(mut self) -> Vec<Frame> {
        self.step(self.total);
        self.out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        model::{Bus, Clip, Pad, Point, SynthParams, Track, Wave},
        sounds,
    };

    const RATE: usize = 48_000;

    fn sounds() -> HashMap<String, Shared> {
        sounds::factory().into_iter().map(|s| (s.id.clone(), Arc::new(s))).collect()
    }
    /// 120 à la noire : une noire = 24 000 images.
    fn project(tracks: Vec<Track>) -> Project {
        Project { bpm: 120.0, looping: false, loop_start: 0.0, loop_end: 0.0, metronome: false, master: 1.0, tracks, buses: vec![] }
    }
    fn track(id: usize, instrument: Instrument, clips: Vec<Clip>) -> Track {
        Track { id, instrument, volume: 0.8, pan: 0.0, mute: false, solo: false, eq_low: 0.0, eq_mid: 0.0, eq_high: 0.0, reverb: 0.0, delay: 0.0, chorus: 0.0, amp: None, input: None, automation: vec![], output: None, sends: vec![], effects: vec![], clips }
    }
    fn clip(start: f64, length: f64, notes: &[(f64, f64, u8, f32)]) -> Clip {
        let notes = notes.iter().map(|&(start, length, pitch, velocity)| Note { start, length, pitch, velocity, slide: false }).collect();
        Clip { start, length, offset: 0.0, pattern: 0.0, notes, sample: None, tempo: None, tune: 0.0, muted: false }
    }
    fn drums() -> Instrument {
        Instrument::Drums { pads: ["kick-dry", "hat-open", "hat-closed"].map(|s| Pad { sound: s.into(), gain: 1.0, tune: 0.0 }).into() }
    }
    fn synth() -> Instrument {
        Instrument::Synth { params: SynthParams { wave_a: Wave::Saw, wave_b: Wave::Square, mix: 0.4, detune: 8.0, octave: 0.0, cutoff: 4_000.0, resonance: 0.3, env_amount: 1.0, attack: 0.002, decay: 0.2, sustain: 0.7, release: 0.05, ..SynthParams::default() } }
    }
    fn run(p: &Project, frames: usize) -> Vec<f32> {
        let mut e = Engine::new(RATE as f32, Arc::new(Status::new()));
        e.handle(Message::Project(Box::new(Compiled::new(p, &sounds()))));
        e.handle(Message::Play);
        let (mut l, mut r) = (vec![0.0; frames], vec![0.0; frames]);
        e.render(&mut l, &mut r);
        assert!(l.iter().chain(&r).all(|x| x.is_finite() && x.abs() <= 1.0));
        l
    }
    fn energy(x: &[f32]) -> f32 {
        x.iter().map(|v| v * v).sum()
    }

    #[test]
    fn a_note_starts_on_its_exact_frame() {
        let out = run(&project(vec![track(0, drums(), vec![clip(1.0, 4.0, &[(0.5, 0.25, 0, 1.0)])])]), RATE * 2);
        assert_eq!(energy(&out[..36_000]), 0.0);
        assert!(energy(&out[36_000..36_200]) > 0.01);
    }

    #[test]
    fn a_short_pattern_repeats_until_the_clip_ends() {
        let short = Clip { pattern: 1.0, ..clip(0.0, 3.0, &[(0.0, 0.2, 2, 1.0)]) };
        let c = Compiled::new(&project(vec![track(0, drums(), vec![short])]), &sounds());
        assert_eq!(c.tracks[0].events.iter().map(|e| e.beat).collect::<Vec<_>>(), [0.0, 1.0, 2.0]);
        assert_eq!(c.end, 3.0);
    }

    #[test]
    fn a_split_clip_plays_the_same_notes_as_the_whole() {
        let whole = Clip { pattern: 4.0, ..clip(2.0, 8.0, &[(0.0, 0.2, 0, 1.0), (2.5, 0.2, 1, 1.0)]) };
        let left = Clip { length: 5.0, ..whole.clone() };
        let right = Clip { start: 7.0, length: 3.0, offset: 1.0, ..whole.clone() };
        let beats = |clips| Compiled::new(&project(vec![track(0, drums(), clips)]), &sounds()).tracks[0].events.iter().map(|e| (e.beat, e.pitch)).collect::<Vec<_>>();
        assert_eq!(beats(vec![whole]), beats(vec![left, right]));
    }

    #[test]
    fn the_loop_replays_every_event_once_per_turn() {
        let mut p = project(vec![track(0, drums(), vec![clip(0.0, 8.0, &[(0.0, 0.1, 0, 1.0), (1.5, 0.1, 0, 1.0)])])]);
        (p.looping, p.loop_start, p.loop_end) = (true, 0.0, 1.0);
        let out = run(&p, RATE * 2);
        // Quatre tours d'une noire ; la note à 1,5 est hors boucle.
        for turn in 0..4 {
            let at = turn * 24_000;
            assert!(energy(&out[at..at + 400]) > 0.1, "tour {turn}");
            assert!(energy(&out[at + 20_000..at + 23_900]) < 0.001, "tour {turn}");
        }
    }

    #[test]
    fn mute_and_solo_decide_who_is_heard() {
        let note = || vec![clip(0.0, 4.0, &[(0.0, 4.0, 60, 1.0)])];
        let heard = |tracks| energy(&run(&project(tracks), RATE)) > 0.1;
        assert!(heard(vec![track(0, synth(), note())]));
        assert!(!heard(vec![Track { mute: true, ..track(0, synth(), note()) }]));
        assert!(!heard(vec![track(0, synth(), note()), Track { solo: true, ..track(1, drums(), vec![]) }]));
    }

    #[test]
    fn a_closed_hat_cuts_the_open_one() {
        let out = |notes: &[_]| run(&project(vec![track(0, drums(), vec![clip(0.0, 4.0, notes)])]), 24_000);
        let alone = out(&[(0.0, 0.1, 1, 1.0)]);
        let cut = out(&[(0.0, 0.1, 1, 1.0), (0.1, 0.1, 2, 0.01)]);
        assert!(energy(&cut[4_800..]) < energy(&alone[4_800..]) * 0.05);
    }

    #[test]
    fn an_audio_clip_follows_the_playhead_and_its_offset() {
        let mut all = sounds();
        let ramp = (0..96_000).map(|i| i as f32 / 96_000.0).collect();
        all.insert("ramp".into(), Arc::new(Sample::new("ramp", "Rampe", RATE as u32, ramp, vec![0.0; 96_000])));
        let c = Clip { offset: 1.0, sample: Some("ramp".into()), ..clip(1.0, 2.0, &[]) };
        let mut e = Engine::new(RATE as f32, Arc::new(Status::new()));
        e.handle(Message::Project(Box::new(Compiled::new(&project(vec![track(0, Instrument::Audio, vec![c])]), &all))));
        e.handle(Message::Seek(2.0));
        e.handle(Message::Play);
        let (mut l, mut r) = (vec![0.0; 9_600], vec![0.0; 9_600]);
        e.render(&mut l, &mut r);
        // À la noire 2, le clip lit sa noire 2 (une d'avance de décalage) : image 48 000 du fichier et la suite.
        let expected = (48_000.0 + 9_599.0) / 96_000.0 * 0.8;
        assert!((l[9_599] - expected).abs() < 0.01, "{} au lieu de {expected}", l[9_599]);
    }

    #[test]
    fn a_held_key_sounds_until_it_is_released() {
        let mut e = Engine::new(RATE as f32, Arc::new(Status::new()));
        e.handle(Message::Project(Box::new(Compiled::new(&project(vec![track(3, synth(), vec![])]), &sounds()))));
        let second = |e: &mut Engine| {
            let (mut l, mut r) = (vec![0.0; RATE], vec![0.0; RATE]);
            e.render(&mut l, &mut r);
            energy(&l[RATE / 2..])
        };
        e.handle(Message::NoteOn { track: 3, pitch: 57, velocity: 1.0 });
        assert!(second(&mut e) > 1.0);
        e.handle(Message::NoteOff { track: 3, pitch: 57 });
        assert!(second(&mut e) < 1e-6);
    }

    #[test]
    fn a_muted_clip_stays_silent() {
        let c = |muted| Clip { muted, ..clip(0.0, 2.0, &[(0.0, 1.0, 57, 1.0)]) };
        let heard = |muted| {
            let p = Project { tracks: vec![track(0, synth(), vec![c(muted)])], ..project(vec![]) };
            bounce(Compiled::new(&p, &sounds()), RATE as u32).iter().map(|f| f.0.abs()).fold(0.0, f32::max)
        };
        assert!(heard(false) > 0.01);
        assert_eq!(heard(true), 0.0);
    }

    #[test]
    fn a_curve_moves_the_setting_it_draws() {
        let curve = |param, points: &[(f64, f32)]| vec![Lane { param, points: points.iter().map(|&(beat, value)| Point { beat, value }).collect() }];
        let song = |automation| project(vec![Track { automation, ..track(0, synth(), vec![clip(0.0, 8.0, &[(0.0, 8.0, 57, 1.0)])]) }]);
        let render = |automation| bounce(Compiled::new(&song(automation), &sounds()), RATE as u32);
        // Un fondu de sortie sur huit noires : quatre secondes à 120.
        let fade = render(curve(Param::Volume, &[(8.0, 0.0), (0.0, 0.7)]));
        let loud = |f: &[Frame]| f.iter().map(|f| f.0.abs().max(f.1.abs())).fold(0.0, f32::max);
        let second = |i: usize| loud(&fade[i * RATE..(i + 1) * RATE]);
        assert!(second(0) > second(1) && second(1) > second(2) && second(2) > second(3), "{} {} {} {}", second(0), second(1), second(2), second(3));
        assert!(loud(&fade[4 * RATE + 4_800..]) < 0.002);
        // À fond à gauche puis à fond à droite.
        let turn = render(curve(Param::Pan, &[(0.0, 0.0), (3.9, 0.0), (4.1, 1.0)]));
        assert!(turn[RATE..2 * RATE - 6_000].iter().all(|f| f.1.abs() < 1e-3) && turn[3 * RATE..4 * RATE - 6_000].iter().all(|f| f.0.abs() < 1e-3));
        // Un filtre presque fermé laisse passer moins de son.
        assert!(loud(&render(curve(Param::Cutoff, &[(0.0, 0.05)]))[RATE..3 * RATE]) < 0.5 * loud(&render(curve(Param::Cutoff, &[(0.0, 1.0)]))[RATE..3 * RATE]));
        // Couper la piste l'emporte sur la courbe.
        let mut p = song(curve(Param::Volume, &[(0.0, 1.0)]));
        p.tracks[0].mute = true;
        assert_eq!(loud(&bounce(Compiled::new(&p, &sounds()), RATE as u32)), 0.0);
    }

    #[test]
    fn a_curve_moves_a_bus_and_all_that_goes_through_it() {
        let bus = |automation, mute| Bus { id: 2, volume: 1.0, pan: 0.0, mute, eq_low: 0.0, eq_mid: 0.0, eq_high: 0.0, drive: 0.0, squeeze: 0.0, reverb: 0.0, delay: 0.0, automation, effects: vec![] };
        let curve = |param, points: &[(f64, f32)]| vec![Lane { param, points: points.iter().map(|&(beat, value)| Point { beat, value }).collect() }];
        let render = |automation, mute| {
            let t = Track { output: Some(2), ..track(0, synth(), vec![clip(0.0, 8.0, &[(0.0, 8.0, 57, 1.0)])]) };
            bounce(Compiled::new(&Project { buses: vec![bus(automation, mute)], ..project(vec![t]) }, &sounds()), RATE as u32)
        };
        let loud = |f: &[Frame]| f.iter().map(|f| f.0.abs().max(f.1.abs())).fold(0.0, f32::max);
        let fade = render(curve(Param::Volume, &[(0.0, 0.8), (6.0, 0.0)]), false);
        assert!(loud(&fade[RATE / 2..RATE]) > 0.02 && loud(&fade[3 * RATE + 4_800..4 * RATE]) < 0.001);
        assert!(loud(&fade[RATE / 2..RATE]) > 2.0 * loud(&fade[2 * RATE..2 * RATE + 9_600]));
        // La saturation monte : le même son sort plus fort et plus dense.
        let energy = |f: &[Frame]| f.iter().map(|f| f.0 * f.0).sum::<f32>();
        let hot = render(curve(Param::Drive, &[(2.0, 0.0), (4.0, 1.0)]), false);
        let plain = render(vec![], false);
        assert_eq!(energy(&hot[..RATE / 2]), energy(&plain[..RATE / 2]));
        assert!(energy(&hot[2 * RATE + 9_600..3 * RATE]) > 1.2 * energy(&plain[2 * RATE + 9_600..3 * RATE]));
        assert_eq!(loud(&render(curve(Param::Volume, &[(0.0, 1.0)]), true)), 0.0);
    }

    #[test]
    fn an_export_in_steps_gives_the_same_sound() {
        let p = project(vec![Track { reverb: 0.4, ..track(0, drums(), vec![clip(0.0, 4.0, &[(0.0, 0.1, 0, 1.0), (1.5, 0.1, 1, 1.0)])]) }]);
        let whole = bounce(Compiled::new(&p, &sounds()), RATE as u32);
        let mut b = Bounce::whole(Compiled::new(&p, &sounds()), RATE as u32);
        let (mut last, mut turns) = (0.0, 0);
        while last < 1.0 {
            let done = b.step(10_000);
            assert!(done > last);
            (last, turns) = (done, turns + 1);
        }
        assert!(turns > 5);
        assert_eq!(b.all(), whole);
    }

    #[test]
    fn a_full_mix_never_clips_and_keeps_up_with_real_time() {
        let chord: Vec<_> = (0..16u8).map(|i| ((i / 8 * 4) as f64, 3.9, 40 + i * 3, 1.0)).collect();
        let wet = |i| Track { reverb: 0.8, delay: 0.6, eq_low: 9.0, ..track(i, synth(), vec![Clip { pattern: 8.0, ..clip(0.0, 16.0, &chord) }]) };
        let begin = std::time::Instant::now();
        let out = bounce(Compiled::new(&project((0..8).map(wet).collect()), &sounds()), RATE as u32);
        let (took, lasts) = (begin.elapsed().as_secs_f64(), out.len() as f64 / RATE as f64);
        assert!(out.iter().all(|(l, r)| l.abs() <= 1.0 && r.abs() <= 1.0 && l.is_finite()));
        println!("48 voix, 8 pistes : {:.0} fois le temps réel", lasts / took);
        assert!(took < lasts, "{took:.2} s pour {lasts:.2} s de musique");
    }

    /// Fait tourner le moteur avec une entrée constante et rend le clic.
    fn feed(e: &mut Engine, input: f32, frames: usize) -> (Vec<f32>, Vec<f32>) {
        let x = vec![input; frames];
        let (mut l, mut r, mut c) = (vec![0.0; frames], vec![0.0; frames], vec![0.0; frames]);
        e.render_live([&x, &vec![0.0; frames]], &mut l, &mut r, &mut c);
        (l, c)
    }

    #[test]
    fn a_take_starts_after_the_count_in_and_keeps_what_was_played() {
        let mut e = Engine::new(RATE as f32, Arc::new(Status::new()));
        e.handle(Message::Project(Box::new(Compiled::new(&project(vec![track(0, synth(), vec![])]), &sounds()))));
        e.handle(Message::Target(Some(0)));
        e.handle(Message::Seek(8.0));
        let (tape, mut reel) = rtrb::RingBuffer::new(RATE * 4);
        e.handle(Message::Record(Box::new(Take::new(Some(tape)))));
        // Quatre clics à 120 à la noire, sans que la tête bouge ni que rien ne s'enregistre.
        let (_, click) = feed(&mut e, 0.1, RATE * 2);
        for beat in 0..4 {
            assert!(energy(&click[beat * 24_000..beat * 24_000 + 500]) > 0.1, "clic {beat}");
        }
        assert_eq!((e.status.beat(), reel.slots()), (8.0, 0));
        // Une noire de silence, une note d'une noire, puis une autre encore tenue à la fin.
        feed(&mut e, 0.2, 24_000);
        e.handle(Message::Midi(Midi::On { pitch: 60, velocity: 0.5 }));
        feed(&mut e, 0.2, 24_000);
        e.handle(Message::Midi(Midi::Off { pitch: 60 }));
        e.handle(Message::Midi(Midi::On { pitch: 64, velocity: 1.0 }));
        feed(&mut e, 0.2, 12_000);
        let Some(Returned::Take(take)) = e.handle(Message::Pause) else { panic!("la prise est perdue") };
        assert_eq!(reel.slots(), 60_000);
        assert_eq!(reel.pop(), Ok((0.2, 0.0)));
        assert_eq!(take.from, 8.0);
        assert!((take.to - 10.5).abs() < 1e-6);
        let notes: Vec<_> = take.notes.iter().map(|n| (n.pitch, (n.start * 1e3).round() / 1e3, (n.length * 1e3).round() / 1e3)).collect();
        assert_eq!(notes, [(60, 9.0, 1.0), (64, 10.0, 0.5)]);
    }

    #[test]
    fn the_metronome_never_reaches_the_live_output() {
        let mut e = Engine::new(RATE as f32, Arc::new(Status::new()));
        let p = Project { metronome: true, ..project(vec![]) };
        e.handle(Message::Project(Box::new(Compiled::new(&p, &sounds()))));
        e.handle(Message::Play);
        let (out, click) = feed(&mut e, 0.0, RATE);
        assert!(energy(&click) > 1.0);
        assert_eq!(energy(&out), 0.0);
    }

    #[test]
    fn you_hear_yourself_only_when_asked() {
        let heard = |monitor| {
            let mut e = Engine::new(RATE as f32, Arc::new(Status::new()));
            let t = Track { input: Some(Input { channel: 0, monitor }), ..track(0, Instrument::Audio, vec![]) };
            e.handle(Message::Project(Box::new(Compiled::new(&project(vec![t]), &sounds()))));
            feed(&mut e, 0.25, RATE).0[RATE - 1]
        };
        assert_eq!(heard(false), 0.0);
        assert!((heard(true) - 0.2).abs() < 1e-3);
    }

    #[test]
    fn the_pedal_holds_released_keys() {
        let mut e = Engine::new(RATE as f32, Arc::new(Status::new()));
        e.handle(Message::Project(Box::new(Compiled::new(&project(vec![track(2, synth(), vec![])]), &sounds()))));
        e.handle(Message::Target(Some(2)));
        for m in [Midi::Pedal(true), Midi::On { pitch: 50, velocity: 1.0 }, Midi::Off { pitch: 50 }] {
            e.handle(Message::Midi(m));
        }
        assert!(energy(&feed(&mut e, 0.0, RATE).0[RATE / 2..]) > 1.0);
        e.handle(Message::Midi(Midi::Pedal(false)));
        assert!(energy(&feed(&mut e, 0.0, RATE).0[RATE / 2..]) < 1e-6);
    }

    #[test]
    fn the_preview_picks_the_busiest_part() {
        let busy: Vec<_> = (0..32).map(|i| (i as f64 * 0.25, 0.2, 0, 1.0)).collect();
        let p = project(vec![track(0, drums(), vec![clip(0.0, 16.0, &[(0.0, 0.2, 0, 1.0)]), clip(16.0, 8.0, &busy), clip(24.0, 8.0, &[])])]);
        let (from, frames) = excerpt(Compiled::new(&p, &sounds()), 32_000, 4.0);
        assert_eq!((from, frames.len()), (8.0, 128_000));
        assert_eq!(frames[0], (0.0, 0.0));
        assert!(frames.iter().map(|f| f.0 * f.0).sum::<f32>() > 1.0);
        assert!(crate::media::wav_bytes(32_000, &frames).starts_with(b"RIFF"));
    }

    /// Un faux plugin : il écrit 1 tant qu'une note est tenue, ou retarde ce qui passe.
    struct Fake {
        notes: Vec<u8>,
        log: Arc<std::sync::Mutex<Vec<(usize, Cue)>>>,
        line: Option<Line>,
    }
    impl crate::plugin::Unit for Fake {
        fn run(&mut self, _: &Moment, signals: &[Signal], l: &mut [f32], r: &mut [f32]) {
            self.log.lock().unwrap().extend(signals.iter().map(|s| (s.at, s.cue)));
            let mut next = signals.iter().peekable();
            for k in 0..l.len() {
                while let Some(s) = next.next_if(|s| s.at <= k) {
                    match s.cue {
                        Cue::On { pitch, .. } => self.notes.push(pitch),
                        Cue::Off { pitch } => self.notes.retain(|p| *p != pitch),
                        Cue::Bend(_) => {}
                    }
                }
                match &mut self.line {
                    Some(line) => (l[k], r[k]) = line.run(l[k], r[k]),
                    None => (l[k], r[k]) = (self.notes.len() as f32, self.notes.len() as f32),
                }
            }
        }
        fn quiet(&mut self) {
            self.notes.clear();
        }
    }
    fn fake(late: usize) -> (Arc<Rig>, Arc<std::sync::Mutex<Vec<(usize, Cue)>>>) {
        let log = Arc::default();
        (Rig::new(Box::new(Fake { notes: vec![], log: Arc::clone(&log), line: Line::new(late) }), late as u32), log)
    }
    fn slot(id: &str) -> Slot {
        Slot { id: id.into(), on: true }
    }

    #[test]
    fn a_plugin_plays_the_notes_of_its_track_and_never_keeps_one() {
        let (rig, log) = fake(0);
        let rigs = Rigs::from([("p".to_string(), rig)]);
        let notes = vec![Note { start: 0.5, length: 0.25, pitch: 60, velocity: 1.0, slide: false }, Note { start: 0.6, length: 0.25, pitch: 60, velocity: 0.5, slide: false }];
        let clip = Clip { start: 0.0, length: 4.0, offset: 0.0, pattern: 4.0, notes, sample: None, tempo: None, tune: 0.0, muted: false };
        let p = project(vec![track(0, Instrument::Plugin { plugin: slot("p") }, vec![clip])]);
        let mut e = Engine::new(RATE as f32, Arc::new(Status::new()));
        e.handle(Message::Project(Box::new(Compiled::with(&p, &HashMap::new(), &rigs))));
        e.handle(Message::Play);
        let (mut l, mut r) = (vec![0.0; RATE as usize], vec![0.0; RATE as usize]);
        e.render(&mut l, &mut r);
        let beat = 60.0 / p.bpm * RATE as f64;
        // La même note relancée est d'abord lâchée : elle ne s'empile pas.
        assert!(l[(0.4 * beat) as usize] == 0.0 && l[(0.8 * beat) as usize] > 0.1 && l[(0.95 * beat) as usize].abs() < 1e-3);
        let kinds: Vec<_> = log.lock().unwrap().iter().map(|(_, c)| matches!(c, Cue::On { .. })).collect();
        assert_eq!(kinds, [true, false, true, false]);
        // Tenue à la main, puis pause : tout se lâche.
        e.handle(Message::NoteOn { track: 0, pitch: 64, velocity: 1.0 });
        e.render(&mut l[..512], &mut r[..512]);
        assert!(l[500] > 0.1);
        e.handle(Message::Pause);
        e.render(&mut l[..4_096], &mut r[..4_096]);
        assert!(l[4_000].abs() < 1e-3);
        // Pas chargé : la piste se tait, sans rien casser.
        e.handle(Message::Project(Box::new(Compiled::new(&p, &HashMap::new()))));
        e.handle(Message::Play);
        e.render(&mut l, &mut r);
        assert!(l.iter().all(|x| x.abs() < 1e-3));
    }

    #[test]
    fn tracks_wait_for_the_slowest_plugin() {
        let sounds = sounds();
        let hit = || Clip { start: 1.0, length: 1.0, offset: 0.0, pattern: 1.0, notes: vec![Note { start: 0.0, length: 0.5, pitch: 0, velocity: 1.0, slide: false }], sample: None, tempo: None, tune: 0.0, muted: false };
        let kick = || Instrument::Drums { pads: vec![Pad { sound: "kick-dry".into(), gain: 1.0, tune: 0.0 }] };
        let bus = |effects| Bus { id: 0, volume: 1.0, pan: 0.0, mute: false, eq_low: 0.0, eq_mid: 0.0, eq_high: 0.0, drive: 0.0, squeeze: 0.0, reverb: 0.0, delay: 0.0, automation: vec![], effects };
        let make = |effects: Vec<Slot>, on_bus: Vec<Slot>| {
            let mut p = project(vec![track(0, kick(), vec![hit()]), Track { effects, ..track(1, kick(), vec![hit()]) }, Track { output: Some(0), ..track(2, kick(), vec![hit()]) }]);
            p.buses = vec![bus(on_bus)];
            p
        };
        let rigs = Rigs::from([("a".to_string(), fake(700).0), ("b".to_string(), fake(1_300).0)]);
        let plain = bounce(Compiled::with(&make(vec![], vec![]), &sounds, &rigs), RATE as u32);
        let late = Compiled::with(&make(vec![slot("a")], vec![slot("b")]), &sounds, &rigs);
        assert_eq!(late.late, 2_000);
        let late = bounce(late, RATE as u32);
        assert_eq!(plain.len(), late.len());
        let gap = plain.iter().zip(&late).map(|(a, b)| (a.0 - b.0).abs()).fold(0.0, f32::max);
        assert!(gap < 1e-3, "{gap}");
    }
}
