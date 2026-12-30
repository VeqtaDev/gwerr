#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
//! La fenêtre d'installation de Gwerr. Elle embarque l'installateur NSIS de Tauri et le lance en silence : c'est lui qui
//! pose les fichiers, les raccourcis, l'association `.gwerr` et la désinstallation.

use serde::Serialize;
use std::fs::{self, OpenOptions};
use std::os::windows::{io::AsRawHandle, process::CommandExt};
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::sync::atomic::{AtomicBool, Ordering::SeqCst};
use std::time::Duration;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::DialogExt;
use windows_sys::Win32::System::Threading::{GetProcessIoCounters, IO_COUNTERS};
use windows_sys::Win32::UI::WindowsAndMessaging::{FindWindowW, SetForegroundWindow, ShowWindow, SW_RESTORE};
use winreg::{enums::HKEY_CURRENT_USER, RegKey};

const NSIS: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/nsis.exe"));
const PRODUCT: &str = env!("GWERR_PRODUCT");
const VERSION: &str = env!("GWERR_VERSION");
const PROGRAM: &str = "gwerr.exe";
/// Ce que NSIS pose de lourd, et sa taille : de quoi suivre la copie et vérifier qu'elle est entière.
const FILES: &[(&str, u64)] = include!(concat!(env!("OUT_DIR"), "/files.rs"));
const CLASS: &str = "GwerrInstaller";

struct Work {
    /// Dossier temporaire : l'installateur NSIS et les données de la page. Effacé à la fin.
    temp: PathBuf,
    busy: AtomicBool,
}

#[derive(Serialize)]
struct Setup {
    version: &'static str,
    size: u64,
    folder: PathBuf,
    installed: Option<String>,
    compare: i8,
    shortcut: bool,
}

fn numbers(version: &str) -> Vec<u32> {
    version.split(['.', '-', '+']).take(3).map(|n| n.parse().unwrap_or(0)).collect()
}

/// L'installation en place : sa version et son dossier.
fn existing() -> Option<(String, PathBuf)> {
    let key = RegKey::predef(HKEY_CURRENT_USER).open_subkey(format!(r"Software\Microsoft\Windows\CurrentVersion\Uninstall\{PRODUCT}")).ok()?;
    let version: String = key.get_value("DisplayVersion").ok()?;
    let folder: String = key.get_value("InstallLocation").ok()?;
    let folder = PathBuf::from(folder.trim_matches('"'));
    folder.join(PROGRAM).exists().then_some((version, folder))
}

fn desktop_link(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().desktop_dir().ok()?.join(format!("{PRODUCT}.lnk")))
}

#[tauri::command]
fn setup(app: AppHandle) -> Result<Setup, String> {
    let found = existing();
    let compare = found.as_ref().map_or(1, |(v, _)| numbers(VERSION).cmp(&numbers(v)) as i8);
    let shortcut = found.is_none() || desktop_link(&app).is_some_and(|l| l.exists());
    let (installed, folder) = found.unzip();
    let folder = match folder {
        Some(folder) => folder,
        None => app.path().local_data_dir().map_err(|_| "Windows ne dit pas où ranger les applications. Choisis un dossier.")?.join(PRODUCT),
    };
    Ok(Setup { version: VERSION, size: FILES.iter().map(|f| f.1).sum(), folder, installed, compare, shortcut })
}

/// Le dossier choisi, avec « Gwerr » au bout : le programme ne se mélange pas à d'autres fichiers.
#[tauri::command]
async fn choose(app: AppHandle, window: tauri::WebviewWindow, from: PathBuf) -> Result<Option<PathBuf>, String> {
    let mut dialog = app.dialog().file().set_parent(&window).set_title("Où installer Gwerr ?");
    if let Some(start) = from.ancestors().skip(1).find(|p| p.is_dir()) {
        dialog = dialog.set_directory(start);
    }
    let Some(picked) = dialog.blocking_pick_folder() else { return Ok(None) };
    let picked = picked.into_path().map_err(|_| "Ce dossier ne convient pas. Choisis-en un sur ton PC.")?;
    let named = picked.file_name().is_some_and(|n| n.eq_ignore_ascii_case(PRODUCT));
    Ok(Some(if named { picked } else { picked.join(PRODUCT) }))
}

/// Windows refuse d'écrire dans un programme ouvert. L'installateur NSIS, lui, le fermerait de force, travail compris.
#[tauri::command]
fn running(folder: PathBuf) -> bool {
    const IN_USE: i32 = 32;
    OpenOptions::new().write(true).open(folder.join(PROGRAM)).is_err_and(|e| e.raw_os_error() == Some(IN_USE))
}

/// Remet `busy` à faux quoi qu'il arrive.
struct Busy<'a>(&'a AtomicBool);
impl Drop for Busy<'_> {
    fn drop(&mut self) {
        self.0.store(false, SeqCst);
    }
}

#[tauri::command]
async fn install(app: AppHandle, work: State<'_, Work>, folder: PathBuf, shortcut: bool, progress: Channel<f64>) -> Result<(), String> {
    if work.busy.swap(true, SeqCst) {
        return Err("L’installation est déjà en cours.".into());
    }
    let _busy = Busy(&work.busy);
    let nsis = work.temp.join("nsis.exe");
    tauri::async_runtime::spawn_blocking(move || copy(&app, &nsis, &folder, shortcut, &progress)).await.map_err(|e| e.to_string())?
}

/// Les octets que ce programme a écrits depuis son départ.
fn written(child: &Child) -> u64 {
    let mut io = IO_COUNTERS::default();
    // SAFETY: `child` garde sa poignée ouverte et `io` vit pendant l'appel.
    unsafe { GetProcessIoCounters(child.as_raw_handle(), &mut io) };
    io.WriteTransferCount
}

fn copy(app: &AppHandle, nsis: &Path, folder: &Path, shortcut: bool, progress: &Channel<f64>) -> Result<(), String> {
    if !folder.is_absolute() {
        return Err("Ce dossier ne convient pas. Choisis-en un sur ton PC.".into());
    }
    let link = desktop_link(app);
    let total: u64 = FILES.iter().map(|f| f.1).sum();
    let look = || FILES.iter().map(|(name, _)| fs::metadata(folder.join(name)).ok().map(|m| m.len())).collect::<Vec<_>>();

    // Un dossier interdit se découvre ici, avec une phrase claire, plutôt que dans l'installateur.
    let made = !folder.exists();
    fs::create_dir_all(folder).and_then(|()| tempfile::tempfile_in(folder)).map_err(|e| {
        if made {
            let _ = fs::remove_dir(folder);
        }
        match e.kind() {
            std::io::ErrorKind::PermissionDenied => "Windows ne te laisse pas écrire dans ce dossier. Choisis-en un autre.".to_string(),
            std::io::ErrorKind::StorageFull => "Il n’y a plus de place sur ce disque. Libère de l’espace ou choisis un autre dossier.".into(),
            _ => "Ce dossier est introuvable. Choisis-en un autre.".to_string(),
        }
    })?;

    fs::write(nsis, NSIS).map_err(|_| "Il n’y a plus de place sur le disque de Windows. Libère de l’espace, puis réessaie.")?;
    // `/S` : sans fenêtre. `/D=` doit venir en dernier et sans guillemets, même avec des espaces.
    let mut child = Command::new(nsis).arg("/S").raw_arg(format!("/D={}", folder.display())).spawn().map_err(|e| {
        format!("Windows a bloqué l’installation. Regarde si ton antivirus ou Smart App Control a affiché un message. ({e})")
    })?;
    let status = loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            break status;
        }
        // Windows ne donne pas la taille d'un fichier en cours d'écriture : on compte ce que l'installateur écrit.
        let _ = progress.send((written(&child) as f64 / total as f64).min(0.99));
        std::thread::sleep(Duration::from_millis(30));
    };
    let complete = look().iter().zip(FILES).all(|(now, (_, size))| *now == Some(*size));
    if !status.success() || !complete {
        return Err(format!("L’installation s’est arrêtée avant la fin. Vérifie qu’il reste de la place et que ton antivirus ne bloque pas Gwerr. (code {})", status.code().unwrap_or(-1)));
    }
    // En silence, NSIS pose toujours le raccourci du bureau.
    if let (false, Some(link)) = (shortcut, link) {
        let _ = fs::remove_file(link);
    }
    Ok(())
}

#[tauri::command]
fn launch(folder: PathBuf) -> Result<(), String> {
    Command::new(folder.join(PROGRAM)).current_dir(&folder).spawn().map(drop).map_err(|_| "Gwerr ne s’ouvre pas. Lance-le depuis le menu Démarrer.".into())
}

/// Une deuxième ouverture ramène la première fenêtre.
fn already_open() -> bool {
    let class: Vec<u16> = CLASS.encode_utf16().chain([0]).collect();
    // SAFETY: `class` finit par un zéro et vit pendant l'appel ; un titre nul est permis.
    unsafe {
        let window = FindWindowW(class.as_ptr(), std::ptr::null());
        if window.is_null() {
            return false;
        }
        ShowWindow(window, SW_RESTORE);
        SetForegroundWindow(window);
    }
    true
}

fn main() {
    if already_open() {
        return;
    }
    let temp = tempfile::Builder::new().prefix("gwerr-").tempdir().expect("dossier temporaire");
    let folder = temp.path().to_path_buf();

    // Sans WebView2, pas de belle fenêtre : l'installateur classique prend le relais et l'installe.
    if tauri::webview_version().is_err() {
        let nsis = folder.join("nsis.exe");
        if fs::write(&nsis, NSIS).is_ok() {
            let _ = Command::new(&nsis).status();
        }
        return;
    }

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Work { temp: folder.clone(), busy: AtomicBool::new(false) })
        .invoke_handler(tauri::generate_handler![setup, choose, running, install, launch])
        .on_window_event(|window, event| {
            // Alt F4 pendant la copie laisserait une installation à moitié faite.
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.state::<Work>().busy.load(SeqCst) {
                    api.prevent_close();
                }
            }
        })
        .setup(move |app| {
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("installer.html".into()))
                .title("Installer Gwerr")
                .window_classname(CLASS)
                .inner_size(680.0, 500.0)
                .resizable(false)
                .maximizable(false)
                .decorations(false)
                .shadow(true)
                .center()
                .data_directory(folder.join("page"))
                .build()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("la fenêtre d'installation n'a pas pu s'ouvrir");
    app.run_return(|_, _| {});

    // La page garde ses fichiers un court instant après la fermeture.
    let path = temp.keep();
    for _ in 0..30 {
        if fs::remove_dir_all(&path).is_ok() || !path.exists() {
            break;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
}
