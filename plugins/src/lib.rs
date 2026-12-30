//! L'hôte VST3 : il trouve les plugins, les ouvre, les fait jouer et montre leur fenêtre.
//!
//! Tout se passe sur le fil de la fenêtre, comme le veut le format, sauf `Unit::run`, que le moteur appelle sur le fil
//! audio. Un plugin est du code étranger dans notre mémoire : `inspect` et `rehearse` le font donc d'abord tourner dans un
//! processus à part (voir src-tauri/src/plugins.rs), où un plantage n'emporte que lui.
mod kinds;
#[cfg(not(windows))]
mod elsewhere;
#[cfg(windows)]
mod com;
#[cfg(windows)]
mod host;
#[cfg(windows)]
mod window;

/// À appeler en premier dans un processus fait pour essayer un plugin : s'il plante, Windows n'affiche rien.
#[cfg(windows)]
pub fn alone() {
    // SÛRETÉ : deux réglages de ce processus, avant tout le reste.
    unsafe {
        windows_sys::Win32::System::Diagnostics::Debug::SetErrorMode(0x0001 | 0x0002 | 0x8000);
        windows_sys::Win32::System::Ole::OleInitialize(std::ptr::null());
    }
}
/// S'arrête net, sans laisser les plugins chargés faire quoi que ce soit en partant.
#[cfg(windows)]
pub fn vanish() -> ! {
    use std::io::Write;
    let _ = std::io::stdout().flush();
    // SÛRETÉ : rien ne doit survivre à ce processus.
    unsafe { windows_sys::Win32::System::Threading::TerminateProcess(windows_sys::Win32::System::Threading::GetCurrentProcess(), 0) };
    std::process::exit(0)
}

pub use kinds::{Happening, Info, Knob};
#[cfg(not(windows))]
pub use elsewhere::{alone, find, folders, inspect, rehearse, vanish, Plugin};
#[cfg(windows)]
pub use host::{find, folders, inspect, rehearse, Plugin};
