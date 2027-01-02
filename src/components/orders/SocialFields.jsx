import { useRef, useState } from 'react'
import { ChevronDown, Plus, X } from 'lucide-react'
import PortalMenu from '../ui/PortalMenu.jsx'
import SocialIcon from '../ui/SocialIcon.jsx'
import { ACCENT, BAD, EDGE, LINE, MUTED, PAPER, TEXT, textButton } from './publicStyle.jsx'
import { cleanName, platformOf, platformsOf } from '../../utils/socials.js'

// Someone's social media: for each one the platform and the name there. For
// customers on a questionnaire, and with app for the photographer, on a client.
//   value     : [{ platform, name }], read once; the fields keep what is typed
//   platforms : ids to choose from
//   onChange  : gets the cleaned list, without empty fields
const MAX = 10

export default function SocialFields({ value = [], platforms, onChange, app = false, bad, labelledBy }) {
  const list = platformsOf(platforms)
  const next = useRef(0)
  const make = (platform, text = '') => ({ key: next.current++, platform, text })
  const [rows, setRows] = useState(() => (value.length ? value.map(s => make(s.platform, s.name)) : [make(list[0].id)]))
  function change(made) {
    setRows(made)
    onChange(made.map(r => ({ platform: r.platform, name: cleanName(r.platform, r.text) })).filter(s => s.name))
  }
  const patch = (key, fields) => change(rows.map(r => (r.key === key ? { ...r, ...fields } : r)))
  const free = list.find(p => !rows.some(r => r.platform === p.id)) || list[0]
  const line = app ? 'var(--border)' : bad ? BAD : EDGE, size = app ? 40 : 48, font = app ? 14 : 16
  const icon = { color: app ? 'var(--text-muted)' : MUTED }

  return (
    <div role="group" aria-labelledby={labelledBy} aria-label={labelledBy ? undefined : 'Social media'} className="flex flex-col gap-2" style={{ marginTop: 6 }} data-testid="social-fields">
      {rows.map((r, i) => {
        const p = platformOf(r.platform), name = `${p.label}${rows.filter(x => x.platform === r.platform).length > 1 ? `, number ${i + 1}` : ''}`
        // A platform that isn't offered any more stays on the ones that have it.
        const choices = list.some(x => x.id === p.id) ? list : [...list, p]
        return (
          <div key={r.key} className="flex items-center gap-1" data-testid="social-row">
            <div className="fv-social flex flex-1 min-w-0 items-stretch overflow-hidden" style={{ height: size, boxSizing: 'border-box', border: `1px solid ${line}`, borderRadius: app ? 8 : 10, background: app ? 'var(--bg-subtle)' : PAPER, color: app ? 'var(--text)' : TEXT }}>
              {app ? (
                <span className="relative flex items-center shrink-0" style={{ width: 140, borderRight: `1px solid ${line}` }}>
                  <SocialIcon platform={r.platform} size={16} style={{ position: 'absolute', left: 12, pointerEvents: 'none' }} />
                  <select value={r.platform} onChange={e => patch(r.key, { platform: e.target.value })} aria-label="Platform" className="w-full h-full" style={{ padding: '0 28px 0 38px', border: 'none', background: 'none', color: 'inherit', font: 'inherit', fontSize: font, appearance: 'none', cursor: 'pointer' }}>{choices.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
                  <ChevronDown size={14} style={{ ...icon, position: 'absolute', right: 10, pointerEvents: 'none' }} />
                </span>
              ) : (
                <PortalMenu mobileList width={190} triggerLabel={`Platform: ${p.label}`} triggerTestId="social-platform" triggerClassName="flex items-center justify-center gap-1.5 shrink-0" triggerStyle={{ width: 66, borderRight: `1px solid ${LINE}`, background: 'color-mix(in srgb, currentColor 5%, transparent)', cursor: 'pointer' }}
                  trigger={<><SocialIcon platform={r.platform} size={21} /><ChevronDown size={14} style={icon} /></>}
                  items={choices.map(x => ({ key: x.id, label: x.label, icon: <SocialIcon platform={x.id} size={18} style={{ color: 'var(--text)' }} />, selected: x.id === r.platform, onClick: () => patch(r.key, { platform: x.id }) }))} />
              )}
              <label className="flex flex-1 min-w-0 items-center" style={{ paddingLeft: 12 }}>
                {p.at && <span aria-hidden="true" style={icon}>@</span>}
                <input value={r.text} aria-label={`${name} name`} aria-invalid={bad || undefined} placeholder={p.hint || 'yourname'} maxLength={300} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} inputMode={r.platform === 'website' ? 'url' : 'text'}
                  onChange={e => patch(r.key, { text: e.target.value })} onBlur={() => patch(r.key, { text: cleanName(r.platform, r.text) })}
                  className="flex-1 min-w-0 h-full" style={{ padding: '0 12px 0 0', border: 'none', outline: 'none', background: 'none', color: 'inherit', font: 'inherit', fontSize: font }} />
              </label>
            </div>
            {(rows.length > 1 || r.text) && <button type="button" aria-label={`Remove ${name}`} onClick={() => change(rows.length > 1 ? rows.filter(x => x.key !== r.key) : [make(r.platform)])} className="flex items-center justify-center shrink-0" style={{ width: 40, height: 44, padding: 0, background: 'none', border: 'none', cursor: 'pointer', ...icon }}><X size={18} /></button>}
          </div>
        )
      })}
      {rows.length < MAX && rows.some(r => r.text) && <button type="button" onClick={() => setRows([...rows, make(free.id)])} className="inline-flex items-center gap-2 self-start" style={app ? { minHeight: 36, padding: 0, background: 'none', border: 'none', color: 'var(--accent-ink, var(--accent))', fontSize: 14, fontWeight: 500, cursor: 'pointer' } : { ...textButton, color: ACCENT }}><Plus size={app ? 15 : 17} />Add another</button>}
      <style>{'.fv-social:focus-within { box-shadow: 0 0 0 1px var(--pc-accent, #6366f1); border-color: var(--pc-accent, #6366f1) !important }'}</style>
    </div>
  )
}
