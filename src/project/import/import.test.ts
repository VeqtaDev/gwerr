import { gzipSync } from 'node:zlib'
import { expect, test } from 'vitest'
import type { Sound } from '../types'
import { pack, unpack } from '../file'
import { readForeign, settle } from './index'

const bytes = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer
const sound = (id: string, seconds: number): Sound => ({ id, name: id, seconds, peaks: [], factory: false })

/** Fabrique un `.flp` : les mêmes événements que FL Studio écrit, dans le même ordre. */
function flp({ itemSize = 60, version = '21.0.3.3517', playlist = true, stretch = [] as number[] } = {}) {
  const out: number[] = []
  const le = (v: number, n: number) => Array.from({ length: n }, (_, i) => Math.floor(v / 256 ** i) % 256)
  const event = (id: number, data: number | number[]) => {
    if (typeof data === 'number') return void out.push(id, ...le(data, id < 64 ? 1 : id < 128 ? 2 : 4))
    out.push(id)
    let n = data.length
    do { out.push((n & 127) | (n > 127 ? 128 : 0)); n >>= 7 } while (n)
    out.push(...data)
  }
  const wide = (s: string) => [...s + '\0'].flatMap((c) => le(c.charCodeAt(0), 2))
  const float = (v: number) => [...new Uint8Array(new Float32Array([v]).buffer)]
  const note = (at: number, channel: number, length: number, key: number, velocity = 100, flags = 0) => [...le(at, 4), ...le(flags, 2), ...le(channel, 2), ...le(length, 4), ...le(key, 2), 0, 0, 120, 0, 64, 0, 64, velocity, 128, 128]
  const item = (at: number, index: number, length: number, row: number, flags = 0, offset = [255, 255, 255, 255]) => [...le(at, 4), ...le(20480, 2), ...le(index, 2), ...le(length, 4), ...le(499 - row, 2), 0, 0, 120, 0, ...le(flags, 2), 64, 100, 128, 128, ...offset, ...offset, ...new Array(itemSize - 32).fill(7)]
  event(199, [...version + '\0'].map((c) => c.charCodeAt(0)))
  event(194, wide('Été à Lyon'))
  event(156, 128_500)
  // Motif 1 : un kick sur le canal 0 (pas du séquenceur), une basse sur le canal 1, et une note glissée.
  event(65, 1)
  event(224, [...note(0, 0, 0, 60), ...note(96, 0, 0, 62), ...note(48, 1, 96, 36, 128), ...note(96, 1, 96, 40, 100, 8)])
  event(65, 1)
  event(193, wide('Couplet'))
  event(64, 0); event(21, 0); event(203, wide('Kick')); event(196, wide('D:\\Sons\\kick.wav')); event(135, 60); event(219, [...le(6400, 4), ...le(12800, 4), ...new Array(16).fill(0)]); event(22, 1)
  event(64, 1); event(21, 2); event(201, wide('Fruity Wrapper')); event(203, wide('Sub Bass')); event(128, 0x0040a0ff); event(219, [...le(12800, 4), ...le(6400, 4), ...new Array(16).fill(0)]); event(22, 0)
  event(64, 2); event(21, 4); event(203, wide('Voix')); event(196, wide('%FLStudioFactoryData%\\Voix.wav')); event(22, 0)
  if (stretch.length) event(215, [...new Array(96).fill(0), ...stretch.flatMap((x) => le(x < 0 ? x + 2 ** 32 : x, 4)), ...new Array(21).fill(0)])
  event(64, 3); event(21, 5); event(203, wide('Volume auto'))
  event(99, 1)
  if (playlist)
    event(233, [
      ...item(0, 20481, 384 * 2, 0), ...item(384, 20481, 192, 0, 0, le(96, 4)), ...item(768, 20481, 384, 0, 0x1000), ...item(768, 20481, 384, 1),
      ...item(0, 2, 384, 2, 0, float(500)), ...item(0, 3, 384, 3), ...item(0, 20481, 96, 4),
    ])
  // Trois pistes de playlist : la deuxième est coupée.
  for (const on of [1, 0, 1, 1, 1]) event(238, [...new Array(12).fill(0), on, ...new Array(54).fill(0)])
  event(236, new Array(12).fill(0)); event(203, wide('Un effet du mixeur'))
  event(225, [...[0, 0, 0, 0, 192, 0, ...le(0 << 6, 2), ...le(12800, 4)], ...[0, 0, 0, 0, 192, 0, ...le(1 << 6, 2), ...le(6400, 4)]])
  const head = [...'FLhd'].map((c) => c.charCodeAt(0)).concat(le(6, 4), le(0, 2), le(4, 2), le(96, 2), [...'FLdt'].map((c) => c.charCodeAt(0)), le(out.length, 4))
  return new Uint8Array([...head, ...out]).buffer
}

for (const itemSize of [32, 60, 68, 88])
  test(`FL Studio : objets de playlist de ${itemSize} octets`, async () => {
    const { project: p, samples, lost } = await readForeign('C:/x/démo.flp', flp({ itemSize }))
    expect([p.name, p.bpm]).toEqual(['Été à Lyon', 128.5])
    expect(p.tracks.map((t) => [t.name, t.instrument.kind])).toEqual([['Kick', 'drums'], ['Sub Bass', 'synth'], ['Voix', 'audio']])
    const [kick, bass, voice] = p.tracks
    // Le sampler joue son vrai fichier : un pad par hauteur, sa tranche de mixage comprise.
    expect(kick.instrument.kind === 'drums' && kick.instrument.pads).toEqual([{ sound: 'D:\\Sons\\kick.wav', gain: 1, tune: 0 }, { sound: 'D:\\Sons\\kick.wav', gain: 1, tune: 2 }])
    expect(kick.volume).toBeCloseTo(0.5 ** 2.9)
    // Clip muet et piste coupée ignorés ; le motif d'une mesure se répète, et le décalage est en noires.
    expect(kick.clips.map((c) => [c.name, c.start, c.length, c.offset, c.pattern])).toEqual([['Couplet', 0, 8, 0, 4], ['Couplet', 4, 2, 1, 4], ['Couplet', 0, 1, 0, 4]])
    // La note glissée suit, et reste un glissé.
    expect(bass.clips[0].notes.map((n) => [n.start, n.length, n.pitch, n.velocity, !!n.slide])).toEqual([[0.5, 1, 36, 1, false], [1, 1, 40, 100 / 128, true]])
    expect([bass.pan, bass.volume, bass.color]).toEqual([1, 0.5, 'orange'])
    expect(voice.clips[0]).toMatchObject({ start: 0, length: 4, sample: '%FLStudioFactoryData%\\Voix.wav' })
    expect(voice.clips[0].offset).toBeCloseTo((0.5 * 128.5) / 60)
    expect(samples).toEqual(['D:\\Sons\\kick.wav', '%FLStudioFactoryData%\\Voix.wav'])
    expect(lost.join()).toContain('1 automation')
  })

test('FL Studio : les clips étirés gardent leur durée et leur hauteur', async () => {
  const clip = async (stretch: number[], seconds?: number) => {
    const read = await readForeign('x.flp', flp({ stretch }))
    const file = '%FLStudioFactoryData%\\Voix.wav'
    return settle(read, new Map(seconds ? [[file, sound('voix', seconds)]] : [])).tracks[2].clips[0]
  }
  // Une boucle de 4 s que FL fait durer deux mesures (8 noires = 1536 / 192), hauteur gardée.
  const held = await clip([1536, 0, 0, 5], 4)
  expect([held.tempo, held.tune, held.length]).toEqual([120, undefined, 4])
  expect(held.offset).toBeCloseTo((0.5 * 120) / 60)
  // Le même, deux fois plus long, un demi-ton plus haut.
  expect(await clip([1536, 100, 10_000, 5], 4)).toMatchObject({ tempo: 240, tune: 1 })
  // Rejoué plus vite, il monte : 100 % au tempo du morceau ne change rien.
  expect((await clip([0, 0, -10_000, 0], 4)).tempo).toBeCloseTo(64.25)
  expect((await clip([0, 0, -10_000, 0], 4)).tune).toBe(12)
  expect((await clip([0, 0, -10_000, 0])).tune).toBe(12)
  // Le fichier manque : le clip reste en place, sans étirement inventé.
  expect((await clip([1536, 0, 0, 5])).tempo).toBeUndefined()
})

test('FL Studio : playlist vide, les motifs se suivent', async () => {
  const { project, lost } = await readForeign('x.flp', flp({ playlist: false }))
  expect(project.tracks[0].clips.map((c) => [c.start, c.length])).toEqual([[0, 4]])
  expect(lost.join()).toContain('motifs')
})

test('Reaper : tempo, clips, prises, sections, MIDI et boucles', async () => {
  const rpp = `<REAPER_PROJECT 0.1 "7.61/win64" 1700000000
  TEMPO 100 4 4
  MASTER_VOLUME 0.5 0 -1 -1 1
  <TRACK {A}
    NAME "Ma guitare"
    PEAKCOL 16777471
    VOLPAN 0.25 -0.5 -1 -1 1
    MUTESOLO 1 0 0
    <ITEM
      POSITION 6
      LENGTH 3
      LOOP 1
      MUTE 0 0
      NAME ignorée
      SOFFS 0
      PLAYRATE 1 1 0 -1 0 0.0025
      <SOURCE WAVE
        FILE "Audio\\\\mauvaise.wav"
      >
      TAKE SEL
      NAME 'La "bonne"'
      SOFFS 0.6
      PLAYRATE 1 1 0 -1 0 0.0025
      <SOURCE WAVE
        FILE Audio\\prise.wav
      >
    >
    <ITEM
      POSITION 0
      LENGTH 1
      MUTE 1 0
      <SOURCE WAVE
        FILE muet.wav
      >
    >
  >
  <TRACK {B}
    NAME Basse
    <FXCHAIN
      <VST "VSTi: Serum (Xfer)" Serum.dll 0 "" 123
        AAAA
      >
    >
    <ITEM
      POSITION 1.2
      LENGTH 4.8
      LOOP 1
      NAME riff
      SOFFS 0.6
      <SOURCE MIDI
        HASDATA 1 960 QN
        E 0 90 24 7f
        e 480 80 24 00
        Em 0 90 30 40
        E 480 90 30 00
        E 960 90 26 40
        E 960 80 26 00
        E 960 b0 7b 00
      >
    >
  >
>`.replaceAll('\\\\', '\\')
  const read = await readForeign('C:/Projets/morceau.RPP', bytes(rpp))
  const [guitar, bass] = read.project.tracks
  expect([read.project.name, read.project.bpm, read.project.master]).toEqual(['morceau', 100, 0.5])
  expect(guitar).toMatchObject({ name: 'Ma guitare', color: 'red', volume: 0.25, pan: -0.5, mute: true, instrument: { kind: 'audio' } })
  expect(guitar.clips).toHaveLength(1)
  expect(guitar.clips[0]).toMatchObject({ name: 'La "bonne"', start: 10, length: 5, offset: 1, sample: 'Audio\\prise.wav' })
  expect(bass.instrument.kind).toBe('synth')
  expect(bass.clips[0]).toMatchObject({ start: 2, length: 8, offset: expect.closeTo(1, 6), pattern: 4 })
  // La note muette (Em) ne passe pas.
  expect(bass.clips[0].notes.map((n) => [n.start, n.length, n.pitch])).toEqual([[0, 0.5, 36], [2, 1, 38]])

  // Le fichier dure 1,8 s, soit 3 noires : le clip de 5 noires, commencé à 1, le joue 2 + 3.
  const p = settle(read, new Map([['Audio\\prise.wav', sound('C:/Projets/Audio/prise.wav', 1.8)]]))
  expect(p.tracks[0].clips.map((c) => [c.start, c.length, c.offset, c.sample])).toEqual([[10, 2, 1, 'C:/Projets/Audio/prise.wav'], [12, 3, 0, 'C:/Projets/Audio/prise.wav']].map((x) => x.map((v) => (typeof v === 'number' ? expect.closeTo(v, 6) : v))))
})

test('Reaper : un changement de tempo garde les temps des notes', async () => {
  const { project, lost } = await readForeign('x.rpp', bytes(`<REAPER_PROJECT 0.1
  TEMPO 60 4 4
  <TEMPOENVEX
    PT 0 60 1
    PT 4 120 1
  >
  <TRACK
    NAME a
    <ITEM
      POSITION 6
      LENGTH 2
      <SOURCE MIDI
        HASDATA 1 960 QN
        E 0 90 3c 64
        E 960 80 3c 00
        E 960 b0 7b 00
      >
    >
  >
>`))
  // 4 s à 60, puis 2 s à 120 : la huitième noire.
  expect(project.tracks[0].clips[0]).toMatchObject({ start: 8, length: 4 })
  expect(lost.join()).toContain('tempo')
})

const v = (tag: string, x: string | number | boolean) => `<${tag} Value="${x}" />`
const mixer = (volume = 1, on = true) => `<Mixer><Volume>${v('Manual', volume)}</Volume><Pan>${v('Manual', 0.25)}</Pan><Speaker>${v('Manual', on)}</Speaker></Mixer>`
const loop = (start: number, end: number, lead: number, on: boolean) => `<Loop>${v('LoopStart', start)}${v('LoopEnd', end)}${v('StartRelative', lead)}${v('LoopOn', on)}</Loop>`
const keys = (...n: [number, number, number][]) => `<Notes><KeyTracks>${n.map(([key, at, length]) => `<KeyTrack><Notes><MidiNoteEvent Time="${at}" Duration="${length}" Velocity="127" IsEnabled="true" /><MidiNoteEvent Time="0" Duration="1" Velocity="9" IsEnabled="false" /></Notes>${v('MidiKey', key)}</KeyTrack>`).join('')}</KeyTracks></Notes>`
const live = (tracks: string, main = 'MainTrack') => gzipSync(`<?xml version="1.0" encoding="UTF-8"?>\n<Ableton MajorVersion="5" Creator="Ableton Live 12.1"><LiveSet><Tracks>${tracks}</Tracks><${main}><DeviceChain><Mixer><Tempo>${v('Manual', 90)}</Tempo><Volume>${v('Manual', 0.8)}</Volume></Mixer></DeviceChain></${main}></LiveSet></Ableton>`)
const open = (b: Buffer) => readForeign('D:/Sets/Nuit.als', new Uint8Array(b).buffer as ArrayBuffer)

test('Ableton : arrangement, boucles, warp, rack de batterie et groupes', async () => {
  const midi = `<MidiTrack Id="1"><Name>${v('EffectiveName', 'Drums &amp; co')}</Name>${v('TrackGroupId', 9)}<DeviceChain>${mixer(0.5)}<MainSequencer><ClipTimeable><ArrangerAutomation><Events>
    <MidiClip Id="0" Time="4">${v('CurrentStart', 4)}${v('CurrentEnd', 12)}${loop(4, 8, -1, true)}${v('Name', 'Beat')}${v('Disabled', false)}${keys([36, 4, 0.25], [40, 5, 0.25], [36, 3, 0.25])}</MidiClip>
    <MidiClip Id="1" Time="20">${v('CurrentStart', 20)}${v('CurrentEnd', 24)}${loop(0, 4, 0, true)}${v('Disabled', true)}${keys([36, 0, 1])}</MidiClip>
  </Events></ArrangerAutomation></ClipTimeable></MainSequencer><DeviceChain><Devices><DrumGroupDevice><Branches>
    <DrumBranch><Name>${v('EffectiveName', 'Kick 808')}</Name><DeviceChain><X><MultiSamplePart><SampleRef><FileRef>${v('RelativePath', 'Samples/k.wav')}${v('Path', 'D:/Sets/Samples/k.wav')}</FileRef></SampleRef></MultiSamplePart></X></DeviceChain><BranchInfo>${v('ReceivingNote', 92)}</BranchInfo></DrumBranch>
    <DrumBranch><Name>${v('EffectiveName', 'Clap')}</Name><BranchInfo>${v('ReceivingNote', 88)}</BranchInfo></DrumBranch>
  </Branches></DrumGroupDevice></Devices></DeviceChain></DeviceChain></MidiTrack>`
  const clip = (warped: boolean, body: string) => `<AudioClip Id="3" Time="0">${body}${v('IsWarped', warped)}<SampleRef><FileRef><RelativePath><RelativePathElement Dir="Samples" /></RelativePath>${v('Name', 'pad.wav')}</FileRef></SampleRef><WarpMarkers><WarpMarker SecTime="0" BeatTime="0" /><WarpMarker SecTime="2" BeatTime="4" /></WarpMarkers></AudioClip>`
  const audio = `<AudioTrack Id="2"><Name>${v('EffectiveName', 'Nappe')}</Name><DeviceChain>${mixer()}<MainSequencer><Sample><ArrangerAutomation><Events>
    ${clip(true, v('CurrentStart', 0) + v('CurrentEnd', 10) + loop(0, 4, 2, true))}${clip(false, v('CurrentStart', 16) + v('CurrentEnd', 19) + loop(1, 3, 0, false))}
  </Events></ArrangerAutomation></Sample></MainSequencer></DeviceChain></AudioTrack>`
  const { project: p, samples, lost } = await open(live(`<GroupTrack Id="9"><DeviceChain>${mixer(0.5, false)}</DeviceChain></GroupTrack>${midi}${audio}`))
  expect([p.name, p.bpm, p.master]).toEqual(['Nuit', 90, 0.8])
  const [drums, pad] = p.tracks
  expect(drums).toMatchObject({ name: 'Drums & co', volume: 0.25, pan: 0.25, mute: true })
  // Le son du rack quand il existe, sinon le plus proche dans Gwerr.
  expect(drums.instrument.kind === 'drums' && drums.instrument.pads.map((x) => x.sound)).toEqual(['D:/Sets/Samples/k.wav', 'clap'])
  // L'amorce d'une noire, puis la boucle ; le clip désactivé n'est pas là.
  expect(drums.clips.map((c) => [c.start, c.length, c.offset, c.notes.map((n) => [n.start, n.pitch])])).toEqual([[4, 1, 0, expect.arrayContaining([[0, 0]])], [5, 7, 0, [[0, 0], [1, 1]]]])
  expect(drums.clips[1].pattern).toBe(4)
  // À 120 dans le fichier et 90 dans le projet : les clips « warpés » gardent leurs noires et s’étirent, l’autre garde sa vitesse.
  expect(pad.clips.map((c) => [c.start, c.length, c.offset, c.tempo])).toEqual([[0, 2, 2, 120], [2, 4, 0, 120], [6, 4, 0, 120], [16, 3, 1.5, undefined]])
  expect(samples).toEqual(['D:/Sets/Samples/k.wav', 'Samples/pad.wav'])
  expect(lost.join()).not.toContain('étiré')
})

test('Ableton : la vue Session seule devient un arrangement', async () => {
  const slot = (c: string) => `<ClipSlot Id="0"><ClipSlot><Value>${c}</Value></ClipSlot></ClipSlot>`
  const clip = (end: number) => `<MidiClip Id="0" Time="0">${v('CurrentStart', 0)}${v('CurrentEnd', end)}${loop(0, end, 0, true)}${keys([60, 0, 1])}</MidiClip>`
  const track = (name: string, slots: string) => `<MidiTrack><Name>${v('EffectiveName', name)}</Name><DeviceChain>${mixer()}<MainSequencer><ClipSlotList>${slots}</ClipSlotList></MainSequencer></DeviceChain></MidiTrack>`
  const { project, lost } = await open(live(track('A', slot(clip(8)) + slot(clip(4))) + track('B', slot(clip(4)) + slot('')), 'MasterTrack'))
  expect(project.tracks.map((t) => t.clips.map((c) => [c.start, c.length, c.pattern]))).toEqual([[[0, 8, 8], [8, 4, 4]], [[0, 8, 4]]])
  expect(lost.join()).toContain('Session')
})

test('un projet importé s’enregistre en .gwerr avec ses samples de pads', async () => {
  const read = await readForeign('x.flp', flp())
  const kick = 'D:\\Sons\\kick.wav'
  const p = settle(read, new Map([[kick, sound(kick, 0.3)]]))
  const { content, sounds } = pack(p, { [kick]: { ...sound(kick, 0.3), name: 'kick' } })
  expect(sounds).toEqual([['sons/1 kick.wav', kick]])
  const back = unpack(content, [['sons/1 kick.wav', 'E:/cache/k.wav']])!
  expect(back.tracks[0].instrument.kind === 'drums' && back.tracks[0].instrument.pads.map((x) => x.sound)).toEqual(['E:/cache/k.wav', 'E:/cache/k.wav'])
  // Le son introuvable reste muet, sans désigner un fichier de l'ordinateur.
  expect(back.tracks[2].clips[0].sample).toMatch(/^absent:\/[^\\/]+$/)
})

test('un fichier abîmé donne une erreur lisible, jamais un blocage', async () => {
  await expect(readForeign('x.flp', bytes('bonjour'))).rejects.toThrow('FL Studio')
  await expect(readForeign('x.rpp', bytes('bonjour'))).rejects.toThrow('Reaper')
  await expect(readForeign('x.als', bytes('<Autre />'))).rejects.toThrow('Ableton')
  const whole = new Uint8Array(flp())
  for (let n = 22; n < whole.length; n += 7) await readForeign('x.flp', whole.slice(0, n).buffer).catch((e) => expect(e.message).toContain('Gwerr'))
})
