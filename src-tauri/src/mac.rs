//! Ce que macOS attend en plus : la barre de menus, et les fichiers ouverts depuis le Finder.
use crate::{projects, App};
use std::path::Path;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem as Usual, Submenu},
    AppHandle, Builder, Emitter, Manager, RunEvent, Wry,
};

const QUIT: &str = "quit";

/// « Quitter » ferme la fenêtre au lieu d'arrêter l'app : Gwerr peut proposer d'enregistrer. Le menu Édition fait marcher
/// copier et coller dans les champs de texte.
pub fn menu(builder: Builder<Wry>) -> Builder<Wry> {
    builder
        .menu(|h| {
            let line = || Usual::separator(h);
            Menu::with_items(h, &[
                &Submenu::with_items(h, "Gwerr", true, &[
                    &Usual::about(h, Some("À propos de Gwerr"), None)?,
                    &line()?,
                    &Usual::hide(h, Some("Masquer Gwerr"))?,
                    &Usual::hide_others(h, Some("Masquer les autres"))?,
                    &Usual::show_all(h, Some("Tout afficher"))?,
                    &line()?,
                    &MenuItem::with_id(h, QUIT, "Quitter Gwerr", true, Some("Cmd+Q"))?,
                ])?,
                &Submenu::with_items(h, "Édition", true, &[
                    &Usual::undo(h, Some("Annuler"))?,
                    &Usual::redo(h, Some("Rétablir"))?,
                    &line()?,
                    &Usual::cut(h, Some("Couper"))?,
                    &Usual::copy(h, Some("Copier"))?,
                    &Usual::paste(h, Some("Coller"))?,
                    &Usual::select_all(h, Some("Tout sélectionner"))?,
                ])?,
                &Submenu::with_items(h, "Fenêtre", true, &[&Usual::minimize(h, Some("Placer dans le Dock"))?, &Usual::fullscreen(h, Some("Plein écran"))?])?,
            ])
        })
        .on_menu_event(|h, e| {
            if e.id() == QUIT {
                if let Some(window) = h.get_webview_window("main") {
                    let _ = window.close();
                }
            }
        })
}

/// Un `.gwerr` double-cliqué, ou lâché sur l'icône du Dock.
pub fn happened(handle: &AppHandle, event: RunEvent) {
    let RunEvent::Opened { urls } = event else { return };
    let mut args = vec![String::new()];
    args.extend(urls.iter().filter_map(|u| Some(u.to_file_path().ok()?.to_string_lossy().into_owned())));
    let Some(path) = projects::asked(&args, Path::new("/")) else { return };
    *handle.state::<App>().asked.lock().unwrap() = Some(path);
    if let Some(window) = handle.get_webview_window("main") {
        let _ = window.set_focus();
        let _ = window.emit("asked", ());
    }
}
