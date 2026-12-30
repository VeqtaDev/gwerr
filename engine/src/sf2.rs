//! Les fichiers SoundFont 2 (`.sf2`) : leurs instruments, et de quoi en jouer un sans charger tout le fichier.
//!
//! Un fichier peut venir d'un inconnu : chaque numéro et chaque position est vérifié avant de servir.
use crate::sampler::{Env, Lfo, Loop, Patch, Zone};
use std::{
    collections::{HashMap, VecDeque},
    io::{Read, Seek, SeekFrom},
    sync::{Arc, Mutex, Weak},
};

pub trait Input: Read + Seek + Send {}
impl<T: Read + Seek + Send> Input for T {}

const BAD: &str = "Ce fichier n'est pas une soundfont .sf2, ou il est abîmé.";
/// Les tables d'instruments font quelques centaines de ko ; au-delà, le fichier ment.
const MAX_TABLES: u64 = 64 << 20;
/// Instruments récents gardés en mémoire : on compare des sons sans les relire.
const RECENT: usize = 8;

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize))]
pub struct Listed {
    pub bank: u16,
    pub program: u16,
    pub name: String,
}

/// Les neuf tables du fichier, telles quelles.
#[derive(Default)]
struct Tables {
    phdr: Vec<u8>,
    pbag: Vec<u8>,
    pmod: Vec<u8>,
    pgen: Vec<u8>,
    inst: Vec<u8>,
    ibag: Vec<u8>,
    imod: Vec<u8>,
    igen: Vec<u8>,
    shdr: Vec<u8>,
}
const SIZES: [(&[u8; 4], usize); 9] = [(b"phdr", 38), (b"pbag", 4), (b"pmod", 10), (b"pgen", 4), (b"inst", 22), (b"ibag", 4), (b"imod", 10), (b"igen", 4), (b"shdr", 46)];
impl Tables {
    fn each(&mut self) -> [&mut Vec<u8>; 9] {
        [&mut self.phdr, &mut self.pbag, &mut self.pmod, &mut self.pgen, &mut self.inst, &mut self.ibag, &mut self.imod, &mut self.igen, &mut self.shdr]
    }
}

fn u16_at(b: &[u8], i: usize) -> Option<u16> {
    Some(u16::from_le_bytes(b.get(i..i + 2)?.try_into().ok()?))
}
fn u32_at(b: &[u8], i: usize) -> Option<u32> {
    Some(u32::from_le_bytes(b.get(i..i + 4)?.try_into().ok()?))
}
fn text(b: &[u8]) -> String {
    let b = &b[..b.iter().position(|c| *c == 0).unwrap_or(b.len())];
    // Les vieux fichiers écrivent leurs accents en Latin-1.
    let s = std::str::from_utf8(b).map_or_else(|_| b.iter().map(|&c| c as char).collect(), str::to_string);
    s.chars().filter(|c| !c.is_control()).collect::<String>().trim().to_string()
}

pub struct Font {
    pub name: String,
    pub presets: Vec<Listed>,
    /// Le rang de chaque instrument dans la table.
    ranks: Vec<usize>,
    tables: Tables,
    /// Début des échantillons dans le fichier, et leur nombre.
    samples: (u64, usize),
    input: Mutex<Box<dyn Input>>,
    known: Mutex<(HashMap<(u16, u16), Weak<Patch>>, VecDeque<Arc<Patch>>)>,
}

type Gens = [i16; 61];
const NONE: i16 = -1;
/// Les réglages d'une zone avant qu'elle ne dise les siens.
fn defaults() -> Gens {
    let mut g = [0i16; 61];
    g[8] = 13_500;
    for i in [21, 23, 25, 26, 27, 28, 30, 33, 34, 35, 36, 38] {
        g[i] = -12_000;
    }
    (g[56], g[58], g[46], g[47], g[41], g[53]) = (100, NONE, NONE, NONE, NONE, NONE);
    (g[43], g[44]) = (0x7f00, 0x7f00);
    g
}
fn range(v: i16) -> (u8, u8) {
    let [lo, hi] = v.to_le_bytes();
    (lo.min(hi).min(127), hi.max(lo).min(127))
}
fn seconds(cents: i16) -> f32 {
    if cents <= -12_000 { 0.0 } else { 2f32.powf(cents as f32 / 1200.0).min(100.0) }
}

impl Font {
    pub fn open(name: &str, mut input: Box<dyn Input>) -> Result<Self, String> {
        Self::parse(name, &mut input).map(|(n, presets, ranks, tables, samples)| Self { name: n, presets, ranks, tables, samples, input: Mutex::new(input), known: Default::default() })
    }

    #[allow(clippy::type_complexity)]
    fn parse(name: &str, f: &mut Box<dyn Input>) -> Result<(String, Vec<Listed>, Vec<usize>, Tables, (u64, usize)), String> {
        let bad = |_| BAD.to_string();
        let len = f.seek(SeekFrom::End(0)).map_err(bad)?;
        f.seek(SeekFrom::Start(0)).map_err(bad)?;
        let mut head = [0; 12];
        f.read_exact(&mut head).map_err(bad)?;
        if &head[..4] != b"RIFF" || &head[8..] != b"sfbk" {
            return Err(BAD.into());
        }
        let (mut tables, mut samples, mut own, mut at) = (Tables::default(), None, String::new(), 12u64);
        let mut chunk = [0; 12];
        while at + 12 <= len {
            f.seek(SeekFrom::Start(at)).and_then(|_| f.read_exact(&mut chunk)).map_err(bad)?;
            let (size, kind) = (u32_at(&chunk, 4).ok_or(BAD)? as u64, &chunk[8..12]);
            let end = (at + 8 + size).min(len);
            if &chunk[..4] == b"LIST" && kind == b"sdta" {
                samples = Self::find(f, at + 12, end, b"smpl")?.map(|(from, size)| (from, (size / 2) as usize));
            } else if &chunk[..4] == b"LIST" && kind == b"INFO" {
                if let Some((from, size)) = Self::find(f, at + 12, end, b"INAM")? {
                    let mut b = vec![0; size.min(256) as usize];
                    f.seek(SeekFrom::Start(from)).and_then(|_| f.read_exact(&mut b)).map_err(bad)?;
                    own = text(&b);
                }
            } else if &chunk[..4] == b"LIST" && kind == b"pdta" {
                for ((id, step), table) in SIZES.iter().zip(tables.each()) {
                    let (from, size) = Self::find(f, at + 12, end, id)?.ok_or(BAD)?;
                    if size % *step as u64 != 0 || size < *step as u64 || size > MAX_TABLES {
                        return Err(BAD.into());
                    }
                    table.resize(size as usize, 0);
                    f.seek(SeekFrom::Start(from)).and_then(|_| f.read_exact(table)).map_err(bad)?;
                }
            }
            at += 8 + size + (size & 1);
        }
        let samples = samples.ok_or(BAD)?;
        if tables.phdr.is_empty() {
            return Err(BAD.into());
        }
        // La dernière ligne de chaque table ne fait que fermer la précédente.
        let count = tables.phdr.len() / 38 - 1;
        let mut list: Vec<(usize, Listed)> = (0..count).map(|i| {
            let row = &tables.phdr[i * 38..];
            let l = Listed { program: u16_at(row, 20).unwrap_or(0), bank: u16_at(row, 22).unwrap_or(0), name: text(&row[..20]) };
            (i, if l.name.is_empty() { Listed { name: format!("Son {}", l.program + 1), ..l } } else { l })
        }).collect();
        list.sort_by_key(|(_, l)| (l.bank, l.program));
        list.dedup_by_key(|(_, l)| (l.bank, l.program));
        if list.is_empty() {
            return Err("Cette soundfont ne contient aucun instrument.".into());
        }
        let (ranks, presets) = list.into_iter().unzip();
        Ok((if own.is_empty() || own.len() < 2 { name.to_string() } else { own }, presets, ranks, tables, samples))
    }

    /// Où est un morceau du fichier : début, taille.
    fn find(f: &mut Box<dyn Input>, mut at: u64, end: u64, id: &[u8; 4]) -> Result<Option<(u64, u64)>, String> {
        let mut head = [0; 8];
        while at + 8 <= end {
            f.seek(SeekFrom::Start(at)).and_then(|_| f.read_exact(&mut head)).map_err(|_| BAD.to_string())?;
            let size = u32_at(&head, 4).ok_or(BAD)? as u64;
            if &head[..4] == id {
                return Ok(Some((at + 8, size.min(end - at - 8))));
            }
            at += 8 + size + (size & 1);
        }
        Ok(None)
    }

    /// Les zones d'une ligne (instrument ou preset) : ce qui est commun à toutes, puis chacune. `last` : le réglage qui dit ce qu'elle joue.
    fn zones(&self, heads: &[u8], step: usize, at: usize, row: usize, bags: &[u8], gens: &[u8], last: usize) -> Option<(Vec<(u16, i16)>, Vec<Vec<(u16, i16)>>)> {
        let first = u16_at(heads, row * step + at)? as usize;
        let end = u16_at(heads, (row + 1) * step + at)? as usize;
        let (mut common, mut list) = (Vec::new(), Vec::new());
        for bag in first..end {
            let (a, b) = (u16_at(bags, bag * 4)? as usize, u16_at(bags, (bag + 1) * 4)? as usize);
            let own: Vec<(u16, i16)> = (a..b).map(|i| Some((u16_at(gens, i * 4)?, u16_at(gens, i * 4 + 2)? as i16))).collect::<Option<_>>()?;
            if own.iter().any(|g| g.0 as usize == last) {
                list.push(own);
            } else if bag == first {
                common = own;
            }
        }
        Some((common, list))
    }

    /// Un instrument prêt à jouer ; ses échantillons sont lus à ce moment-là.
    pub fn patch(&self, bank: u16, program: u16) -> Option<Arc<Patch>> {
        let mut known = self.known.lock().ok()?;
        if let Some(p) = known.0.get(&(bank, program)).and_then(Weak::upgrade) {
            return Some(p);
        }
        let rank = self.presets.iter().position(|p| (p.bank, p.program) == (bank, program))?;
        let patch = Arc::new(self.build(self.ranks[rank])?);
        known.0.insert((bank, program), Arc::downgrade(&patch));
        known.1.push_back(patch.clone());
        if known.1.len() > RECENT {
            known.1.pop_front();
        }
        Some(patch)
    }

    fn build(&self, row: usize) -> Option<Patch> {
        let t = &self.tables;
        let (all, layers) = self.zones(&t.phdr, 38, 24, row, &t.pbag, &t.pgen, 41)?;
        let mut data: HashMap<usize, Arc<Vec<i16>>> = HashMap::new();
        let mut zones = Vec::new();
        for layer in layers {
            // Ce que dit le preset s'ajoute à ce que dit l'instrument.
            let mut add = [0i16; 61];
            let (mut keys, mut vels, mut inst) = ((0, 127), (0, 127), None);
            for (g, v) in all.iter().chain(&layer) {
                match *g as usize {
                    43 => keys = range(*v),
                    44 => vels = range(*v),
                    41 => inst = Some(*v as u16 as usize),
                    i if i < 61 => add[i] = *v,
                    _ => {}
                }
            }
            let (common, own) = self.zones(&t.inst, 22, 20, inst?, &t.ibag, &t.igen, 53)?;
            for zone in own {
                let mut g = defaults();
                for (i, v) in common.iter().chain(&zone) {
                    if (*i as usize) < 61 {
                        g[*i as usize] = *v;
                    }
                }
                let (k, v) = (range(g[43]), range(g[44]));
                let (k, v) = ((k.0.max(keys.0), k.1.min(keys.1)), (v.0.max(vels.0), v.1.min(vels.1)));
                if k.0 > k.1 || v.0 > v.1 {
                    continue;
                }
                for i in (5..61).filter(|i| ![12, 43, 44, 45, 46, 47, 50, 53, 54, 57, 58].contains(i)) {
                    g[i] = g[i].saturating_add(add[i]);
                }
                if let Some(z) = self.zone(&g, k, v, &mut data) {
                    zones.push(z);
                }
            }
        }
        Some(Patch { zones })
    }

    fn zone(&self, g: &Gens, keys: (u8, u8), vels: (u8, u8), data: &mut HashMap<usize, Arc<Vec<i16>>>) -> Option<Zone> {
        let id = g[53] as u16 as usize;
        // La dernière ligne de la table n'est pas un échantillon.
        if id + 1 >= self.tables.shdr.len() / 46 {
            return None;
        }
        let head = &self.tables.shdr[id * 46..];
        let place = |i| Some(u32_at(head, i)? as i64);
        let (start, end, turn, stop) = (place(20)?, place(24)?, place(28)?, place(32)?);
        let rate = u32_at(head, 36)?;
        // Les échantillons compressés (sf3) et ceux de la mémoire d'une vieille carte son ne sont pas dans le fichier.
        if u16_at(head, 44)? & 0x8010 != 0 || start < 0 || end <= start || end as usize > self.samples.1 || !(400..=200_000).contains(&rate) {
            return None;
        }
        let size = (end - start) as usize;
        if !data.contains_key(&id) {
            let mut bytes = vec![0u8; size * 2];
            let mut f = self.input.lock().ok()?;
            f.seek(SeekFrom::Start(self.samples.0 + start as u64 * 2)).ok()?;
            f.read_exact(&mut bytes).ok()?;
            data.insert(id, Arc::new(bytes.chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]])).collect()));
        }
        let inside = |v: i64, near: i16, far: i16| (v - start + near as i64 + far as i64 * 32_768).clamp(0, size as i64) as usize;
        let span = (inside(start, g[0], g[4]), inside(end, g[1], g[12]));
        let turn = (inside(turn, g[2], g[45]).max(span.0), inside(stop, g[3], g[50]).min(span.1));
        if span.1 <= span.0 {
            return None;
        }
        let key = head[40];
        let root = if (0..=127).contains(&g[58]) { g[58] as f32 } else if key < 128 { key as f32 } else { 60.0 };
        let stretch = |v: i16, by: i16| if v <= -12_000 { 0.0 } else { seconds(v.saturating_add((by as i32 * (60 - (keys.0 as i32 + keys.1 as i32) / 2)).clamp(-12_000, 12_000) as i16)) };
        let sustain = 10f32.powf(-(g[37].clamp(0, 1_440) as f32) / 200.0);
        Some(Zone {
            keys,
            vels,
            data: data[&id].clone(),
            span,
            turn,
            looping: match g[54] & 3 { 1 => Loop::Always, 3 => Loop::Held, _ => Loop::None },
            rate: rate as f32,
            root: root - g[51] as f32 - (g[52] as f32 + head[41] as i8 as f32) / 100.0,
            scale: g[56] as f32 / 100.0,
            fixed: ((0..=127).contains(&g[46]).then_some(g[46] as u8), (1..=127).contains(&g[47]).then_some(g[47] as u8)),
            // Les cartes son d'origine n'appliquaient que 40 % de l'atténuation écrite : les fichiers sont réglés pour ça.
            gain: 10f32.powf(-(g[48].clamp(0, 1_440) as f32) * 0.4 / 200.0) * 0.6,
            pan: g[17].clamp(-500, 500) as f32 / 500.0,
            env: Env { delay: seconds(g[33]), attack: seconds(g[34]), hold: stretch(g[35], g[39]), decay: stretch(g[36], g[40]), sustain, release: seconds(g[38]) },
            shape: Env { delay: seconds(g[25]), attack: seconds(g[26]), hold: stretch(g[27], g[31]), decay: stretch(g[28], g[32]), sustain: 1.0 - g[29].clamp(0, 1_000) as f32 / 1_000.0, release: seconds(g[30]) },
            bends: (g[7] as f32 / 100.0, g[11] as f32 / 1_200.0),
            soft: 0.0,
            cutoff: 8.176 * 2f32.powf(g[8].clamp(1_500, 13_500) as f32 / 1_200.0),
            resonance: (g[9].clamp(0, 960) as f32 / 960.0 * 0.8).max(0.012),
            lfo: Lfo { delay: seconds(g[21]), hz: 8.176 * 2f32.powf(g[22] as f32 / 1_200.0), pitch: g[5] as f32 / 100.0, volume: g[13] as f32 / 10.0, cutoff: g[10] as f32 / 1_200.0 },
            vibrato: Lfo { delay: seconds(g[23]), hz: 8.176 * 2f32.powf(g[24] as f32 / 1_200.0), pitch: g[6] as f32 / 100.0, ..Lfo::default() },
            class: g[57] as u16,
        })
    }

    /// Une soundfont plus petite, avec ces instruments seulement : c'est elle qui voyage dans le projet.
    pub fn part(&self, wanted: &[(u16, u16)]) -> Result<Vec<u8>, String> {
        self.cut(wanted).ok_or_else(|| BAD.into())
    }
    fn cut(&self, wanted: &[(u16, u16)]) -> Option<Vec<u8>> {
        let (t, mut o) = (&self.tables, Tables::default());
        let (mut insts, mut kept, mut pcm) = (Vec::<usize>::new(), Vec::<usize>::new(), Vec::<u8>::new());
        fn number<T: PartialEq>(list: &mut Vec<T>, x: T) -> u16 {
            let i = list.iter().position(|y| *y == x).unwrap_or(list.len());
            if i == list.len() {
                list.push(x);
            }
            i as u16
        }
        // Copie les zones d'une ligne en renumérotant ce qu'elles désignent.
        fn bags(from: (&[u8], &[u8], &[u8]), to: (&mut Vec<u8>, &mut Vec<u8>, &mut Vec<u8>), first: usize, end: usize, link: usize, list: &mut Vec<usize>) -> Option<()> {
            for bag in first..end {
                for table in [&(to.1.len() / 4), &(to.2.len() / 10)] {
                    to.0.extend(u16::try_from(*table).ok()?.to_le_bytes());
                }
                for i in u16_at(from.0, bag * 4)? as usize..u16_at(from.0, bag * 4 + 4)? as usize {
                    let (g, v) = (u16_at(from.1, i * 4)?, u16_at(from.1, i * 4 + 2)?);
                    to.1.extend(g.to_le_bytes());
                    to.1.extend(if g as usize == link { number(list, v as usize) } else { v }.to_le_bytes());
                }
                to.2.extend(from.2.get(u16_at(from.0, bag * 4 + 2)? as usize * 10..u16_at(from.0, bag * 4 + 6)? as usize * 10)?);
            }
            Some(())
        }
        for w in wanted {
            let row = self.ranks[self.presets.iter().position(|p| (p.bank, p.program) == *w)?];
            let mut head = t.phdr[row * 38..row * 38 + 38].to_vec();
            head[24..26].copy_from_slice(&u16::try_from(o.pbag.len() / 4).ok()?.to_le_bytes());
            o.phdr.extend(head);
            bags((&t.pbag, &t.pgen, &t.pmod), (&mut o.pbag, &mut o.pgen, &mut o.pmod), u16_at(&t.phdr, row * 38 + 24)? as usize, u16_at(&t.phdr, row * 38 + 62)? as usize, 41, &mut insts)?;
        }
        for &row in &insts {
            let mut head = t.inst.get(row * 22..row * 22 + 22)?.to_vec();
            head[20..22].copy_from_slice(&u16::try_from(o.ibag.len() / 4).ok()?.to_le_bytes());
            o.inst.extend(head);
            bags((&t.ibag, &t.igen, &t.imod), (&mut o.ibag, &mut o.igen, &mut o.imod), u16_at(&t.inst, row * 22 + 20)? as usize, u16_at(&t.inst, row * 22 + 42)? as usize, 53, &mut kept)?;
        }
        for &id in &kept {
            let mut head = t.shdr.get(id * 46..id * 46 + 46)?.to_vec();
            let (start, end) = (u32_at(&head, 20)?, u32_at(&head, 24)?);
            let moved = (pcm.len() / 2) as u32;
            if end > start && end as usize <= self.samples.1 {
                let at = pcm.len();
                pcm.resize(at + (end - start) as usize * 2, 0);
                let mut f = self.input.lock().ok()?;
                f.seek(SeekFrom::Start(self.samples.0 + start as u64 * 2)).ok()?;
                f.read_exact(&mut pcm[at..]).ok()?;
                // La norme veut 46 images de silence entre deux échantillons.
                pcm.resize(pcm.len() + 92, 0);
                for i in [20, 24, 28, 32] {
                    let v = u32_at(&head, i)?.max(start) - start + moved;
                    head[i..i + 4].copy_from_slice(&v.to_le_bytes());
                }
            }
            // Son jumeau stéréo n'est plus au même rang.
            head[42..44].copy_from_slice(&[0, 0]);
            o.shdr.extend(head);
        }
        // Les lignes qui ferment chaque table.
        let close = |name: &str, size: usize, at: usize, v: usize| { let mut b = vec![0u8; size]; b[..name.len()].copy_from_slice(name.as_bytes()); b[at..at + 2].copy_from_slice(&(v as u16).to_le_bytes()); b };
        o.phdr.extend(close("EOP", 38, 24, o.pbag.len() / 4));
        o.inst.extend(close("EOI", 22, 20, o.ibag.len() / 4));
        for (bag, gen, modu) in [(&mut o.pbag, &mut o.pgen, &mut o.pmod), (&mut o.ibag, &mut o.igen, &mut o.imod)] {
            bag.extend(((gen.len() / 4) as u16).to_le_bytes());
            bag.extend(((modu.len() / 10) as u16).to_le_bytes());
            gen.extend([0; 4]);
            modu.extend([0; 10]);
        }
        o.shdr.extend(close("EOS", 46, 44, 0));
        let chunk = |id: &[u8; 4], body: &[u8]| { let mut b = id.to_vec(); b.extend((body.len() as u32).to_le_bytes()); b.extend(body); if body.len() % 2 == 1 { b.push(0) } b };
        let mut name = self.name.as_bytes()[..self.name.len().min(254)].to_vec();
        name.extend(vec![0; 2 - name.len() % 2]);
        let info = [&b"INFO"[..], &chunk(b"ifil", &[2, 0, 1, 0]), &chunk(b"isng", b"EMU8000\0"), &chunk(b"INAM", &name)].concat();
        let mut tables = b"pdta".to_vec();
        for ((id, _), table) in SIZES.iter().zip(o.each()) {
            tables.extend(chunk(id, table));
        }
        let body = [&b"sfbk"[..], &chunk(b"LIST", &info), &chunk(b"LIST", &[&b"sdta"[..], &chunk(b"smpl", &pcm)].concat()), &chunk(b"LIST", &tables)].concat();
        Some(chunk(b"RIFF", &body))
    }
}

/// Une soundfont d'essai : deux instruments, « Tenu » en boucle à 440 Hz et « Coup » sans boucle.
#[cfg(test)]
pub mod tests {
    use super::*;
    use crate::sampler::{Grain, SamplerParams};
    use std::io::Cursor;

    fn row(name: &str, size: usize, fields: &[(usize, &[u8])]) -> Vec<u8> {
        let mut b = vec![0u8; size];
        b[..name.len()].copy_from_slice(name.as_bytes());
        for (at, v) in fields {
            b[*at..at + v.len()].copy_from_slice(v);
        }
        b
    }
    pub fn sample() -> Vec<u8> {
        let gens = |list: &[(u16, i16)]| list.iter().flat_map(|(g, v)| [g.to_le_bytes(), v.to_le_bytes()].concat()).collect::<Vec<u8>>();
        let chunk = |id: &[u8], body: &[u8]| [id, &(body.len() as u32).to_le_bytes()[..], body].concat();
        // 100 images par tour à 44 100 Hz : 441 Hz.
        let wave: Vec<u8> = (0..2_046).flat_map(|i| (if i < 2_000 { (i as f32 / 100.0 * std::f32::consts::TAU).sin() * 20_000.0 } else { 0.0 } as i16).to_le_bytes()).collect();
        let le = |v: u16| v.to_le_bytes();
        let tables = [
            chunk(b"phdr", &[row("Tenu", 38, &[(20, &le(5))]), row("Coup", 38, &[(20, &le(9)), (22, &le(1)), (24, &le(2))]), row("EOP", 38, &[(24, &le(3))])].concat()),
            chunk(b"pbag", &[le(0), le(0), le(1), le(0), le(3), le(0), le(4), le(0)].concat()),
            chunk(b"pmod", &[0; 10]),
            // Le premier preset transpose tout d'une octave, et sa zone baisse de 10 dB écrits.
            chunk(b"pgen", &gens(&[(51, 12), (48, 100), (41, 0), (41, 1), (0, 0)])),
            chunk(b"inst", &[row("Tenu", 22, &[]), row("Coup", 22, &[(20, &le(1))]), row("EOI", 22, &[(20, &le(3))])].concat()),
            chunk(b"ibag", &[le(0), le(0), le(4), le(0), le(8), le(0), le(9), le(0)].concat()),
            chunk(b"imod", &[0; 10]),
            chunk(b"igen", &gens(&[(43, 0x7f00), (54, 1), (58, 69), (53, 0), (43, 0x3c00), (57, 1), (58, 69), (53, 0), (53, 0), (0, 0)])),
            chunk(b"shdr", &[row("onde", 46, &[(24, &2_000u32.to_le_bytes()), (28, &100u32.to_le_bytes()), (32, &1_900u32.to_le_bytes()), (36, &44_100u32.to_le_bytes()), (40, &[60, 0]), (44, &le(1))]), row("EOS", 46, &[])].concat()),
        ].concat();
        let body = [&b"sfbk"[..], &chunk(b"LIST", &[&b"INFO"[..], &chunk(b"INAM", b"Essai\0")].concat()), &chunk(b"LIST", &[&b"sdta"[..], &chunk(b"smpl", &wave)].concat()), &chunk(b"LIST", &[&b"pdta"[..], &tables].concat())].concat();
        chunk(b"RIFF", &body)
    }
    fn open(bytes: Vec<u8>) -> Result<Font, String> {
        Font::open("fichier", Box::new(Cursor::new(bytes)))
    }
    const PLAIN: SamplerParams = SamplerParams { attack: 0.0, release: 1.0, cutoff: 20_000.0, tune: 0.0 };
    fn hear(p: &Patch, key: u8, frames: usize) -> Vec<f32> {
        let zone = p.matching(key, 1.0).next().unwrap();
        let (mut g, mut out) = (Grain::new(zone), Vec::new());
        while out.len() < frames {
            let (mut l, mut r) = ([0.0; 16], [0.0; 16]);
            if !g.run(&p.zones[zone], &PLAIN, key as f32, 1.0, false, 44_100.0, &mut l, &mut r) {
                break;
            }
            out.extend(l);
        }
        out
    }
    fn turns(x: &[f32]) -> usize {
        x.windows(2).filter(|w| w[0] < 0.0 && w[1] >= 0.0).count()
    }

    #[test]
    fn a_soundfont_lists_and_plays_its_instruments_in_tune() {
        let f = open(sample()).unwrap();
        assert_eq!(f.name, "Essai");
        assert_eq!(f.presets.iter().map(|p| (p.bank, p.program, p.name.as_str())).collect::<Vec<_>>(), [(0, 5, "Tenu"), (1, 9, "Coup")]);
        let held = f.patch(0, 5).unwrap();
        // La boucle tient une seconde alors que l'échantillon fait 45 ms ; le preset joue une octave plus haut.
        let out = hear(&held, 69, 44_100);
        assert_eq!(out.len(), 44_112);
        assert!((turns(&out) as i32 - 882).abs() <= 2, "{} tours", turns(&out));
        // Une boucle bien raccordée ne saute jamais plus que la sinusoïde elle-même.
        assert!(out[200..].windows(2).all(|w| (w[1] - w[0]).abs() < 0.06));
        assert!(Arc::ptr_eq(&held, &f.patch(0, 5).unwrap()));
    }

    #[test]
    fn a_sound_without_loop_ends_and_keeps_to_its_keys() {
        let f = open(sample()).unwrap();
        let hit = f.patch(1, 9).unwrap();
        assert_eq!(hit.matching(61, 1.0).count(), 1, "la première zone s'arrête à la touche 60");
        assert_eq!(hit.matching(60, 1.0).count(), 2);
        assert!(hear(&hit, 60, 44_100).len() < 4_000);
        assert!(f.patch(3, 3).is_none());
    }

    #[test]
    fn a_part_of_a_soundfont_sounds_the_same() {
        let f = open(sample()).unwrap();
        let small = open(f.part(&[(1, 9)]).unwrap()).unwrap();
        assert_eq!((small.name.as_str(), small.presets.len()), ("Essai", 1));
        assert_eq!(hear(&small.patch(1, 9).unwrap(), 64, 3_000), hear(&f.patch(1, 9).unwrap(), 64, 3_000));
        let both = open(f.part(&[(0, 5), (1, 9)]).unwrap()).unwrap();
        assert_eq!(hear(&both.patch(0, 5).unwrap(), 69, 9_000), hear(&f.patch(0, 5).unwrap(), 69, 9_000));
        assert!(f.part(&[(7, 7)]).is_err());
    }

    #[test]
    fn a_broken_file_is_refused_or_silent_but_never_crashes() {
        assert!(open(b"RIFF....WAVE".to_vec()).is_err());
        assert!(open(vec![]).is_err());
        let good = sample();
        for cut in [20, 100, 4_200, good.len() - 50] {
            let _ = open(good[..cut].to_vec()).map(|f| f.patch(0, 5));
        }
        // Un octet faux n'importe où : refusé, muet ou différent, mais jamais une panne.
        for at in (0..good.len()).filter(|i| *i < 200 || *i > 4_100) {
            for v in [0u8, 0x7f, 0xff] {
                let mut b = good.clone();
                b[at] = v;
                if let Ok(f) = open(b) {
                    for p in f.presets.clone().iter().take(3) {
                        if let Some(x) = f.patch(p.bank, p.program) {
                            for zone in x.matching(69, 1.0).take(2) {
                                let (mut l, mut r) = ([0.0; 16], [0.0; 16]);
                                for _ in 0..40 {
                                    Grain::new(zone).run(&x.zones[zone], &PLAIN, 69.0, 1.0, false, 44_100.0, &mut l, &mut r);
                                }
                                assert!(l.iter().all(|v| v.is_finite()), "octet {at}");
                            }
                        }
                        let _ = f.part(&[(p.bank, p.program)]);
                    }
                }
            }
        }
    }
}
