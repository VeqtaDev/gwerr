//! Ce que le moteur attend d'un plugin. Les vrais (VST3) vivent dans la crate `gwerr-plugins` : le moteur ne connaît que ce contrat.
use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicU32, Ordering::Relaxed},
        Arc, Mutex,
    },
};

/// Le plus grand bloc confié d'un coup à un plugin.
pub const MOST: usize = 256;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Cue {
    On { pitch: u8, velocity: f32 },
    Off { pitch: u8 },
    /// Molette de hauteur, en demi-tons.
    Bend(f32),
}
/// `at` : l'image du bloc où ça arrive.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Signal {
    pub at: usize,
    pub cue: Cue,
    /// Le rang d'arrivée : deux gestes à la même image gardent leur ordre.
    pub(crate) order: usize,
}

impl Signal {
    pub fn now(cue: Cue) -> Self {
        Self { at: 0, cue, order: 0 }
    }
}

/// Où en est le morceau au début du bloc.
#[derive(Clone, Copy, Debug)]
pub struct Moment {
    pub playing: bool,
    pub recording: bool,
    pub beat: f64,
    pub bpm: f64,
    pub cycle: Option<(f64, f64)>,
}

pub trait Unit: Send {
    /// Un instrument écrit dans `l` et `r` ; un effet les transforme. Appelé par le fil audio : rien n'y attend ni n'alloue.
    fn run(&mut self, moment: &Moment, signals: &[Signal], l: &mut [f32], r: &mut [f32]);
    /// Lâche toutes les notes tenues au prochain bloc.
    fn quiet(&mut self);
    /// Nouvelle fréquence de la carte son.
    fn rate(&mut self, _: f64) {}
}

pub struct Rig {
    /// Retard que le plugin ajoute, en images.
    pub latency: AtomicU32,
    pub unit: Mutex<Box<dyn Unit>>,
}
impl Rig {
    pub fn new(unit: Box<dyn Unit>, latency: u32) -> Arc<Self> {
        Arc::new(Self { latency: AtomicU32::new(latency), unit: Mutex::new(unit) })
    }
    pub(crate) fn delay(&self) -> usize {
        // Un plugin qui annonce plus de deux secondes se trompe.
        (self.latency.load(Relaxed) as usize).min(96_000)
    }
    /// Le verrou n'est pris ailleurs que quand la carte son change : ce bloc-là passe sans le plugin.
    pub(crate) fn run(&self, moment: &Moment, signals: &[Signal], l: &mut [f32], r: &mut [f32]) {
        if let Ok(mut unit) = self.unit.try_lock() {
            unit.run(moment, signals, l, r);
        }
    }
}
/// Les plugins chargés, par identifiant d'emplacement.
pub type Rigs = HashMap<String, Arc<Rig>>;

/// Retient le son, pour que les pistes sans plugin attendent celles qui en ont.
pub(crate) struct Line {
    kept: Vec<(f32, f32)>,
    at: usize,
}
impl Line {
    pub fn new(frames: usize) -> Option<Self> {
        (frames > 0).then(|| Self { kept: vec![(0.0, 0.0); frames], at: 0 })
    }
    #[inline]
    pub fn run(&mut self, l: f32, r: f32) -> (f32, f32) {
        let out = std::mem::replace(&mut self.kept[self.at], (l, r));
        self.at = (self.at + 1) % self.kept.len();
        out
    }
    /// Un projet recompilé reprend le son retenu par le précédent : rien ne claque.
    pub fn inherit(new: &mut Option<Self>, old: &mut Option<Self>) {
        if let (Some(a), Some(b)) = (new, old) {
            if a.kept.len() == b.kept.len() {
                std::mem::swap(a, b);
            }
        }
    }
}
