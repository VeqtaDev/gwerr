import { Component, useEffect, useRef, useState, type ReactNode } from 'react'
import { GlassButton } from '@/components/liquid-glass'
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from '@/components/liquid-glass/glass-dialog'
import { tidy } from '@/lib/say'
import { rename, useQuestion } from '@/project/actions'
import { keepSession, set, useStore } from '@/project/store'

/** La question en cours. Échap et « Annuler » ne font jamais rien perdre. */
export function QuestionDialog() {
  const { question, answer } = useQuestion()
  if (!question) return null
  return (
    <GlassDialog alert open={!!answer} onOpenChange={(open: boolean) => { if (!open) useQuestion.getState().answer?.(null) }}>
      <GlassDialogContent>
        <GlassDialogTitle>{tidy(question.title)}</GlassDialogTitle>
        <GlassDialogDescription>{tidy(question.text)}</GlassDialogDescription>
        <GlassDialogFooter>
          <GlassDialogClose>Annuler</GlassDialogClose>
          {question.other && <GlassDialogClose variant="destructive" onClick={() => answer?.('other')}>{question.other}</GlassDialogClose>}
          <GlassDialogClose variant="solid" onClick={() => answer?.('main')}>{question.main}</GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}

export function RenameDialog() {
  const what = useStore((s) => s.renaming)
  const marker = useStore((s) => s.project.markers?.find((m) => m.id === s.renaming))
  const project = useStore((s) => s.project.name)
  const name = marker?.name ?? project
  const open = what === 'project' || !!marker
  const [draft, setDraft] = useState(name)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!open) return
    setDraft(name)
    requestAnimationFrame(() => field.current?.select())
  }, [what])
  const close = () => set({ renaming: null })
  return (
    <GlassDialog open={open} onOpenChange={(o: boolean) => { if (!o) close() }}>
      <GlassDialogContent>
        <GlassDialogTitle>{marker ? 'Nom du repère' : 'Renommer le projet'}</GlassDialogTitle>
        <GlassDialogDescription>{marker ? 'Couplet, refrain, pont… Alt ← et Alt → passent de l’un à l’autre.' : 'Son fichier garde son nom, sauf si tu l’enregistres sous un autre.'}</GlassDialogDescription>
        <form id="nom" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) { rename(what!, draft); close() } }}>
          <input ref={field} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={80} aria-label={marker ? 'Nom du repère' : 'Nom du projet'} placeholder="Nom" className="h-11 w-full rounded-xl bg-fill px-3 text-center text-[15px] outline-none select-text placeholder:text-label-2 focus:outline-2 focus:outline-[var(--focus)]" />
        </form>
        <GlassDialogFooter>
          <GlassDialogClose>{marker ? 'Garder ce nom' : 'Annuler'}</GlassDialogClose>
          <GlassButton size="lg" material="tinted" className="bg-[#0a6fe8] text-white" type="submit" form="nom" disabled={!draft.trim()}>{marker ? 'OK' : 'Renommer'}</GlassButton>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}

/** Si l'affichage lui-même tombe : jamais d'écran blanc, le projet est gardé, et on peut repartir. */
export class Safety extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError = () => ({ broken: true })
  componentDidCatch(e: unknown) {
    console.error(e)
    keepSession()
  }
  render() {
    if (!this.state.broken) return this.props.children
    return (
      <main className="grid h-full place-items-center p-8">
        <div className="flex max-w-sm flex-col items-center gap-4 text-center">
          <h1 className="text-title font-semibold">L’affichage s’est arrêté</h1>
          <p className="text-label-2">Ton projet est gardé, avec tes derniers changements. Recharge pour le retrouver là où tu en étais.</p>
          <button type="button" onClick={() => location.reload()} className="h-10 rounded-full bg-[#0a6fe8] px-5 font-semibold text-white">Recharger</button>
        </div>
      </main>
    )
  }
}
