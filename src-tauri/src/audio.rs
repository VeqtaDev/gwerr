//! La carte son : la sortie, l'entrée (guitare, micro) et la sortie en direct.
//! Les flux vivent sur leur propre fil, qui les rouvre quand un réglage change ou qu'un appareil disparaît.
use cpal::{
    traits::{DeviceTrait, HostTrait, StreamTrait},
    BufferSize, FromSample, Host, Sample, SampleFormat, SizedSample, Stream, StreamConfig,
};
use gwerr_engine::{
    bridge::{bridge, Frame, Reader},
    media::Recorder,
    mixer::{Engine, Message, Returned, Status, Take},
};
use rtrb::{Consumer, Producer, RingBuffer};
use serde::{Deserialize, Serialize};
use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, AtomicU32, Ordering::Relaxed},
        mpsc, Arc, Mutex,
    },
    time::Duration,
};

/// Plus grand bloc traité d'un coup.
const MOST: usize = 8_192;

#[derive(Clone, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// « WASAPI » ou « ASIO » ; vide : celui de Windows.
    pub driver: Option<String>,
    pub output: Option<String>,
    /// Vide : aucune entrée ouverte, le micro reste fermé.
    pub input: Option<String>,
    /// La carte qui reçoit le direct, souvent un câble virtuel que le logiciel de live voit comme un micro.
    pub live: Option<String>,
    pub buffer: Option<u32>,
}

#[derive(Serialize)]
pub struct Driver {
    name: String,
    outputs: Vec<String>,
    inputs: Vec<String>,
}

/// Ce que l'interface règle et lit sans passer par le fil audio.
pub struct Board {
    settings: Mutex<Settings>,
    changed: AtomicBool,
    recording: Mutex<Option<Recording>>,
    pub rate: AtomicU32,
    pub on_air: AtomicBool,
    pub live_gain: AtomicU32,
    pub live_peak: AtomicU32,
    /// Retards mesurés par Windows, en microsecondes.
    delay_in: AtomicU32,
    delay_out: AtomicU32,
    /// Retard ajouté par les plugins, que les pistes attendent toutes.
    pub delay_plugins: AtomicU32,
    problem: Mutex<Option<String>>,
}

struct Recording {
    recorder: Recorder,
    reel: Consumer<Frame>,
    failed: Option<String>,
    reply: mpsc::Sender<Result<Recorded, String>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Recorded {
    from: f64,
    to: f64,
    /// Secondes à sauter au début du fichier pour retomber sur le temps.
    latency: f64,
    notes: Vec<RecordedNote>,
    files: Vec<(u8, String)>,
}
#[derive(Serialize)]
struct RecordedNote {
    track: usize,
    start: f64,
    length: f64,
    pitch: u8,
    velocity: f32,
}

impl Board {
    pub fn new() -> Self {
        Self {
            settings: Mutex::default(),
            changed: AtomicBool::new(false),
            recording: Mutex::new(None),
            rate: AtomicU32::new(48_000),
            on_air: AtomicBool::new(false),
            live_gain: AtomicU32::new(1f32.to_bits()),
            live_peak: AtomicU32::new(0),
            delay_in: AtomicU32::new(0),
            delay_out: AtomicU32::new(0),
            delay_plugins: AtomicU32::new(0),
            problem: Mutex::new(None),
        }
    }
    pub fn apply(&self, s: Settings) {
        let mut current = self.settings.lock().unwrap();
        if *current != s {
            *current = s;
            self.changed.store(true, Relaxed);
        }
    }
    /// Rouvre la carte son sans rien changer aux réglages.
    pub fn reopen(&self) {
        self.changed.store(true, Relaxed);
    }

    pub fn problem(&self) -> Option<String> {
        self.problem.lock().unwrap().clone()
    }
    pub fn latency(&self) -> f64 {
        (self.delay_in.load(Relaxed) + self.delay_out.load(Relaxed) + self.delay_plugins.load(Relaxed)) as f64 / 1e6
    }
    /// Prépare une prise. `channels` : les entrées à enregistrer, vide pour ne garder que les notes.
    pub fn record(&self, folder: PathBuf, name: &str, channels: &[u8]) -> Result<(Take, mpsc::Receiver<Result<Recorded, String>>), String> {
        let rate = self.rate.load(Relaxed);
        let recorder = Recorder::new(&folder, name, rate, channels)?;
        let (tape, reel) = RingBuffer::new(rate as usize * 4);
        let (reply, answer) = mpsc::channel();
        *self.recording.lock().unwrap() = Some(Recording { recorder, reel, failed: None, reply });
        Ok((Take::new((!channels.is_empty()).then_some(tape)), answer))
    }
    fn drain(&self) {
        if let Some(r) = self.recording.lock().unwrap().as_mut() {
            while let Ok(f) = r.reel.pop() {
                if r.failed.is_none() {
                    r.failed = r.recorder.push(f).err();
                }
            }
        }
    }
    fn end(&self, take: Take) {
        self.drain();
        let Some(r) = self.recording.lock().unwrap().take() else { return };
        let done = r.recorder.finish().and_then(|files| match r.failed {
            Some(e) => Err(e),
            None => Ok(Recorded {
                from: take.from,
                to: take.to,
                latency: self.latency(),
                notes: take.notes.iter().map(|n| RecordedNote { track: n.track, start: n.start, length: n.length, pitch: n.pitch, velocity: n.velocity }).collect(),
                files: files.into_iter().map(|(c, p)| (c, p.to_string_lossy().into_owned())).collect(),
            }),
        });
        let _ = r.reply.send(done);
    }
}

pub fn drivers() -> Vec<Driver> {
    let names = |list: Result<_, cpal::DevicesError>| -> Vec<String> {
        let list: Vec<cpal::Device> = list.unwrap_or_default();
        list.iter().filter_map(|d| d.name().ok()).collect()
    };
    cpal::available_hosts().into_iter().filter_map(|id| Some((id, cpal::host_from_id(id).ok()?))).map(|(id, host)| Driver {
        name: id.name().into(),
        outputs: names(host.output_devices().map(|d| d.collect())),
        inputs: names(host.input_devices().map(|d| d.collect())),
    }).collect()
}

struct Core {
    engine: Engine,
    inbox: Consumer<Message>,
    /// Projets et prises repartent par là pour être libérés hors du fil audio.
    returns: Producer<Returned>,
    input: Option<Reader>,
    live: Option<Producer<Frame>>,
    left: Vec<f32>,
    right: Vec<f32>,
    click: Vec<f32>,
    dry: [Vec<f32>; 2],
}

pub fn start(status: Arc<Status>, board: Arc<Board>) -> Producer<Message> {
    let (outbox, inbox) = RingBuffer::new(4_096);
    let (returns, mut returned) = RingBuffer::new(1_024);
    std::thread::Builder::new()
        .name("carte son".into())
        .spawn(move || {
            let zeros = || vec![0.0; MOST];
            // Le verrou n'est disputé que pendant une réouverture, quand les flux sont déjà fermés.
            let core = Arc::new(Mutex::new(Core { engine: Engine::new(48_000.0, status), inbox, returns, input: None, live: None, left: zeros(), right: zeros(), click: zeros(), dry: [zeros(), zeros()] }));
            loop {
                board.changed.store(false, Relaxed);
                let settings = board.settings.lock().unwrap().clone();
                let broken = Arc::new(AtomicBool::new(false));
                let streams = open(&settings, &core, &board, &broken);
                *board.problem.lock().unwrap() = streams.as_ref().err().cloned().or_else(|| streams.as_ref().ok().and_then(|s| s.1.clone()));
                let default = default_output();
                for turn in 1u64.. {
                    std::thread::sleep(Duration::from_millis(20));
                    board.drain();
                    while let Ok(r) = returned.pop() {
                        if let Returned::Take(take) = r {
                            board.end(*take);
                        }
                    }
                    if board.changed.load(Relaxed) || broken.load(Relaxed) {
                        break;
                    }
                    // Deux fois par seconde : la sortie de Windows a changé, ou une carte absente est revenue.
                    if turn % 25 == 0 && (streams.is_err() || (settings.output.is_none() && default_output() != default)) {
                        break;
                    }
                }
                drop(streams);
            }
        })
        .expect("le fil audio doit démarrer");
    outbox
}

fn default_output() -> Option<String> {
    cpal::default_host().default_output_device().and_then(|d| d.name().ok())
}

fn find(devices: Result<impl Iterator<Item = cpal::Device>, cpal::DevicesError>, name: &str) -> Result<cpal::Device, String> {
    devices.map_err(|e| e.to_string())?.find(|d| d.name().is_ok_and(|n| n == name)).ok_or_else(|| format!("« {name} » n'est pas branché."))
}

/// Rend les flux ouverts et, si l'entrée ou le direct manque, pourquoi : la sortie joue quand même.
fn open(s: &Settings, core: &Arc<Mutex<Core>>, board: &Arc<Board>, broken: &Arc<AtomicBool>) -> Result<(Vec<Stream>, Option<String>), String> {
    let host: Host = match &s.driver {
        Some(name) => cpal::available_hosts().into_iter().find(|h| h.name() == name).and_then(|h| cpal::host_from_id(h).ok()).ok_or_else(|| format!("Le pilote {name} n'est pas disponible."))?,
        None => cpal::default_host(),
    };
    let output = match &s.output {
        Some(name) => find(host.output_devices(), name)?,
        None => host.default_output_device().ok_or("Aucune sortie audio trouvée.")?,
    };
    let supported = output.default_output_config().map_err(|e| e.to_string())?;
    let rate = supported.sample_rate();
    let mut config: StreamConfig = supported.config();
    config.buffer_size = s.buffer.map_or(BufferSize::Default, BufferSize::Fixed);
    board.rate.store(rate.0, Relaxed);
    board.delay_in.store(0, Relaxed);
    let (mut streams, mut problem) = (Vec::new(), None);
    {
        let mut c = core.lock().unwrap();
        c.engine.set_rate(rate.0 as f32);
        (c.input, c.live) = (None, None);
        if let Some(name) = &s.input {
            match find(host.input_devices(), name).and_then(|d| open_input(&d, rate, s.buffer, board, broken)) {
                Ok((stream, reader)) => {
                    streams.push(stream);
                    c.input = Some(reader);
                }
                Err(e) => problem = Some(format!("Entrée : {e}")),
            }
        }
        if let Some(name) = &s.live {
            // Le direct passe toujours par Windows : c'est là que les logiciels de live cherchent leur micro.
            match find(cpal::default_host().output_devices(), name).and_then(|d| open_live(&d, rate.0 as f32, board, broken)) {
                Ok((stream, writer)) => {
                    streams.push(stream);
                    c.live = Some(writer);
                }
                Err(e) => problem = Some(format!("Direct : {e}")),
            }
        }
    }
    let build = |config: &StreamConfig| match supported.sample_format() {
        SampleFormat::F32 => build_output::<f32>(&output, config, core, board, broken),
        SampleFormat::I16 => build_output::<i16>(&output, config, core, board, broken),
        SampleFormat::I32 => build_output::<i32>(&output, config, core, board, broken),
        other => Err(format!("format {other} non pris en charge")),
    };
    // Une taille de tampon refusée par la carte ne doit pas rendre Gwerr muet.
    let main = match build(&config) {
        Err(_) if s.buffer.is_some() => build(&StreamConfig { buffer_size: BufferSize::Default, ..config }),
        done => done,
    }?;
    main.play().map_err(|e| e.to_string())?;
    streams.push(main);
    Ok((streams, problem))
}

fn failed(what: &'static str, broken: &Arc<AtomicBool>) -> impl FnMut(cpal::StreamError) + Send + 'static {
    let broken = broken.clone();
    move |e| {
        eprintln!("{what} : {e}");
        broken.store(true, Relaxed);
    }
}

fn build_output<T: SizedSample + FromSample<f32>>(device: &cpal::Device, config: &StreamConfig, core: &Arc<Mutex<Core>>, board: &Arc<Board>, broken: &Arc<AtomicBool>) -> Result<Stream, String> {
    let (core, board, channels) = (core.clone(), board.clone(), config.channels as usize);
    device.build_output_stream(
        config,
        move |data: &mut [T], info| {
            let Ok(mut guard) = core.try_lock() else {
                data.fill(T::from_sample(0.0));
                return;
            };
            let t = info.timestamp();
            if let Some(d) = t.playback.duration_since(&t.callback) {
                board.delay_out.store(d.as_micros() as u32, Relaxed);
            }
            let c = &mut *guard;
            while let Ok(m) = c.inbox.pop() {
                if let Some(back) = c.engine.handle(m) {
                    let _ = c.returns.push(back);
                }
            }
            for part in data.chunks_mut(MOST * channels) {
                let n = part.len() / channels;
                let [a, b] = &mut c.dry;
                match &mut c.input {
                    Some(reader) => reader.fill(&mut a[..n], &mut b[..n]),
                    None => {
                        a[..n].fill(0.0);
                        b[..n].fill(0.0);
                    }
                }
                let (l, r, k) = (&mut c.left[..n], &mut c.right[..n], &mut c.click[..n]);
                c.engine.render_live([&a[..n], &b[..n]], l, r, k);
                if let Some(live) = &mut c.live {
                    for f in l.iter().zip(r.iter()) {
                        let _ = live.push((*f.0, *f.1));
                    }
                }
                for (i, frame) in part.chunks_mut(channels).enumerate() {
                    let (l, r) = ((l[i] + k[i]).clamp(-1.0, 1.0), (r[i] + k[i]).clamp(-1.0, 1.0));
                    if let [mono] = frame {
                        *mono = T::from_sample((l + r) * 0.5);
                        continue;
                    }
                    frame.fill(T::from_sample(0.0));
                    frame[0] = T::from_sample(l);
                    frame[1] = T::from_sample(r);
                }
            }
        },
        failed("sortie audio", broken),
        None,
    ).map_err(|e| e.to_string())
}

fn open_input(device: &cpal::Device, rate: cpal::SampleRate, buffer: Option<u32>, board: &Arc<Board>, broken: &Arc<AtomicBool>) -> Result<(Stream, Reader), String> {
    // La fréquence de la sortie quand la carte la propose : rien à convertir.
    let same = device.supported_input_configs().ok().and_then(|mut l| l.find_map(|r| r.try_with_sample_rate(rate).filter(|c| matches!(c.sample_format(), SampleFormat::F32 | SampleFormat::I16 | SampleFormat::I32))));
    let supported = match device.default_input_config() {
        Ok(d) if d.sample_rate() == rate => d,
        Ok(d) => same.unwrap_or(d),
        Err(e) => same.ok_or(e.to_string())?,
    };
    let from = supported.sample_rate().0 as f32;
    let reserve = buffer.unwrap_or(480) as usize * 3 / 2;
    let build = |size: BufferSize| {
        let (writer, reader) = bridge(from, rate.0 as f32, reserve.max(96));
        let config = StreamConfig { buffer_size: size, ..supported.config() };
        let stream = match supported.sample_format() {
            SampleFormat::F32 => build_input::<f32>(device, &config, writer, board, broken, reserve as f32 / from),
            SampleFormat::I16 => build_input::<i16>(device, &config, writer, board, broken, reserve as f32 / from),
            SampleFormat::I32 => build_input::<i32>(device, &config, writer, board, broken, reserve as f32 / from),
            other => Err(format!("format {other} non pris en charge")),
        }?;
        stream.play().map_err(|e| e.to_string())?;
        Ok((stream, reader))
    };
    match buffer {
        Some(n) => build(BufferSize::Fixed(n)).or_else(|_: String| build(BufferSize::Default)),
        None => build(BufferSize::Default),
    }
}

fn build_input<T>(device: &cpal::Device, config: &StreamConfig, mut writer: Producer<Frame>, board: &Arc<Board>, broken: &Arc<AtomicBool>, reserve: f32) -> Result<Stream, String>
where
    T: SizedSample,
    f32: FromSample<T>,
{
    let (board, channels, reserve) = (board.clone(), config.channels as usize, (reserve * 1e6) as u32);
    device.build_input_stream(
        config,
        move |data: &[T], info| {
            let t = info.timestamp();
            if let Some(d) = t.callback.duration_since(&t.capture) {
                board.delay_in.store(d.as_micros() as u32 + reserve, Relaxed);
            }
            for frame in data.chunks_exact(channels) {
                // Un micro mono répond sur les deux entrées.
                let _ = writer.push((f32::from_sample(frame[0]), f32::from_sample(frame[channels.min(2) - 1])));
            }
        },
        failed("entrée audio", broken),
        None,
    ).map_err(|e| e.to_string())
}

fn open_live(device: &cpal::Device, rate: f32, board: &Arc<Board>, broken: &Arc<AtomicBool>) -> Result<(Stream, Producer<Frame>), String> {
    let supported = device.default_output_config().map_err(|e| e.to_string())?;
    // Un tiers de dixième de seconde d'avance : inaudible en live, et à l'abri des à-coups.
    let (writer, reader) = bridge(rate, supported.sample_rate().0 as f32, (rate * 0.03) as usize);
    let config = supported.config();
    let stream = match supported.sample_format() {
        SampleFormat::F32 => build_live::<f32>(device, &config, reader, board, broken),
        SampleFormat::I16 => build_live::<i16>(device, &config, reader, board, broken),
        SampleFormat::I32 => build_live::<i32>(device, &config, reader, board, broken),
        other => Err(format!("format {other} non pris en charge")),
    }?;
    stream.play().map_err(|e| e.to_string())?;
    Ok((stream, writer))
}

fn build_live<T: SizedSample + FromSample<f32>>(device: &cpal::Device, config: &StreamConfig, mut reader: Reader, board: &Arc<Board>, broken: &Arc<AtomicBool>) -> Result<Stream, String> {
    let (board, channels) = (board.clone(), config.channels as usize);
    let glide = 1.0 - (-1.0 / (0.02 * config.sample_rate.0 as f32)).exp();
    let (mut l, mut r, mut gain) = (vec![0.0; MOST], vec![0.0; MOST], 0.0f32);
    device.build_output_stream(
        config,
        move |data: &mut [T], _| {
            // Hors antenne, le direct reste ouvert mais muet : le logiciel de live ne perd pas son micro.
            let goal = if board.on_air.load(Relaxed) { f32::from_bits(board.live_gain.load(Relaxed)) } else { 0.0 };
            let mut top = 0.0f32;
            for part in data.chunks_mut(MOST * channels) {
                let n = part.len() / channels;
                reader.fill(&mut l[..n], &mut r[..n]);
                for (i, frame) in part.chunks_mut(channels).enumerate() {
                    gain += (goal - gain) * glide;
                    let (a, b) = ((l[i] * gain).clamp(-1.0, 1.0), (r[i] * gain).clamp(-1.0, 1.0));
                    top = top.max(a.abs()).max(b.abs());
                    if let [mono] = frame {
                        *mono = T::from_sample((a + b) * 0.5);
                        continue;
                    }
                    frame.fill(T::from_sample(0.0));
                    frame[0] = T::from_sample(a);
                    frame[1] = T::from_sample(b);
                }
            }
            board.live_peak.fetch_max(top.to_bits(), Relaxed);
        },
        failed("direct", broken),
        None,
    ).map_err(|e| e.to_string())
}
