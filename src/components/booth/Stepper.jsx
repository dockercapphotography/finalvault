import { Minus, Plus } from 'lucide-react'
import { IconButton } from '../tools/controls.jsx'

export default function Stepper({ value, min, max, onChange, label, testId }) {
  return (
    <span className="inline-grid items-center text-center rounded-lg" style={{ gridTemplateColumns: '34px 30px 34px', background: 'var(--surface-raised)' }}>
      <IconButton icon={Minus} iconSize={14} size={34} label={`Fewer ${label}`} disabled={value <= min} onClick={() => onChange(value - 1)} />
      <b className="text-sm font-semibold" aria-live="polite" data-testid={testId}>{value}</b>
      <IconButton icon={Plus} iconSize={14} size={34} label={`More ${label}`} disabled={value >= max} onClick={() => onChange(value + 1)} />
    </span>
  )
}
