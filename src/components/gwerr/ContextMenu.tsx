/** Le menu du clic droit : un seul pour toute l'app, posé sous le pointeur. Les vues disent quoi y mettre (views/menus.ts). */
import { MenuContent } from '@ui-sdk/react/menu'
import { useEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'
import { GlassButton } from '@/components/liquid-glass'
import { GlassCard } from '@/components/liquid-glass/glass-card'
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from '@/components/liquid-glass/glass-dialog'
import { GlassMenu, GlassMenuItem, GlassMenuSeparator, GlassMenuShortcut, GlassMenuSub, GlassMenuSubContent, GlassMenuSubTrigger } from '@/components/liquid-glass/glass-menu'
import { surfaceCard } from '@/components/liquid-glass/glass-popup'
import { usePanelDark } from '@/components/liquid-glass/glass-surface'
import { combo } from '@/lib/mac'

export type Entry = '-' | {
  label: string
  keys?: string
  run?: () => unknown
  /** Grisée : elle existe, mais rien ne s'y prête ici. */
  off?: boolean
  danger?: boolean
  /** Une coche : l'option est en service. */
  on?: boolean
  /** La pastille d'une couleur. */
  color?: string
  items?: Entry[]
}
/** `false` et `undefined` : la ligne n'a pas lieu d'être ici. */
type Loose = Entry | false | null | undefined
type Where = { clientX: number; clientY: number; preventDefault: () => void; stopPropagation: () => void }

const useMenu = create<{ at: { x: number; y: number } | null; items: Entry[]; turn: number }>(() => ({ at: null, items: [], turn: 0 }))
/** Ouvre le menu sous le pointeur, ou sous l'élément choisi quand il vient de la touche Menu. */
export function openMenu(e: Where, items: Loose[]) {
  e.preventDefault()
  e.stopPropagation()
  // Un filet n'ouvre ni ne ferme le menu, et ne se répète pas.
  const kept = items.filter((x): x is Entry => !!x).filter((x, i, all) => x !== '-' || (i > 0 && i < all.length - 1 && all[i - 1] !== '-'))
  if (kept.length) useMenu.setState((s) => ({ at: { x: e.clientX, y: e.clientY }, items: kept, turn: s.turn + 1 }))
}

const ROW = 'h-8! rounded-xl! gap-2! px-3!'
function Rows({ items }: { items: Entry[] }) {
  // Une colonne à gauche dès qu'une ligne porte une coche ou une couleur : les libellés restent alignés.
  const marked = items.some((x) => x !== '-' && (x.on !== undefined || x.color))
  return items.map((x, i) => {
    if (x === '-') return <GlassMenuSeparator key={i} />
    const mark = marked && (
      <span aria-hidden className="grid w-3.5 shrink-0 place-items-center">
        {x.color ? <span className="grid size-3.5 place-items-center rounded-full" style={{ background: `var(--${x.color})` }}>{x.on && <span className="size-1.5 rounded-full bg-white" />}</span> : x.on && <svg viewBox="0 0 12 12" className="size-3!" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 6.5l2.8 2.8L10 3" /></svg>}
      </span>
    )
    if (x.items)
      return (
        <GlassMenuSub key={i}>
          <GlassMenuSubTrigger disabled={x.off} className={ROW}>{mark}{x.label}</GlassMenuSubTrigger>
          <GlassMenuSubContent className="min-w-44 text-[13px]!"><Rows items={x.items} /></GlassMenuSubContent>
        </GlassMenuSub>
      )
    return (
      <GlassMenuItem key={i} value={`${i}`} label={x.label} disabled={x.off} destructive={x.danger} onSelect={() => void x.run?.()} className={ROW} {...(x.on === undefined ? {} : { 'aria-label': `${x.label}${x.on ? ', choisi' : ''}` })}>
        {mark}
        {x.label}
        {x.keys && <GlassMenuShortcut className="text-[12px]!">{combo(x.keys)}</GlassMenuShortcut>}
      </GlassMenuItem>
    )
  })
}

export function ContextMenu() {
  const { at, items, turn } = useMenu()
  const dark = usePanelDark()
  const anchor = useMemo(() => ({ getBoundingClientRect: () => new DOMRect(at?.x ?? 0, at?.y ?? 0, 0, 0) }), [turn])
  if (!turn) return null
  return (
    // La clé : un deuxième clic droit ailleurs repart d'un menu neuf, à sa place.
    <GlassMenu key={turn} open={!!at} onOpenChange={(open: boolean) => { if (!open) useMenu.setState((s) => (s.turn === turn ? { at: null } : {})) }} modal={false}>
      <MenuContent
        anchor={anchor} side="bottom" align="start" sideOffset={2} data-glass-skip="" data-context-menu="" aria-label="Actions"
        render={<GlassCard {...surfaceCard(dark)} className="min-w-52 overflow-visible! rounded-[20px] p-1.5 text-[13px] text-neutral-900 outline-none transition-opacity duration-100 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900 data-[glass-tone=dark]:[&_[data-destructive]]:text-red-400" />}
      >
        <div className="flex flex-col"><Rows items={items} /></div>
      </MenuContent>
    </GlassMenu>
  )
}

/* ---------- Un mot à écrire ---------- */

type Ask = { title: string; text?: string; value: string; label: string; ok: string }
const useAsk = create<{ ask: Ask | null; answer: ((v: string | null) => void) | null }>(() => ({ ask: null, answer: null }))
/** Demande un nom ou une valeur. `null` : l'utilisateur a renoncé. */
export const write = (ask: Ask) =>
  new Promise<string | null>((done) => {
    if (useAsk.getState().answer) return done(null)
    useAsk.setState({ ask, answer: (v) => { useAsk.setState({ answer: null }); done(v) } })
  })

export function WriteDialog() {
  const { ask, answer } = useAsk()
  const [draft, setDraft] = useState('')
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!answer) return
    setDraft(ask?.value ?? '')
    requestAnimationFrame(() => field.current?.select())
  }, [answer])
  if (!ask) return null
  return (
    <GlassDialog open={!!answer} onOpenChange={(open: boolean) => { if (!open) useAsk.getState().answer?.(null) }}>
      <GlassDialogContent>
        <GlassDialogTitle>{ask.title}</GlassDialogTitle>
        {ask.text && <GlassDialogDescription>{ask.text}</GlassDialogDescription>}
        <form id="ecrire" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) answer?.(draft.trim()) }}>
          <input ref={field} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={40} aria-label={ask.label} className="h-11 w-full rounded-xl bg-fill px-3 text-center text-[15px] outline-none select-text focus:outline-2 focus:outline-[var(--focus)]" />
        </form>
        <GlassDialogFooter>
          <GlassDialogClose>Annuler</GlassDialogClose>
          <GlassButton size="lg" material="tinted" className="bg-[#0a6fe8] text-white" type="submit" form="ecrire" disabled={!draft.trim()}>{ask.ok}</GlassButton>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}
