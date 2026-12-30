//! Les fichiers `.gwerr` : la liste de l'accueil, l'enregistrement, l'ouverture, l'extrait à écouter.
use crate::{plugins::Twins, work, App};
use gwerr_engine::{
    locate::locate,
    media,
    mixer::{excerpt, Compiled},
    model::{Instrument, Project},
    package::{self, Content, Package, Preview},
};
use serde::Serialize;
use std::{
    fs,
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};
use tauri::{
    ipc::{InvokeBody, Request, Response},
    AppHandle, Manager, State,
};

const PREVIEW_RATE: u32 = 32_000;
const PREVIEW_SECONDS: f64 = 20.0;
/// Peu de plugins savent jouer à 32 kHz : avec eux, l'extrait se rend à la fréquence des studios.
const PREVIEW_PLUGINS: u32 = 48_000;
/// Enregistrer ne doit jamais traîner : au-delà de ce temps d'ouverture, en millisecondes, l'extrait se passe des plugins.
const PATIENCE: u64 = 1_500;

fn checked(path: &str) -> Result<PathBuf, String> {
    let p = PathBuf::from(path);
    match p.extension().and_then(|e| e.to_str()) {
        Some("gwerr") => Ok(p),
        _ => Err("Un projet Gwerr se termine par « .gwerr ».".into()),
    }
}

/// Un nom de fichier que Windows accepte.
pub fn safe_name(name: &str) -> String {
    let clean: String = name.chars().map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '-' } else { c }).take(80).collect();
    let clean = clean.trim_matches([' ', '.']);
    if clean.is_empty() { "Sans titre".into() } else { clean.into() }
}

/// Prises et sons sortis des projets. Pas dans le cache : un nettoyage les effacerait sous un projet ouvert.
pub fn sounds_folder(handle: &AppHandle) -> Result<PathBuf, String> {
    handle.path().app_local_data_dir().map(|p| p.join("sons")).map_err(|e| e.to_string())
}

fn folder(handle: &AppHandle) -> Result<PathBuf, String> {
    let dir = handle.path().document_dir().map_err(|e| e.to_string())?.join("Gwerr");
    fs::create_dir_all(&dir).map_err(|e| format!("Impossible de créer le dossier des projets : {e}"))?;
    Ok(dir)
}

#[tauri::command]
pub fn project_folder(handle: AppHandle) -> Result<String, String> {
    folder(&handle).map(|p| p.to_string_lossy().into_owned())
}

/// Un projet d'un autre logiciel. L'interface le lit ; rien n'y est jamais écrit.
fn foreign(path: &str) -> Result<PathBuf, String> {
    let p = PathBuf::from(path);
    match p.extension().and_then(|e| e.to_str()).map(str::to_lowercase).as_deref() {
        Some("flp" | "rpp" | "als") => Ok(p),
        _ => Err("Gwerr importe les projets « .flp », « .rpp » et « .als ».".into()),
    }
}

#[tauri::command]
pub async fn read_foreign(path: String) -> Result<Response, String> {
    work(move || {
        let path = foreign(&path)?;
        let size = fs::metadata(&path).map_err(|e| format!("Impossible de lire le projet : {e}"))?.len();
        if size > 256 << 20 {
            return Err("Ce projet dépasse 256 Mo : il ne peut pas être importé.".into());
        }
        fs::read(path).map(Response::new).map_err(|e| format!("Impossible de lire le projet : {e}"))
    })
    .await
}

#[tauri::command]
pub async fn locate_sounds(project: String, wanted: Vec<String>) -> Result<Vec<Option<String>>, String> {
    work(move || Ok(locate(&foreign(&project)?, &wanted).into_iter().map(|p| p.map(|p| p.to_string_lossy().into_owned())).collect())).await
}

/// Le projet double-cliqué dans Windows, parmi les arguments. `folder` : d'où partent les chemins relatifs.
pub fn asked(args: &[String], folder: &Path) -> Option<String> {
    args.iter().skip(1).filter_map(|a| checked(a).ok()).map(|p| folder.join(p)).find(|p| p.is_file()).map(|p| p.to_string_lossy().into_owned())
}

/// Le projet que Windows demande d'ouvrir, une seule fois.
#[tauri::command]
pub fn launch_file(app: State<App>) -> Option<String> {
    app.asked.lock().unwrap().take()
}

#[derive(Serialize)]
pub struct Card {
    path: String,
    /// Millisecondes depuis 1970.
    modified: f64,
    content: String,
    /// Seconde où commence l'extrait.
    from: f64,
}

fn card(path: &Path) -> Option<Card> {
    let mut p = Package::open(path).ok()?;
    let modified = fs::metadata(path).ok()?.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_millis() as f64;
    Some(Card { path: path.to_string_lossy().into_owned(), modified, content: p.project().ok()?, from: p.preview_from() })
}

/// Les projets du dossier Gwerr, plus ceux ouverts récemment ailleurs.
#[tauri::command]
pub async fn list_projects(handle: AppHandle, recent: Vec<String>) -> Result<Vec<Card>, String> {
    work(move || {
        let mut paths: Vec<PathBuf> = fs::read_dir(folder(&handle)?).map_err(|e| e.to_string())?.flatten().map(|e| e.path()).collect();
        paths.extend(recent.into_iter().map(PathBuf::from));
        paths.retain(|p| p.extension().is_some_and(|e| e == "gwerr"));
        paths.sort();
        paths.dedup();
        let mut cards: Vec<Card> = paths.iter().filter_map(|p| card(p)).collect();
        cards.sort_by(|a, b| b.modified.total_cmp(&a.modified));
        Ok(cards)
    })
    .await
}

/// `full` : l'extrait fait entendre les plugins, même longs à ouvrir (pour publier). `content` désigne ses sons par leur nom dans l'archive ; `sounds` dit quel fichier chacun est.
#[tauri::command]
pub async fn save_project(handle: AppHandle, path: String, project: Project, content: String, sounds: Vec<(String, String)>, full: bool) -> Result<(), String> {
    work(move || {
        let path = checked(&path)?;
        let app = handle.state::<App>();
        // Un plugin qui refuse d'être copié ne doit pas empêcher d'enregistrer.
        let twins = Twins::new(&handle, &project, PREVIEW_PLUGINS, (!full).then_some(PATIENCE)).ok();
        let known = app.sounds.lock().unwrap();
        let fonts = app.fonts.lock().unwrap();
        if let Some((_, missing)) = sounds.iter().find(|(_, file)| !known.contains_key(file) && !fonts.contains_key(file)) {
            return Err(format!("Son introuvable : {missing}"));
        }
        let rigs = twins.as_ref().map(|t| &t.rigs).filter(|r| !r.is_empty());
        let rate = if rigs.is_some() { PREVIEW_PLUGINS } else { PREVIEW_RATE };
        let compiled = Compiled::with(&project, &(&*known, &*fonts), rigs.unwrap_or(&Default::default()));
        // D'une soundfont, le projet n'emporte que les instruments qu'il joue.
        let contents: Vec<(String, Content)> = sounds.into_iter().map(|(name, file)| {
            let Some(font) = fonts.get(&file) else { return Ok((name, Content::File(file.into()))) };
            let mut wanted: Vec<(u16, u16)> = project.tracks.iter().filter_map(|t| match &t.instrument { Instrument::Sampler { font, bank, program, .. } if *font == file => Some((*bank, *program)), _ => None }).filter(|w| font.presets.iter().any(|p| (p.bank, p.program) == *w)).collect();
            wanted.sort();
            wanted.dedup();
            font.part(&wanted).map(|part| (name, Content::Bytes(part)))
        }).collect::<Result<_, String>>()?;
        drop((known, fonts));
        let preview = (compiled.end > 0.0).then(|| {
            let (from, frames) = excerpt(compiled, rate, PREVIEW_SECONDS);
            Preview { wav: media::wav_bytes(rate, &frames), from }
        });
        package::save(&path, &content, preview, &contents)
    })
    .await
}

#[derive(Serialize)]
pub struct Opened {
    content: String,
    /// Nom dans l'archive, fichier sur le disque.
    sounds: Vec<(String, String)>,
}

#[tauri::command]
pub async fn open_project(handle: AppHandle, path: String) -> Result<Opened, String> {
    work(move || {
        let mut p = Package::open(&checked(&path)?)?;
        let sounds = p.unpack(&sounds_folder(&handle)?)?;
        Ok(Opened { content: p.project()?, sounds: sounds.into_iter().map(|(n, p)| (n, p.to_string_lossy().into_owned())).collect() })
    })
    .await
}

#[tauri::command]
pub async fn project_preview(path: String) -> Result<Response, String> {
    work(move || Package::open(&checked(&path)?)?.preview().map(Response::new)).await
}

/// Le fichier entier, pour le publier.
#[tauri::command]
pub async fn project_bytes(path: String) -> Result<Response, String> {
    work(move || fs::read(checked(&path)?).map(Response::new).map_err(|e| format!("Impossible de lire le projet : {e}"))).await
}

/// Range un projet téléchargé dans le dossier Gwerr, sans jamais écraser un fichier.
#[tauri::command]
pub fn keep_download(handle: AppHandle, request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else { return Err("Téléchargement vide.".into()) };
    let name = request.headers().get("name").and_then(|v| v.to_str().ok()).and_then(|v| percent_encoding::percent_decode_str(v).decode_utf8().ok()).unwrap_or_default();
    let (dir, name) = (folder(&handle)?, safe_name(&name));
    let place = (1..).map(|i| dir.join(if i == 1 { format!("{name}.gwerr") } else { format!("{name} {i}.gwerr") })).find(|p| !p.exists()).expect("un nom libre");
    fs::write(&place, bytes).map_err(|e| format!("Impossible de ranger le projet : {e}"))?;
    if let Err(e) = Package::open(&place).and_then(|mut p| p.project()) {
        let _ = fs::remove_file(&place);
        return Err(e);
    }
    Ok(place.to_string_lossy().into_owned())
}

/// Un son lâché sur la fenêtre, dont on ne connaît pas le dossier : gardé avec les prises. Le même fichier n'est rangé qu'une fois.
#[tauri::command]
pub fn keep_sound(handle: AppHandle, request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else { return Err("Ce fichier est vide.".into()) };
    let name = request.headers().get("name").and_then(|v| v.to_str().ok()).and_then(|v| percent_encoding::percent_decode_str(v).decode_utf8().ok()).unwrap_or_default();
    let (stem, extension) = name.rsplit_once('.').unwrap_or((name.as_ref(), ""));
    let extension = extension.to_lowercase();
    if !package::AUDIO.contains(&extension.as_str()) {
        return Err("Ce n'est pas un fichier audio que Gwerr sait lire.".into());
    }
    let (dir, stem) = (sounds_folder(&handle)?.join("déposés"), safe_name(stem));
    fs::create_dir_all(&dir).map_err(|e| format!("Impossible de ranger le son : {e}"))?;
    for i in 1.. {
        let place = dir.join(if i == 1 { format!("{stem}.{extension}") } else { format!("{stem} {i}.{extension}") });
        if !place.exists() {
            fs::write(&place, bytes).map_err(|e| format!("Impossible de ranger le son : {e}"))?;
        } else if fs::read(&place).ok().as_deref() != Some(bytes.as_slice()) {
            continue;
        }
        return Ok(place.to_string_lossy().into_owned());
    }
    unreachable!()
}
