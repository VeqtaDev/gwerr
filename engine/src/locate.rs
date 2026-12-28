//! Retrouve les sons qu'un projet FL Studio, Reaper ou Ableton désigne : le chemin écrit vient souvent d'un autre PC.
use crate::package::AUDIO;
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
};

/// Assez pour un dossier de projet ; un disque entier choisi par erreur ne bloque pas l'application.
const MAX_FILES: usize = 40_000;
const MAX_DEPTH: usize = 6;

fn is_audio(p: &Path) -> bool {
    p.extension().and_then(|e| e.to_str()).is_some_and(|e| AUDIO.iter().any(|a| a.eq_ignore_ascii_case(e)))
}

fn gather(dir: &Path, depth: usize, seen: &mut usize, out: &mut HashMap<String, PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    let mut folders = Vec::new();
    for e in entries.flatten() {
        *seen += 1;
        if *seen > MAX_FILES {
            return;
        }
        let Ok(kind) = e.file_type() else { continue };
        if kind.is_dir() {
            folders.push(e.path());
        } else if kind.is_file() && is_audio(&e.path()) {
            out.entry(e.file_name().to_string_lossy().to_lowercase()).or_insert_with(|| e.path());
        }
    }
    if depth < MAX_DEPTH {
        folders.iter().for_each(|f| gather(f, depth + 1, seen, out));
    }
}

/// Le dossier de FL Studio, pour ses sons d'usine.
fn fl_folders() -> Vec<PathBuf> {
    ["ProgramFiles", "ProgramFiles(x86)"].iter().filter_map(std::env::var_os).filter_map(|p| fs::read_dir(PathBuf::from(p).join("Image-Line")).ok()).flat_map(|d| d.flatten().map(|e| e.path())).filter(|p| p.is_dir()).collect()
}

/// Dans l'ordre : le chemin écrit, le même depuis le dossier du projet, puis un fichier du même nom dans ce dossier.
pub fn locate(project: &Path, wanted: &[String]) -> Vec<Option<PathBuf>> {
    let dir = project.parent().unwrap_or(Path::new("."));
    let (mut near, mut fl) = (None, None);
    wanted
        .iter()
        .map(|raw| {
            let raw = raw.replace('/', "\\");
            // Un chemin réseau ferait contacter un serveur choisi par l'auteur du projet.
            if raw.starts_with("\\\\") {
                return None;
            }
            let mut tries = Vec::new();
            if let Some(rest) = raw.strip_prefix("%FLStudioFactoryData%") {
                tries.extend(fl.get_or_insert_with(fl_folders).iter().map(|f| f.join(rest.trim_start_matches('\\'))));
            } else {
                // `join` garde un chemin absolu tel quel.
                tries.push(dir.join(&raw));
            }
            if let Some(p) = tries.into_iter().find(|p| is_audio(p) && p.is_file()) {
                return Some(p);
            }
            let name = raw.rsplit('\\').next()?.to_lowercase();
            let near = near.get_or_insert_with(|| {
                let mut out = HashMap::new();
                gather(dir, 0, &mut 0, &mut out);
                out
            });
            near.get(&name).cloned()
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sounds_are_found_even_when_the_project_moved() {
        let dir = std::env::temp_dir().join(format!("gwerr-locate-{}", std::process::id()));
        fs::create_dir_all(dir.join("Samples/Kicks")).unwrap();
        for f in ["Samples/Kicks/Boum.WAV", "voix.wav", "secret.txt"] {
            fs::write(dir.join(f), b"x").unwrap();
        }
        let wanted = ["Samples/Kicks/Boum.WAV", "Z:\\autre pc\\boum.wav", "voix.wav", "secret.txt", "absent.wav", "\\\\serveur\\partage\\voix.wav", "//serveur/voix.wav"].map(String::from);
        let found = locate(&dir.join("morceau.rpp"), &wanted);
        fs::remove_dir_all(&dir).unwrap();
        let names: Vec<_> = found.iter().map(|p| p.as_ref().map(|p| p.file_name().unwrap().to_string_lossy().into_owned())).collect();
        // Un fichier qui n'est pas du son n'est jamais rendu, un serveur jamais contacté.
        assert_eq!(names, [Some("Boum.WAV".into()), Some("Boum.WAV".into()), Some("voix.wav".into()), None, None, None, None]);
    }
}
