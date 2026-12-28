//! La fenêtre de désinstallation. Windows lance `gwerr.exe --uninstall` ; comme un programme ne peut pas s'effacer
//! pendant qu'il tourne, il se copie dans un dossier temporaire et c'est la copie qui montre la fenêtre. Le travail est
//! fait par le désinstallateur de NSIS, en silence.
use serde::Serialize;
use std::{
    fs::{self, OpenOptions},
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::Command,
    sync::atomic::{AtomicBool, Ordering::SeqCst},
    time::Duration,
};
use tauri::{Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent};

const PROGRAM: &str = "gwerr.exe";
const NSIS: &str = "uninstall.exe";
const NO_WINDOW: u32 = 0x0800_0000;

struct Job {
    folder: PathBuf,
    busy: AtomicBool,
}
#[derive(Serialize)]
struct About {
    version: String,
    /// Le dossier des projets, s'il contient quelque chose.
    projects: Option<PathBuf>,
}

/// `true` : ce lancement était une désinstallation, il n'y a plus rien à faire.
pub fn asked(context: impl FnOnce() -> tauri::Context) -> bool {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let Ok(me) = std::env::current_exe() else { return false };
    match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["--uninstall"] => {
            let folder = me.parent().unwrap_or(Path::new("")).to_path_buf();
            // Sans WebView2, ou si la copie est refusée, la fenêtre classique fait l'affaire.
            if tauri::webview_version().is_err() || step_aside(&me, &folder).is_err() {
                let _ = Command::new(folder.join(NSIS)).spawn();
            }
        }
        // L'installateur classique appelle parfois l'ancien désinstallateur, avec ses propres options.
        ["--uninstall", ..] => {
            let _ = Command::new(me.with_file_name(NSIS)).raw_arg(args[1..].join(" ")).status();
        }
        ["--uninstall-from", folder] => window(context(), folder.into(), &me),
        _ => return false,
    }
    true
}

fn step_aside(me: &Path, folder: &Path) -> std::io::Result<()> {
    let away = std::env::temp_dir().join(format!("gwerr-adieu-{}", std::process::id()));
    fs::create_dir_all(&away)?;
    let copy = away.join("Désinstaller Gwerr.exe");
    fs::copy(me, &copy)?;
    Command::new(&copy).arg("--uninstall-from").arg(folder).current_dir(&away).spawn().map(drop)
}

#[tauri::command]
fn uninstall_about(app: tauri::AppHandle) -> About {
    let projects = app.path().document_dir().ok().map(|d| d.join("Gwerr")).filter(|d| fs::read_dir(d).is_ok_and(|mut l| l.next().is_some()));
    About { version: app.package_info().version.to_string(), projects }
}

/// Le désinstallateur fermerait Gwerr de force, travail compris : on attend que ce soit l'utilisateur.
#[tauri::command]
fn uninstall_running(job: State<Job>) -> bool {
    const IN_USE: i32 = 32;
    OpenOptions::new().write(true).open(job.folder.join(PROGRAM)).is_err_and(|e| e.raw_os_error() == Some(IN_USE))
}

#[tauri::command]
async fn uninstall_go(job: State<'_, Job>, everything: bool) -> Result<(), String> {
    if job.busy.swap(true, SeqCst) {
        return Err("La désinstallation est déjà en cours.".into());
    }
    let folder = job.folder.clone();
    let done = tauri::async_runtime::spawn_blocking(move || remove(&folder, everything)).await.map_err(|e| e.to_string());
    job.busy.store(false, SeqCst);
    done?
}

fn remove(folder: &Path, everything: bool) -> Result<(), String> {
    let tool = folder.join(NSIS);
    let program = folder.join(PROGRAM);
    if !tool.exists() {
        return Err(if program.exists() { "Le désinstallateur de Gwerr a disparu. Réinstalle Gwerr, puis recommence." } else { "Gwerr n'est déjà plus là." }.into());
    }
    let mut command = Command::new(&tool);
    command.arg("/S");
    if everything {
        command.arg("/DELETEAPPDATA");
    }
    let status = command.status().map_err(|e| format!("Windows a bloqué la désinstallation. ({e})"))?;
    if !status.success() {
        return Err(format!("La désinstallation s'est arrêtée avant la fin. Ferme Gwerr, puis recommence. (code {})", status.code().unwrap_or(-1)));
    }
    // NSIS passe la main à une copie de lui-même et rend la sienne aussitôt : on attend que le programme soit parti.
    for _ in 0..300 {
        if !program.exists() && !tool.exists() {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    Err("Un fichier de Gwerr résiste. Redémarre le PC, puis recommence.".into())
}

fn window(mut context: tauri::Context, folder: PathBuf, me: &Path) {
    // Seul un dossier où Gwerr est installé : cette commande ne lance rien d'autre.
    if !folder.is_absolute() || !folder.join(PROGRAM).exists() {
        return;
    }
    let away = me.parent().unwrap_or(Path::new("")).to_path_buf();
    let page = away.join("page");
    context.config_mut().app.windows.clear();
    let app = tauri::Builder::default()
        .manage(Job { folder, busy: AtomicBool::new(false) })
        .invoke_handler(tauri::generate_handler![uninstall_about, uninstall_running, uninstall_go])
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.state::<Job>().busy.load(SeqCst) {
                    api.prevent_close();
                }
            }
        })
        .setup(move |app| {
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("uninstall.html".into()))
                .title("Désinstaller Gwerr")
                .inner_size(680.0, 500.0)
                .resizable(false)
                .maximizable(false)
                .decorations(false)
                .shadow(true)
                .center()
                .data_directory(page)
                .build()?;
            Ok(())
        })
        .build(context);
    if let Ok(app) = app {
        app.run_return(|_, _| {});
    }
    // La copie s'en va aussi, une fois ce programme arrêté. Seulement le dossier que `step_aside` a créé.
    if away.file_name().is_some_and(|n| n.to_string_lossy().starts_with("gwerr-adieu-")) && away.parent() == Some(&std::env::temp_dir().components().collect::<PathBuf>()) {
        let line = format!("/d /c for /l %i in (1,1,15) do @(ping -n 2 127.0.0.1 >nul & rmdir /s /q \"{0}\" 2>nul & if not exist \"{0}\" exit)", away.display());
        let _ = Command::new("cmd").raw_arg(line).current_dir(std::env::temp_dir()).creation_flags(NO_WINDOW).spawn();
    }
}
