import type { ReactNode } from 'react'
import type { Clip, Sound, Wave } from '@/project/types'

/** Muet, Solo : la lettre et le remplissage changent, jamais la couleur seule. */
export function StateButton({ on, onToggle, label, color, children }: { on: boolean; onToggle: () => void; label: string; color: string; children: ReactNode }) {
  return (
    <button
      type="button" aria-pressed={on} aria-label={label} title={label} onClick={(e) => { e.stopPropagation(); onToggle() }}
      className={`grid size-6 shrink-0 place-items-center rounded-full text-sub font-semibold ${on ? '' : 'bg-fill text-label-2 hover:bg-fill-strong'}`}
      style={on ? { background: color, color: '#1d1d1f' } : undefined}
    >
      {children}
    </button>
  )
}

const WAVES: Record<Wave, string> = { sine: 'M2 8c2.2-8 5-8 6 0s3.8 8 6 0', triangle: 'M2 8l3-5 6 10 3-5', saw: 'M2 12.5 8 3.5v9l6-9v9', square: 'M2 12.5v-9h6v9h6v-9' }
export const WAVE_LABELS: Record<Wave, string> = { sine: 'Sinus', triangle: 'Triangle', saw: 'Dent de scie', square: 'Carré' }
export const WaveIcon = ({ wave }: { wave: Wave }) => (
  <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={WAVES[wave]} />
  </svg>
)

/** Forme d'onde d'un clip, étirée à sa largeur. */
export function Waveform({ sound, from, to }: { sound: Sound; from: number; to: number }) {
  const peaks = sound.peaks
  const a = Math.floor((from / sound.seconds) * peaks.length)
  const b = Math.min(peaks.length, Math.ceil((to / sound.seconds) * peaks.length))
  const part = peaks.slice(a, b)
  const top = part.map((p, i) => `${i} ${(50 - p * 48).toFixed(1)}`)
  const bottom = part.map((p, i) => `${i} ${(50 + p * 48).toFixed(1)}`).reverse()
  return (
    <svg aria-hidden viewBox={`0 0 ${Math.max(1, part.length - 1)} 100`} preserveAspectRatio="none" className="absolute inset-0 size-full" fill="currentColor">
      {part.length > 1 && <path d={`M${top.join('L')}L${bottom.join('L')}Z`} />}
    </svg>
  )
}

/** Les notes d'un clip en miniature, motif répété compris. */
export function NotesPreview({ clip }: { clip: Clip }) {
  if (!clip.notes.length) return null
  const pitches = clip.notes.map((n) => n.pitch)
  const lo = Math.min(...pitches)
  const span = Math.max(6, Math.max(...pitches) - lo + 1)
  const pattern = clip.pattern || clip.length
  const h = 100 / span
  let d = ''
  for (let base = -clip.offset; base < clip.length; base += pattern)
    for (const n of clip.notes) {
      const x = Math.max(0, base + n.start)
      const end = Math.min(clip.length, base + n.start + n.length)
      if (n.start < pattern && end > x) d += `M${x.toFixed(3)} ${(100 - (n.pitch - lo + 0.5) * h).toFixed(2)}H${Math.max(x + 0.08, end - 0.04).toFixed(3)}`
    }
  return (
    <svg aria-hidden viewBox={`0 0 ${clip.length} 100`} preserveAspectRatio="none" className="absolute inset-0 size-full" stroke="currentColor" strokeWidth={Math.min(h * 0.72, 12)}>
      <path d={d} />
    </svg>
  )
}

export const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section aria-label={title} className="flex flex-col gap-3 border-t border-separator px-4 py-4">
    <h3 className="text-body font-semibold">{title}</h3>
    {children}
  </section>
)
