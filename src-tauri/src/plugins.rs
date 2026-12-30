//! Les plugins VST3 dans l'application : la liste, l'ouverture, leurs fenêtres, et ce qui protège Gwerr des mauvais.
//!
//! Un projet peut venir d'un inconnu : il ne désigne un plugin que par son identifiant, et seuls ceux trouvés dans les
//! dossiers de l'utilisateur s'ouvrent. Avant sa première ouverture, un plugin répète dans un processus à part.
use crate::{work, App};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use gwerr_engine::{
    model::{Instrument, Project, Slot},
    plugin::Rigs,
};
use gwerr_plugins::{Happening, Info, Knob, Plugin};
use serde::{Deserialize, Serialize};
use std::{
    cell::RefCell,
    collections::{BTreeMap, HashMap},
    fs,
    io::Read,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    rc::Rc,
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed},
        mpsc, Arc, Mutex,
    },
    time::{Duration, Instant, UNIX_EPOCH},
};
use tauri::{ipc::Channel, AppHandle, Emitter, Manager, Theme};

/* ---------- Le processus à part ---------- */

/// `gwerr --inspect fichier` et `gwerr --rehearse fichier classe` : répond sur la sortie et s'arrête. `false` : lancement normal.
pub fn helper() -> bool {
    let args: Vec<String> = std::env::args().collect();
    let answer = match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        [_, "--inspect", path] => {
            gwerr_plugins::alone();
            serde_json::to_string(&gwerr_plugins::inspect(path))
        }
        [_, "--rehearse", path, class] => {
            gwerr_plugins::alone();
            serde_json::to_string(&gwerr_plugins::rehearse(path, class))
        }
        _ => return false,
    };
    println!("{}", answer.unwrap_or_default());
    gwerr_plugins::vanish()
}

/// Lance ce processus et lit sa réponse ; un plantage ou un silence trop long devient une phrase.
fn ask<T: for<'a> Deserialize<'a>>(args: &[&str], patience: Duration) -> Result<T, String> {
    let me = std::env::current_exe().map_err(|e| e.to_string())?;
    let mut command = Command::new(me);
    command.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        const NO_WINDOW: u32 = 0x0800_0000;
        std::os::windows::process::CommandExt::creation_flags(&mut command, NO_WINDOW);
    }
    let mut child = command.spawn().map_err(|e| format!("Impossible de vérifier ce plugin : {e}"))?;
    let mut out = child.stdout.take().unwrap();
    let (done, heard) = mpsc::channel();
    std::thread::spawn(move || {
        let mut text = String::new();
        let _ = out.read_to_string(&mut text);
        let _ = done.send(text);
    });
    let text = heard.recv_timeout(patience);
    let _ = child.kill();
    let _ = child.wait();
    let text = text.map_err(|_| "Ce plugin ne répond pas.".to_string())?;
    // Un plugin peut écrire sur la sortie avant nous : la réponse est la dernière ligne.
    match text.lines().rev().find_map(|l| serde_json::from_str::<Result<T, String>>(l).ok()) {
        Some(answer) => answer,
        None => Err("Ce plugin plante. Gwerr l'a arrêté avant qu'il n'emporte ton morceau.".into()),
    }
}

/* ---------- Le catalogue ---------- */

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Catalog {
    /// Dossiers ajoutés par l'utilisateur.
    folders: Vec<PathBuf>,
    files: BTreeMap<String, File>,
    scanned: bool,
}
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default)]
struct File {
    /// Sa date : mis à jour, un plugin est revérifié.
    date: u64,
    plugins: Vec<Info>,
    problem: Option<String>,
    /// Classe → ce que la répétition a donné.
    rehearsed: BTreeMap<String, Result<(), String>>,
}

#[derive(Default)]
pub struct Rack {
    catalog: Mutex<Option<Catalog>>,
    pub rigs: Mutex<Rigs>,
    /// Temps d'ouverture de chaque plugin ouvert, en millisecondes.
    took: Mutex<HashMap<String, u64>>,
    /// Une fenêtre de plugin est ouverte.
    shown: AtomicBool,
}

fn place(handle: &AppHandle, name: &str) -> Result<PathBuf, String> {
    let dir = handle.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(name))
}
fn date(path: &Path) -> u64 {
    let of = |p: &Path| fs::metadata(p).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs());
    // Un plugin rangé dans un dossier : c'est la date de son programme qui compte.
    path.file_name().map_or(0, |n| of(&path.join("Contents\\x86_64-win").join(n))).max(of(path))
}

/// Travaille sur le catalogue ; `keep` dit s'il a changé et doit être réécrit.
fn catalog<T>(handle: &AppHandle, f: impl FnOnce(&mut Catalog) -> (T, bool)) -> Result<T, String> {
    let file = place(handle, "plugins.json")?;
    let rack = &handle.state::<App>().rack;
    let mut lock = rack.catalog.lock().unwrap();
    let known = lock.get_or_insert_with(|| {
        let mut c: Catalog = fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        // Gwerr s'est arrêté pendant qu'il ouvrait un plugin : c'est lui le suspect.
        if let Some((path, class)) = opening(handle).and_then(|p| fs::read_to_string(p).ok()).as_deref().and_then(|t| t.split_once('\n')) {
            if let Some(f) = c.files.get_mut(path) {
                f.rehearsed.insert(class.into(), Err("Gwerr s'est arrêté en ouvrant ce plugin, la dernière fois.".into()));
            }
        }
        c
    });
    let (out, keep) = f(known);
    if keep {
        fs::write(&file, serde_json::to_vec(known).map_err(|e| e.to_string())?).map_err(|e| format!("La liste des plugins n'a pas pu être gardée : {e}"))?;
        // Le suspect est noté : son marque-page a fini de servir.
        opening(handle).map(fs::remove_file);
    }
    Ok(out)
}
fn opening(handle: &AppHandle) -> Option<PathBuf> {
    place(handle, "plugin-en-cours.txt").ok()
}

#[derive(Serialize)]
pub struct Shelf {
    plugins: Vec<Listed>,
    /// Les fichiers qui n'ont pas répondu, et pourquoi.
    broken: Vec<(String, String)>,
    /// Les dossiers cherchés ; `true` : ajouté par l'utilisateur.
    folders: Vec<(String, bool)>,
    scanned: bool,
}
#[derive(Serialize)]
struct Listed {
    #[serde(flatten)]
    info: Info,
    /// Pourquoi il est tenu à l'écart.
    blocked: Option<String>,
}

fn shelf(c: &Catalog) -> Shelf {
    let mut plugins: Vec<Listed> = c.files.values().flat_map(|f| f.plugins.iter().map(|i| Listed { info: i.clone(), blocked: f.rehearsed.get(&i.class).and_then(|r| r.clone().err()) })).collect();
    plugins.sort_by_cached_key(|p| p.info.name.to_lowercase());
    let own = c.folders.iter().map(|f| (f.to_string_lossy().into_owned(), true));
    Shelf {
        plugins,
        broken: c.files.iter().filter_map(|(p, f)| Some((p.clone(), f.problem.clone()?))).collect(),
        folders: gwerr_plugins::folders().iter().map(|f| (f.to_string_lossy().into_owned(), false)).chain(own).collect(),
        scanned: c.scanned,
    }
}

#[tauri::command]
pub async fn list_plugins(handle: AppHandle) -> Result<Shelf, String> {
    work(move || catalog(&handle, |c| (shelf(c), false))).await
}

/// Cherche les plugins ; seuls les nouveaux et les modifiés sont ouverts, chacun dans son processus. `again` : tous.
#[tauri::command]
pub async fn scan_plugins(handle: AppHandle, again: bool, progress: Channel<f64>) -> Result<Shelf, String> {
    work(move || {
        let (folders, known) = catalog(&handle, |c| ((c.folders.clone(), if again { BTreeMap::new() } else { c.files.clone() }), false))?;
        let found = gwerr_plugins::find(&[gwerr_plugins::folders(), folders].concat());
        let todo: Vec<(String, u64)> = found.iter().map(|p| (p.to_string_lossy().into_owned(), date(p))).filter(|(p, d)| known.get(p).is_none_or(|f| f.date != *d)).collect();
        let (next, fresh) = (AtomicUsize::new(0), Mutex::new(Vec::new()));
        std::thread::scope(|s| {
            for _ in 0..4.min(todo.len()) {
                s.spawn(|| {
                    while let Some((path, date)) = todo.get(next.fetch_add(1, Relaxed)) {
                        let answer = ask::<Vec<Info>>(&["--inspect", path], Duration::from_secs(40));
                        let (plugins, problem) = match answer {
                            Ok(list) => (list, None),
                            Err(e) => (Vec::new(), Some(e)),
                        };
                        let mut fresh = fresh.lock().unwrap();
                        fresh.push((path.clone(), File { date: *date, plugins, problem, ..File::default() }));
                        let _ = progress.send(fresh.len() as f64 / todo.len() as f64);
                    }
                });
            }
        });
        catalog(&handle, |c| {
            // Ce qui n'est plus sur le disque quitte la liste.
            let here: std::collections::HashSet<String> = found.iter().map(|p| p.to_string_lossy().into_owned()).collect();
            c.files.retain(|p, _| here.contains(p));
            c.files.extend(fresh.into_inner().unwrap());
            c.scanned = true;
            (shelf(c), true)
        })
    })
    .await
}

#[tauri::command]
pub async fn plugin_folder(handle: AppHandle, path: String, keep: bool) -> Result<Shelf, String> {
    work(move || {
        let path = PathBuf::from(path);
        if keep && !path.is_dir() {
            return Err("Ce dossier n'existe pas.".into());
        }
        catalog(&handle, |c| {
            c.folders.retain(|f| *f != path);
            if keep && !gwerr_plugins::folders().contains(&path) {
                c.folders.push(path);
            }
            (shelf(c), true)
        })
    })
    .await
}

/// L'utilisateur redonne sa chance à un plugin tenu à l'écart.
#[tauri::command]
pub async fn forgive_plugin(handle: AppHandle, class: String) -> Result<(), String> {
    work(move || catalog(&handle, |c| (c.files.values_mut().for_each(|f| { f.rehearsed.remove(&class); }), true))).await
}

/* ---------- Les plugins ouverts : tous sur le fil de la fenêtre ---------- */

thread_local! {
    static LIVE: RefCell<HashMap<String, Rc<Plugin>>> = RefCell::default();
    /// Les copies qui servent à exporter.
    static TWINS: RefCell<HashMap<String, Plugin>> = RefCell::default();
}

/// Fait ce travail sur le fil de la fenêtre et attend sa réponse. Jamais depuis ce fil lui-même.
fn on_main<T: Send + 'static>(handle: &AppHandle, f: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    let (done, answer) = mpsc::channel();
    handle.run_on_main_thread(move || drop(done.send(f()))).map_err(|e| e.to_string())?;
    answer.recv().map_err(|_| "Gwerr est en train de se fermer.".to_string())
}
fn live(id: &str) -> Option<Rc<Plugin>> {
    LIVE.with_borrow(|l| l.get(id).cloned())
}

#[derive(Clone, Serialize)]
struct News {
    id: String,
    what: &'static str,
}
fn tell(handle: &AppHandle, id: &str, what: &'static str) {
    let _ = handle.emit("plugin", News { id: id.into(), what });
}

fn listener(handle: &AppHandle, id: &str) -> Arc<dyn Fn(Happening) + Send + Sync> {
    let (handle, id) = (handle.clone(), id.to_string());
    Arc::new(move |what| match what {
        Happening::Edited => tell(&handle, &id, "edited"),
        Happening::Space => tell(&handle, &id, "space"),
        Happening::Closed => tell(&handle, &id, "closed"),
        Happening::Restart => {
            // Il nous appelle peut-être du milieu d'un de ses propres appels : on attend qu'il en soit sorti.
            let (handle, id) = (handle.clone(), id.clone());
            std::thread::spawn(move || {
                let rate = handle.state::<App>().board.rate.load(Relaxed) as f64;
                let one = id.clone();
                let _ = on_main(&handle, move || live(&one).map(|p| p.restart(rate)));
                tell(&handle, &id, "changed");
            });
        }
    })
}

/// Où est ce plugin, s'il a le droit de s'ouvrir. La première fois, il répète.
fn cleared(handle: &AppHandle, class: &str) -> Result<String, String> {
    let known = catalog(handle, |c| (c.files.iter().find(|(_, f)| f.plugins.iter().any(|i| i.class == class)).map(|(p, f)| (p.clone(), f.rehearsed.get(class).cloned())), false))?;
    let (path, before) = known.ok_or("absent")?;
    let answer = before.unwrap_or_else(|| {
        let answer = ask::<()>(&["--rehearse", &path, class], Duration::from_secs(120));
        let _ = catalog(handle, |c| (c.files.get_mut(&path).map(|f| f.rehearsed.insert(class.into(), answer.clone())), true));
        answer
    });
    answer.map(|()| path)
}

/// Ouvre un plugin dans cet emplacement ; s'il l'est déjà, rien ne change. `copy` : l'emplacement dont il est la copie.
#[tauri::command]
pub async fn load_plugin(handle: AppHandle, id: String, class: String, state: Option<String>, copy: Option<String>) -> Result<(), String> {
    work(move || {
        let app = handle.state::<App>();
        if app.rack.rigs.lock().unwrap().contains_key(&id) {
            return Ok(());
        }
        let path = cleared(&handle, &class)?;
        let state = state.and_then(|s| B64.decode(s).ok()).unwrap_or_default();
        let mark = opening(&handle);
        if let Some(m) = &mark {
            let _ = fs::write(m, format!("{path}\n{class}"));
        }
        let (rate, tell, one, since) = (app.board.rate.load(Relaxed) as f64, listener(&handle, &id), id.clone(), Instant::now());
        let opened = on_main(&handle, move || {
            let state = copy.and_then(|c| live(&c)).map_or(state, |p| p.state());
            let p = Plugin::open(&path, &class, &state, rate, false, tell)?;
            let rig = p.rig();
            LIVE.with_borrow_mut(|l| l.insert(one, Rc::new(p)));
            Ok::<_, String>(rig)
        });
        mark.map(fs::remove_file);
        app.rack.took.lock().unwrap().insert(id.clone(), since.elapsed().as_millis() as u64);
        app.rack.rigs.lock().unwrap().insert(id, opened??);
        Ok(())
    })
    .await
}

/// Referme tous les plugins sauf ceux-là : on change de projet.
#[tauri::command]
pub async fn keep_plugins(handle: AppHandle, ids: Vec<String>) -> Result<(), String> {
    work(move || {
        let app = handle.state::<App>();
        app.rack.rigs.lock().unwrap().retain(|id, _| ids.contains(id));
        let gone: Vec<String> = on_main(&handle, {
            let ids = ids.clone();
            move || LIVE.with_borrow(|l| l.keys().filter(|k| !ids.contains(k)).cloned().collect())
        })?;
        for id in gone {
            on_main(&handle, move || {
                let p = LIVE.with_borrow_mut(|l| l.remove(&id));
                drop(p);
            })?;
        }
        Ok(())
    })
    .await
}

/// `false` : ce plugin n'a pas de fenêtre à lui ; Gwerr en dessine une.
#[tauri::command]
pub async fn show_plugin(handle: AppHandle, id: String, title: String) -> Result<bool, String> {
    work(move || {
        let window = handle.get_webview_window("main").ok_or("La fenêtre de Gwerr n'est plus là.")?;
        #[cfg(windows)]
        let owner = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
        #[cfg(not(windows))]
        let owner = 0;
        let dark = window.theme().is_ok_and(|t| t == Theme::Dark);
        let shown = on_main(&handle, move || live(&id).map(|p| p.show(owner, &title, dark)))?.ok_or("Ce plugin n'est pas ouvert.")?;
        if shown {
            handle.state::<App>().rack.shown.store(true, Relaxed);
        }
        Ok(shown)
    })
    .await
}
#[tauri::command]
pub async fn hide_plugin(handle: AppHandle, id: String) -> Result<(), String> {
    work(move || on_main(&handle, move || live(&id).iter().for_each(|p| p.hide()))).await
}

#[tauri::command]
pub async fn plugin_knobs(handle: AppHandle, id: String) -> Result<Vec<Knob>, String> {
    work(move || on_main(&handle, move || live(&id).map(|p| p.knobs()))?.ok_or("Ce plugin n'est pas ouvert.".into())).await
}
#[tauri::command]
pub async fn turn_plugin(handle: AppHandle, id: String, knob: u32, value: f64) -> Result<(), String> {
    work(move || on_main(&handle, move || live(&id).iter().for_each(|p| p.turn(knob, value)))).await
}

/// Les réglages de chaque plugin ouvert, à ranger dans le projet.
#[tauri::command]
pub async fn plugin_states(handle: AppHandle, ids: Vec<String>) -> Result<Vec<(String, String)>, String> {
    work(move || {
        ids.into_iter().filter_map(|id| {
            let one = id.clone();
            on_main(&handle, move || live(&one).map(|p| p.state())).transpose().map(|s| s.map(|s| (id, B64.encode(s))))
        }).collect()
    })
    .await
}

/* ---------- Exporter ---------- */

fn slots(project: &Project) -> Vec<&Slot> {
    let own = project.tracks.iter().flat_map(|t| t.effects.iter().chain(if let Instrument::Plugin { plugin } = &t.instrument { Some(plugin) } else { None }));
    own.chain(project.buses.iter().flat_map(|b| &b.effects)).filter(|s| s.on).collect()
}

/// Des copies des plugins du projet, pour rendre le morceau sans toucher à ceux qu'on entend. Se referment toutes seules.
pub struct Twins {
    handle: AppHandle,
    pub rigs: Rigs,
}
impl Twins {
    /// `patience` : s'il faut plus de temps que ça pour les ouvrir, on s'en passe.
    pub fn new(handle: &AppHandle, project: &Project, rate: u32, patience: Option<u64>) -> Result<Self, String> {
        let rack = &handle.state::<App>().rack;
        let mut me = Self { handle: handle.clone(), rigs: Rigs::new() };
        let open: Vec<String> = { let r = rack.rigs.lock().unwrap(); slots(project).iter().filter(|s| r.contains_key(&s.id)).map(|s| s.id.clone()).collect() };
        let cost: u64 = { let t = rack.took.lock().unwrap(); open.iter().filter_map(|id| t.get(id)).sum() };
        if patience.is_some_and(|p| cost > p) {
            return Ok(me);
        }
        for id in open {
            let class = handle.state::<App>().rack.class(handle, &id)?;
            let one = id.clone();
            let rig = on_main(handle, move || {
                let p = live(&one).ok_or("Un plugin vient d'être fermé.")?;
                let twin = Plugin::open(&class.0, &class.1, &p.state(), rate as f64, true, Arc::new(|_| {}))?;
                let rig = twin.rig();
                TWINS.with_borrow_mut(|t| t.insert(one, twin));
                Ok::<_, String>(rig)
            })??;
            me.rigs.insert(id, rig);
        }
        Ok(me)
    }
}
impl Drop for Twins {
    fn drop(&mut self) {
        for id in std::mem::take(&mut self.rigs).into_keys() {
            let _ = self.handle.run_on_main_thread(move || drop(TWINS.with_borrow_mut(|t| t.remove(&id))));
        }
    }
}
impl Rack {
    fn class(&self, handle: &AppHandle, id: &str) -> Result<(String, String), String> {
        let one = id.to_string();
        on_main(handle, move || live(&one).map(|p| (p.path.clone(), p.class.clone())))?.ok_or("Un plugin vient d'être fermé.".into())
    }
}

/// Ce qui revient sans cesse : les vumètres des fenêtres ouvertes, et la fréquence de la carte son.
pub fn tend(handle: AppHandle) {
    std::thread::spawn(move || {
        let app = handle.state::<App>();
        let mut rate = app.board.rate.load(Relaxed);
        loop {
            std::thread::sleep(Duration::from_millis(33));
            let now = app.board.rate.load(Relaxed);
            if now != rate {
                rate = now;
                let _ = on_main(&handle, move || LIVE.with_borrow(|l| l.values().for_each(|p| drop(p.restart(now as f64)))));
                tell(&handle, "", "changed");
            }
            if app.rack.shown.load(Relaxed) {
                let open = on_main(&handle, || LIVE.with_borrow(|l| l.values().filter(|p| p.shown()).map(|p| p.idle()).count()));
                app.rack.shown.store(open.is_ok_and(|n| n > 0), Relaxed);
            }
        }
    });
}
