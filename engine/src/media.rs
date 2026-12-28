//! Fichiers audio : décodage, forme d'onde, export WAV.
use std::sync::Arc;
#[cfg(feature = "files")]
use std::{fs::File, path::Path};
#[cfg(feature = "files")]
use symphonia::core::{audio::SampleBuffer, codecs::DecoderOptions, errors::Error, formats::FormatOptions, io::MediaSourceStream, meta::MetadataOptions, probe::Hint};

/// Au-delà, un fichier prendrait plusieurs gigaoctets de mémoire.
#[cfg(feature = "files")]
const MAX_SECONDS: usize = 60 * 30;
const PEAKS_PER_SECOND: usize = 80;

pub struct Sample {
    pub id: String,
    pub name: String,
    pub rate: u32,
    pub left: Vec<f32>,
    pub right: Vec<f32>,
}

#[derive(Clone)]
#[cfg_attr(feature = "serde", derive(serde::Serialize), serde(rename_all = "camelCase"))]
pub struct SampleInfo {
    pub id: String,
    pub name: String,
    pub seconds: f64,
    pub peaks: Vec<f32>,
    pub factory: bool,
}

impl Sample {
    pub fn new(id: &str, name: &str, rate: u32, left: Vec<f32>, right: Vec<f32>) -> Self {
        Self { id: id.into(), name: name.into(), rate, left, right }
    }

    pub fn info(&self, factory: bool) -> SampleInfo {
        let step = (self.rate as usize / PEAKS_PER_SECOND).max(1);
        let peaks = self.left.chunks(step).zip(self.right.chunks(step)).map(|(l, r)| l.iter().chain(r).fold(0.0f32, |m, x| m.max(x.abs()))).map(|p| (p * 1000.0).round() / 1000.0).collect();
        SampleInfo { id: self.id.clone(), name: self.name.clone(), seconds: self.left.len() as f64 / self.rate as f64, peaks, factory }
    }

    /// Lecture à une position fractionnaire, en échantillons du fichier.
    #[inline]
    pub fn at(&self, pos: f64) -> (f32, f32) {
        let i = pos as usize;
        if i + 1 >= self.left.len() {
            return (0.0, 0.0);
        }
        let t = (pos - i as f64) as f32;
        (self.left[i] + (self.left[i + 1] - self.left[i]) * t, self.right[i] + (self.right[i + 1] - self.right[i]) * t)
    }
}

#[cfg(feature = "files")]
pub fn decode(path: &str) -> Result<Sample, String> {
    let p = Path::new(path);
    let name = p.file_stem().and_then(|s| s.to_str()).unwrap_or("Audio").to_string();
    let file = File::open(p).map_err(|e| format!("Impossible d'ouvrir « {name} » : {e}"))?;
    let mut hint = Hint::new();
    if let Some(ext) = p.extension().and_then(|s| s.to_str()) {
        hint.with_extension(ext);
    }
    let unreadable = |_| format!("« {name} » n'est pas un fichier audio lisible (WAV, MP3, FLAC, OGG, M4A).");
    let stream = MediaSourceStream::new(Box::new(file), Default::default());
    let mut format = symphonia::default::get_probe().format(&hint, stream, &FormatOptions::default(), &MetadataOptions::default()).map_err(unreadable)?.format;
    let track = format.default_track().ok_or_else(|| format!("« {name} » ne contient pas de son."))?;
    let id = track.id;
    let mut decoder = symphonia::default::get_codecs().make(&track.codec_params, &DecoderOptions::default()).map_err(unreadable)?;
    let (mut left, mut right, mut rate) = (Vec::new(), Vec::new(), 0u32);
    loop {
        let packet = match format.next_packet() {
            Ok(p) => p,
            Err(Error::IoError(_)) | Err(Error::ResetRequired) => break,
            Err(e) => return Err(format!("« {name} » est abîmé : {e}")),
        };
        if packet.track_id() != id {
            continue;
        }
        let buffer = match decoder.decode(&packet) {
            Ok(b) => b,
            Err(Error::DecodeError(_)) => continue, // un paquet abîmé : on garde le reste
            Err(e) => return Err(format!("« {name} » est abîmé : {e}")),
        };
        let spec = *buffer.spec();
        rate = spec.rate;
        let channels = spec.channels.count().max(1);
        let mut samples = SampleBuffer::<f32>::new(buffer.capacity() as u64, spec);
        samples.copy_interleaved_ref(buffer);
        for frame in samples.samples().chunks_exact(channels) {
            left.push(frame[0]);
            right.push(frame[channels.min(2) - 1]);
        }
        if left.len() > MAX_SECONDS * rate as usize {
            return Err(format!("« {name} » dépasse 30 minutes."));
        }
    }
    if left.is_empty() || rate == 0 {
        return Err(format!("« {name} » ne contient pas de son."));
    }
    Ok(Sample::new(path, &name, rate, left, right))
}

/// Extrait en 16 bits, en mémoire.
pub fn wav_bytes(rate: u32, frames: &[(f32, f32)]) -> Vec<u8> {
    let spec = hound::WavSpec { channels: 2, sample_rate: rate, bits_per_sample: 16, sample_format: hound::SampleFormat::Int };
    let mut out = std::io::Cursor::new(Vec::with_capacity(frames.len() * 4 + 44));
    // Écrire en mémoire n'échoue pas.
    let mut w = hound::WavWriter::new(&mut out, spec).expect("en-tête WAV");
    for x in frames.iter().flat_map(|(l, r)| [l, r]) {
        w.write_sample((x.clamp(-1.0, 1.0) * 32_767.0) as i16).expect("échantillon WAV");
    }
    w.finalize().expect("fin du WAV");
    out.into_inner()
}

/// Une prise en cours : un fichier par choix d'entrée (1, 2, ou les deux en stéréo).
pub struct Recorder {
    files: Vec<(u8, std::path::PathBuf, hound::WavWriter<std::io::BufWriter<std::fs::File>>)>,
    pub frames: usize,
}
impl Recorder {
    pub fn new(folder: &std::path::Path, name: &str, rate: u32, channels: &[u8]) -> Result<Self, String> {
        let fail = |e: String| format!("Impossible d'enregistrer la prise : {e}");
        std::fs::create_dir_all(folder).map_err(|e| fail(e.to_string()))?;
        let files = channels.iter().map(|&c| {
            let path = folder.join(format!("{name} {}.wav", ["entrée 1", "entrée 2", "stéréo"][c.min(2) as usize]));
            let spec = hound::WavSpec { channels: if c > 1 { 2 } else { 1 }, sample_rate: rate, bits_per_sample: 24, sample_format: hound::SampleFormat::Int };
            hound::WavWriter::create(&path, spec).map(|w| (c, path, w)).map_err(|e| fail(e.to_string()))
        }).collect::<Result<_, _>>()?;
        Ok(Self { files, frames: 0 })
    }
    pub fn push(&mut self, (l, r): (f32, f32)) -> Result<(), String> {
        self.frames += 1;
        for (c, _, w) in &mut self.files {
            let picks: &[f32] = &[l, r];
            for x in match c { 0 => &picks[..1], 1 => &picks[1..], _ => picks } {
                w.write_sample((x.clamp(-1.0, 1.0) * 8_388_607.0) as i32).map_err(|e| format!("La prise s'est arrêtée : {e}"))?;
            }
        }
        Ok(())
    }
    pub fn finish(self) -> Result<Vec<(u8, std::path::PathBuf)>, String> {
        self.files.into_iter().map(|(c, path, w)| w.finalize().map(|_| (c, path)).map_err(|e| format!("La prise n'a pas pu être fermée : {e}"))).collect()
    }
}

/// Écrit à côté puis renomme : un disque plein n'abîme pas le fichier d'avant, et ne laisse pas de moitié de morceau.
pub fn write_wav(path: &str, rate: u32, frames: &[(f32, f32)]) -> Result<(), String> {
    let draft = format!("{path}.tmp");
    let fail = |e: std::io::Error| format!("Impossible d'écrire le fichier : {e}");
    let done = std::fs::File::create(&draft).map_err(fail).and_then(|f| wav24(std::io::BufWriter::new(f), rate, frames)).and_then(|_| std::fs::rename(&draft, path).map_err(fail));
    if done.is_err() {
        let _ = std::fs::remove_file(&draft);
    }
    done
}

/// Un WAV 24 bits, dans un fichier ou en mémoire.
pub fn wav24<W: std::io::Write + std::io::Seek>(to: W, rate: u32, frames: &[(f32, f32)]) -> Result<(), String> {
    let spec = hound::WavSpec { channels: 2, sample_rate: rate, bits_per_sample: 24, sample_format: hound::SampleFormat::Int };
    let fail = |e: hound::Error| format!("Impossible d'écrire le fichier : {e}");
    let mut w = hound::WavWriter::new(to, spec).map_err(fail)?;
    for (l, r) in frames {
        for x in [l, r] {
            w.write_sample((x.clamp(-1.0, 1.0) * 8_388_607.0) as i32).map_err(fail)?;
        }
    }
    w.finalize().map_err(fail)
}

pub type Shared = Arc<Sample>;
