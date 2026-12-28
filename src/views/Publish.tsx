import { useEffect, useState } from 'react'
import { Cancelled, explain } from '@/lib/explain'
import { done, fail } from '@/lib/say'
import { GlassActionButton, GlassButton, GlassTabs } from '@/components/liquid-glass'
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from '@/components/liquid-glass/glass-dialog'
import { formatPrice } from '@/community/api'
import { community, refreshAccount, signIn, useAccount } from '@/community'
import { engine } from '@/lib/engine'
import { openPage } from '@/lib/open'
import { saveProject } from '@/project/actions'
import { plugsOf } from '@/project/plugs'
import { useStore } from '@/project/store'
import type { Mine } from './Home'

const FIELD = 'w-full rounded-xl bg-fill px-3 text-[13px] outline-none select-text placeholder:text-label-2 focus:outline-2 focus:outline-[var(--focus)]'
const MODES = [{ value: 'free' as const, label: 'Donner' }, { value: 'sell' as const, label: 'Vendre' }]

export function PublishDialog({ mine, open, onClose }: { mine: Mine; open: boolean; onClose: () => void }) {
  const [title, setTitle] = useState(mine.project.name)
  const [description, setDescription] = useState('')
  const [mode, setMode] = useState<'free' | 'sell'>('free')
  const [price, setPrice] = useState('5')
  const [rights, setRights] = useState(false)
  const plugins = [...new Set(plugsOf(mine.project).map((p) => p.name))]
  const here = useStore((s) => s.path === mine.path)
  const [ready, setReady] = useState<boolean | null>(null)
  const euros = mode === 'free' ? 0 : Number.parseFloat(price.replace(',', '.'))
  const priced = mode === 'free' || (euros >= 1 && euros <= 500)
  // Relu au retour du navigateur : l'inscription chez Stripe vient peut-être de finir.
  useEffect(() => {
    if (mode !== 'sell' || !open) return
    const check = () => void community().then(async (c) => setReady(useAccount.getState().me ? await c!.canSell() : false)).catch(() => setReady(false))
    check()
    window.addEventListener('focus', check)
    return () => window.removeEventListener('focus', check)
  }, [mode, open])
  const sellerPage = async () => {
    try {
      if (await signIn()) await openPage(await (await community())!.sellerPage())
    } catch (e) {
      fail('Page de vendeur indisponible', e)
    }
  }
  const publish = async () => {
    try {
      if (!(await signIn())) throw new Cancelled()
      // L'extrait doit faire entendre les plugins : on le refait, même si l'ouverture de leurs copies prend un moment.
      if (plugins.length && here && !(await saveProject(false, true))) throw new Cancelled()
      const [file, preview] = await Promise.all([engine.bytes(mine.path), engine.preview(mine.path)])
      await (await community())!.publish({ title: title.trim(), description: description.trim(), price: euros, project: mine.project, previewFrom: mine.from, file, preview })
      done('Projet publié', { description: 'Il est maintenant dans la communauté.' })
      onClose()
    } catch (e) {
      fail('Publication impossible', e)
      throw e
    }
  }
  if (!open)
    return (
      <GlassDialog open onOpenChange={(o: boolean) => !o && onClose()}>
        <GlassDialogContent>
          <GlassDialogTitle>La communauté n’est pas encore ouverte</GlassDialogTitle>
          <GlassDialogDescription>Tu pourras publier « {mine.project.name} » dès son ouverture. En attendant, tu peux envoyer son fichier .gwerr à qui tu veux : il contient tous ses sons.</GlassDialogDescription>
          <GlassDialogFooter><GlassDialogClose variant="solid">Compris</GlassDialogClose></GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    )
  return (
    <GlassDialog open onOpenChange={(o: boolean) => !o && onClose()}>
      <GlassDialogContent className="w-[min(440px,calc(100vw-2rem))]!">
        <GlassDialogTitle>Publier dans la communauté</GlassDialogTitle>
        <GlassDialogDescription>Tout le monde pourra écouter un extrait de 20 secondes. Le projet complet, sons compris, ira à ceux qui le téléchargent.</GlassDialogDescription>
        <div className="flex flex-col gap-3 text-left">
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} aria-label="Titre" placeholder="Titre" className={`${FIELD} h-10`} />
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} rows={3} aria-label="Description" placeholder="Description (facultatif)" className={`${FIELD} resize-none py-2.5`} />
          <div className="flex h-10 items-center justify-between">
            <GlassTabs size="sm" aria-label="Donner ou vendre" options={MODES} value={mode} onValueChange={setMode} />
            {mode === 'sell' && (
              <label className="flex items-center gap-1.5 text-[13px]"><input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" aria-label="Prix en euros" aria-invalid={!priced} className={`${FIELD} h-9 w-20! text-right tabular-nums ${priced ? '' : 'outline-2! outline-[var(--red)]!'}`} />€</label>
            )}
          </div>
          {mode === 'sell' && !priced && <p role="alert" className="text-sub">Choisis un prix entre 1 € et 500 €.</p>}
          {mode === 'sell' && ready === false && (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-fill p-3">
              <p className="text-sub">Pour être payé, vérifie ton identité chez Stripe. Gwerr ne voit ni tes papiers ni ton compte bancaire.</p>
              <GlassButton size="sm" className="shrink-0" onClick={() => void sellerPage()}>Continuer</GlassButton>
            </div>
          )}
          {plugins.length > 0 && <p className="rounded-xl bg-fill p-3 text-sub">Pour l’entendre en entier, il faudra aussi {plugins.length > 1 ? 'ces plugins' : 'ce plugin'} : {plugins.slice(0, 6).join(', ')}{plugins.length > 6 ? '…' : '.'}{!here && ' Ouvre d’abord le projet si tu veux que l’extrait les fasse entendre.'}</p>}
          <label className="flex items-start gap-2.5 text-[13px]">
            <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} className="mt-0.5 size-4 accent-[var(--accent)]" />
            J’ai composé ce projet, ou j’ai le droit de partager tous ses sons.
          </label>
        </div>
        <GlassDialogFooter>
          <GlassDialogClose>Annuler</GlassDialogClose>
          <GlassActionButton size="lg" material="tinted" className="bg-[#0a6fe8] text-white" pendingLabel="Envoi…" successLabel="Publié" disabled={!title.trim() || !rights || !priced || (mode === 'sell' && !ready)} onAction={publish}>{euros && priced ? `Vendre ${formatPrice(euros)}` : 'Publier'}</GlassActionButton>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}

/** Connexion par code : adresse, code reçu, puis un nom la première fois. */
export function SignInDialog() {
  const asking = useAccount((s) => s.asking)
  const me = useAccount((s) => s.me)
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  if (!asking) return null
  const step = me ? 'name' : sent ? 'code' : 'email'
  const close = (done: typeof me) => {
    asking(done)
    useAccount.setState({ asking: null })
    setSent(false); setCode(''); setProblem('')
  }
  const next = async () => {
    setBusy(true)
    setProblem('')
    try {
      const c = (await community())!
      if (step === 'email') { await c.sendCode(email.trim()); setSent(true) }
      else {
        const who = step === 'code' ? await c.verify(email.trim(), code.trim()) : await c.setName(name.trim())
        useAccount.setState({ me: who })
        if (who.name) close(who)
      }
    } catch (e) {
      setProblem(explain(e))
      void refreshAccount().catch(() => {})
    } finally {
      setBusy(false)
    }
  }
  const COPY = {
    email: ['Se connecter', 'Entre ton adresse e-mail : tu recevras un code. Pas de mot de passe à retenir.', 'Recevoir un code'],
    code: ['Entre ton code', `Il vient d’être envoyé à ${email.trim()}.`, 'Continuer'],
    name: ['Choisis ton nom', 'C’est sous ce nom que la communauté te verra. Ton adresse reste privée.', 'Terminer'],
  }[step]
  const field = { email: [email, setEmail, 'email', 'Adresse e-mail', 'toi@exemple.fr', 120], code: [code, setCode, 'one-time-code', 'Code à six chiffres', '000000', 6], name: [name, setName, 'nickname', 'Nom public', 'Ton nom d’artiste', 30] }[step] as [string, (v: string) => void, string, string, string, number]
  const valid = step === 'email' ? /^\S+@\S+\.\S+$/.test(email.trim()) : step === 'code' ? /^\d{6}$/.test(code.trim()) : name.trim().length >= 2
  return (
    <GlassDialog open onOpenChange={(o: boolean) => !o && close(null)}>
      <GlassDialogContent>
        <GlassDialogTitle>{COPY[0]}</GlassDialogTitle>
        <GlassDialogDescription>{COPY[1]}</GlassDialogDescription>
        <form id="connexion" onSubmit={(e) => { e.preventDefault(); if (valid && !busy) void next() }}>
          <input key={step} autoFocus value={field[0]} onChange={(e) => field[1](e.target.value)} autoComplete={field[2]} inputMode={step === 'code' ? 'numeric' : step === 'email' ? 'email' : 'text'} aria-label={field[3]} placeholder={field[4]} maxLength={field[5]} className={`${FIELD} h-11 text-center text-[15px]! ${step === 'code' ? 'tracking-[0.3em] tabular-nums' : ''}`} />
          {problem && <p role="alert" className="mt-2 text-center text-[13px] text-[var(--red)]">{problem}</p>}
        </form>
        <GlassDialogFooter>
          <GlassDialogClose>Annuler</GlassDialogClose>
          <GlassButton size="lg" material="tinted" className="bg-[#0a6fe8] text-white" type="submit" form="connexion" disabled={!valid || busy}>{busy ? 'Un instant…' : COPY[2]}</GlassButton>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}
