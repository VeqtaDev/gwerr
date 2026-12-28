//! Un plugin : le trouver, l'ouvrir, le faire jouer, garder ses réglages.
use crate::{
    com::{self, text16, text8, App, Changes, Events, Handler, Move, Stream},
    window::Window,
};
use gwerr_engine::plugin::{Cue, Moment, Rig, Signal, Unit, MOST};
use rtrb::{Consumer, Producer};
use serde::{Deserialize, Serialize};
use std::{
    cell::RefCell,
    collections::HashMap,
    ffi::{c_void, OsStr},
    os::windows::ffi::OsStrExt,
    path::{Path, PathBuf},
    sync::{
        atomic::Ordering::Relaxed,
        Arc, Mutex,
    },
};
use vst3::{
    ComPtr, ComWrapper, Interface,
    Steinberg::{
        kResultOk, kResultTrue, IBStream, IPlugView, IPluginBaseTrait, IPluginFactory, IPluginFactory2, IPluginFactory2Trait, IPluginFactory3, IPluginFactory3Trait, IPluginFactoryTrait, TUID,
        Vst::{
            AudioBusBuffers, AudioBusBuffers__type0, BusDirections_, BusInfo, Event, Event_, Event__type0, IAudioProcessor, IAudioProcessorTrait, IComponent, IComponentHandler, IComponentTrait, IConnectionPoint, IConnectionPointTrait, IEditController,
            IEditControllerTrait, IEventList, IHostApplication, IMidiMapping, IMidiMappingTrait, IParameterChanges, MediaTypes_, NoteOffEvent, NoteOnEvent, ParamID, ParameterInfo, ParameterInfo_::ParameterFlags_, ProcessContext, ProcessContext_::StatesAndFlags_, ProcessData, ProcessModes_,
            ProcessSetup, SpeakerArr, String128, SymbolicSampleSizes_,
        },
    },
};
use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryExW, LOAD_WITH_ALTERED_SEARCH_PATH};

/// Ce qu'un plugin annonce de lui-même.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Info {
    pub path: String,
    /// L'identifiant du plugin dans son fichier, en hexadécimal.
    pub class: String,
    pub name: String,
    pub vendor: String,
    pub version: String,
    /// Il joue des notes ; sinon, il transforme un son.
    pub instrument: bool,
    /// « EQ », « Reverb », « Synth »…
    pub family: String,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Happening {
    /// Un réglage a changé dans sa fenêtre.
    Edited,
    /// Son retard ou ses entrées ont changé : il faut le relancer.
    Restart,
    /// Sa fenêtre vient d'être fermée.
    Closed,
    /// La barre d'espace, quand sa fenêtre est devant.
    Space,
}

/// Un réglage, pour les plugins qui n'ont pas de fenêtre à eux.
#[derive(Clone, Debug, Serialize)]
pub struct Knob {
    pub id: u32,
    pub name: String,
    pub text: String,
    pub value: f64,
    pub default: f64,
    /// 0 : continu ; 1 : interrupteur ; au-delà : nombre de crans.
    pub steps: i32,
}

/* ---------- Trouver ---------- */

/// Les dossiers que Steinberg réserve aux VST3 sous Windows.
pub fn folders() -> Vec<PathBuf> {
    [("CommonProgramFiles", "VST3"), ("LOCALAPPDATA", "Programs\\Common\\VST3")].iter().filter_map(|(k, d)| Some(PathBuf::from(std::env::var_os(k)?).join(d))).collect()
}

/// Les `.vst3` rangés là, fichiers ou dossiers, sans entrer dans les seconds.
pub fn find(folders: &[PathBuf]) -> Vec<PathBuf> {
    fn walk(dir: &Path, depth: u8, out: &mut Vec<PathBuf>) {
        for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            let p = e.path();
            if p.extension().is_some_and(|x| x.eq_ignore_ascii_case("vst3")) {
                if binary(&p).is_file() {
                    out.push(p);
                }
            } else if depth > 0 && p.is_dir() {
                walk(&p, depth - 1, out);
            }
        }
    }
    let mut out = Vec::new();
    folders.iter().for_each(|f| walk(f, 6, &mut out));
    out.sort();
    out.dedup();
    out
}

/// Le vrai programme : le fichier lui-même, ou celui que contient le dossier.
fn binary(path: &Path) -> PathBuf {
    if path.is_dir() { path.join("Contents\\x86_64-win").join(path.file_name().unwrap_or_default()) } else { path.into() }
}

fn wide(s: &OsStr) -> Vec<u16> {
    s.encode_wide().chain([0]).collect()
}

thread_local! {
    /// Un programme chargé le reste : beaucoup de plugins supportent mal d'être déchargés.
    static LOADED: RefCell<HashMap<PathBuf, ComPtr<IPluginFactory>>> = RefCell::default();
}
fn factory(path: &Path) -> Result<ComPtr<IPluginFactory>, String> {
    let file = binary(path);
    if let Some(f) = LOADED.with_borrow(|l| l.get(&file).cloned()) {
        return Ok(f);
    }
    if !file.is_file() {
        return Err("Le fichier de ce plugin n'est plus là.".into());
    }
    // SÛRETÉ : les trois fonctions ont ces signatures dans tout VST3 de Windows.
    let f = unsafe {
        let module = LoadLibraryExW(wide(file.as_os_str()).as_ptr(), std::ptr::null_mut(), LOAD_WITH_ALTERED_SEARCH_PATH);
        if module.is_null() {
            return Err(format!("Windows refuse de charger ce plugin : {}", std::io::Error::last_os_error()));
        }
        if let Some(init) = GetProcAddress(module, c"InitDll".as_ptr() as _) {
            let init: unsafe extern "system" fn() -> bool = std::mem::transmute(init);
            if !init() {
                return Err("Ce plugin a refusé de démarrer.".into());
            }
        }
        let get = GetProcAddress(module, c"GetPluginFactory".as_ptr() as _).ok_or("Ce fichier n'est pas un plugin VST3.")?;
        let get: unsafe extern "system" fn() -> *mut IPluginFactory = std::mem::transmute(get);
        ComPtr::from_raw(get()).ok_or("Ce plugin ne dit pas ce qu'il contient.")?
    };
    LOADED.with_borrow_mut(|l| l.insert(file, f.clone()));
    Ok(f)
}

fn hex(id: &TUID) -> String {
    id.iter().map(|b| format!("{:02x}", *b as u8)).collect()
}
fn unhex(s: &str) -> Option<TUID> {
    let mut id: TUID = [0; 16];
    if s.len() != 32 || !s.is_ascii() {
        return None;
    }
    for (i, b) in id.iter_mut().enumerate() {
        *b = u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).ok()? as _;
    }
    Some(id)
}

/// Les plugins d'un fichier. À appeler dans un processus à part : le charger suffit parfois à le faire planter.
pub fn inspect(path: &str) -> Result<Vec<Info>, String> {
    let factory = factory(Path::new(path))?;
    let (second, third) = (factory.cast::<IPluginFactory2>(), factory.cast::<IPluginFactory3>());
    let mut out = Vec::new();
    // SÛRETÉ : chaque structure est remplie par le plugin, puis lue seulement s'il dit l'avoir fait.
    unsafe {
        let mut maker = std::mem::zeroed();
        let maker = if factory.getFactoryInfo(&mut maker) == kResultOk { text8(&maker.vendor) } else { String::new() };
        for i in 0..factory.countClasses() {
            let (mut a, mut b, mut c) = (std::mem::zeroed(), std::mem::zeroed(), std::mem::zeroed());
            let (cid, category, name, families, vendor, version) = if third.as_ref().is_some_and(|f| f.getClassInfoUnicode(i, &mut c) == kResultOk) {
                (c.cid, text8(&c.category), text16(&c.name), text8(&c.subCategories), text16(&c.vendor), text16(&c.version))
            } else if second.as_ref().is_some_and(|f| f.getClassInfo2(i, &mut b) == kResultOk) {
                (b.cid, text8(&b.category), text8(&b.name), text8(&b.subCategories), text8(&b.vendor), text8(&b.version))
            } else if factory.getClassInfo(i, &mut a) == kResultOk {
                (a.cid, text8(&a.category), text8(&a.name), String::new(), String::new(), String::new())
            } else {
                continue;
            };
            if category != "Audio Module Class" {
                continue;
            }
            let family = families.split('|').find(|f| !matches!(*f, "Fx" | "Instrument" | "Stereo" | "Mono" | "Surround" | "")).unwrap_or_default().to_string();
            out.push(Info { path: path.into(), class: hex(&cid), name, vendor: if vendor.is_empty() { maker.clone() } else { vendor }, version, instrument: families.split('|').any(|f| f == "Instrument"), family });
        }
    }
    if out.is_empty() { Err("Ce fichier ne contient aucun plugin audio.".into()) } else { Ok(out) }
}

/// Répétition générale, dans un processus à part : ouvrir, jouer une note, enregistrer l'état, le relire, fermer.
pub fn rehearse(path: &str, class: &str) -> Result<(), String> {
    let quiet: Arc<dyn Fn(Happening) + Send + Sync> = Arc::new(|_| {});
    let mut state = Vec::new();
    for _ in 0..2 {
        let plugin = Plugin::open(path, class, &state, 48_000.0, false, quiet.clone())?;
        let rig = plugin.rig();
        let (mut l, mut r) = ([0.1; MOST], [0.1; MOST]);
        let mut unit = rig.unit.lock().unwrap();
        for turn in 0..40 {
            let cue = [Cue::On { pitch: 60, velocity: 0.8 }, Cue::Off { pitch: 60 }][(turn == 20) as usize];
            let signals = [Signal::now(cue)];
            unit.run(&Moment { playing: true, recording: false, beat: turn as f64 * 0.01, bpm: 120.0, cycle: None }, if turn % 20 == 0 { &signals } else { &[] }, &mut l, &mut r);
        }
        drop(unit);
        state = plugin.state();
    }
    Ok(())
}

/* ---------- Ouvrir ---------- */

pub struct Plugin {
    pub path: String,
    pub class: String,
    component: ComPtr<IComponent>,
    processor: ComPtr<IAudioProcessor>,
    controller: Option<ComPtr<IEditController>>,
    /// Le contrôleur est un objet à part, à refermer lui aussi.
    split: bool,
    links: Option<(ComPtr<IConnectionPoint>, ComPtr<IConnectionPoint>)>,
    rig: Arc<Rig>,
    offline: bool,
    moves: Arc<Mutex<Producer<Move>>>,
    /// Ce que le plugin change de lui-même en jouant : ses vumètres, surtout.
    echoes: RefCell<Consumer<Move>>,
    window: RefCell<Option<Window>>,
    tell: Arc<dyn Fn(Happening) + Send + Sync>,
    // Gardés en vie tant que le plugin peut les appeler.
    _handler: ComPtr<IComponentHandler>,
    _app: ComPtr<IHostApplication>,
}

const AUDIO: i32 = MediaTypes_::kAudio as i32;
const EVENT: i32 = MediaTypes_::kEvent as i32;
const IN: i32 = BusDirections_::kInput as i32;
const OUT: i32 = BusDirections_::kOutput as i32;

impl Plugin {
    /// `state` : ce que `state()` a rendu, ou rien. `tell` peut être appelé de n'importe quel fil.
    pub fn open(path: &str, class: &str, state: &[u8], rate: f64, offline: bool, tell: Arc<dyn Fn(Happening) + Send + Sync>) -> Result<Self, String> {
        let factory = factory(Path::new(path))?;
        let cid = unhex(class).ok_or("Ce projet désigne mal ce plugin.")?;
        // SÛRETÉ : les objets rendus par le plugin arrivent déjà comptés ; `from_raw` les prend tels quels.
        unsafe {
            let make = |cid: &TUID, iid: &[u8; 16]| {
                let mut obj: *mut c_void = std::ptr::null_mut();
                (factory.createInstance(cid.as_ptr(), iid.as_ptr() as _, &mut obj) == kResultOk).then_some(obj).filter(|o| !o.is_null())
            };
            let app = ComWrapper::new(App).to_com_ptr::<IHostApplication>().unwrap();
            if let Some(f) = factory.cast::<IPluginFactory3>() {
                f.setHostContext(app.as_ptr() as _);
            }
            let component = make(&cid, &IComponent::IID).and_then(|o| ComPtr::from_raw(o as *mut IComponent)).ok_or("Ce plugin n'est plus dans son fichier.")?;
            if component.initialize(app.as_ptr() as _) != kResultOk {
                return Err("Ce plugin a refusé de s'ouvrir.".into());
            }
            let Some(processor) = component.cast::<IAudioProcessor>() else {
                component.terminate();
                return Err("Ce plugin ne traite pas de son.".into());
            };
            let mut split = false;
            let controller = component.cast::<IEditController>().or_else(|| {
                let mut id: TUID = [0; 16];
                if component.getControllerClassId(&mut id) != kResultOk {
                    return None;
                }
                let c = make(&id, &IEditController::IID).and_then(|o| ComPtr::from_raw(o as *mut IEditController))?;
                split = c.initialize(app.as_ptr() as _) == kResultOk;
                split.then_some(c)
            });
            let (moves, inbox) = com::wire();
            let (outbox, echoes) = com::wire();
            let moves = Arc::new(Mutex::new(moves));
            let handler = ComWrapper::new(Handler { moves: moves.clone(), tell: tell.clone() }).to_com_ptr::<IComponentHandler>().unwrap();
            let mut links = None;
            if let Some(c) = &controller {
                c.setComponentHandler(handler.as_ptr());
                if let (true, Some(a), Some(b)) = (split, component.cast::<IConnectionPoint>(), c.cast::<IConnectionPoint>()) {
                    a.connect(b.as_ptr());
                    b.connect(a.as_ptr());
                    links = Some((a, b));
                }
            }
            restore(&component, controller.as_ref(), state);

            let ins = wire_up(&component, &processor);
            let bend = controller.as_ref().and_then(|c| c.cast::<IMidiMapping>()).and_then(|m| {
                let mut id: ParamID = 0;
                // 129 : la molette de hauteur.
                (m.getMidiControllerAssignment(0, 0, 129, &mut id) == kResultOk).then_some(id)
            });
            let runner = Runner::new(processor.clone(), ins, inbox, outbox, bend, rate, offline);
            let rig = Rig::new(Box::new(runner), 0);
            let me = Self { path: path.into(), class: class.into(), component, processor, controller, split, links, rig, offline, moves, echoes: RefCell::new(echoes), window: RefCell::default(), tell, _handler: handler, _app: app };
            me.start(rate)?;
            Ok(me)
        }
    }

    /// Ce que le moteur fait jouer.
    pub fn rig(&self) -> Arc<Rig> {
        self.rig.clone()
    }

    fn start(&self, rate: f64) -> Result<(), String> {
        let mut setup = ProcessSetup { processMode: if self.offline { ProcessModes_::kOffline } else { ProcessModes_::kRealtime } as i32, symbolicSampleSize: SymbolicSampleSizes_::kSample32 as i32, maxSamplesPerBlock: MOST as i32, sampleRate: rate };
        // SÛRETÉ : le fil audio n'y touche pas, soit parce qu'il ne connaît pas encore ce plugin, soit parce qu'on tient son verrou.
        unsafe {
            if self.processor.setupProcessing(&mut setup) != kResultOk {
                return Err(format!("Ce plugin ne joue pas à {} Hz.", rate));
            }
            self.component.setActive(1);
            self.rig.latency.store(self.processor.getLatencySamples(), Relaxed);
            self.processor.setProcessing(1);
        }
        Ok(())
    }

    /// La carte son a changé de fréquence, ou le plugin l'a demandé.
    pub fn restart(&self, rate: f64) -> Result<(), String> {
        let mut unit = self.rig.unit.lock().unwrap_or_else(|e| e.into_inner());
        unit.quiet();
        // SÛRETÉ : le verrou tient le fil audio à l'écart.
        unsafe {
            self.processor.setProcessing(0);
            self.component.setActive(0);
        }
        unit.rate(rate);
        self.start(rate)
    }

    /// Tout ce qu'il faut pour le retrouver tel quel : la longueur de la première moitié, puis les deux.
    pub fn state(&self) -> Vec<u8> {
        // SÛRETÉ : le plugin écrit dans un flux qui vit le temps de l'appel.
        unsafe {
            let read = |f: &dyn Fn(*mut IBStream) -> i32| {
                let s = Stream::of(&[]);
                let p = s.to_com_ptr::<IBStream>().unwrap();
                if f(p.as_ptr()) == kResultOk { s.take() } else { Vec::new() }
            };
            let sound = read(&|s| self.component.getState(s));
            let look = self.controller.as_ref().filter(|_| self.split).map_or(Vec::new(), |c| read(&|s| c.getState(s)));
            [&(sound.len() as u32).to_le_bytes()[..], &sound, &look].concat()
        }
    }

    /// Les réglages, pour une fenêtre dessinée par Gwerr.
    pub fn knobs(&self) -> Vec<Knob> {
        let Some(c) = &self.controller else { return Vec::new() };
        // SÛRETÉ : structures remplies par le plugin, lues s'il dit l'avoir fait.
        unsafe {
            (0..c.getParameterCount().min(512)).filter_map(|i| {
                let mut p: ParameterInfo = std::mem::zeroed();
                let shown = c.getParameterInfo(i, &mut p) == kResultOk && p.flags & (ParameterFlags_::kIsHidden | ParameterFlags_::kIsReadOnly | ParameterFlags_::kIsBypass) == 0;
                shown.then(|| {
                    let value = c.getParamNormalized(p.id);
                    Knob { id: p.id, name: text16(&p.title), text: self.say(p.id, value, &text16(&p.units)), value, default: p.defaultNormalizedValue, steps: p.stepCount }
                })
            }).collect()
        }
    }
    unsafe fn say(&self, id: ParamID, value: f64, unit: &str) -> String {
        let mut s: String128 = [0; 128];
        let said = self.controller.as_ref().is_some_and(|c| c.getParamStringByValue(id, value, &mut s) == kResultOk);
        if said { format!("{} {unit}", text16(&s)).trim().to_string() } else { format!("{} %", (value * 100.0).round()) }
    }
    pub fn turn(&self, id: u32, value: f64) {
        if let Some(c) = &self.controller {
            // SÛRETÉ : fil de la fenêtre, comme le veut le format.
            unsafe { c.setParamNormalized(id, value.clamp(0.0, 1.0)) };
            let _ = self.moves.lock().unwrap().push((id, value.clamp(0.0, 1.0)));
        }
    }

    /// Montre sa fenêtre, ou la ramène devant. `false` : il n'en a pas.
    pub fn show(self: &std::rc::Rc<Self>, owner: isize, title: &str, dark: bool) -> bool {
        if let Some(w) = &*self.window.borrow() {
            w.front();
            return true;
        }
        let Some(c) = &self.controller else { return false };
        // SÛRETÉ : la vue rendue est déjà comptée.
        let Some(view) = (unsafe { ComPtr::<IPlugView>::from_raw(c.createView(c"editor".as_ptr())) }) else { return false };
        let me = std::rc::Rc::downgrade(self);
        let tell = self.tell.clone();
        let window = Window::open(view, owner, title, dark, Box::new(move |what| {
            if what == Happening::Closed {
                if let Some(me) = me.upgrade() {
                    // La fenêtre est en train de se fermer elle-même : rien d'autre à défaire.
                    me.window.borrow_mut().take().map(std::mem::forget);
                }
            }
            tell(what);
        }));
        let opened = window.is_some();
        *self.window.borrow_mut() = window;
        opened
    }
    pub fn hide(&self) {
        let window = self.window.borrow_mut().take();
        drop(window);
    }
    pub fn shown(&self) -> bool {
        self.window.borrow().is_some()
    }

    /// À appeler souvent : ce que le plugin a changé en jouant arrive à sa fenêtre.
    pub fn idle(&self) {
        let mut echoes = self.echoes.borrow_mut();
        while let Ok((id, value)) = echoes.pop() {
            if let Some(c) = &self.controller {
                // SÛRETÉ : fil de la fenêtre.
                unsafe { c.setParamNormalized(id, value) };
            }
        }
    }
}

impl Drop for Plugin {
    fn drop(&mut self) {
        self.hide();
        // Le fil audio peut encore tenir ce plugin : il n'y trouvera plus que du silence.
        *self.rig.unit.lock().unwrap_or_else(|e| e.into_inner()) = Box::new(Gone);
        // SÛRETÉ : plus personne d'autre ne l'appelle ; l'ordre est celui du format.
        unsafe {
            self.processor.setProcessing(0);
            self.component.setActive(0);
            if let Some((a, b)) = self.links.take() {
                a.disconnect(b.as_ptr());
                b.disconnect(a.as_ptr());
            }
            if let Some(c) = self.controller.take() {
                c.setComponentHandler(std::ptr::null_mut());
                if self.split {
                    c.terminate();
                }
            }
            self.component.terminate();
        }
    }
}

struct Gone;
impl Unit for Gone {
    fn run(&mut self, _: &Moment, _: &[Signal], _: &mut [f32], _: &mut [f32]) {}
    fn quiet(&mut self) {}
}

unsafe fn restore(component: &ComPtr<IComponent>, controller: Option<&ComPtr<IEditController>>, state: &[u8]) {
    let part = |bytes: &[u8], f: &dyn Fn(*mut IBStream)| {
        if !bytes.is_empty() {
            f(Stream::of(bytes).to_com_ptr::<IBStream>().unwrap().as_ptr());
        }
    };
    let (sound, look) = match state.split_first_chunk::<4>() {
        Some((n, rest)) => rest.split_at((u32::from_le_bytes(*n) as usize).min(rest.len())),
        None => (&[][..], &[][..]),
    };
    part(sound, &|s| { component.setState(s); });
    let Some(c) = controller else { return };
    // Les deux moitiés doivent dire la même chose : le contrôleur lit l'état du son, neuf ou retrouvé.
    let fresh = Stream::of(&[]);
    let now = if sound.is_empty() && component.getState(fresh.to_com_ptr::<IBStream>().unwrap().as_ptr()) == kResultOk { fresh.take() } else { sound.to_vec() };
    part(&now, &|s| { c.setComponentState(s); });
    part(look, &|s| { c.setState(s); });
}

/// Le nombre de canaux de chaque entrée et de chaque sortie, une fois tout demandé en stéréo.
unsafe fn wire_up(component: &ComPtr<IComponent>, processor: &ComPtr<IAudioProcessor>) -> [Vec<usize>; 2] {
    let count = |dir| component.getBusCount(AUDIO, dir).clamp(0, 64);
    let (mut ins, mut outs) = (vec![SpeakerArr::kStereo; count(IN) as usize], vec![SpeakerArr::kStereo; count(OUT) as usize]);
    // Un refus n'est pas grave : on lit ensuite ce qu'il a gardé.
    processor.setBusArrangements(ins.as_mut_ptr(), ins.len() as i32, outs.as_mut_ptr(), outs.len() as i32);
    for i in 0..component.getBusCount(EVENT, IN).clamp(0, 16) {
        component.activateBus(EVENT, IN, i, (i == 0) as u8);
    }
    [IN, OUT].map(|dir| {
        (0..count(dir)).map(|i| {
            component.activateBus(AUDIO, dir, i, (i == 0) as u8);
            let mut info: BusInfo = std::mem::zeroed();
            if component.getBusInfo(AUDIO, dir, i, &mut info) == kResultOk { info.channelCount.clamp(0, 64) as usize } else { 2 }
        }).collect()
    })
}

/* ---------- Jouer ---------- */

/// Les tampons d'un sens : un par canal, et la structure que le plugin lit.
struct Side {
    // Les pointeurs de `buses` visent ces tampons : ils ne bougent plus.
    sound: Vec<Box<[f32; MOST]>>,
    _pointers: Vec<Box<[*mut f32]>>,
    buses: Vec<AudioBusBuffers>,
    main: usize,
}
impl Side {
    fn new(channels: &[usize]) -> Self {
        let mut sound: Vec<Box<[f32; MOST]>> = (0..channels.iter().sum()).map(|_| Box::new([0.0; MOST])).collect();
        let (mut pointers, mut buses, mut at) = (Vec::new(), Vec::new(), 0);
        for &n in channels {
            let mut p: Box<[*mut f32]> = sound[at..at + n].iter_mut().map(|b| b.as_mut_ptr()).collect();
            buses.push(AudioBusBuffers { numChannels: n as i32, silenceFlags: 0, __field0: AudioBusBuffers__type0 { channelBuffers32: p.as_mut_ptr() } });
            pointers.push(p);
            at += n;
        }
        Self { sound, _pointers: pointers, buses, main: channels.first().copied().unwrap_or(0) }
    }
}

struct Runner {
    processor: ComPtr<IAudioProcessor>,
    ins: Side,
    outs: Side,
    events: ComWrapper<Events>,
    events_ptr: ComPtr<IEventList>,
    asked: ComWrapper<Changes>,
    asked_ptr: ComPtr<IParameterChanges>,
    said: ComWrapper<Changes>,
    said_ptr: ComPtr<IParameterChanges>,
    moves: Consumer<Move>,
    echoes: Producer<Move>,
    bend: Option<ParamID>,
    context: ProcessContext,
    offline: bool,
    held: [bool; 128],
    quiet: bool,
}
// SÛRETÉ : un seul fil à la fois l'utilise, celui qui tient le verrou du `Rig`.
unsafe impl Send for Runner {}

impl Runner {
    fn new(processor: ComPtr<IAudioProcessor>, [ins, outs]: [Vec<usize>; 2], moves: Consumer<Move>, echoes: Producer<Move>, bend: Option<ParamID>, rate: f64, offline: bool) -> Self {
        let (events, asked, said) = (Events::new(), Changes::new(), Changes::new());
        // SÛRETÉ : une structure de nombres, valide à zéro.
        let mut context: ProcessContext = unsafe { std::mem::zeroed() };
        context.sampleRate = rate;
        (context.timeSigNumerator, context.timeSigDenominator) = (4, 4);
        Self {
            processor,
            ins: Side::new(&ins),
            outs: Side::new(&outs),
            events_ptr: events.to_com_ptr().unwrap(),
            events,
            asked_ptr: asked.to_com_ptr().unwrap(),
            asked,
            said_ptr: said.to_com_ptr().unwrap(),
            said,
            moves,
            echoes,
            bend,
            context,
            offline,
            held: [false; 128],
            quiet: false,
        }
    }

    fn note(&mut self, at: usize, pitch: u8, velocity: Option<f32>) {
        self.held[pitch as usize & 127] = velocity.is_some();
        let (kind, body) = match velocity {
            Some(velocity) => (Event_::EventTypes_::kNoteOnEvent, Event__type0 { noteOn: NoteOnEvent { channel: 0, pitch: pitch as i16, tuning: 0.0, velocity, length: 0, noteId: -1 } }),
            None => (Event_::EventTypes_::kNoteOffEvent, Event__type0 { noteOff: NoteOffEvent { channel: 0, pitch: pitch as i16, velocity: 0.0, noteId: -1, tuning: 0.0 } }),
        };
        // SÛRETÉ : le plugin ne lit cette liste que pendant `process`.
        let list = unsafe { self.events.list() };
        if list.len() < list.capacity() {
            list.push(Event { busIndex: 0, sampleOffset: at as i32, ppqPosition: 0.0, flags: 0, r#type: kind as u16, __field0: body });
        }
    }
}

impl Unit for Runner {
    fn run(&mut self, moment: &Moment, signals: &[Signal], l: &mut [f32], r: &mut [f32]) {
        let n = l.len().min(MOST);
        // SÛRETÉ : voir `note`.
        unsafe { self.events.list() }.clear();
        self.asked.clear();
        self.said.clear();
        if std::mem::take(&mut self.quiet) {
            for p in 0..128u8 {
                if self.held[p as usize] {
                    self.note(0, p, None);
                }
            }
        }
        for s in signals {
            match s.cue {
                Cue::On { pitch, velocity } => self.note(s.at, pitch, Some(velocity)),
                Cue::Off { pitch } => self.note(s.at, pitch, None),
                Cue::Bend(semitones) => {
                    if let Some(id) = self.bend {
                        self.asked.put((id, (semitones as f64 / 4.0 + 0.5).clamp(0.0, 1.0)));
                    }
                }
            }
        }
        while let Ok(m) = self.moves.pop() {
            self.asked.put(m);
        }
        match self.ins.main {
            0 => {}
            1 => {
                for k in 0..n {
                    self.ins.sound[0][k] = (l[k] + r[k]) * 0.5;
                }
            }
            _ => {
                self.ins.sound[0][..n].copy_from_slice(&l[..n]);
                self.ins.sound[1][..n].copy_from_slice(&r[..n]);
            }
        }
        self.outs.sound.iter_mut().for_each(|b| b.fill(0.0));

        use StatesAndFlags_::*;
        let c = &mut self.context;
        c.state = (kTempoValid | kTimeSigValid | kProjectTimeMusicValid | kBarPositionValid | kContTimeValid | if moment.playing { kPlaying } else { 0 } | if moment.recording { kRecording } else { 0 } | if moment.cycle.is_some() { kCycleValid | kCycleActive } else { 0 }) as u32;
        c.tempo = moment.bpm;
        c.projectTimeMusic = moment.beat;
        c.barPositionMusic = (moment.beat / 4.0).floor() * 4.0;
        c.projectTimeSamples = (moment.beat * 60.0 / moment.bpm * c.sampleRate) as i64;
        (c.cycleStartMusic, c.cycleEndMusic) = moment.cycle.unwrap_or_default();

        let mut data = ProcessData {
            processMode: if self.offline { ProcessModes_::kOffline } else { ProcessModes_::kRealtime } as i32,
            symbolicSampleSize: SymbolicSampleSizes_::kSample32 as i32,
            numSamples: n as i32,
            numInputs: self.ins.buses.len() as i32,
            numOutputs: self.outs.buses.len() as i32,
            inputs: self.ins.buses.as_mut_ptr(),
            outputs: self.outs.buses.as_mut_ptr(),
            inputParameterChanges: self.asked_ptr.as_ptr(),
            outputParameterChanges: self.said_ptr.as_ptr(),
            inputEvents: self.events_ptr.as_ptr(),
            outputEvents: std::ptr::null_mut(),
            processContext: &mut self.context,
        };
        // SÛRETÉ : tous les tampons font MOST images et vivent dans `self`.
        let went = unsafe { self.processor.process(&mut data) };
        self.context.continousTimeSamples += n as i64;
        self.said.each(|m| {
            let _ = self.echoes.push(m);
        });
        if went != kResultOk || self.outs.main == 0 {
            return;
        }
        let right = (self.outs.main > 1) as usize;
        for k in 0..n {
            // Un plugin qui divise par zéro ne doit pas faire taire tout le mixage.
            let clean = |x: f32| if x.is_finite() { x } else { 0.0 };
            (l[k], r[k]) = (clean(self.outs.sound[0][k]), clean(self.outs.sound[right][k]));
        }
    }

    fn quiet(&mut self) {
        self.quiet = true;
    }
    fn rate(&mut self, rate: f64) {
        self.context.sampleRate = rate;
    }
}

const _: () = assert!(kResultOk == kResultTrue);

#[cfg(test)]
mod tests {
    use super::*;

    /// Le faux plugin de `plugins/essai`, compilé par `cargo build --release -p gwerr-essai`.
    fn essai() -> String {
        static COPY: std::sync::OnceLock<String> = std::sync::OnceLock::new();
        COPY.get_or_init(|| {
            let dll = Path::new(env!("CARGO_MANIFEST_DIR")).join("../target/release/gwerr_essai.dll");
            let to = std::env::temp_dir().join("gwerr-essai.vst3");
            // Encore chargé par un essai précédent : la copie est la même.
            if std::fs::copy(&dll, &to).is_err() {
                assert!(to.exists(), "compile d'abord gwerr-essai");
            }
            to.to_string_lossy().into_owned()
        }).clone()
    }
    fn silent() -> Arc<dyn Fn(Happening) + Send + Sync> {
        Arc::new(|_| {})
    }
    fn moment() -> Moment {
        Moment { playing: true, recording: false, beat: 0.0, bpm: 120.0, cycle: None }
    }
    fn loud(x: &[f32]) -> f32 {
        x.iter().fold(0.0, |m, v| m.max(v.abs()))
    }

    #[test]
    fn it_finds_what_a_file_holds() {
        let list = inspect(&essai()).unwrap();
        assert_eq!(list.iter().map(|i| (i.name.as_str(), i.instrument, i.family.as_str(), i.vendor.as_str())).collect::<Vec<_>>(), [("Essai Synthé", true, "Synth", "Gwerr"), ("Essai Retard", false, "Delay", "Gwerr"), ("Essai Plantage", false, "Distortion", "Gwerr")]);
        assert!(inspect("C:/rien.vst3").is_err());
        let notes = std::env::temp_dir().join("gwerr-pas-un-plugin.vst3");
        std::fs::write(&notes, b"bonjour").unwrap();
        assert!(inspect(&notes.to_string_lossy()).is_err());
        assert_eq!(find(&[std::env::temp_dir()]).iter().filter(|p| p.ends_with("gwerr-pas-un-plugin.vst3")).count(), 1);
    }

    #[test]
    fn an_instrument_plays_keeps_its_state_and_lets_go() {
        let path = essai();
        let class = &inspect(&path).unwrap()[0].class;
        rehearse(&path, class).unwrap();
        let p = Plugin::open(&path, class, &[], 48_000.0, false, silent()).unwrap();
        let rig = p.rig();
        let (mut l, mut r) = ([0.0; MOST], [0.0; MOST]);
        let mut play = |signals: &[Signal]| {
            rig.unit.lock().unwrap().run(&moment(), signals, &mut l, &mut r);
            loud(&l)
        };
        assert_eq!(play(&[]), 0.0);
        let usual = play(&[Signal::now(Cue::On { pitch: 69, velocity: 1.0 })]);
        assert!(usual > 0.3);
        // Un réglage tourné s'entend, se lit et s'enregistre.
        p.turn(7, 1.0);
        assert!(play(&[]) > usual * 1.9);
        assert_eq!((p.knobs()[0].name.as_str(), p.knobs()[0].text.as_str()), ("Volume", "200 %"));
        let state = p.state();
        assert_eq!(play(&[Signal::now(Cue::Off { pitch: 69 })]), 0.0);
        // Une note tenue pendant un changement de carte son ne reste pas coincée.
        play(&[Signal::now(Cue::On { pitch: 60, velocity: 1.0 })]);
        p.restart(44_100.0).unwrap();
        assert_eq!(play(&[]), 0.0);
        let again = Plugin::open(&path, class, &state, 48_000.0, false, silent()).unwrap();
        assert_eq!(again.knobs()[0].value, 1.0);
        // Fermé pendant que le moteur le tient encore : du silence, pas un plantage.
        drop(p);
        let (mut a, mut b) = ([0.0; 64], [0.0; 64]);
        rig.unit.lock().unwrap().run(&moment(), &[], &mut a, &mut b);
        assert_eq!(loud(&a), 0.0);
    }

    #[test]
    fn a_split_effect_tells_its_delay_and_shares_its_state() {
        let path = essai();
        let class = &inspect(&path).unwrap()[1].class;
        let p = Plugin::open(&path, class, &[], 48_000.0, true, silent()).unwrap();
        let rig = p.rig();
        assert_eq!(rig.latency.load(Relaxed), 512);
        let mut heard = Vec::new();
        for turn in 0..4 {
            let (mut l, mut r) = ([0.0; MOST], [0.0; MOST]);
            (l[0], r[0]) = if turn == 0 { (0.5, -0.5) } else { (0.0, 0.0) };
            rig.unit.lock().unwrap().run(&moment(), &[], &mut l, &mut r);
            heard.extend(l.into_iter().zip(r));
        }
        assert_eq!(heard.iter().position(|x| x.0 != 0.0), Some(512));
        assert_eq!(heard[512], (0.5, -0.5));
        p.turn(7, 0.25);
        let (mut l, mut r) = ([0.0; MOST], [0.0; MOST]);
        rig.unit.lock().unwrap().run(&moment(), &[], &mut l, &mut r);
        let again = Plugin::open(&path, class, &p.state(), 48_000.0, false, silent()).unwrap();
        assert_eq!(again.knobs()[0].value, 0.25);
        assert!(Plugin::open(&path, "zz", &[], 48_000.0, false, silent()).is_err());
        assert!(Plugin::open(&path, &"0".repeat(32), &[], 48_000.0, false, silent()).is_err());
    }
}
