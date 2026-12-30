mod audio;
mod fonts;
mod keyboards;
mod plugins;
#[cfg(windows)]
mod uninstall;
#[cfg(target_os = "macos")]
mod mac;
mod projects;

use audio::{Board, Driver, Recorded, Settings};
use gwerr_engine::{
    media::{self, SampleInfo, Shared},
    mixer::{Bounce, Compiled, Message, Status},
    model::Project,
    sf2::Font,
    sounds, tuner,
};
use keyboards::Keyboards;
use rtrb::Producer;
use serde::Serialize;
use std::{
    collections::HashMap,
    path::Path,
    sync::{
        atomic::{AtomicBool, AtomicU32, Ordering::Relaxed},
        mpsc, Arc, Mutex,
    },
    time::Duration,
};
use tauri::{ipc::Channel, AppHandle, Emitter, Manager, State};

const EXPORT_RATE: u32 = 48_000;

struct App {
    outbox: Arc<Mutex<Producer<Message>>>,
    status: Arc<Status>,
    board: Arc<Board>,
    keyboards: Arc<Keyboards>,
    tuning: Arc<AtomicBool>,
    /// L'utilisateur a demandé d'arrêter l'export.
    stop_export: AtomicBool,
    take: Mutex<Option<mpsc::Receiver<Result<Recorded, String>>>>,
    sounds: Mutex<HashMap<String, Shared>>,
    /// Les soundfonts ouvertes, par leur fichier. À prendre après `sounds`.
    fonts: Mutex<HashMap<String, Arc<Font>>>,
    factory: Vec<String>,
    /// Le projet double-cliqué dans Windows, en attendant que la fenêtre le prenne.
    asked: Mutex<Option<String>>,
    rack: plugins::Rack,
}

impl App {
    fn send(&self, m: Message) -> Result<(), String> {
        self.outbox.lock().unwrap().push(m).map_err(|_| "Le moteur audio ne répond pas.".to_string())
    }
}

/// Ce travail prend du temps : il quitte le fil de la fenêtre.
async fn work<T: Send + 'static>(job: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(job).await.map_err(|e| e.to_string())?
}

#[derive(Serialize, Clone)]
struct Tick {
    playing: bool,
    beat: f64,
    peaks: Vec<f32>,
    master: [f32; 2],
    recording: bool,
    count: u32,
    input: [f32; 2],
    live: f32,
    midi: u32,
    /// Hauteur entendue par l'accordeur, en hertz ; 0 : rien de net.
    pitch: f32,
}

#[tauri::command]
fn library(app: State<App>) -> Vec<SampleInfo> {
    let sounds = app.sounds.lock().unwrap();
    app.factory.iter().filter_map(|id| sounds.get(id)).map(|s| s.info(true)).collect()
}

/// Envoie position et niveaux environ 60 fois par seconde, tant que la fenêtre écoute.
#[tauri::command]
fn watch(app: State<App>, channel: Channel<Tick>) {
    let (status, board, keyboards, tuning) = (app.status.clone(), app.board.clone(), app.keyboards.clone(), app.tuning.clone());
    // La page rechargée redemande des nouvelles : la précédente n'en reçoit plus.
    static TURN: AtomicU32 = AtomicU32::new(0);
    let mine = TURN.fetch_add(1, Relaxed) + 1;
    std::thread::spawn(move || {
        let (mut heard, mut pitch) = (Vec::with_capacity(tuner::WINDOW), 0.0);
        for turn in 0u64.. {
            if !tuning.load(Relaxed) {
                pitch = 0.0;
            } else if turn % 5 == 0 {
                status.listen(&mut heard);
                pitch = tuner::pitch(&heard, board.rate.load(Relaxed) as f32).unwrap_or(0.0);
            }
            let tick = Tick {
                playing: status.playing.load(Relaxed),
                beat: status.beat(),
                peaks: status.peaks.iter().map(Status::take).collect(),
                master: [Status::take(&status.master[0]), Status::take(&status.master[1])],
                recording: status.recording.load(Relaxed),
                count: status.count.load(Relaxed),
                input: [Status::take(&status.input[0]), Status::take(&status.input[1])],
                live: Status::take(&board.live_peak),
                midi: keyboards.heard.load(Relaxed),
                pitch,
            };
            if TURN.load(Relaxed) != mine || channel.send(tick).is_err() {
                break;
            }
            std::thread::sleep(Duration::from_millis(16));
        }
    });
}

#[tauri::command]
fn set_project(app: State<App>, project: Project) -> Result<(), String> {
    let compiled = Compiled::with(&project, &(&*app.sounds.lock().unwrap(), &*app.fonts.lock().unwrap()), &app.rack.rigs.lock().unwrap());
    app.board.delay_plugins.store((compiled.late as f64 * 1e6 / app.board.rate.load(Relaxed) as f64) as u32, Relaxed);
    app.send(Message::Project(Box::new(compiled)))
}

#[tauri::command]
fn play(app: State<App>) -> Result<(), String> {
    app.send(Message::Play)
}

#[tauri::command]
fn pause(app: State<App>) -> Result<(), String> {
    app.send(Message::Pause)
}

#[tauri::command]
fn seek(app: State<App>, beat: f64) -> Result<(), String> {
    app.send(Message::Seek(beat))
}

#[tauri::command]
fn note_on(app: State<App>, track: usize, pitch: u8, velocity: f32) -> Result<(), String> {
    app.send(Message::NoteOn { track, pitch, velocity })
}

#[tauri::command]
fn note_off(app: State<App>, track: usize, pitch: u8) -> Result<(), String> {
    app.send(Message::NoteOff { track, pitch })
}

#[tauri::command]
fn target(app: State<App>, track: Option<usize>) -> Result<(), String> {
    app.send(Message::Target(track))
}

#[tauri::command]
fn audition(app: State<App>, id: String) -> Result<(), String> {
    let sound = app.sounds.lock().unwrap().get(&id).cloned().ok_or("Son introuvable.")?;
    app.send(Message::Audition(sound))
}

#[derive(Serialize)]
struct Devices {
    drivers: Vec<Driver>,
    keyboards: Vec<String>,
    rate: u32,
    /// Aller-retour mesuré, en secondes.
    latency: f64,
    problem: Option<String>,
}

#[tauri::command]
async fn devices(handle: AppHandle) -> Result<Devices, String> {
    work(move || {
        let app = handle.state::<App>();
        let keyboards = app.keyboards.names.lock().unwrap().clone();
        Ok(Devices {
            drivers: audio::drivers(),
            keyboards,
            rate: app.board.rate.load(Relaxed),
            latency: app.board.latency(),
            problem: app.board.problem(),
        })
    })
    .await
}

#[tauri::command]
fn set_devices(app: State<App>, settings: Settings) {
    app.board.apply(settings);
}

#[tauri::command]
fn set_live(app: State<App>, on_air: bool, gain: f32) {
    app.board.live_gain.store(gain.clamp(0.0, 2.0).to_bits(), Relaxed);
    app.board.on_air.store(on_air, Relaxed);
}

#[tauri::command]
fn set_tuner(app: State<App>, on: bool) {
    app.tuning.store(on, Relaxed);
}

/// `channels` : les entrées des pistes armées ; vide, seules les notes du clavier sont gardées.
#[tauri::command]
fn record(handle: AppHandle, app: State<App>, name: String, channels: Vec<u8>) -> Result<(), String> {
    let folder = projects::sounds_folder(&handle)?.join("prises");
    let (take, answer) = app.board.record(folder, &projects::safe_name(&name), &channels)?;
    *app.take.lock().unwrap() = Some(answer);
    app.send(Message::Record(Box::new(take)))
}

/// Arrête la lecture et rend la prise.
#[tauri::command]
async fn finish_take(handle: AppHandle) -> Result<Recorded, String> {
    work(move || {
        let app = handle.state::<App>();
        let answer = app.take.lock().unwrap().take().ok_or("Aucune prise en cours.")?;
        app.send(Message::Pause)?;
        answer.recv_timeout(Duration::from_secs(10)).map_err(|_| "La carte son ne répond plus : la prise n'a pas pu être récupérée.".to_string())?
    })
    .await
}

fn load_sound(app: &App, path: &str) -> Result<SampleInfo, String> {
    if let Some(known) = app.sounds.lock().unwrap().get(path) {
        return Ok(known.info(false));
    }
    let sample = Arc::new(media::decode(path)?);
    let info = sample.info(false);
    app.sounds.lock().unwrap().insert(path.into(), sample);
    Ok(info)
}

#[tauri::command]
async fn import_audio(handle: AppHandle, path: String) -> Result<SampleInfo, String> {
    work(move || load_sound(&handle.state::<App>(), &path)).await
}

#[tauri::command]
async fn export_wav(handle: AppHandle, path: String, project: Project, progress: Channel<f64>) -> Result<f64, String> {
    work(move || {
        let app = handle.state::<App>();
        app.stop_export.store(false, Relaxed);
        let twins = plugins::Twins::new(&handle, &project, EXPORT_RATE, None)?;
        let compiled = Compiled::with(&project, &(&*app.sounds.lock().unwrap(), &*app.fonts.lock().unwrap()), &twins.rigs);
        if compiled.end <= 0.0 {
            return Err("Le projet est vide : il n'y a rien à exporter.".into());
        }
        let mut bounce = Bounce::whole(compiled, EXPORT_RATE);
        loop {
            // Une seconde de musique à la fois : on peut dire où on en est, et s'arrêter.
            let part = bounce.step(EXPORT_RATE as usize);
            let _ = progress.send(part);
            if app.stop_export.load(Relaxed) {
                return Err("annulé".into());
            }
            if part >= 1.0 {
                break;
            }
        }
        let frames = bounce.all();
        media::write_wav(&path, EXPORT_RATE, &frames)?;
        Ok(frames.len() as f64 / EXPORT_RATE as f64)
    })
    .await
}

#[tauri::command]
fn cancel_export(app: State<App>) {
    app.stop_export.store(true, Relaxed);
}

/// Ce qui empêche le son de passer, relu par la fenêtre toutes les deux secondes.
#[tauri::command]
fn trouble(app: State<App>) -> Option<String> {
    app.board.problem()
}

/// Rouvre la carte son avec les mêmes réglages.
#[tauri::command]
fn restart(app: State<App>) {
    app.board.reopen();
}

/// La page ne parle qu'au serveur de la communauté choisi dans community.json, et à rien d'autre sur Internet.
fn context() -> tauri::Context {
    let mut context = tauri::generate_context!();
    let file: serde_json::Value = serde_json::from_str(include_str!("../../community.json")).unwrap_or_default();
    let url = option_env!("VITE_COMMUNITY_URL").or(file["url"].as_str()).unwrap_or("").trim_end_matches('/');
    // Une adresse mal écrite n'ouvre pas la porte à d'autres : ni espace, ni point-virgule.
    let clean = (url.starts_with("https://") || url.starts_with("http://127.0.0.1:")) && url.chars().all(|c| c.is_ascii_alphanumeric() || ":/.-".contains(c));
    if let (true, Some(csp)) = (clean, &context.config().app.security.csp) {
        let csp = csp.to_string().replace("media-src", &format!("media-src {url}")).replace("connect-src", &format!("connect-src {url}"));
        context.config_mut().app.security.csp = Some(tauri::utils::config::Csp::Policy(csp));
    }
    context
}

pub fn run() {
    // Lancé pour essayer un plugin, pas pour ouvrir une fenêtre.
    if plugins::helper() {
        return;
    }
    #[cfg(windows)]
    if uninstall::asked(context) {
        return;
    }
    let factory = sounds::factory();
    let (status, board, keyboards) = (Arc::new(Status::new()), Arc::new(Board::new()), Arc::new(Keyboards::default()));
    let outbox = Arc::new(Mutex::new(audio::start(status.clone(), board.clone())));
    keyboards::start(outbox.clone(), keyboards.clone());
    let app = App {
        outbox,
        status,
        board,
        keyboards,
        tuning: Arc::default(),
        stop_export: AtomicBool::new(false),
        take: Mutex::new(None),
        rack: plugins::Rack::default(),
        asked: Mutex::new(projects::asked(&std::env::args().collect::<Vec<_>>(), &std::env::current_dir().unwrap_or_default())),
        factory: factory.iter().map(|s| s.id.clone()).collect(),
        fonts: Mutex::default(),
        sounds: Mutex::new(factory.into_iter().map(|s| (s.id.clone(), Arc::new(s))).collect()),
    };
    let builder = tauri::Builder::default()
        // En premier : un deuxième Gwerr s'arrête ici, et passe sa demande à la fenêtre déjà ouverte.
        .plugin(tauri_plugin_single_instance::init(|handle, args, folder| {
            let Some(window) = handle.get_webview_window("main") else { return };
            let _ = window.unminimize();
            let _ = window.set_focus();
            if let Some(path) = projects::asked(&args, Path::new(&folder)) {
                *handle.state::<App>().asked.lock().unwrap() = Some(path);
                let _ = window.emit("asked", ());
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(app)
        .setup(|app| {
            plugins::tend(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            library, watch, set_project, play, pause, seek, note_on, note_off, target, audition, import_audio, export_wav, cancel_export, trouble, restart, devices, set_devices, set_live, set_tuner, record, finish_take,
            fonts::list_fonts, fonts::load_font, fonts::import_font, fonts::keep_font, fonts::drop_font, fonts::demo, fonts::demo_stop,
            plugins::list_plugins, plugins::scan_plugins, plugins::plugin_folder, plugins::forgive_plugin, plugins::load_plugin, plugins::keep_plugins, plugins::show_plugin, plugins::hide_plugin, plugins::plugin_knobs, plugins::turn_plugin, plugins::plugin_states,
            projects::launch_file, projects::read_foreign, projects::locate_sounds, projects::project_folder, projects::list_projects, projects::save_project, projects::open_project, projects::project_preview, projects::project_bytes, projects::keep_download, projects::keep_sound
        ]);
    #[cfg(target_os = "macos")]
    let builder = mac::menu(builder);
    builder.build(context()).expect("Gwerr n'a pas pu démarrer").run(|_handle, _event| {
        #[cfg(target_os = "macos")]
        mac::happened(_handle, _event);
    });
}
