//! Les soundfonts : celles que Gwerr apporte, à côté du programme, et celles de l'utilisateur, copiées dans son dossier
//! pour rester là si l'original part.
use crate::{projects::safe_name, work, App};
use gwerr_engine::{
    mixer::{Compiled, Demo, Message},
    model::Project,
    sf2::{Font, Listed},
};
use serde::Serialize;
use std::{
    fs::{self, File},
    io::{BufReader, Read},
    path::{Path, PathBuf},
    sync::{atomic::Ordering::Relaxed, Arc},
};
use tauri::{
    ipc::{InvokeBody, Request},
    AppHandle, Manager, State,
};

#[derive(Serialize)]
pub struct Shown {
    /// Son fichier : c'est ainsi que les projets la désignent.
    id: String,
    name: String,
    presets: Vec<Listed>,
    /// Livrée avec Gwerr : elle ne se retire pas.
    shipped: bool,
}

fn folder(handle: &AppHandle) -> Result<PathBuf, String> {
    let dir = handle.path().app_local_data_dir().map_err(|e| e.to_string())?.join("soundfonts");
    fs::create_dir_all(&dir).map_err(|e| format!("Impossible de créer le dossier des soundfonts : {e}"))?;
    Ok(dir)
}

fn inside(dir: &Path) -> Vec<PathBuf> {
    let mut paths: Vec<PathBuf> = fs::read_dir(dir).map(|l| l.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("sf2"))).collect()).unwrap_or_default();
    paths.sort();
    paths
}
/// Celles que Gwerr apporte (`src-tauri/soundfonts`).
fn shipped(handle: &AppHandle) -> Vec<PathBuf> {
    handle.path().resource_dir().map(|d| inside(&dunce::simplified(&d).join("soundfonts"))).unwrap_or_default()
}

/// Lit les tables du fichier ; les échantillons attendent qu'on joue.
fn read(path: &Path) -> Result<Font, String> {
    let name = path.file_stem().and_then(|s| s.to_str()).unwrap_or("Soundfont").to_string();
    let file = File::open(path).map_err(|e| format!("Impossible d'ouvrir « {name} » : {e}"))?;
    Font::open(&name, Box::new(BufReader::new(file)))
}
fn show(handle: &AppHandle, path: &Path) -> Result<Shown, String> {
    let app = handle.state::<App>();
    let id = path.to_string_lossy().into_owned();
    let known = app.fonts.lock().unwrap().get(&id).cloned();
    let font = match known {
        Some(f) => f,
        None => {
            let f = Arc::new(read(path)?);
            app.fonts.lock().unwrap().insert(id.clone(), f.clone());
            f
        }
    };
    Ok(Shown { id, name: font.name.clone(), presets: font.presets.clone(), shipped: shipped(handle).iter().any(|p| p == path) })
}

/// Les livrées, puis celles de l'utilisateur ; un fichier abîmé est passé, et la même ne se montre pas deux fois.
#[tauri::command]
pub async fn list_fonts(handle: AppHandle) -> Result<Vec<Shown>, String> {
    work(move || {
        let mine = inside(&folder(&handle)?);
        let ours = shipped(&handle).into_iter().filter(|s| !mine.iter().any(|m| same(m, s))).collect::<Vec<_>>();
        Ok(ours.iter().chain(&mine).filter_map(|p| show(&handle, p).ok()).collect())
    })
    .await
}

/// Une soundfont qu'un projet apporte avec lui.
#[tauri::command]
pub async fn load_font(handle: AppHandle, path: String) -> Result<Shown, String> {
    work(move || show(&handle, Path::new(&path))).await
}

fn same(a: &Path, b: &Path) -> bool {
    let (Ok(a), Ok(b)) = (File::open(a), File::open(b)) else { return false };
    if a.metadata().map(|m| m.len()).ok() != b.metadata().map(|m| m.len()).ok() {
        return false;
    }
    let (mut a, mut b) = (BufReader::with_capacity(1 << 20, a), BufReader::with_capacity(1 << 20, b));
    let (mut x, mut y) = (vec![0; 1 << 16], vec![0; 1 << 16]);
    loop {
        let Ok(n) = a.read(&mut x) else { return false };
        if n == 0 {
            return true;
        }
        if b.read_exact(&mut y[..n]).is_err() || x[..n] != y[..n] {
            return false;
        }
    }
}
/// Range un fichier vérifié sous un nom libre ; le même fichier n'est rangé qu'une fois, et pas du tout si Gwerr l'apporte.
fn keep(handle: &AppHandle, draft: &Path, name: &str) -> Result<Shown, String> {
    if let Some(ours) = shipped(handle).iter().find(|s| same(s, draft)) {
        let _ = fs::remove_file(draft);
        return show(handle, ours);
    }
    let (dir, stem) = (folder(handle)?, safe_name(name));
    for i in 1.. {
        let place = dir.join(if i == 1 { format!("{stem}.sf2") } else { format!("{stem} {i}.sf2") });
        if place.exists() {
            if !same(&place, draft) {
                continue;
            }
            let _ = fs::remove_file(draft);
        } else {
            fs::rename(draft, &place).map_err(|e| format!("Impossible de ranger la soundfont : {e}"))?;
        }
        return show(handle, &place);
    }
    unreachable!()
}
fn settle(handle: &AppHandle, draft: PathBuf, name: &str) -> Result<Shown, String> {
    // Vérifiée avant d'entrer : un fichier qui n'est pas une soundfont ne reste pas dans le dossier.
    let done = read(&draft).map(drop).and_then(|_| keep(handle, &draft, name));
    if done.is_err() {
        let _ = fs::remove_file(&draft);
    }
    done
}

#[tauri::command]
pub async fn import_font(handle: AppHandle, path: String) -> Result<Shown, String> {
    work(move || {
        let from = PathBuf::from(path);
        read(&from)?;
        let name = from.file_stem().and_then(|s| s.to_str()).unwrap_or("Soundfont").to_string();
        let draft = folder(&handle)?.join(format!("{}.tmp", std::process::id()));
        fs::copy(&from, &draft).map_err(|e| { let _ = fs::remove_file(&draft); format!("Impossible de ranger la soundfont : {e}") })?;
        settle(&handle, draft, &name)
    })
    .await
}

/// Une soundfont lâchée sur la fenêtre, dont on ne connaît pas le dossier.
#[tauri::command]
pub async fn keep_font(handle: AppHandle, request: Request<'_>) -> Result<Shown, String> {
    let InvokeBody::Raw(bytes) = request.body() else { return Err("Ce fichier est vide.".into()) };
    let name = request.headers().get("name").and_then(|v| v.to_str().ok()).and_then(|v| percent_encoding::percent_decode_str(v).decode_utf8().ok()).unwrap_or_default();
    let (bytes, name) = (bytes.clone(), name.rsplit_once('.').map_or(name.as_ref(), |n| n.0).to_string());
    // Des centaines de mégaoctets : la fenêtre ne doit pas attendre le disque.
    work(move || {
        let draft = folder(&handle)?.join(format!("{}.tmp", std::process::id()));
        fs::write(&draft, bytes).map_err(|e| { let _ = fs::remove_file(&draft); format!("Impossible de ranger la soundfont : {e}") })?;
        settle(&handle, draft, &name)
    })
    .await
}

/// Retire une soundfont du dossier de Gwerr, et de nulle part ailleurs.
#[tauri::command]
pub fn drop_font(handle: AppHandle, app: State<App>, id: String) -> Result<(), String> {
    let path = PathBuf::from(&id);
    if path.parent() != Some(folder(&handle)?.as_path()) || !path.extension().is_some_and(|e| e.eq_ignore_ascii_case("sf2")) {
        return Err("Cette soundfont n'est pas dans la bibliothèque de Gwerr.".into());
    }
    app.fonts.lock().unwrap().remove(&id);
    fs::remove_file(path).map_err(|e| format!("Impossible de retirer la soundfont : {e}"))
}

/// Fait entendre un petit projet à part du morceau, à la place du précédent.
#[tauri::command]
pub async fn demo(handle: AppHandle, project: Project) -> Result<(), String> {
    work(move || {
        let app = handle.state::<App>();
        let compiled = Compiled::new(&project, &(&*app.sounds.lock().unwrap(), &*app.fonts.lock().unwrap()));
        app.send(Message::Demo(Some(Demo::new(compiled, app.board.rate.load(Relaxed) as f32))))
    })
    .await
}
#[tauri::command]
pub fn demo_stop(app: State<App>) -> Result<(), String> {
    app.send(Message::Demo(None))
}
