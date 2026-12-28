//! Un faux plugin VST3 pour vérifier l'hôte : un synthé d'un seul bloc avec sa fenêtre, un effet en deux moitiés qui
//! retarde le son, et un troisième qui plante dès qu'il joue.
#![cfg(windows)]
#![allow(non_snake_case)]
use std::{
    cell::{Cell, RefCell},
    ffi::{c_char, c_void, CStr},
    sync::atomic::{AtomicU64, Ordering::Relaxed},
};
use vst3::{
    uid, Class, ComPtr, ComRef, ComWrapper,
    Steinberg::{
        kInvalidArgument, kNoInterface, kNotImplemented, kResultFalse, kResultOk, kResultTrue, tresult, FIDString, FUnknown, IBStream, IBStreamTrait, IPlugFrame, IPlugView, IPlugViewTrait, IPluginBaseTrait,
        IPluginFactory, IPluginFactory2, IPluginFactory2Trait, IPluginFactoryTrait, PClassInfo, PClassInfo2, PFactoryInfo, TBool, ViewRect, TUID,
        Vst::*,
    },
};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM},
    Graphics::Gdi::*,
    System::LibraryLoader::GetModuleHandleW,
    UI::WindowsAndMessaging::*,
};

const SYNTH: TUID = uid(0x47574552, 0x52455353, 0x41490001, 0x53594E54);
const DELAY: TUID = uid(0x47574552, 0x52455353, 0x41490002, 0x44454C41);
const DELAY_LOOK: TUID = uid(0x47574552, 0x52455353, 0x41490003, 0x4C4F4F4B);
const CRASH: TUID = uid(0x47574552, 0x52455353, 0x41490004, 0x43525348);
const LATE: usize = 512;

fn put8(s: &str, out: &mut [c_char]) {
    s.bytes().chain([0]).zip(out).for_each(|(b, o)| *o = b as _);
}
fn put16(s: &str, out: &mut [u16]) {
    s.encode_utf16().chain([0]).zip(out).for_each(|(b, o)| *o = b);
}
unsafe fn save(state: *mut IBStream, v: f64) -> tresult {
    let mut b = v.to_le_bytes();
    ComRef::from_raw(state).map_or(kInvalidArgument, |s| s.write(b.as_mut_ptr() as _, 8, std::ptr::null_mut()))
}
unsafe fn load(state: *mut IBStream) -> Option<f64> {
    let (mut b, mut n) = ([0u8; 8], 0);
    ComRef::from_raw(state)?.read(b.as_mut_ptr() as _, 8, &mut n);
    (n == 8).then(|| f64::from_le_bytes(b))
}

/* ---------- Le son ---------- */

struct Sound {
    kind: Kind,
    gain: AtomicU64,
    rate: Cell<f64>,
    note: Cell<Option<(i16, f64)>>,
    line: RefCell<Vec<(f32, f32)>>,
    at: Cell<usize>,
    handler: RefCell<Option<ComPtr<IComponentHandler>>>,
}
#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Synth,
    Delay,
    Crash,
}
impl Sound {
    fn new(kind: Kind) -> Self {
        Self { kind, gain: AtomicU64::new(0.5f64.to_bits()), rate: Cell::new(48_000.0), note: Cell::new(None), line: RefCell::new(vec![(0.0, 0.0); LATE]), at: Cell::new(0), handler: RefCell::default() }
    }
    fn gain(&self) -> f64 {
        f64::from_bits(self.gain.load(Relaxed))
    }
}
/// Le synthé est aussi son propre contrôleur.
struct Synth(Sound);
struct Other(Sound);
impl Class for Synth {
    type Interfaces = (IComponent, IAudioProcessor, IEditController);
}
impl Class for Other {
    type Interfaces = (IComponent, IAudioProcessor);
}
macro_rules! sound {
    ($t:ty) => {
        impl IPluginBaseTrait for $t {
            unsafe fn initialize(&self, _: *mut FUnknown) -> tresult {
                kResultOk
            }
            unsafe fn terminate(&self) -> tresult {
                self.0.handler.take();
                kResultOk
            }
        }
        impl IComponentTrait for $t {
            unsafe fn getControllerClassId(&self, id: *mut TUID) -> tresult {
                if self.0.kind != Kind::Delay {
                    return kNotImplemented;
                }
                *id = DELAY_LOOK;
                kResultOk
            }
            unsafe fn setIoMode(&self, _: IoMode) -> tresult {
                kResultOk
            }
            unsafe fn getBusCount(&self, media: MediaType, dir: BusDirection) -> i32 {
                let (audio, input, plays) = (media == MediaTypes_::kAudio as MediaType, dir == BusDirections_::kInput as BusDirection, self.0.kind == Kind::Synth);
                if audio { (!input || !plays) as i32 } else { (input && plays) as i32 }
            }
            unsafe fn getBusInfo(&self, media: MediaType, dir: BusDirection, _: i32, info: *mut BusInfo) -> tresult {
                let info = &mut *info;
                (info.mediaType, info.direction, info.busType) = (media, dir, BusTypes_::kMain as BusType);
                info.channelCount = if media == MediaTypes_::kAudio as MediaType { 2 } else { 1 };
                put16("Stéréo", &mut info.name);
                kResultOk
            }
            unsafe fn getRoutingInfo(&self, _: *mut RoutingInfo, _: *mut RoutingInfo) -> tresult {
                kNotImplemented
            }
            unsafe fn activateBus(&self, _: MediaType, _: BusDirection, _: i32, _: TBool) -> tresult {
                kResultOk
            }
            unsafe fn setActive(&self, _: TBool) -> tresult {
                self.0.note.set(None);
                self.0.line.borrow_mut().fill((0.0, 0.0));
                kResultOk
            }
            unsafe fn setState(&self, s: *mut IBStream) -> tresult {
                load(s).map_or(kResultFalse, |v| { self.0.gain.store(v.to_bits(), Relaxed); kResultOk })
            }
            unsafe fn getState(&self, s: *mut IBStream) -> tresult {
                save(s, self.0.gain())
            }
        }
        impl IAudioProcessorTrait for $t {
            unsafe fn setBusArrangements(&self, _: *mut SpeakerArrangement, _: i32, _: *mut SpeakerArrangement, _: i32) -> tresult {
                kResultTrue
            }
            unsafe fn getBusArrangement(&self, _: BusDirection, _: i32, arr: *mut SpeakerArrangement) -> tresult {
                *arr = SpeakerArr::kStereo;
                kResultOk
            }
            unsafe fn canProcessSampleSize(&self, size: i32) -> tresult {
                if size == SymbolicSampleSizes_::kSample32 as i32 { kResultTrue } else { kResultFalse }
            }
            unsafe fn getLatencySamples(&self) -> u32 {
                if self.0.kind == Kind::Delay { LATE as u32 } else { 0 }
            }
            unsafe fn setupProcessing(&self, setup: *mut ProcessSetup) -> tresult {
                self.0.rate.set((*setup).sampleRate);
                kResultOk
            }
            unsafe fn setProcessing(&self, _: TBool) -> tresult {
                kResultOk
            }
            unsafe fn getTailSamples(&self) -> u32 {
                0
            }
            unsafe fn process(&self, data: *mut ProcessData) -> tresult {
                self.0.process(&mut *data)
            }
        }
    };
}
sound!(Synth);
sound!(Other);

impl Sound {
    unsafe fn process(&self, d: &mut ProcessData) -> tresult {
        if let Some(changes) = ComRef::from_raw(d.inputParameterChanges) {
            for i in 0..changes.getParameterCount() {
                let Some(q) = ComRef::from_raw(changes.getParameterData(i)) else { continue };
                let (mut at, mut v) = (0, 0.0);
                if q.getPoint(q.getPointCount() - 1, &mut at, &mut v) == kResultOk {
                    self.gain.store(v.to_bits(), Relaxed);
                }
            }
        }
        if self.kind == Kind::Crash {
            // Exprès : c'est ce plugin-là que la protection doit arrêter.
            std::ptr::null_mut::<u32>().write_volatile(1);
        }
        let n = d.numSamples as usize;
        if n == 0 || d.numOutputs == 0 {
            return kResultOk;
        }
        let out = std::slice::from_raw_parts((*d.outputs).__field0.channelBuffers32, 2);
        let (l, r) = (std::slice::from_raw_parts_mut(out[0], n), std::slice::from_raw_parts_mut(out[1], n));
        let gain = self.gain() as f32 * 2.0;
        if self.kind == Kind::Delay {
            let from = std::slice::from_raw_parts((*d.inputs).__field0.channelBuffers32, 2);
            let mut line = self.line.borrow_mut();
            for k in 0..n {
                let at = self.at.get();
                let late = std::mem::replace(&mut line[at], (*from[0].add(k), *from[1].add(k)));
                self.at.set((at + 1) % LATE);
                (l[k], r[k]) = (late.0 * gain, late.1 * gain);
            }
            return kResultOk;
        }
        let events = ComRef::from_raw(d.inputEvents);
        let count = events.as_ref().map_or(0, |e| e.getEventCount());
        let mut next = 0;
        for k in 0..n {
            while next < count {
                let mut e: Event = std::mem::zeroed();
                events.as_ref().unwrap().getEvent(next, &mut e);
                if e.sampleOffset as usize > k {
                    break;
                }
                next += 1;
                if e.r#type == Event_::EventTypes_::kNoteOnEvent as u16 {
                    self.note.set(Some((e.__field0.noteOn.pitch, 0.0)));
                } else if self.note.get().is_some_and(|x| x.0 == e.__field0.noteOff.pitch) {
                    self.note.set(None);
                }
            }
            let y = self.note.get().map_or(0.0, |(p, phase)| {
                let hz = 440.0 * 2f64.powf((p as f64 - 69.0) / 12.0);
                self.note.set(Some((p, (phase + hz / self.rate.get()).fract())));
                (phase * std::f64::consts::TAU).sin() as f32 * 0.4
            });
            (l[k], r[k]) = (y * gain, y * gain);
        }
        kResultOk
    }
}

/* ---------- Les réglages : un seul, le volume ---------- */

unsafe fn describe(i: i32, info: *mut ParameterInfo) -> tresult {
    if i != 0 {
        return kInvalidArgument;
    }
    let p = &mut *info;
    *p = std::mem::zeroed();
    (p.id, p.defaultNormalizedValue, p.flags) = (7, 0.5, ParameterInfo_::ParameterFlags_::kCanAutomate as i32);
    put16("Volume", &mut p.title);
    put16("%", &mut p.units);
    kResultOk
}
macro_rules! controller {
    ($t:ty, $view:expr) => {
        impl IEditControllerTrait for $t {
            unsafe fn setComponentState(&self, s: *mut IBStream) -> tresult {
                load(s).map_or(kResultFalse, |v| { self.0.gain.store(v.to_bits(), Relaxed); kResultOk })
            }
            unsafe fn setState(&self, _: *mut IBStream) -> tresult {
                kResultOk
            }
            unsafe fn getState(&self, _: *mut IBStream) -> tresult {
                kResultOk
            }
            unsafe fn getParameterCount(&self) -> i32 {
                1
            }
            unsafe fn getParameterInfo(&self, i: i32, info: *mut ParameterInfo) -> tresult {
                describe(i, info)
            }
            unsafe fn getParamStringByValue(&self, _: ParamID, v: ParamValue, s: *mut String128) -> tresult {
                put16(&format!("{:.0}", v * 200.0), &mut *s);
                kResultOk
            }
            unsafe fn getParamValueByString(&self, _: ParamID, _: *mut TChar, _: *mut ParamValue) -> tresult {
                kNotImplemented
            }
            unsafe fn normalizedParamToPlain(&self, _: ParamID, v: ParamValue) -> ParamValue {
                v
            }
            unsafe fn plainParamToNormalized(&self, _: ParamID, v: ParamValue) -> ParamValue {
                v
            }
            unsafe fn getParamNormalized(&self, _: ParamID) -> ParamValue {
                self.0.gain()
            }
            unsafe fn setParamNormalized(&self, _: ParamID, v: ParamValue) -> tresult {
                self.0.gain.store(v.to_bits(), Relaxed);
                kResultOk
            }
            unsafe fn setComponentHandler(&self, h: *mut IComponentHandler) -> tresult {
                *self.0.handler.borrow_mut() = ComRef::from_raw(h).map(|h| h.to_com_ptr());
                kResultOk
            }
            unsafe fn createView(&self, _: FIDString) -> *mut IPlugView {
                $view(self)
            }
        }
    };
}
controller!(Synth, |s: &Synth| ComWrapper::new(View { hwnd: Cell::new(std::ptr::null_mut()), gain: Cell::new(s.0.gain()), handler: s.0.handler.borrow().clone() }).to_com_ptr::<IPlugView>().unwrap().into_raw());

struct Look(Sound);
impl Class for Look {
    type Interfaces = (IEditController,);
}
impl IPluginBaseTrait for Look {
    unsafe fn initialize(&self, _: *mut FUnknown) -> tresult {
        kResultOk
    }
    unsafe fn terminate(&self) -> tresult {
        self.0.handler.take();
        kResultOk
    }
}
controller!(Look, |_| std::ptr::null_mut());

/* ---------- Sa fenêtre : un clic règle le volume ---------- */

struct View {
    hwnd: Cell<HWND>,
    gain: Cell<f64>,
    handler: Option<ComPtr<IComponentHandler>>,
}
impl Class for View {
    type Interfaces = (IPlugView,);
}
impl IPlugViewTrait for View {
    unsafe fn isPlatformTypeSupported(&self, kind: FIDString) -> tresult {
        if CStr::from_ptr(kind).to_bytes() == b"HWND" { kResultTrue } else { kResultFalse }
    }
    unsafe fn attached(&self, parent: *mut c_void, _: FIDString) -> tresult {
        let class = WNDCLASSW { lpfnWndProc: Some(paint), hInstance: GetModuleHandleW(std::ptr::null()), lpszClassName: windows_sys::w!("GwerrEssai"), ..std::mem::zeroed() };
        RegisterClassW(&class);
        let h = CreateWindowExW(0, class.lpszClassName, std::ptr::null(), WS_CHILD | WS_VISIBLE, 0, 0, 420, 180, parent as _, std::ptr::null_mut(), class.hInstance, std::ptr::null());
        SetWindowLongPtrW(h, GWLP_USERDATA, self as *const Self as isize);
        self.hwnd.set(h);
        kResultOk
    }
    unsafe fn removed(&self) -> tresult {
        DestroyWindow(self.hwnd.replace(std::ptr::null_mut()));
        kResultOk
    }
    unsafe fn onWheel(&self, _: f32) -> tresult {
        kResultFalse
    }
    unsafe fn onKeyDown(&self, _: u16, _: i16, _: i16) -> tresult {
        kResultFalse
    }
    unsafe fn onKeyUp(&self, _: u16, _: i16, _: i16) -> tresult {
        kResultFalse
    }
    unsafe fn getSize(&self, size: *mut ViewRect) -> tresult {
        *size = ViewRect { left: 0, top: 0, right: 420, bottom: 180 };
        kResultOk
    }
    unsafe fn onSize(&self, size: *mut ViewRect) -> tresult {
        SetWindowPos(self.hwnd.get(), std::ptr::null_mut(), 0, 0, (*size).right - (*size).left, (*size).bottom - (*size).top, SWP_NOZORDER);
        kResultOk
    }
    unsafe fn onFocus(&self, _: TBool) -> tresult {
        kResultOk
    }
    unsafe fn setFrame(&self, _: *mut IPlugFrame) -> tresult {
        kResultOk
    }
    unsafe fn canResize(&self) -> tresult {
        kResultFalse
    }
    unsafe fn checkSizeConstraint(&self, _: *mut ViewRect) -> tresult {
        kResultOk
    }
}
unsafe extern "system" fn paint(h: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    let Some(v) = (GetWindowLongPtrW(h, GWLP_USERDATA) as *const View).as_ref() else { return DefWindowProcW(h, msg, w, l) };
    let mut r: RECT = std::mem::zeroed();
    GetClientRect(h, &mut r);
    match msg {
        WM_LBUTTONDOWN => {
            v.gain.set(((l & 0xffff) as f64 / r.right as f64).clamp(0.0, 1.0));
            if let Some(handler) = &v.handler {
                handler.beginEdit(7);
                handler.performEdit(7, v.gain.get());
                handler.endEdit(7);
            }
            InvalidateRect(h, std::ptr::null(), 1);
            0
        }
        WM_PAINT => {
            let mut p: PAINTSTRUCT = std::mem::zeroed();
            let dc = BeginPaint(h, &mut p);
            let (back, bar) = (CreateSolidBrush(0x0030_2622), CreateSolidBrush(0x0060_C840));
            FillRect(dc, &r, back);
            FillRect(dc, &RECT { right: (r.right as f64 * v.gain.get()) as i32, top: r.bottom / 3, bottom: r.bottom * 2 / 3, ..r }, bar);
            DeleteObject(back);
            DeleteObject(bar);
            EndPaint(h, &p);
            0
        }
        _ => DefWindowProcW(h, msg, w, l),
    }
}

/* ---------- Le catalogue ---------- */

struct Factory;
const LIST: [(TUID, &str, &str, &str); 4] = [(SYNTH, "Audio Module Class", "Essai Synthé", "Instrument|Synth"), (DELAY, "Audio Module Class", "Essai Retard", "Fx|Delay"), (DELAY_LOOK, "Component Controller Class", "Essai Retard", ""), (CRASH, "Audio Module Class", "Essai Plantage", "Fx|Distortion")];
impl Class for Factory {
    type Interfaces = (IPluginFactory, IPluginFactory2);
}
impl IPluginFactoryTrait for Factory {
    unsafe fn getFactoryInfo(&self, info: *mut PFactoryInfo) -> tresult {
        *info = std::mem::zeroed();
        put8("Gwerr", &mut (*info).vendor);
        kResultOk
    }
    unsafe fn countClasses(&self) -> i32 {
        LIST.len() as i32
    }
    unsafe fn getClassInfo(&self, i: i32, info: *mut PClassInfo) -> tresult {
        let Some((id, category, name, _)) = LIST.get(i as usize) else { return kInvalidArgument };
        *info = std::mem::zeroed();
        (*info).cid = *id;
        put8(category, &mut (*info).category);
        put8(name, &mut (*info).name);
        kResultOk
    }
    unsafe fn createInstance(&self, cid: FIDString, iid: FIDString, obj: *mut *mut c_void) -> tresult {
        let made = match *(cid as *const TUID) {
            SYNTH => ComWrapper::new(Synth(Sound::new(Kind::Synth))).to_com_ptr::<FUnknown>(),
            DELAY => ComWrapper::new(Other(Sound::new(Kind::Delay))).to_com_ptr::<FUnknown>(),
            CRASH => ComWrapper::new(Other(Sound::new(Kind::Crash))).to_com_ptr::<FUnknown>(),
            DELAY_LOOK => ComWrapper::new(Look(Sound::new(Kind::Delay))).to_com_ptr::<FUnknown>(),
            _ => None,
        };
        let Some(made) = made else { return kNoInterface };
        let ptr = made.as_ptr();
        ((*(*ptr).vtbl).queryInterface)(ptr, iid as *const TUID, obj)
    }
}
impl IPluginFactory2Trait for Factory {
    unsafe fn getClassInfo2(&self, i: i32, info: *mut PClassInfo2) -> tresult {
        let Some((id, category, name, families)) = LIST.get(i as usize) else { return kInvalidArgument };
        *info = std::mem::zeroed();
        (*info).cid = *id;
        put8(category, &mut (*info).category);
        put8(name, &mut (*info).name);
        put8(families, &mut (*info).subCategories);
        put8("1.0", &mut (*info).version);
        kResultOk
    }
}

#[no_mangle]
extern "system" fn InitDll() -> bool {
    true
}
#[no_mangle]
extern "system" fn ExitDll() -> bool {
    true
}
#[no_mangle]
extern "system" fn GetPluginFactory() -> *mut IPluginFactory {
    ComWrapper::new(Factory).to_com_ptr::<IPluginFactory>().unwrap().into_raw()
}
