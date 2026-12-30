/** Les plugins VST3 à l'écran : l'instrument d'une piste, les effets d'une tranche, le choix, et leurs réglages. */
import { Add01Icon, AlertCircleIcon, Cancel01Icon, MusicNote03Icon, PowerIcon, PuzzleIcon, Search01Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { openMenu } from '@/components/gwerr/ContextMenu'
import { Section } from '@/components/gwerr/bits'
import { Knob } from '@/components/gwerr/Knob'
import { GlassButton } from '@/components/liquid-glass'
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from '@/components/liquid-glass/glass-dialog'
import { engine, native, type Listed, type PluginKnob } from '@/lib/engine'
import { explain } from '@/lib/explain'
import { isBus, type Channel } from '@/project/automation'
import { addEffect, addFolder, addInstrument, dropFolder, moveEffect, readShelf, refOf, removeEffect, reopen, scan, setInstrument, showPlug, switchPlug, touched, useRack, type Condition } from '@/project/plugins'
import { get } from '@/project/store'
import { useTask } from '@/project/tasks'
import { formatPercent, type Plug, type Track } from '@/project/types'
import { mac } from '@/lib/mac'

/** L'hôte VST n'existe que pour Windows. */
const usable = native && !mac
const NOWHERE = 'Les plugins VST marchent dans l’application Windows, pas dans le navigateur ni sur Mac.'
/** Ce qui l'empêche de jouer, en deux mots et en une phrase. */
const trouble = (c: Condition | undefined): [string, string] | null =>
  !usable ? ['Muet ici', NOWHERE] : c === 'absent' ? ['Introuvable', 'Ce plugin n’est pas sur ce PC. Installe-le, puis cherche-le ; ses réglages sont gardés.'] : typeof c === 'object' ? ['En panne', c.problem] : null

const fix = (p: Plug, c: Condition | undefined) => (c === 'absent' ? scan() : reopen(p))

/* ---------- Dans l'inspecteur ---------- */

function plugMenu(e: MouseEvent, p: Plug, channel: Channel, at: number, count: number, condition: Condition | undefined) {
  const c = refOf(channel)
  const open = condition === 'open'
  openMenu(e, [
    { label: 'Ouvrir', off: !open, run: () => showPlug(p) },
    at >= 0 && { label: 'En service', on: p.on, run: () => switchPlug(p.id) },
    !!trouble(condition) && usable && { label: condition === 'absent' ? 'Le chercher' : 'Réessayer', run: () => fix(p, condition) },
    '-',
    at >= 0 && { label: 'Monter', off: at === 0, run: () => moveEffect(c, p.id, -1) },
    at >= 0 && { label: 'Descendre', off: at === count - 1, run: () => moveEffect(c, p.id, 1) },
    at < 0 && { label: 'Changer d’instrument…', run: () => useRack.setState({ picking: { instrument: channel.id } }) },
    '-',
    at >= 0 && { label: 'Retirer', danger: true, run: () => removeEffect(c, p.id) },
  ])
}

function PlugRow({ plug, channel, at = -1, count = 0 }: { plug: Plug; channel: Channel; /** Sa place parmi les effets ; −1 : c'est l'instrument. */ at?: number; count?: number }) {
  const condition = useRack((s) => s.slots[plug.id])
  const wrong = trouble(condition)
  const opening = usable && (condition === 'opening' || !condition)
  return (
    <li onContextMenu={(e) => plugMenu(e, plug, channel, at, count, condition)} className="flex flex-col rounded-xl bg-fill">
      <div className="flex h-9 items-center gap-0.5 pr-1 pl-1">
        {at >= 0 ? (
          <button type="button" aria-pressed={plug.on} aria-label={`${plug.name} en service`} title={plug.on ? 'Couper cet effet' : 'Remettre cet effet'} onClick={() => switchPlug(plug.id)} className={`grid size-7 shrink-0 place-items-center rounded-full hover:bg-fill-strong ${plug.on ? 'text-accent' : 'text-label-2'}`}>
            <HugeiconsIcon icon={PowerIcon} size={14} strokeWidth={2.2} />
          </button>
        ) : <span className="grid size-7 shrink-0 place-items-center text-accent"><HugeiconsIcon icon={MusicNote03Icon} size={15} strokeWidth={1.9} /></span>}
        <button type="button" disabled={!!wrong || opening} onClick={() => void showPlug(plug)} title={wrong ? undefined : `Ouvrir ${plug.name}`} className={`flex h-7 min-w-0 flex-1 items-center gap-2 rounded-lg px-1 text-left enabled:hover:bg-fill-strong ${plug.on ? '' : 'text-label-2'}`}>
          <span className="truncate font-medium">{plug.name}</span>
          {opening && <span role="status" className="ml-auto shrink-0 text-sub text-label-2">Ouverture…</span>}
          {wrong && <span className="ml-auto flex shrink-0 items-center gap-1 text-sub text-label-2"><HugeiconsIcon icon={AlertCircleIcon} size={13} strokeWidth={2} style={{ color: 'var(--orange)' }} />{wrong[0]}</span>}
        </button>
        {at >= 0 && <button type="button" aria-label={`Retirer ${plug.name}`} title="Retirer" onClick={() => removeEffect(refOf(channel), plug.id)} className="grid size-7 shrink-0 place-items-center rounded-full text-label-2 hover:bg-fill-strong hover:text-label"><HugeiconsIcon icon={Cancel01Icon} size={12} strokeWidth={2.2} /></button>}
      </div>
      {wrong && (
        <div className="flex items-end gap-2 px-2.5 pb-2 text-sub text-label-2">
          <p className="flex-1">{wrong[1]}</p>
          {usable && <button type="button" onClick={() => fix(plug, condition)} className="shrink-0 rounded-full px-2 py-0.5 font-medium text-accent hover:bg-fill-strong">{condition === 'absent' ? 'Chercher' : 'Réessayer'}</button>}
        </div>
      )}
    </li>
  )
}

export function InstrumentSection({ track, plug }: { track: Track; plug: Plug }) {
  return (
    <Section title="Instrument">
      <ul><PlugRow key={plug.id} plug={plug} channel={track} /></ul>
      <button type="button" onClick={() => useRack.setState({ picking: { instrument: track.id } })} className="-my-1 self-start rounded-full px-2 py-1 font-medium text-accent hover:bg-fill">Changer…</button>
    </Section>
  )
}

export function EffectsSection({ channel }: { channel: Channel }) {
  const effects = channel.effects ?? []
  return (
    <Section title="Effets VST">
      {effects.length > 0 && <ul className="flex flex-col gap-1.5">{effects.map((p, i) => <PlugRow key={p.id} plug={p} channel={channel} at={i} count={effects.length} />)}</ul>}
      <button type="button" onClick={() => useRack.setState({ picking: { effect: refOf(channel) } })} className="-my-1 flex items-center gap-1.5 self-start rounded-full px-2 py-1 font-medium text-accent hover:bg-fill">
        <HugeiconsIcon icon={Add01Icon} size={13} strokeWidth={2.4} />Ajouter un effet
      </button>
    </Section>
  )
}

/* ---------- Choisir ---------- */

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
export const matches = (x: Listed, find: string) => !find || [x.name, x.vendor, x.family].some((s) => fold(s).includes(fold(find)))

export function PluginPicker() {
  const picking = useRack((s) => s.picking)
  const shelf = useRack((s) => s.shelf)
  const busy = useTask((s) => !!s.task)
  const [query, setQuery] = useState('')
  const [places, setPlaces] = useState(false)
  const kept = useRef(picking)
  if (picking) kept.current = picking
  const what = kept.current
  useEffect(() => {
    if (!picking) return
    setQuery('')
    setPlaces(false)
    void readShelf()
  }, [picking])
  if (!what) return null
  const effect = 'effect' in what
  const close = () => useRack.setState({ picking: null })
  const all = shelf?.plugins.filter((x) => x.instrument !== effect) ?? []
  const list = all.filter((x) => matches(x, query.trim()))
  const pick = (x: Listed) => {
    close()
    if ('effect' in what) addEffect(what.effect, x)
    else if (what.instrument === null) addInstrument(x)
    else setInstrument(what.instrument, x)
  }
  const first = list.find((x) => !x.blocked)
  return (
    <GlassDialog open={!!picking} onOpenChange={(o: boolean) => { if (!o) close() }}>
      <GlassDialogContent className="w-[min(460px,calc(100vw-2rem))]!">
        <GlassDialogTitle>{places ? 'Dossiers des plugins' : effect ? 'Ajouter un effet' : 'Choisir un instrument'}</GlassDialogTitle>
        <GlassDialogDescription>{!usable ? NOWHERE : places ? 'Gwerr cherche les VST3 dans ces dossiers.' : effect ? 'Il traitera le son avant l’égaliseur.' : 'Il jouera les notes de la piste.'}</GlassDialogDescription>
        {usable && !places && (
          <div className="flex flex-col gap-2 text-left text-[13px]">
            <label className="flex h-9 items-center gap-2 rounded-full bg-fill px-3 focus-within:outline-2 focus-within:outline-[var(--focus)]">
              <HugeiconsIcon icon={Search01Icon} size={14} strokeWidth={2} className="opacity-60" />
              <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && first) pick(first) }} placeholder="Nom, marque ou genre" aria-label="Rechercher un plugin" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-label-2" />
            </label>
            <ul className="scroll flex h-[min(320px,45vh)] flex-col overflow-y-auto">
              {list.map((x) => (
                <li key={x.class}>
                  <button type="button" onClick={() => pick(x)} className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left hover:bg-fill">
                    <HugeiconsIcon icon={x.blocked ? AlertCircleIcon : x.instrument ? MusicNote03Icon : PuzzleIcon} size={16} strokeWidth={1.8} className="shrink-0" style={{ color: x.blocked ? 'var(--orange)' : 'var(--accent)' }} />
                    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{x.name}</span><span className="block truncate text-sub opacity-65">{x.blocked ?? [x.vendor, x.family].filter(Boolean).join(', ')}</span></span>
                  </button>
                </li>
              ))}
              {!list.length && (
                <li className="m-auto flex max-w-64 flex-col items-center gap-3 py-8 text-center opacity-80">
                  {query.trim() && all.length ? `Aucun résultat pour « ${query.trim()} »` : shelf?.scanned ? (effect ? 'Aucun effet VST3 trouvé sur ce PC.' : 'Aucun instrument VST3 trouvé sur ce PC.') : 'Gwerr n’a pas encore cherché tes plugins VST3.'}
                </li>
              )}
            </ul>
          </div>
        )}
        {usable && places && (
          <ul className="flex flex-col gap-1 text-left text-[13px]">
            {shelf?.folders.map(([path, own]) => (
              <li key={path} className="flex h-9 items-center gap-2 rounded-xl bg-fill pr-1.5 pl-3">
                <span title={path} className="min-w-0 flex-1 truncate">{path}</span>
                {own ? <button type="button" disabled={busy} aria-label={`Ne plus chercher dans ${path}`} title="Retirer" onClick={() => void dropFolder(path)} className="grid size-6 place-items-center rounded-full hover:bg-fill-strong"><HugeiconsIcon icon={Cancel01Icon} size={12} strokeWidth={2.2} /></button> : <span className="pr-1.5 text-sub opacity-65">Windows</span>}
              </li>
            ))}
            {!!shelf?.broken.length && (
              <li className="pt-2">
                <p className="pb-1 opacity-70">Ces fichiers n’ont pas pu être lus :</p>
                <ul className="scroll max-h-32 overflow-y-auto">{shelf.broken.map(([path, why]) => <li key={path} title={path} className="py-0.5"><span className="font-medium">{path.split('\\').at(-1)}</span> <span className="opacity-65">{why}</span></li>)}</ul>
              </li>
            )}
          </ul>
        )}
        {usable && (
          <div className="flex justify-center gap-1 text-[13px] font-medium text-accent">
            <button type="button" disabled={busy} onClick={() => void scan(places)} className="rounded-full px-2.5 py-1 hover:bg-fill disabled:opacity-50">{busy ? 'Recherche…' : places ? 'Tout revérifier' : 'Chercher les nouveaux'}</button>
            {places ? <button type="button" disabled={busy} onClick={() => void addFolder()} className="rounded-full px-2.5 py-1 hover:bg-fill disabled:opacity-50">Ajouter un dossier…</button> : <button type="button" onClick={() => setPlaces(true)} className="rounded-full px-2.5 py-1 hover:bg-fill">Dossiers…</button>}
          </div>
        )}
        <GlassDialogFooter>
          {places ? <GlassButton size="lg" onClick={() => setPlaces(false)}>Retour</GlassButton> : <GlassDialogClose>{usable ? 'Annuler' : 'Compris'}</GlassDialogClose>}
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}

/* ---------- Les plugins sans fenêtre ---------- */

export function PluginPanel() {
  const panel = useRack((s) => s.panel)
  const kept = useRef(panel)
  if (panel) kept.current = panel
  const plug = kept.current
  const [knobs, setKnobs] = useState<PluginKnob[] | null>(null)
  const [query, setQuery] = useState('')
  const [problem, setProblem] = useState('')
  const timer = useRef(0)
  const read = (id: string) => engine.plugins.knobs(id).then(setKnobs).catch((e) => setProblem(explain(e)))
  useEffect(() => {
    if (!panel) return
    setKnobs(null); setQuery(''); setProblem('')
    useRack.setState((s) => ({ shown: [...new Set([...s.shown, panel.id])] }))
    void read(panel.id)
    return () => { clearTimeout(timer.current); useRack.setState((s) => ({ shown: s.shown.filter((x) => x !== panel.id) })) }
  }, [panel])
  if (!plug) return null
  const turn = (k: PluginKnob) => (value: number) => {
    setKnobs((all) => all?.map((x) => (x.id === k.id ? { ...x, value } : x)) ?? null)
    engine.plugins.turn(plug.id, k.id, value)
    touched()
    // Lui seul sait écrire sa valeur : on la relit quand la main s'arrête.
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void read(plug.id), 180)
  }
  const list = knobs?.filter((k) => !query.trim() || fold(k.name).includes(fold(query.trim()))) ?? []
  return (
    <GlassDialog open={!!panel} onOpenChange={(o: boolean) => { if (!o) useRack.setState({ panel: null }) }}>
      <GlassDialogContent className="w-[min(520px,calc(100vw-2rem))]!">
        <GlassDialogTitle>{plug.name}</GlassDialogTitle>
        <GlassDialogDescription>{problem || (knobs?.length === 0 ? 'Ce plugin n’a rien à régler.' : 'Ce plugin n’a pas de fenêtre à lui : voici ses réglages.')}</GlassDialogDescription>
        {knobs && knobs.length > 16 && <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rechercher un réglage" aria-label="Rechercher un réglage" className="h-9 w-full rounded-full bg-fill px-3.5 text-[13px] outline-none placeholder:text-label-2 focus:outline-2 focus:outline-[var(--focus)]" />}
        <div className="scroll grid max-h-[min(420px,55vh)] grid-cols-4 gap-y-4 overflow-y-auto py-1 text-[13px]">
          {list.map((k) => <Knob key={k.id} label={k.name} min={0} max={1} step={k.steps > 0 ? 1 / k.steps : undefined} reset={k.default} value={k.value} format={(v) => (Math.abs(v - k.value) < 1e-6 && k.text ? k.text : formatPercent(v))} onChange={turn(k)} />)}
        </div>
        <GlassDialogFooter><GlassDialogClose variant="solid">Terminé</GlassDialogClose></GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}

/* ---------- Dans la bibliothèque ---------- */

export function pluginMenu(e: MouseEvent, x: Listed) {
  const { project, track, bus } = get()
  const channel: Channel | undefined = bus !== null ? project.buses?.find((b) => b.id === bus) : project.tracks.find((t) => t.id === track)
  const playable = channel && !isBus(channel) && channel.instrument.kind !== 'audio' && channel.instrument.kind !== 'drums'
  openMenu(e, [
    x.instrument && { label: 'Ajouter une piste', run: () => addInstrument(x) },
    x.instrument && !!playable && { label: `Donner cet instrument à « ${channel.name} »`, run: () => setInstrument(channel.id, x) },
    !x.instrument && { label: channel ? `Ajouter à « ${channel.name} »` : 'Ajouter à la piste choisie', off: !channel, run: () => channel && addEffect(refOf(channel), x) },
    '-',
    !!x.blocked && { label: 'Lui redonner sa chance', run: () => engine.plugins.forgive(x.class).then(() => { useRack.setState({ shelf: null }); return readShelf() }) },
    { label: 'Chercher les nouveaux', run: () => scan() },
  ])
}
/** Double-cliqué : un instrument prend une piste, un effet va sur la tranche choisie. */
export function placePlugin(x: Listed) {
  if (x.instrument) return addInstrument(x)
  const { bus, track } = get()
  if (bus === null && track === null) return
  addEffect(bus !== null ? { bus: true, id: bus } : { bus: false, id: track! }, x)
}
