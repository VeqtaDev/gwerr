import { PauseIcon, PlayIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react'
import type { Cover as CoverData } from '@/community/api'
import { previewTime, togglePreview, usePlayer } from '@/lib/player'
import { fail } from '@/lib/say'

/** Un projet en miniature : son arrangement, ses couleurs. La tête de lecture suit l'extrait. */
export function Cover({ cover, player, bpm, from, className = '' }: { cover: CoverData; player?: string; bpm: number; from: number; className?: string }) {
  const head = useRef<SVGRectElement>(null)
  const on = usePlayer((s) => s.key === player && !s.loading)
  useEffect(() => {
    if (!on) return
    let id = 0
    const move = () => {
      const at = Math.min(1, ((from + previewTime()) * bpm) / 60 / cover.beats)
      head.current?.setAttribute('x', String(at * 100))
      id = requestAnimationFrame(move)
    }
    move()
    return () => cancelAnimationFrame(id)
  }, [on, bpm, from, cover.beats])
  const rows = Math.max(3, cover.tracks.length)
  const h = 100 / rows
  return (
    <div aria-hidden className={`relative overflow-hidden bg-panel ${className}`}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-x-3 inset-y-3 h-[calc(100%-24px)] w-[calc(100%-24px)] overflow-visible">
        {cover.tracks.map((t, i) => (
          <g key={i} style={{ fill: `var(--${t.color})` }}>
            {t.clips.map(([start, length], k) => <rect key={k} x={(start / cover.beats) * 100} width={Math.max(0.5, (length / cover.beats) * 100 - 0.6)} y={i * h + h * 0.14} height={h * 0.72} rx={0.8} ry={1.6} opacity={0.82} />)}
          </g>
        ))}
        {on && <rect ref={head} y={-6} width={0.7} height={112} className="fill-[var(--label)]" />}
      </svg>
    </div>
  )
}

/** Le bouton d'écoute posé sur une miniature. Contenu, donc mat : le verre reste à la navigation (HIG, Materials). */
export function PlayButton({ id, name, source, size = 40 }: { id: string; name: string; source: () => Promise<ArrayBuffer | string>; size?: number }) {
  const on = usePlayer((s) => s.key === id)
  const playing = usePlayer((s) => s.key === id && s.playing)
  return (
    <button
      type="button" aria-label={playing ? `Arrêter ${name}` : `Écouter ${name}`} aria-pressed={on}
      onClick={(e) => { e.stopPropagation(); void togglePreview(id, source).catch((e) => fail('Pas d’extrait à écouter', e)) }}
      className="material grid shrink-0 place-items-center rounded-full transition-[scale] duration-150 hover:scale-105 active:scale-95" style={{ width: size, height: size }}
    >
      <HugeiconsIcon icon={playing ? PauseIcon : PlayIcon} size={size * 0.42} strokeWidth={2.2} fill="currentColor" />
    </button>
  )
}

/** Une carte : toute la surface ouvre, le bouton d'écoute reste à part. */
export function Card({ cover, title, detail, badge, play, onOpen, onMenu, openLabel }: { cover: ReactNode; title: string; detail: ReactNode; badge?: ReactNode; play?: ReactNode; onOpen: () => void; onMenu?: (e: MouseEvent) => void; openLabel: string }) {
  return (
    <li onContextMenu={onMenu} className="group relative flex flex-col">
      <button type="button" onClick={onOpen} aria-label={openLabel} className="rounded-2xl text-left transition-[scale] duration-200 active:scale-[0.985]">
        <div className="relative overflow-hidden rounded-2xl shadow-[inset_0_0_0_0.5px_var(--separator)]">{cover}</div>
        <span className="mt-2.5 block truncate px-1 text-head font-semibold">{title}</span>
        <span className="mt-0.5 block truncate px-1 text-label-2">{detail}</span>
      </button>
      {badge && <span className="pointer-events-none absolute top-2.5 right-2.5">{badge}</span>}
      {play && <span className="absolute top-[106px] left-3">{play}</span>}
    </li>
  )
}
