import { useState } from 'react'
import { clamp } from '@/project/types'
import { fromTravel, toTravel, useScrub, type Range } from './scrub'
import { valueMenu } from './value-menu'

type Props = Range & { label: string; value: number; onChange: (v: number) => void; format: (v: number) => string; reset?: number; showLabel?: boolean; distance?: number; className?: string }

/** Valeur précise : on la glisse, on la tape après un double-clic (ou Entrée), on l'ajuste aux flèches. */
export function NumberField({ label, value, onChange, format, showLabel = true, distance = 200, className = '', reset, ...range }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  const travel = toTravel(value, range)
  const scrub = useScrub({ travel, onTravel: (t) => onChange(fromTravel(t, range)), distance, key: range.step ? range.step / (range.max - range.min) : 0.02 })
  const commit = () => {
    const typed = Number.parseFloat((draft ?? '').replace(',', '.').replace('−', '-'))
    if (Number.isFinite(typed)) onChange(clamp(typed, range.min, range.max))
    setDraft(null)
  }
  return (
    <div className={`flex min-w-0 flex-col items-center gap-0.5 ${className}`}>
      {draft === null ? (
        <button
          type="button" role="slider" aria-label={label} aria-valuemin={range.min} aria-valuemax={range.max} aria-valuenow={value} aria-valuetext={format(value)}
          title={`${label} : glisser, ou double-cliquer pour taper`}
          className="touch-none truncate rounded-md px-1 tabular-nums hover:bg-fill"
          {...scrub}
          onContextMenu={(e) => valueMenu(e, { label, value, format, range, reset, onChange })}
          onDoubleClick={() => setDraft(String(Number(value.toFixed(3))))}
          onKeyDown={(e) => (e.key === 'Enter' ? setDraft(String(Number(value.toFixed(3)))) : scrub.onKeyDown(e))}
        >
          {format(value)}
        </button>
      ) : (
        <input
          autoFocus aria-label={label} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onFocus={(e) => e.target.select()}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') commit(); if (e.key === 'Escape') setDraft(null) }}
          className="w-14 rounded-md bg-fill px-1 text-center tabular-nums outline-none"
        />
      )}
      {showLabel && <span className="max-w-full truncate text-sub text-label-2">{label}</span>}
    </div>
  )
}
