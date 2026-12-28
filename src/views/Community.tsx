import { Cancel01Icon, Download04Icon, Search01Icon, ShoppingBag01Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useEffect, useRef, useState } from 'react'
import { done as say, fail, tell } from '@/lib/say'
import { Cancelled, explain } from '@/lib/explain'
import { GlassActionButton, GlassButton, GlassTabs } from '@/components/liquid-glass'
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from '@/components/liquid-glass/glass-dialog'
import { openMenu } from '@/components/gwerr/ContextMenu'
import { Card, Cover, PlayButton } from '@/components/gwerr/Cover'
import { formatPrice, PAGE, type Community, type Filter, type Work } from '@/community/api'
import { community, signIn, useAccount, samples } from '@/community'
import { engine, native } from '@/lib/engine'
import { togglePreview } from '@/lib/player'
import { openPage } from '@/lib/open'
import { openProject } from '@/project/actions'
import { ago, GRID, lasts } from './Home'

const PRICES = [{ value: 'all' as const, label: 'Tout' }, { value: 'free' as const, label: 'Gratuit' }, { value: 'paid' as const, label: 'À vendre' }]
const source = (w: Work) => async () => (await community())!.previewUrl(w)

export function CommunityView({ open, onPublish, onDownloaded }: { open: boolean | null; onPublish: () => void; onDownloaded: () => void }) {
  const [filter, setFilter] = useState<Omit<Filter, 'from'>>({ query: '', price: 'all' })
  const [works, setWorks] = useState<Work[] | null>(null)
  const [more, setMore] = useState(false)
  const [failed, setFailed] = useState('')
  const [shown, setShown] = useState<Work | null>(null)
  const asked = useRef(0)
  const me = useAccount((s) => s.me)
  const load = async (from: number) => {
    const turn = ++asked.current
    try {
      const next = await (await community())!.list({ ...filter, from })
      // Une réponse en retard ne remplace pas la recherche suivante.
      if (turn !== asked.current) return
      setWorks((w) => (from ? [...(w ?? []), ...next] : next))
      setMore(next.length === PAGE)
      setFailed('')
    } catch (e) {
      if (turn === asked.current) setFailed(explain(e))
    }
  }
  useEffect(() => {
    if (!open) return
    const id = setTimeout(() => void load(0), filter.query ? 250 : 0)
    return () => clearTimeout(id)
  }, [open, filter, me?.id])

  if (open === null) return null
  if (!open)
    return (
      <div className="grid h-full place-items-center pb-20">
        <div className="max-w-sm text-center">
          <h2 className="text-title font-semibold">La communauté n’est pas encore ouverte</h2>
          <p className="mt-2 text-label-2">Tu pourras y écouter les projets des autres, les ouvrir dans Gwerr, et donner ou vendre les tiens.</p>
        </div>
      </div>
    )
  return (
    <>
      <div className="mb-6 flex items-center justify-between gap-4">
        <label className="flex h-9 w-72 items-center gap-2 rounded-full bg-fill px-3.5 focus-within:outline-2 focus-within:outline-[var(--focus)]">
          <HugeiconsIcon icon={Search01Icon} size={15} strokeWidth={2} className="text-label-2" />
          <input value={filter.query} onChange={(e) => setFilter({ ...filter, query: e.target.value })} placeholder="Rechercher un projet" aria-label="Rechercher un projet" maxLength={80} className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-label-2" />
          {filter.query && <button type="button" aria-label="Effacer la recherche" onClick={() => setFilter({ ...filter, query: '' })} className="text-label-2"><HugeiconsIcon icon={Cancel01Icon} size={13} strokeWidth={2.4} /></button>}
        </label>
        <GlassTabs size="sm" aria-label="Prix" options={PRICES} value={filter.price} onValueChange={(price) => setFilter({ ...filter, price })} />
      </div>
      {samples && <p className="mb-5 text-sub text-label-2">Aperçu : ces projets sont des exemples, rien n’est publié ni vendu.</p>}
      {failed ? (
        <div className="flex flex-col items-center gap-3 py-24 text-center"><p className="text-label-2">{failed}</p><GlassButton size="sm" onClick={() => void load(0)}>Réessayer</GlassButton></div>
      ) : works && !works.length ? (
        <div className="flex flex-col items-center gap-3 py-24 text-center">
          <p className="text-label-2">{filter.query ? `Aucun projet pour « ${filter.query.trim()} »` : 'Aucun projet pour l’instant. Le premier pourrait être le tien.'}</p>
          {!filter.query && <GlassButton size="sm" onClick={onPublish}>Publier un projet</GlassButton>}
        </div>
      ) : (
        <ul className={GRID}>
          {works?.map((w) => (
            <Card
              key={w.id} title={w.title} detail={`${w.author.name} · ${Math.round(w.bpm)} BPM`} openLabel={`Voir ${w.title}, ${formatPrice(w.price)}`} onOpen={() => setShown(w)} onMenu={(e) => openMenu(e, [{ label: 'Voir', run: () => setShown(w) }, { label: 'Écouter un extrait', run: () => togglePreview(w.id, source(w)).catch((x) => fail('Pas d’extrait à écouter', x)) }, { label: `Tous les projets de ${w.author.name}`, run: () => setFilter({ query: w.author.name, price: 'all' }) }, '-', { label: w.author.id === me?.id ? 'Retirer ou gérer…' : 'Signaler…', run: () => setShown(w) }])}
              cover={<Cover className="h-[158px]" cover={w.cover} player={w.id} bpm={w.bpm} from={w.previewFrom} />}
              play={<PlayButton id={w.id} name={w.title} source={source(w)} />}
              badge={<span className="material rounded-full px-2.5 py-1 text-sub font-semibold tabular-nums">{w.owned ? 'Acheté' : formatPrice(w.price)}</span>}
            />
          ))}
        </ul>
      )}
      {more && !failed && <div className="flex justify-center pt-8"><GlassButton size="sm" onClick={() => void load(works?.length ?? 0)}>Afficher plus</GlassButton></div>}
      {shown && <WorkDialog work={shown} mine={shown.author.id === me?.id} onClose={() => setShown(null)} onGone={() => { setShown(null); void load(0) }} onDownloaded={onDownloaded} />}
    </>
  )
}

/** Après le paiement dans le navigateur, attend que Stripe confirme. */
async function paid(api: Community, work: Work, alive: () => boolean) {
  for (let i = 0; i < 200 && alive(); i++) {
    await new Promise((r) => setTimeout(r, 3_000))
    if (await api.bought(work).catch(() => false)) return true
  }
  return false
}

function WorkDialog({ work, mine, onClose, onGone, onDownloaded }: { work: Work; mine: boolean; onClose: () => void; onGone: () => void; onDownloaded: () => void }) {
  const [reporting, setReporting] = useState(false)
  const [reason, setReason] = useState('')
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => void (alive.current = false) }, [])
  const free = !work.price || work.owned || mine
  const get = async () => {
    try {
      const api = (await community())!
      if (!free) {
        if (!(await signIn())) throw new Cancelled()
        await openPage(await api.buy(work))
        tell('Termine le paiement dans ton navigateur', 'Gwerr télécharge le projet dès que c’est payé.')
        if (!(await paid(api, work, () => alive.current))) throw new Cancelled()
      }
      const path = await engine.keep(work.title, await api.download(work))
      onDownloaded()
      onClose()
      void openProject(path)
    } catch (e) {
      fail('Projet non récupéré', e)
      throw e
    }
  }
  const busy = useRef(false)
  const act = (what: (c: Community) => Promise<void>, done: string) => async () => {
    if (busy.current) return
    busy.current = true
    try {
      if (!(await signIn())) return
      await what((await community())!)
      say(done)
      onGone()
    } catch (e) {
      fail('Ça n’a pas marché', e)
    } finally {
      busy.current = false
    }
  }
  return (
    <GlassDialog open onOpenChange={(o: boolean) => !o && onClose()}>
      <GlassDialogContent className="w-[min(480px,calc(100vw-2rem))]!">
        <div className="relative overflow-hidden rounded-2xl">
          <Cover className="h-44" cover={work.cover} player={work.id} bpm={work.bpm} from={work.previewFrom} />
          <span className="absolute bottom-3 left-3"><PlayButton id={work.id} name={work.title} size={48} source={source(work)} /></span>
        </div>
        <GlassDialogTitle>{work.title}</GlassDialogTitle>
        <GlassDialogDescription>
          {work.author.name} · {lasts(work.seconds)} · {Math.round(work.bpm)} BPM · {ago(Date.parse(work.created))}{work.downloads > 0 && ` · ${work.downloads.toLocaleString('fr-FR')} téléchargement${work.downloads > 1 ? 's' : ''}`}
        </GlassDialogDescription>
        {work.description && <p className="text-left text-[13px] leading-[18px] whitespace-pre-line">{work.description}</p>}
        {reporting && (
          <textarea autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} rows={3} aria-label="Pourquoi signaler ce projet" placeholder="Par exemple : c’est mon morceau, publié sans mon accord." className="w-full resize-none rounded-xl bg-fill p-3 text-[13px] outline-none select-text placeholder:text-label-2" />
        )}
        <GlassDialogFooter>
          {reporting ? (
            <>
              <GlassButton size="lg" onClick={() => setReporting(false)}>Annuler</GlassButton>
              <GlassButton size="lg" disabled={reason.trim().length < 3} onClick={act((c) => c.report(work, reason.trim()), 'Merci, ton signalement est envoyé')}>Signaler</GlassButton>
            </>
          ) : (
            <>
              <GlassDialogClose>Fermer</GlassDialogClose>
              <GlassActionButton size="lg" material="tinted" className="bg-[#0a6fe8] text-white" pendingLabel={free ? 'Téléchargement…' : 'En attente…'} successLabel="Prêt" icon={<HugeiconsIcon icon={free ? Download04Icon : ShoppingBag01Icon} />} onAction={get}>{free ? 'Ouvrir dans Gwerr' : `Acheter ${formatPrice(work.price)}`}</GlassActionButton>
            </>
          )}
        </GlassDialogFooter>
        {!reporting && (
          <button type="button" onClick={mine ? act((c) => c.withdraw(work), 'Projet retiré de la communauté') : () => setReporting(true)} className="self-center rounded-full px-3 py-1 text-sub text-label-2 hover:bg-fill hover:text-label">
            {mine ? 'Retirer de la communauté' : 'Signaler ce projet'}
          </button>
        )}
      </GlassDialogContent>
    </GlassDialog>
  )
}
