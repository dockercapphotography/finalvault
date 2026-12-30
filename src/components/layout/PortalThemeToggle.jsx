import { Monitor, Sun, Moon } from 'lucide-react'
import { usePortalTheme } from '../../hooks/usePortalTheme.js'

// Auto / Light / Dark switch for the Client Portal. Auto follows the
// device. compact hides the words (icons only).
const OPTIONS = [
  { id: 'auto', label: 'Auto', Icon: Monitor },
  { id: 'light', label: 'Light', Icon: Sun },
  { id: 'dark', label: 'Dark', Icon: Moon },
]

export default function PortalThemeToggle({ compact = false }) {
  const { mode, setMode } = usePortalTheme()
  return (
    <div role="radiogroup" aria-label="Appearance" className="flex gap-0.5 p-0.5 rounded-[10px]"
      style={{ background: 'var(--surface-raised)', border: '1px solid var(--border)' }}>
      {OPTIONS.map(({ id, label, Icon }) => {
        const on = mode === id
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={label}
            data-testid={`portal-theme-${id}`}
            onClick={() => setMode(id)}
            className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold"
            style={{
              background: on ? 'var(--accent-soft)' : 'transparent',
              color: on ? 'var(--link)' : 'var(--text-secondary)',
            }}
          >
            <Icon size={14} />
            {!compact && label}
          </button>
        )
      })}
    </div>
  )
}
