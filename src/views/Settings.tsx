import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { GlassTabs } from '@/components/liquid-glass'
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from '@/components/liquid-glass/glass-dialog'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { engine, type AudioSettings, type Devices } from '@/lib/engine'
import { set, useStore } from '@/project/store'
import { mac } from '@/lib/mac'

export const change = (patch: Partial<AudioSettings>) => set((s) => ({ audio: { ...s.audio, ...patch } }))

/** Les appareils branchés, relus pendant qu'on les regarde : on peut brancher sa carte sans fermer. */
export function useDevices(active = true) {
  const [devices, setDevices] = useState<Devices | null>(null)
  const refresh = useCallback(() => void engine.devices().then(setDevices).catch((e) => console.warn(e)), [])
  useEffect(() => {
    if (!active) return
    refresh()
    const id = setInterval(refresh, 2_500)
    return () => clearInterval(id)
  }, [active, refresh])
  return devices
}

const Row = ({ label, children, note }: { label: string; children: ReactNode; note?: ReactNode }) => (
  <div className="flex flex-col gap-1">
    <div className="flex min-h-9 items-center justify-between gap-4 text-[13px]"><span className="shrink-0 opacity-70">{label}</span>{children}</div>
    {note && <p className="text-sub opacity-65">{note}</p>}
  </div>
)
const NONE = '-'
/** Un appareil choisi puis débranché reste affiché : le choix n'est pas perdu. */
const options = (names: string[], current: string | null, none: string) =>
  [{ value: NONE, label: none }, ...[...new Set(current ? [...names, current] : names)].map((value) => ({ value, label: names.includes(value) ? value : `${value} (débranché)` }))]

const BUFFERS = [{ value: '0', label: 'Auto' }, { value: '128', label: '128' }, { value: '256', label: '256' }, { value: '512', label: '512' }]

export function Settings() {
  const open = useStore((s) => s.settings)
  const audio = useStore((s) => s.audio)
  const devices = useDevices(open)
  const drivers = devices?.drivers ?? []
  const asio = drivers.some((d) => d.name === 'ASIO')
  const driver = drivers.find((d) => d.name === (audio.driver ?? 'WASAPI')) ?? drivers[0]
  const pick = (key: 'output' | 'input') => (v: string | null) => change({ [key]: !v || v === NONE ? null : v })
  return (
    <GlassDialog open={open} onOpenChange={(settings: boolean) => set({ settings })}>
      <GlassDialogContent className="w-[min(440px,calc(100vw-2rem))]!">
        <GlassDialogTitle>Audio et MIDI</GlassDialogTitle>
        <GlassDialogDescription>Ta carte son, ta guitare, ton micro et tes claviers.</GlassDialogDescription>
        <div className="flex flex-col gap-1.5 py-1 text-left">
          <Row label="Pilote" note={asio || mac ? undefined : 'ASIO n’est pas inclus dans cette version de Gwerr. Une Focusrite marche déjà avec le pilote Windows.'}>
            <GlassTabs size="sm" aria-label="Pilote audio" options={drivers.map((d) => ({ value: d.name, label: d.name === 'WASAPI' ? 'Windows' : d.name }))} value={driver?.name ?? null} onValueChange={(name) => change({ driver: name === 'WASAPI' ? null : name, input: null, output: null })} />
          </Row>
          <div className="grid grid-cols-2 gap-3 py-1.5">
          <GlassSelect label="Sortie" className="w-full" options={options(driver?.outputs ?? [], audio.output, mac ? 'Celle du Mac' : 'Celle de Windows')} value={audio.output ?? NONE} onValueChange={pick('output')} />
          <GlassSelect label="Entrée" className="w-full" options={options(driver?.inputs ?? [], audio.input, 'Aucune')} value={audio.input ?? NONE} onValueChange={pick('input')} />
          </div>
          <Row label="Tampon" note={devices ? `${(devices.rate / 1000).toLocaleString('fr-FR')} kHz${devices.latency > 0 ? `, retard mesuré ${Math.round(devices.latency * 1000)} ms` : ''}. Plus petit : moins de retard, mais des craquements si l’ordinateur peine.` : undefined}>
            <GlassTabs size="sm" aria-label="Taille du tampon" options={BUFFERS} value={String(audio.buffer ?? 0)} onValueChange={(v) => change({ buffer: Number(v) || null })} />
          </Row>
          <Row label="Claviers MIDI" note={devices?.keyboards.length ? 'Ils jouent la piste choisie.' : 'Branche un clavier : il sera reconnu tout seul.'}>
            <span className="min-w-0 truncate font-medium">{devices?.keyboards.join(', ') || 'Aucun'}</span>
          </Row>
          {devices?.problem && <p role="alert" className="rounded-xl bg-[color-mix(in_srgb,var(--orange)_18%,transparent)] px-3 py-2 text-[13px]">{devices.problem}</p>}
        </div>
        <GlassDialogFooter><GlassDialogClose variant="solid">Terminé</GlassDialogClose></GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}
