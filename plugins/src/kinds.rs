//! Ce qu'un plugin montre de lui, quel que soit le système.
use serde::{Deserialize, Serialize};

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
