//! Les objets que Gwerr prête aux plugins : son nom, des messages, un flux d'octets, des notes, des réglages.
use crate::kinds::Happening;
use rtrb::{Consumer, Producer};
use std::{
    cell::{Cell, RefCell, UnsafeCell},
    collections::HashMap,
    ffi::{c_char, c_void, CStr, CString},
    sync::{Arc, Mutex},
};
use vst3::{
    Class, ComPtr, ComWrapper, Interface,
    Steinberg::{
        kInvalidArgument, kNoInterface, kNotImplemented, kResultFalse, kResultOk, tresult, FIDString, IBStream, IBStreamTrait, IPlugFrame, IPlugFrameTrait, IPlugView, TBool, ViewRect, TUID,
        Vst::{
            Event, IAttributeList, IAttributeListTrait, IComponentHandler, IComponentHandler2, IComponentHandler2Trait, IComponentHandlerTrait, IEventList, IEventListTrait, IHostApplication, IHostApplicationTrait,
            IMessage, IMessageTrait, IParamValueQueue, IParamValueQueueTrait, IParameterChanges, IParameterChangesTrait, ParamID, ParamValue, RestartFlags_, String128, TChar,
        },
    },
};

/// Un réglage qui bouge : son numéro et sa course, de 0 à 1.
pub type Move = (ParamID, ParamValue);

pub fn text16(s: &[u16]) -> String {
    String::from_utf16_lossy(&s[..s.iter().position(|c| *c == 0).unwrap_or(s.len())]).trim().to_string()
}
pub fn text8(s: &[c_char]) -> String {
    let b: Vec<u8> = s.iter().take_while(|c| **c != 0).map(|c| *c as u8).collect();
    String::from_utf8_lossy(&b).trim().to_string()
}
fn write16(s: &str, out: &mut [TChar]) {
    let n = out.len() - 1;
    let mut end = 0;
    for c in s.encode_utf16().take(n) {
        out[end] = c as TChar;
        end += 1;
    }
    out[end] = 0;
}
unsafe fn key(id: *const c_char) -> Option<String> {
    (!id.is_null()).then(|| CStr::from_ptr(id).to_string_lossy().into_owned())
}

/* ---------- L'application ---------- */

pub struct App;
impl Class for App {
    type Interfaces = (IHostApplication,);
}
impl IHostApplicationTrait for App {
    unsafe fn getName(&self, name: *mut String128) -> tresult {
        write16("Gwerr", &mut *name);
        kResultOk
    }
    unsafe fn createInstance(&self, cid: *mut TUID, _iid: *mut TUID, obj: *mut *mut c_void) -> tresult {
        let wanted = std::mem::transmute::<TUID, [u8; 16]>(*cid);
        *obj = if wanted == IMessage::IID {
            ComWrapper::new(Note::default()).to_com_ptr::<IMessage>().map_or(std::ptr::null_mut(), |p| p.into_raw() as _)
        } else if wanted == IAttributeList::IID {
            ComWrapper::new(Attributes::default()).to_com_ptr::<IAttributeList>().map_or(std::ptr::null_mut(), |p| p.into_raw() as _)
        } else {
            std::ptr::null_mut()
        };
        if (*obj).is_null() { kNoInterface } else { kResultOk }
    }
}

/* ---------- Les messages entre les deux moitiés d'un plugin ---------- */

pub struct Note {
    id: RefCell<CString>,
    attributes: ComPtr<IAttributeList>,
}
impl Default for Note {
    fn default() -> Self {
        Self { id: RefCell::default(), attributes: ComWrapper::new(Attributes::default()).to_com_ptr().unwrap() }
    }
}
impl Class for Note {
    type Interfaces = (IMessage,);
}
impl IMessageTrait for Note {
    unsafe fn getMessageID(&self) -> FIDString {
        self.id.borrow().as_ptr()
    }
    unsafe fn setMessageID(&self, id: FIDString) {
        *self.id.borrow_mut() = if id.is_null() { CString::default() } else { CStr::from_ptr(id).to_owned() };
    }
    unsafe fn getAttributes(&self) -> *mut IAttributeList {
        self.attributes.as_ptr()
    }
}

enum Value {
    Int(i64),
    Float(f64),
    Text(Vec<u16>),
    Bytes(Vec<u8>),
}
#[derive(Default)]
pub struct Attributes(RefCell<HashMap<String, Value>>);
impl Attributes {
    unsafe fn put(&self, id: *const c_char, v: Value) -> tresult {
        let Some(k) = key(id) else { return kInvalidArgument };
        self.0.borrow_mut().insert(k, v);
        kResultOk
    }
}
impl Class for Attributes {
    type Interfaces = (IAttributeList,);
}
impl IAttributeListTrait for Attributes {
    unsafe fn setInt(&self, id: *const c_char, value: i64) -> tresult {
        self.put(id, Value::Int(value))
    }
    unsafe fn getInt(&self, id: *const c_char, value: *mut i64) -> tresult {
        match key(id).and_then(|k| self.0.borrow().get(&k).and_then(|v| if let Value::Int(i) = v { Some(*i) } else { None })) {
            Some(i) => { *value = i; kResultOk }
            None => kResultFalse,
        }
    }
    unsafe fn setFloat(&self, id: *const c_char, value: f64) -> tresult {
        self.put(id, Value::Float(value))
    }
    unsafe fn getFloat(&self, id: *const c_char, value: *mut f64) -> tresult {
        match key(id).and_then(|k| self.0.borrow().get(&k).and_then(|v| if let Value::Float(f) = v { Some(*f) } else { None })) {
            Some(f) => { *value = f; kResultOk }
            None => kResultFalse,
        }
    }
    unsafe fn setString(&self, id: *const c_char, string: *const TChar) -> tresult {
        if string.is_null() {
            return kInvalidArgument;
        }
        let mut n = 0;
        while *string.add(n) != 0 {
            n += 1;
        }
        self.put(id, Value::Text(std::slice::from_raw_parts(string as *const u16, n + 1).to_vec()))
    }
    unsafe fn getString(&self, id: *const c_char, string: *mut TChar, size: u32) -> tresult {
        let (Some(k), room) = (key(id), size as usize / 2) else { return kInvalidArgument };
        match self.0.borrow().get(&k) {
            Some(Value::Text(t)) if room > 0 => {
                let n = t.len().min(room);
                std::ptr::copy_nonoverlapping(t.as_ptr(), string as *mut u16, n);
                *string.add(n - 1) = 0;
                kResultOk
            }
            _ => kResultFalse,
        }
    }
    unsafe fn setBinary(&self, id: *const c_char, data: *const c_void, size: u32) -> tresult {
        let bytes = if data.is_null() { Vec::new() } else { std::slice::from_raw_parts(data as *const u8, size as usize).to_vec() };
        self.put(id, Value::Bytes(bytes))
    }
    unsafe fn getBinary(&self, id: *const c_char, data: *mut *const c_void, size: *mut u32) -> tresult {
        let Some(k) = key(id) else { return kInvalidArgument };
        match self.0.borrow().get(&k) {
            // Le plugin lit sur place : la liste vit plus longtemps que l'appel.
            Some(Value::Bytes(b)) => { *data = b.as_ptr() as _; *size = b.len() as u32; kResultOk }
            _ => kResultFalse,
        }
    }
}

/* ---------- L'état enregistré ---------- */

/// Un état de plus de 256 Mo n'en est pas un.
const MOST_STATE: usize = 256 << 20;
#[derive(Default)]
pub struct Stream {
    bytes: RefCell<Vec<u8>>,
    at: Cell<usize>,
}
impl Stream {
    pub fn of(bytes: &[u8]) -> ComWrapper<Self> {
        ComWrapper::new(Self { bytes: RefCell::new(bytes.to_vec()), at: Cell::new(0) })
    }
    pub fn take(&self) -> Vec<u8> {
        self.bytes.take()
    }
}
impl Class for Stream {
    type Interfaces = (IBStream,);
}
impl IBStreamTrait for Stream {
    unsafe fn read(&self, buffer: *mut c_void, count: i32, done: *mut i32) -> tresult {
        let bytes = self.bytes.borrow();
        let at = self.at.get().min(bytes.len());
        let n = (count.max(0) as usize).min(bytes.len() - at);
        std::ptr::copy_nonoverlapping(bytes[at..].as_ptr(), buffer as *mut u8, n);
        self.at.set(at + n);
        if !done.is_null() {
            *done = n as i32;
        }
        kResultOk
    }
    unsafe fn write(&self, buffer: *mut c_void, count: i32, done: *mut i32) -> tresult {
        let (mut bytes, at, n) = (self.bytes.borrow_mut(), self.at.get(), count.max(0) as usize);
        if at + n > MOST_STATE {
            return kInvalidArgument;
        }
        if bytes.len() < at + n {
            bytes.resize(at + n, 0);
        }
        std::ptr::copy_nonoverlapping(buffer as *const u8, bytes[at..].as_mut_ptr(), n);
        self.at.set(at + n);
        if !done.is_null() {
            *done = n as i32;
        }
        kResultOk
    }
    unsafe fn seek(&self, pos: i64, mode: i32, result: *mut i64) -> tresult {
        let from = match mode {
            0 => 0,
            1 => self.at.get() as i64,
            2 => self.bytes.borrow().len() as i64,
            _ => return kInvalidArgument,
        };
        let to = from.saturating_add(pos).clamp(0, MOST_STATE as i64);
        self.at.set(to as usize);
        if !result.is_null() {
            *result = to;
        }
        kResultOk
    }
    unsafe fn tell(&self, pos: *mut i64) -> tresult {
        *pos = self.at.get() as i64;
        kResultOk
    }
}

/* ---------- Ce qui passe sur le fil audio : tout est réservé d'avance ---------- */

const EVENTS: usize = 4_096;
pub struct Events(UnsafeCell<Vec<Event>>);
impl Events {
    pub fn new() -> ComWrapper<Self> {
        ComWrapper::new(Self(UnsafeCell::new(Vec::with_capacity(EVENTS))))
    }
    /// # Safety
    /// Un seul fil à la fois, et jamais pendant que le plugin lit.
    #[allow(clippy::mut_from_ref)]
    pub unsafe fn list(&self) -> &mut Vec<Event> {
        &mut *self.0.get()
    }
}
impl Class for Events {
    type Interfaces = (IEventList,);
}
impl IEventListTrait for Events {
    unsafe fn getEventCount(&self) -> i32 {
        self.list().len() as i32
    }
    unsafe fn getEvent(&self, index: i32, e: *mut Event) -> tresult {
        match self.list().get(index as usize) {
            Some(x) => { *e = *x; kResultOk }
            None => kInvalidArgument,
        }
    }
    unsafe fn addEvent(&self, e: *mut Event) -> tresult {
        if self.list().len() >= EVENTS {
            return kResultFalse;
        }
        self.list().push(*e);
        kResultOk
    }
}

/// Réglages différents qui peuvent bouger dans un même bloc.
const QUEUES: usize = 256;
/// Un réglage dans un bloc : seule sa dernière valeur compte.
pub struct Queue {
    id: Cell<ParamID>,
    point: Cell<Option<(i32, ParamValue)>>,
}
impl Class for Queue {
    type Interfaces = (IParamValueQueue,);
}
impl IParamValueQueueTrait for Queue {
    unsafe fn getParameterId(&self) -> ParamID {
        self.id.get()
    }
    unsafe fn getPointCount(&self) -> i32 {
        self.point.get().is_some() as i32
    }
    unsafe fn getPoint(&self, index: i32, offset: *mut i32, value: *mut ParamValue) -> tresult {
        match self.point.get().filter(|_| index == 0) {
            Some((o, v)) => { *offset = o; *value = v; kResultOk }
            None => kInvalidArgument,
        }
    }
    unsafe fn addPoint(&self, offset: i32, value: ParamValue, index: *mut i32) -> tresult {
        self.point.set(Some((offset, value)));
        if !index.is_null() {
            *index = 0;
        }
        kResultOk
    }
}
pub struct Changes {
    queues: Vec<(ComWrapper<Queue>, ComPtr<IParamValueQueue>)>,
    used: Cell<usize>,
}
impl Changes {
    pub fn new() -> ComWrapper<Self> {
        let queues = (0..QUEUES).map(|_| {
            let q = ComWrapper::new(Queue { id: Cell::new(0), point: Cell::new(None) });
            let p = q.to_com_ptr().unwrap();
            (q, p)
        }).collect();
        ComWrapper::new(Self { queues, used: Cell::new(0) })
    }
    pub fn clear(&self) {
        self.used.set(0);
    }
    fn queue(&self, id: ParamID) -> Option<usize> {
        let n = self.used.get();
        if let Some(i) = self.queues[..n].iter().position(|q| q.0.id.get() == id) {
            return Some(i);
        }
        let q = self.queues.get(n)?;
        q.0.id.set(id);
        q.0.point.set(None);
        self.used.set(n + 1);
        Some(n)
    }
    pub fn put(&self, (id, value): Move) {
        if let Some(i) = self.queue(id) {
            self.queues[i].0.point.set(Some((0, value)));
        }
    }
    pub fn each(&self, mut f: impl FnMut(Move)) {
        for q in &self.queues[..self.used.get()] {
            if let Some((_, v)) = q.0.point.get() {
                f((q.0.id.get(), v));
            }
        }
    }
}
impl Class for Changes {
    type Interfaces = (IParameterChanges,);
}
impl IParameterChangesTrait for Changes {
    unsafe fn getParameterCount(&self) -> i32 {
        self.used.get() as i32
    }
    unsafe fn getParameterData(&self, index: i32) -> *mut IParamValueQueue {
        self.queues[..self.used.get()].get(index as usize).map_or(std::ptr::null_mut(), |q| q.1.as_ptr())
    }
    unsafe fn addParameterData(&self, id: *const ParamID, index: *mut i32) -> *mut IParamValueQueue {
        let Some(i) = self.queue(*id) else { return std::ptr::null_mut() };
        if !index.is_null() {
            *index = i as i32;
        }
        self.queues[i].1.as_ptr()
    }
}

/* ---------- Ce que le plugin nous dit ---------- */

/// Les réglages bougés à la main partent vers le fil audio par ici.
pub struct Handler {
    pub moves: Arc<Mutex<Producer<Move>>>,
    pub tell: Arc<dyn Fn(Happening) + Send + Sync>,
}
impl Class for Handler {
    type Interfaces = (IComponentHandler, IComponentHandler2);
}
impl IComponentHandlerTrait for Handler {
    unsafe fn beginEdit(&self, _: ParamID) -> tresult {
        kResultOk
    }
    unsafe fn performEdit(&self, id: ParamID, value: ParamValue) -> tresult {
        let _ = self.moves.lock().unwrap().push((id, value));
        (self.tell)(Happening::Edited);
        kResultOk
    }
    unsafe fn endEdit(&self, _: ParamID) -> tresult {
        kResultOk
    }
    unsafe fn restartComponent(&self, flags: i32) -> tresult {
        use RestartFlags_::*;
        if flags & (kReloadComponent | kIoChanged | kLatencyChanged) as i32 != 0 {
            (self.tell)(Happening::Restart);
        }
        if flags & kParamValuesChanged as i32 != 0 {
            (self.tell)(Happening::Edited);
        }
        kResultOk
    }
}
impl IComponentHandler2Trait for Handler {
    unsafe fn setDirty(&self, state: TBool) -> tresult {
        if state != 0 {
            (self.tell)(Happening::Edited);
        }
        kResultOk
    }
    unsafe fn requestOpenEditor(&self, _: FIDString) -> tresult {
        kNotImplemented
    }
    unsafe fn startGroupEdit(&self) -> tresult {
        kResultOk
    }
    unsafe fn finishGroupEdit(&self) -> tresult {
        kResultOk
    }
}

/// La fenêtre du plugin veut changer de taille.
pub struct Frame(pub Cell<isize>);
impl Class for Frame {
    type Interfaces = (IPlugFrame,);
}
impl IPlugFrameTrait for Frame {
    unsafe fn resizeView(&self, _: *mut IPlugView, size: *mut ViewRect) -> tresult {
        if size.is_null() || self.0.get() == 0 {
            return kInvalidArgument;
        }
        crate::window::fit(self.0.get() as _, (*size).right - (*size).left, (*size).bottom - (*size).top);
        kResultOk
    }
}

/// Les deux bouts d'un fil de réglages, d'un fil d'exécution à l'autre.
pub fn wire() -> (Producer<Move>, Consumer<Move>) {
    rtrb::RingBuffer::new(4_096)
}
