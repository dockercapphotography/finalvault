import { Download, Lock } from 'lucide-react'

// Downloads on/off for one set, beside its name where sets are set up (a
// gallery template's default sets, New Gallery's sets). v1.7.0 (sql/145):
// a set with downloads off can be viewed by clients but not downloaded.
export default function SetDownloadsToggle({ allowed, onChange, setName }) {
  return (
    <button type="button" onClick={() => onChange(!allowed)} aria-pressed={!allowed}
      aria-label={`${setName || 'Set'}: downloads ${allowed ? 'on' : 'off'}`}
      title={allowed ? 'Clients can download these photos. Click to turn off.' : 'View only: clients can’t download these photos. Click to allow.'}
      data-testid="set-downloads-toggle"
      className="flex items-center gap-1 text-xs font-medium rounded-lg px-2 py-1.5 shrink-0"
      style={{
        cursor: 'pointer',
        border: `1px solid ${allowed ? 'var(--border)' : 'rgba(217,119,6,0.4)'}`,
        background: allowed ? 'var(--bg-subtle)' : 'rgba(217,119,6,0.08)',
        color: allowed ? 'var(--text-muted)' : 'var(--ink-amber, #b45309)',
      }}>
      {allowed ? <Download size={12} /> : <Lock size={12} />}
      {allowed ? 'Downloads' : 'View only'}
    </button>
  )
}
