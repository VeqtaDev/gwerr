//! Le moteur dans une page. Une copie joue sur le fil audio, une autre rend les extraits et les exports.
//! Pas de serde : ses outils de compilation sont des programmes que Smart App Control bloque. Le projet arrive
//! donc en une suite de nombres, écrite par `src/lib/web/encode.ts` dans le même ordre qu'ici.
//!
//! La page n'a qu'un fil par copie du module : `STATE` n'est jamais partagé.
use gwerr_engine::{
    media::{self, Sample, Shared},
    fm::{FmOp, FmParams},
    mixer::{excerpt, Bounce, Compiled, Demo, Engine, Message, Returned, Status, Take},
    model::{Amp, Bus, Clip, Input, Instrument, Lane, Note, Pad, Param, Point, Project, Send, SynthParams, Track, Wave, MAX_BUSES, MAX_TRACKS},
    sampler::SamplerParams,
    sf2::Font,
    sounds, tuner,
};
use std::{collections::HashMap, sync::{atomic::Ordering::Relaxed, Arc}};

const BLOCK: usize = 128;
/// lecture, position, prise, décompte, 2 sorties, 2 entrées, hauteur, puis les crêtes des pistes et des bus.
const STATUS: usize = 9 + MAX_TRACKS + MAX_BUSES;

struct State {
    engine: Engine,
    status: Arc<Status>,
    rate: f32,
    sounds: HashMap<String, Shared>,
    fonts: HashMap<String, Arc<Font>>,
    /// Un fichier reçu de la page.
    file: Vec<u8>,
    /// Nombres reçus de la page.
    inbox: Vec<f64>,
    /// Audio reçu de la page, canal gauche puis droit.
    audio: Vec<f32>,
    input: [[f32; BLOCK]; 2],
    output: [[f32; BLOCK]; 2],
    report: [f64; STATUS],
    bytes: Vec<u8>,
    take: Vec<f64>,
    heard: Vec<f32>,
    /// L'export en cours et sa fréquence.
    export: Option<(Bounce, u32)>,
}

static mut STATE: Option<State> = None;
#[allow(static_mut_refs)]
fn state() -> &'static mut State {
    unsafe { STATE.as_mut().expect("init d'abord") }
}

#[no_mangle]
pub extern "C" fn init(rate: f32) {
    let status = Arc::new(Status::new());
    let sounds = sounds::factory().into_iter().map(|s| (s.id.clone(), Arc::new(s))).collect();
    let fresh = State { engine: Engine::new(rate, status.clone()), status, rate, sounds, fonts: HashMap::new(), file: Vec::new(), inbox: Vec::new(), audio: Vec::new(), input: [[0.0; BLOCK]; 2], output: [[0.0; BLOCK]; 2], report: [0.0; STATUS], bytes: Vec::new(), take: Vec::new(), heard: Vec::new(), export: None };
    unsafe { STATE = Some(fresh) }
}

#[no_mangle]
pub extern "C" fn inbox(n: usize) -> *mut f64 {
    state().inbox.resize(n, 0.0);
    state().inbox.as_mut_ptr()
}
#[no_mangle]
pub extern "C" fn audio(n: usize) -> *mut f32 {
    state().audio.resize(n, 0.0);
    state().audio.as_mut_ptr()
}
#[no_mangle]
pub extern "C" fn input(channel: usize) -> *mut f32 {
    state().input[channel & 1].as_mut_ptr()
}
#[no_mangle]
pub extern "C" fn output(channel: usize) -> *const f32 {
    state().output[channel & 1].as_ptr()
}
#[no_mangle]
pub extern "C" fn bytes() -> *const u8 {
    state().bytes.as_ptr()
}
#[no_mangle]
pub extern "C" fn take() -> *const f64 {
    state().take.as_ptr()
}

/// Les sons d'usine portent leur nom ; ceux de la page, leur numéro. `audio` contient les deux canaux bout à bout.
#[no_mangle]
pub extern "C" fn add_sound(number: usize, rate: u32) {
    let s = state();
    let (l, r) = s.audio.split_at(s.audio.len() / 2);
    let id = number.to_string();
    s.sounds.insert(id.clone(), Arc::new(Sample::new(&id, &id, rate, l.to_vec(), r.to_vec())));
    s.audio = Vec::new();
}

/// Une ligne par son d'usine : identifiant, nom, durée, forme d'onde. Rend la taille du texte.
#[no_mangle]
pub extern "C" fn library() -> usize {
    let lines: Vec<String> = sounds::factory().iter().map(|s| s.info(true)).map(|i| format!("{}\t{}\t{}\t{}", i.id, i.name, i.seconds, i.peaks.iter().map(f32::to_string).collect::<Vec<_>>().join(","))).collect();
    state().bytes = lines.join("\n").into_bytes();
    state().bytes.len()
}

#[no_mangle]
pub extern "C" fn file(n: usize) -> *mut u8 {
    state().file.resize(n, 0);
    state().file.as_mut_ptr()
}
/// Une soundfont, sous le numéro donné par la page. Ses instruments vont dans `bytes`, un par ligne après son nom ; 0 : illisible.
#[no_mangle]
pub extern "C" fn add_font(number: usize) -> usize {
    let s = state();
    s.bytes.clear();
    if let Ok(f) = Font::open("", Box::new(std::io::Cursor::new(std::mem::take(&mut s.file)))) {
        let lines: Vec<String> = f.presets.iter().map(|p| format!("{}\t{}\t{}", p.bank, p.program, p.name)).collect();
        s.bytes = format!("{}\n{}", f.name, lines.join("\n")).into_bytes();
        s.fonts.insert(number.to_string(), Arc::new(f));
    }
    s.bytes.len()
}
#[no_mangle]
pub extern "C" fn drop_font(number: usize) {
    state().fonts.remove(&number.to_string());
}
/// La soundfont réduite aux instruments reçus (banque, numéro…), dans `bytes`. Rend sa taille, 0 si c'est impossible.
#[no_mangle]
pub extern "C" fn font_part(number: usize) -> usize {
    let s = state();
    let wanted: Vec<(u16, u16)> = s.inbox.chunks_exact(2).map(|p| (p[0] as u16, p[1] as u16)).collect();
    s.bytes = s.fonts.get(&number.to_string()).and_then(|f| f.part(&wanted).ok()).unwrap_or_default();
    s.bytes.len()
}

thread_local! {
    /// Leurs noms, dans l'ordre où la page les a reçus de `library`.
    static FACTORY: Vec<String> = sounds::factory().into_iter().map(|s| s.id).collect();
}
/// Négatif : un son d'usine (−1 le premier) ; sinon le numéro donné par la page ; `NaN` : aucun.
fn sound(x: f64) -> Option<String> {
    if x.is_nan() {
        None
    } else if x < 0.0 {
        FACTORY.with(|f| f.get((-x) as usize - 1).cloned())
    } else {
        Some((x as usize).to_string())
    }
}

struct Reader<'a>(std::slice::Iter<'a, f64>);
impl Reader<'_> {
    fn f(&mut self) -> f64 {
        self.0.next().copied().unwrap_or(0.0)
    }
    fn s(&mut self) -> f32 {
        self.f() as f32
    }
    fn on(&mut self) -> bool {
        self.f() != 0.0
    }
    fn list<T>(&mut self, mut item: impl FnMut(&mut Self) -> T) -> Vec<T> {
        let n = self.f() as usize;
        // Un nombre abîmé ne réserve pas plus que ce qui a été envoyé.
        (0..n.min(self.0.len() + 1)).map(|_| item(self)).collect()
    }
    fn lanes(&mut self) -> Vec<Lane> {
        self.list(|r| Lane {
            param: match r.f() as u8 { 0 => Param::Volume, 1 => Param::Pan, 2 => Param::Reverb, 3 => Param::Delay, 4 => Param::Cutoff, 5 => Param::Drive, _ => Param::Squeeze },
            points: r.list(|r| Point { beat: r.f(), value: r.s() }),
        })
    }
    fn wave(&mut self) -> Wave {
        match self.f() as u8 { 0 => Wave::Sine, 1 => Wave::Triangle, 2 => Wave::Saw, _ => Wave::Square }
    }
}

fn read(data: &[f64]) -> Project {
    let mut r = Reader(data.iter());
    let (bpm, looping, loop_start, loop_end, metronome, master) = (r.f(), r.on(), r.f(), r.f(), r.on(), r.s());
    let tracks = r.list(|r| {
        let id = r.f() as usize;
        let instrument = match r.f() as u8 {
            0 => Instrument::Drums { pads: r.list(|r| Pad { sound: sound(r.f()).unwrap_or_default(), gain: r.s(), tune: r.s() }) },
            1 => Instrument::Synth { params: SynthParams { wave_a: r.wave(), wave_b: r.wave(), mix: r.s(), detune: r.s(), octave: r.s(), cutoff: r.s(), resonance: r.s(), env_amount: r.s(), attack: r.s(), decay: r.s(), sustain: r.s(), release: r.s(), voices: r.s(), spread: r.s(), width: r.s(), sub: r.s(), noise: r.s(), filter_decay: r.s(), steep: r.on(), pwm: r.s(), vibrato: r.s(), drive: r.s() } },
            3 => Instrument::Fm { params: FmParams { algorithm: r.f() as u8, feedback: r.s(), vibrato: r.s(), ops: std::array::from_fn(|_| FmOp { ratio: r.s(), detune: r.s(), level: r.s(), attack: r.s(), decay: r.s(), sustain: r.s(), release: r.s(), touch: r.s() }) } },
            // Numéro de la soundfont ; −1 : les instruments d'usine.
            4 => { let n = r.f(); Instrument::Sampler { font: if n < 0.0 { gwerr_engine::acoustic::FONT.into() } else { (n as usize).to_string() }, bank: r.f() as u16, program: r.f() as u16, params: SamplerParams { attack: r.s(), release: r.s(), cutoff: r.s(), tune: r.s() } } }
            _ => Instrument::Audio,
        };
        Track {
            id,
            instrument,
            volume: r.s(), pan: r.s(), mute: r.on(), solo: r.on(),
            eq_low: r.s(), eq_mid: r.s(), eq_high: r.s(), reverb: r.s(), delay: r.s(), chorus: r.s(),
            amp: r.on().then(|| Amp { gate: r.s(), drive: r.s(), bass: r.s(), middle: r.s(), treble: r.s(), cabinet: r.on(), level: r.s() }),
            input: r.on().then(|| Input { channel: r.f() as u8, monitor: r.on() }),
            automation: r.lanes(),
            output: r.on().then(|| r.f() as usize),
            effects: vec![],
            sends: r.list(|r| Send { bus: r.f() as usize, amount: r.s() }),
            clips: r.list(|r| Clip {
                muted: false,
                start: r.f(), length: r.f(), offset: r.f(), pattern: r.f(), sample: sound(r.f()), tempo: Some(r.f()).filter(|t| *t > 0.0), tune: r.f(),
                notes: r.list(|r| Note { start: r.f(), length: r.f(), pitch: r.f() as u8, velocity: r.s(), slide: r.on() }),
            }),
        }
    });
    let buses = r.list(|r| Bus { id: r.f() as usize, volume: r.s(), pan: r.s(), mute: r.on(), eq_low: r.s(), eq_mid: r.s(), eq_high: r.s(), drive: r.s(), squeeze: r.s(), reverb: r.s(), delay: r.s(), automation: r.lanes(), effects: vec![] });
    Project { bpm, looping, loop_start, loop_end, metronome, master, tracks, buses }
}

fn compile() -> Compiled {
    let s = state();
    Compiled::new(&read(&s.inbox), &(&s.sounds, &s.fonts))
}

fn send(m: Message) {
    let s = state();
    if let Some(Returned::Take(t)) = s.engine.handle(m) {
        s.take = [t.from, t.to].into_iter().chain(t.notes.iter().flat_map(|n| [n.track as f64, n.start, n.length, n.pitch as f64, n.velocity as f64])).collect();
    }
}

#[no_mangle]
pub extern "C" fn set_project() {
    send(Message::Project(Box::new(compile())))
}
/// Fait entendre le projet reçu à part du morceau.
#[no_mangle]
pub extern "C" fn demo() {
    send(Message::Demo(Some(Demo::new(compile(), state().rate))))
}
#[no_mangle]
pub extern "C" fn demo_stop() {
    send(Message::Demo(None))
}
#[no_mangle]
pub extern "C" fn play() {
    send(Message::Play)
}
/// Rend le nombre de valeurs de la prise qui vient de finir, 0 s'il n'y en avait pas.
#[no_mangle]
pub extern "C" fn pause() -> usize {
    state().take.clear();
    send(Message::Pause);
    state().take.len()
}
#[no_mangle]
pub extern "C" fn seek(beat: f64) {
    send(Message::Seek(beat))
}
#[no_mangle]
pub extern "C" fn note_on(track: usize, pitch: u8, velocity: f32) {
    send(Message::NoteOn { track, pitch, velocity })
}
#[no_mangle]
pub extern "C" fn note_off(track: usize, pitch: u8) {
    send(Message::NoteOff { track, pitch })
}
#[no_mangle]
pub extern "C" fn audition(id: f64) {
    if let Some(s) = sound(id).and_then(|id| state().sounds.get(&id).cloned()) {
        send(Message::Audition(s))
    }
}
/// −1 : aucune piste.
#[no_mangle]
pub extern "C" fn target(track: i32) {
    send(Message::Target(usize::try_from(track).ok()))
}
#[no_mangle]
pub extern "C" fn record() {
    send(Message::Record(Box::new(Take::new(None))))
}

/// Joue `n` images, 128 au plus : `input` entre, `output` sort.
#[no_mangle]
pub extern "C" fn render(n: usize) {
    let (s, n) = (state(), n.min(BLOCK));
    let mut click = [0.0; BLOCK];
    let [l, r] = &mut s.output;
    s.engine.render_live([&s.input[0][..n], &s.input[1][..n]], &mut l[..n], &mut r[..n], &mut click[..n]);
    for ((l, r), c) in l.iter_mut().zip(r).zip(&click) {
        (*l, *r) = ((*l + c).clamp(-1.0, 1.0), (*r + c).clamp(-1.0, 1.0));
    }
}

/// Lit les niveaux et les remet à zéro. `tuning` : cherche aussi la hauteur jouée.
#[no_mangle]
pub extern "C" fn report(tuning: bool) -> *const f64 {
    let s = state();
    let st = &s.status;
    let pitch = if tuning {
        st.listen(&mut s.heard);
        tuner::pitch(&s.heard, s.rate).unwrap_or(0.0)
    } else {
        0.0
    };
    let take = |c| Status::take(c) as f64;
    let head = [st.playing.load(Relaxed) as u8 as f64, st.beat(), st.recording.load(Relaxed) as u8 as f64, st.count.load(Relaxed) as f64, take(&st.master[0]), take(&st.master[1]), take(&st.input[0]), take(&st.input[1]), pitch as f64];
    s.report[..9].copy_from_slice(&head);
    for (out, p) in s.report[9..].iter_mut().zip(&st.peaks) {
        *out = take(p);
    }
    s.report.as_ptr()
}

/// L'extrait à écouter du projet reçu, dans `bytes`. Rend sa taille.
#[no_mangle]
pub extern "C" fn excerpt_wav(rate: u32, seconds: f64) -> usize {
    state().bytes = media::wav_bytes(rate, &excerpt(compile(), rate, seconds).1);
    state().bytes.len()
}
/// Seconde où commence l'extrait.
#[no_mangle]
pub extern "C" fn excerpt_from(seconds: f64) -> f64 {
    let c = compile();
    if c.end > 0.0 { excerpt(c, 8_000, seconds).0 } else { 0.0 }
}

/// Prépare l'export du projet reçu ; `export_step` l'avance, `export_wav` le range dans `bytes`.
#[no_mangle]
pub extern "C" fn export_start(rate: u32) {
    state().export = Some((Bounce::whole(compile(), rate), rate));
}
/// Rend la part déjà faite, 1 quand c'est fini.
#[no_mangle]
pub extern "C" fn export_step() -> f64 {
    state().export.as_mut().map_or(1.0, |(b, rate)| b.step(*rate as usize * 2))
}
#[no_mangle]
pub extern "C" fn export_wav() -> usize {
    let s = state();
    s.bytes.clear();
    if let Some((b, rate)) = s.export.take() {
        let mut out = std::io::Cursor::new(Vec::new());
        // Écrire en mémoire n'échoue pas.
        if media::wav24(&mut out, rate, &b.all()).is_ok() {
            s.bytes = out.into_inner();
        }
    }
    s.bytes.len()
}
