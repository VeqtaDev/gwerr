//! Hors de Windows, Gwerr n'ouvre pas encore de plugins : il n'en trouve aucun, et ceux d'un projet restent en attente.
use crate::kinds::{Happening, Info, Knob};
use gwerr_engine::plugin::Rig;
use std::{convert::Infallible, path::PathBuf, rc::Rc, sync::Arc};

const NOT_YET: &str = "Les plugins VST ne marchent pas encore dans Gwerr pour Mac.";

pub fn alone() {}
pub fn vanish() -> ! {
    std::process::exit(0)
}
pub fn folders() -> Vec<PathBuf> {
    Vec::new()
}
pub fn find(_: &[PathBuf]) -> Vec<PathBuf> {
    Vec::new()
}
pub fn inspect(_: &str) -> Result<Vec<Info>, String> {
    Err(NOT_YET.into())
}
pub fn rehearse(_: &str, _: &str) -> Result<(), String> {
    Err(NOT_YET.into())
}

/// Aucun n'existe jamais : `never` n'a pas de valeur.
pub struct Plugin {
    pub path: String,
    pub class: String,
    never: Infallible,
}
impl Plugin {
    pub fn open(_: &str, _: &str, _: &[u8], _: f64, _: bool, _: Arc<dyn Fn(Happening) + Send + Sync>) -> Result<Self, String> {
        Err(NOT_YET.into())
    }
    pub fn rig(&self) -> Arc<Rig> {
        match self.never {}
    }
    pub fn restart(&self, _: f64) -> Result<(), String> {
        match self.never {}
    }
    pub fn state(&self) -> Vec<u8> {
        match self.never {}
    }
    pub fn knobs(&self) -> Vec<Knob> {
        match self.never {}
    }
    pub fn turn(&self, _: u32, _: f64) {
        match self.never {}
    }
    pub fn show(self: &Rc<Self>, _: isize, _: &str, _: bool) -> bool {
        match self.never {}
    }
    pub fn hide(&self) {
        match self.never {}
    }
    pub fn shown(&self) -> bool {
        match self.never {}
    }
    pub fn idle(&self) {
        match self.never {}
    }
}
