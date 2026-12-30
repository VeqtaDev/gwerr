//! Le format `.gwerr` : une archive ZIP ordinaire, sans compression, qui contient tout le projet.
//!
//! - `projet.json` : le projet, où chaque son est désigné par son nom dans l'archive ;
//! - `sons/…` : les fichiers audio importés ou enregistrés, tels quels, et les instruments pris dans des soundfonts ;
//! - `apercu.wav` et `apercu.txt` : un extrait à écouter sans ouvrir le projet, et la seconde où il commence.
//!
//! Un fichier peut venir d'un inconnu : tailles, noms et sommes de contrôle sont vérifiés avant usage.
use std::{
    fs::{self, File},
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
};

const PROJECT: &str = "projet.json";
const PREVIEW: &str = "apercu.wav";
const PREVIEW_FROM: &str = "apercu.txt";
const MAX_PROJECT: u32 = 64 << 20;
const MAX_ENTRIES: usize = 4_000;
pub const AUDIO: [&str; 7] = ["wav", "mp3", "flac", "ogg", "m4a", "aac", "mp4"];

fn crc32(data: &[u8]) -> u32 {
    const TABLE: [u32; 256] = {
        let mut t = [0u32; 256];
        let mut i = 0;
        while i < 256 {
            let (mut c, mut k) = (i as u32, 0);
            while k < 8 {
                c = if c & 1 == 1 { 0xedb8_8320 ^ (c >> 1) } else { c >> 1 };
                k += 1;
            }
            t[i] = c;
            i += 1;
        }
        t
    };
    !data.iter().fold(!0u32, |c, &b| TABLE[((c ^ b as u32) & 255) as usize] ^ (c >> 8))
}

pub struct Preview {
    pub wav: Vec<u8>,
    pub from: f64,
}

/// Ce qu'on range sous un nom de l'archive : un fichier tel quel, ou des octets déjà prêts.
pub enum Content {
    File(PathBuf),
    Bytes(Vec<u8>),
}

/// `sounds` : nom dans l'archive, contenu. Écrit à côté puis renomme : une panne n'abîme pas l'ancien fichier.
pub fn save(path: &Path, project: &str, preview: Option<Preview>, sounds: &[(String, Content)]) -> Result<(), String> {
    let draft = path.with_extension("gwerr.tmp");
    let done = write(&draft, project, preview, sounds).and_then(|_| fs::rename(&draft, path).map_err(|e| format!("Impossible d'enregistrer : {e}")));
    if done.is_err() {
        let _ = fs::remove_file(&draft);
    }
    done
}

fn write(path: &Path, project: &str, preview: Option<Preview>, sounds: &[(String, Content)]) -> Result<(), String> {
    let fail = |e: std::io::Error| format!("Impossible d'enregistrer : {e}");
    let mut file = std::io::BufWriter::new(File::create(path).map_err(fail)?);
    let (mut directory, mut at, mut count) = (Vec::new(), 0u64, 0u16);
    let mut add = |name: &str, data: &[u8]| -> Result<(), String> {
        if at + data.len() as u64 > u32::MAX as u64 {
            return Err("Le projet dépasse 4 Go : retire des fichiers audio.".into());
        }
        // Champs communs aux deux en-têtes : version, noms en UTF-8, sans compression, 1er janvier 1980.
        let mut fields = Vec::with_capacity(26);
        for v in [20u16, 1 << 11, 0, 0, 0x21] {
            fields.extend(v.to_le_bytes());
        }
        for v in [crc32(data), data.len() as u32, data.len() as u32] {
            fields.extend(v.to_le_bytes());
        }
        fields.extend((name.len() as u16).to_le_bytes());
        fields.extend(0u16.to_le_bytes());
        directory.extend(b"PK\x01\x02\x14\x00");
        directory.extend(&fields);
        directory.extend([0u8; 10]);
        directory.extend((at as u32).to_le_bytes());
        directory.extend(name.as_bytes());
        for part in [b"PK\x03\x04", &fields[..], name.as_bytes(), data] {
            file.write_all(part).map_err(fail)?;
        }
        at += (30 + name.len() + data.len()) as u64;
        count += 1;
        Ok(())
    };
    add(PROJECT, project.as_bytes())?;
    if let Some(p) = preview {
        add(PREVIEW, &p.wav)?;
        add(PREVIEW_FROM, p.from.to_string().as_bytes())?;
    }
    if sounds.len() > MAX_ENTRIES - 3 {
        return Err("Le projet contient trop de fichiers audio.".into());
    }
    for (name, source) in sounds {
        entry_extension(name)?;
        match source {
            Content::File(path) => add(name, &fs::read(path).map_err(|e| format!("Son introuvable : {} ({e})", path.display()))?)?,
            Content::Bytes(data) => add(name, data)?,
        }
    }
    let mut end = b"PK\x05\x06\0\0\0\0".to_vec();
    end.extend(count.to_le_bytes());
    end.extend(count.to_le_bytes());
    end.extend((directory.len() as u32).to_le_bytes());
    end.extend((at as u32).to_le_bytes());
    end.extend([0, 0]);
    file.write_all(&directory).and_then(|_| file.write_all(&end)).and_then(|_| file.flush()).map_err(fail)?;
    file.get_ref().sync_all().map_err(fail)
}

fn entry_extension(name: &str) -> Result<&'static str, String> {
    let ext = name.strip_prefix("sons/").and_then(|n| n.rsplit_once('.')).map(|(_, e)| e.to_ascii_lowercase());
    AUDIO.into_iter().chain(["sf2"]).find(|a| Some(*a) == ext.as_deref()).ok_or_else(|| format!("Son inattendu dans le projet : {name}"))
}

pub struct Package {
    file: File,
    entries: Vec<(String, u32, u32, u32)>,
}

impl Package {
    pub fn open(path: &Path) -> Result<Self, String> {
        let mut file = File::open(path).map_err(|e| format!("Impossible d'ouvrir le projet : {e}"))?;
        let entries = Self::directory(&mut file).ok_or("Ce fichier n'est pas un projet Gwerr, ou il est abîmé.")?;
        Ok(Self { file, entries })
    }

    fn directory(file: &mut File) -> Option<Vec<(String, u32, u32, u32)>> {
        let u16_at = |b: &[u8], i: usize| Some(u16::from_le_bytes(b.get(i..i + 2)?.try_into().ok()?));
        let u32_at = |b: &[u8], i: usize| Some(u32::from_le_bytes(b.get(i..i + 4)?.try_into().ok()?));
        let len = file.metadata().ok()?.len();
        let tail = len.min(65_557);
        file.seek(SeekFrom::Start(len - tail)).ok()?;
        let mut end = Vec::new();
        file.read_to_end(&mut end).ok()?;
        let end = &end[end.windows(4).rposition(|w| w == b"PK\x05\x06")?..];
        let (count, size, from) = (u16_at(end, 10)? as usize, u32_at(end, 12)? as u64, u32_at(end, 16)? as u64);
        if count > MAX_ENTRIES || from + size > len {
            return None;
        }
        file.seek(SeekFrom::Start(from)).ok()?;
        let mut d = vec![0; size as usize];
        file.read_exact(&mut d).ok()?;
        let (mut entries, mut i) = (Vec::with_capacity(count), 0);
        for _ in 0..count {
            let (method, crc, packed, real) = (u16_at(&d, i + 10)?, u32_at(&d, i + 16)?, u32_at(&d, i + 20)?, u32_at(&d, i + 24)?);
            let (name, extra, note) = (u16_at(&d, i + 28)? as usize, u16_at(&d, i + 30)? as usize, u16_at(&d, i + 32)? as usize);
            let at = u32_at(&d, i + 42)?;
            if d.get(i..i + 4)? != b"PK\x01\x02" || method != 0 || packed != real || at as u64 + real as u64 > len {
                return None;
            }
            entries.push((String::from_utf8(d.get(i + 46..i + 46 + name)?.to_vec()).ok()?, at, real, crc));
            i += 46 + name + extra + note;
        }
        Some(entries)
    }

    fn read(&mut self, name: &str, max: u32) -> Result<Vec<u8>, String> {
        let bad = || format!("Ce projet est abîmé ({name}).");
        let &(_, at, size, crc) = self.entries.iter().find(|e| e.0 == name).ok_or_else(bad)?;
        if size > max {
            return Err(bad());
        }
        let mut head = [0; 30];
        self.file.seek(SeekFrom::Start(at as u64)).and_then(|_| self.file.read_exact(&mut head)).map_err(|_| bad())?;
        let skip = u16::from_le_bytes([head[26], head[27]]) as i64 + u16::from_le_bytes([head[28], head[29]]) as i64;
        let mut data = vec![0; size as usize];
        self.file.seek(SeekFrom::Current(skip)).and_then(|_| self.file.read_exact(&mut data)).map_err(|_| bad())?;
        if &head[..4] != b"PK\x03\x04" || crc32(&data) != crc {
            return Err(bad());
        }
        Ok(data)
    }

    pub fn project(&mut self) -> Result<String, String> {
        String::from_utf8(self.read(PROJECT, MAX_PROJECT)?).map_err(|_| "Ce projet est abîmé.".into())
    }

    pub fn preview(&mut self) -> Result<Vec<u8>, String> {
        self.read(PREVIEW, MAX_PROJECT)
    }

    pub fn preview_from(&mut self) -> f64 {
        self.read(PREVIEW_FROM, 64).ok().and_then(|b| String::from_utf8(b).ok()?.parse().ok()).filter(|v: &f64| v.is_finite()).unwrap_or(0.0)
    }

    /// Range les sons dans `cache` sous un nom tiré de leur contenu, jamais de celui que l'archive propose.
    pub fn unpack(&mut self, cache: &Path) -> Result<Vec<(String, PathBuf)>, String> {
        let names: Vec<String> = self.entries.iter().map(|e| e.0.clone()).filter(|n| n.starts_with("sons/")).collect();
        let fail = |e: std::io::Error| format!("Impossible de ranger les sons du projet : {e}");
        fs::create_dir_all(cache).map_err(fail)?;
        names.into_iter().map(|name| {
            let ext = entry_extension(&name)?;
            let data = self.read(&name, u32::MAX)?;
            let hash = data.iter().fold(0xcbf2_9ce4_8422_2325u64, |h, &b| (h ^ b as u64).wrapping_mul(0x100_0000_01b3));
            // Le dossier porte l'empreinte, le fichier garde un nom lisible.
            let folder = cache.join(format!("{hash:016x}-{:x}", data.len()));
            let stem: String = name["sons/".len()..name.len() - ext.len() - 1].chars().map(|c| if c.is_alphanumeric() || " -_".contains(c) { c } else { '_' }).take(60).collect();
            let place = folder.join(format!("son {}.{ext}", stem.trim()));
            if fs::metadata(&place).map(|m| m.len()).ok() != Some(data.len() as u64) {
                fs::create_dir_all(&folder).and_then(|_| fs::write(&place, &data)).map_err(fail)?;
            }
            Ok((name, place))
        }).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("gwerr-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_project_travels_with_its_sounds_and_preview() {
        let dir = folder("voyage");
        let (sound, file) = (dir.join("prise.wav"), dir.join("Été.gwerr"));
        fs::write(&sound, b"du son").unwrap();
        save(&file, "{\"name\":\"\u{c9}t\u{e9}\"}", Some(Preview { wav: b"extrait".to_vec(), from: 12.5 }), &[("sons/1 prise.wav".into(), Content::File(sound.clone()))]).unwrap();
        fs::remove_file(&sound).unwrap();

        let mut p = Package::open(&file).unwrap();
        assert_eq!(p.project().unwrap(), "{\"name\":\"Été\"}");
        assert_eq!((p.preview().unwrap(), p.preview_from()), (b"extrait".to_vec(), 12.5));
        let out = p.unpack(&dir.join("cache")).unwrap();
        assert_eq!(out[0].0, "sons/1 prise.wav");
        assert_eq!(fs::read(&out[0].1).unwrap(), b"du son");
        assert!(!dir.join("Été.gwerr.tmp").exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_failed_save_keeps_the_previous_file() {
        let dir = folder("panne");
        let file = dir.join("a.gwerr");
        save(&file, "un", None, &[]).unwrap();
        assert!(save(&file, "deux", None, &[("sons/x.wav".into(), Content::File(dir.join("absent.wav")))]).is_err());
        assert_eq!(Package::open(&file).unwrap().project().unwrap(), "un");
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn damaged_or_hostile_files_are_refused() {
        let dir = folder("hostile");
        let file = dir.join("a.gwerr");
        let sound = dir.join("s.wav");
        fs::write(&sound, b"0123456789").unwrap();
        // Un nom qui sort du dossier ou un programme déguisé en son : refusés dès l'écriture, et à la lecture.
        for name in ["../x.wav", "sons/x.exe", "x.wav"] {
            assert!(save(&file, "{}", None, &[(name.into(), Content::File(sound.clone()))]).is_err(), "{name}");
        }
        save(&file, "{}", None, &[("sons/aaaaaaaa.wav".into(), Content::File(sound.clone()))]).unwrap();
        let good = fs::read(&file).unwrap();
        let swap = |from: &[u8], to: &[u8]| {
            let mut b = good.clone();
            while let Some(i) = b.windows(from.len()).position(|w| w == from) {
                b[i..i + to.len()].copy_from_slice(to);
            }
            b
        };
        // Chemin remontant : le fichier reste dans le cache.
        fs::write(&file, swap(b"sons/aaaaaaaa.wav", b"sons/../../a.wav ".get(..17).unwrap())).unwrap();
        assert!(Package::open(&file).unwrap().unpack(&dir.join("cache")).is_err());
        fs::write(&file, swap(b"sons/aaaaaaaa.wav", b"sons/../../aa.wav")).unwrap();
        let out = Package::open(&file).unwrap().unpack(&dir.join("cache")).unwrap();
        assert!(out[0].1.starts_with(dir.join("cache")) && !out[0].1.to_string_lossy().contains(".."));
        // Contenu modifié, fichier coupé, fichier quelconque.
        fs::write(&file, swap(b"0123456789", b"0123456780")).unwrap();
        assert!(Package::open(&file).unwrap().unpack(&dir.join("cache")).is_err());
        for cut in [0, 10, good.len() / 2, good.len() - 3] {
            fs::write(&file, &good[..cut]).unwrap();
            assert!(Package::open(&file).and_then(|mut p| p.project()).is_err(), "coupé à {cut}");
        }
        fs::remove_dir_all(dir).unwrap();
    }
}
