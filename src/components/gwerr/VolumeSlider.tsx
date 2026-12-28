import { RangeSlider } from '@/components/liquid-glass/controls/RangeSlider'
import { formatDb, gainToTravel, travelToGain } from '@/project/types'
import { valueMenu } from './value-menu'

/** Un volume couché. Clic droit : une valeur précise, 0 dB, ou sa courbe. */
export function VolumeSlider({ label, gain, onChange, onCurve }: { label: string; gain: number; onChange: (gain: number) => void; onCurve?: () => void }) {
  const menu = { label, value: gainToTravel(gain), format: (t: number) => formatDb(travelToGain(t)), range: { min: 0, max: 1 }, reset: gainToTravel(1), onChange: (t: number) => onChange(travelToGain(t)), onCurve }
  return (
    <div onContextMenu={(e) => valueMenu(e, menu)}>
      <RangeSlider label={label} size="sm" showValue={false} color="#1f86f5" min={0} max={100} step={0.1} value={gainToTravel(gain) * 100} onChange={(v) => onChange(travelToGain(v / 100))} />
    </div>
  )
}
