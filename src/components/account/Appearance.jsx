import { Monitor, Moon, Sun } from 'lucide-react'
import SettingsSection from '../ui/SettingsSection.jsx'
import { setTheme, useTheme } from '../../utils/theme.js'

const LIGHT = ['#ffffff', '#111827', '#e9ebef'], DARK = ['#16181c', '#f1f2f4', '#2b2f36']
const CHOICES = [['auto', 'Same as this device', Monitor, [LIGHT, DARK]], ['light', 'Light', Sun, [LIGHT]], ['dark', 'Dark', Moon, [DARK]]]

// Light or dark, on the Account page (utils/theme.js).
export default function Appearance() {
  const theme = useTheme()
  return (
    <SettingsSection title="Appearance">
      <div style={{ background: 'var(--surface)' }}>
        <div role="radiogroup" aria-label="Appearance" className="grid grid-cols-3 items-start gap-3 sm:gap-5 p-5">
          {CHOICES.map(([id, label, Icon, looks]) => {
            const on = theme === id
            return (
              <button key={id} type="button" role="radio" aria-checked={on} onClick={() => setTheme(id)} data-testid={`theme-${id}`} className="min-w-0 text-sm" style={{ padding: 0, border: 'none', background: 'none', color: 'var(--text)', fontWeight: on ? 600 : 500, cursor: 'pointer' }}>
                <span aria-hidden="true" className="flex overflow-hidden rounded-xl h-20 sm:h-28" style={{ boxShadow: on ? '0 0 0 2px var(--surface), 0 0 0 4px var(--accent)' : '0 0 0 1px var(--border-strong)' }}>
                  {looks.map(([bg, line, block]) => <span key={bg} className="flex-1 flex flex-col gap-1.5 p-2.5 sm:p-3.5" style={{ background: bg }}><span style={{ width: '56%', height: 8, borderRadius: 3, background: line }} /><span className="flex-1" style={{ borderRadius: 6, background: block }} /></span>)}
                </span>
                <span className="flex items-center justify-center gap-1.5 mt-3"><Icon size={15} className="shrink-0 hidden sm:block" />{label}</span>
              </button>
            )
          })}
        </div>
        <p className="text-sm px-5 pb-4" style={{ margin: 0, color: 'var(--text-secondary)' }}>Only for you, on this device. Your clients keep the look you chose for them.</p>
      </div>
    </SettingsSection>
  )
}
