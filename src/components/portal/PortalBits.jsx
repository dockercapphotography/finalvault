/* eslint-disable react-refresh/only-export-components */
import { MapPin } from 'lucide-react'
import { dayOf, mapsUrl, whenLine } from '../../utils/portalHome.js'

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL

// Small pieces the Client Portal pages share (v1.7.2): buttons, chips, the
// date tile, the session line and the map link.

export const btnPrimary = {
  background: 'var(--accent)', color: 'var(--accent-fg)', textDecoration: 'none',
  fontSize: 14, fontWeight: 600, padding: '8px 15px', borderRadius: 8, border: 'none',
  cursor: 'pointer', whiteSpace: 'nowrap', display: 'inline-block',
}

export function Chip({ tone = 'accent', children }) {
  const tones = {
    accent: ['var(--accent-soft)', 'var(--link)'],
    warn: ['var(--warning-subtle)', 'var(--warning)'],
    ok: ['var(--success-subtle)', 'var(--success)'],
    neutral: ['var(--surface-raised)', 'var(--text-secondary)'],
    bad: ['var(--danger-subtle)', 'var(--danger)'],
  }
  const [bg, fg] = tones[tone]
  return (
    <span style={{ background: bg, color: fg, fontSize: 12, fontWeight: 600, padding: '3px 9px', borderRadius: 999, whiteSpace: 'nowrap' }}>
      {children}
    </span>
  )
}

export function DateTile({ dateStr, size = 56 }) {
  const d = dayOf(dateStr)
  if (!d) return null
  return (
    <div className="flex flex-col items-center justify-center flex-shrink-0"
      style={{ width: size, height: size, borderRadius: 12, background: 'var(--accent-soft)', color: 'var(--link)' }}>
      <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase' }}>
        {d.toLocaleDateString('en-US', { month: 'short' })}
      </span>
      <span style={{ fontSize: size > 50 ? 22 : 18, fontWeight: 700, lineHeight: 1.1 }}>{d.getDate()}</span>
    </div>
  )
}

// The date and time, then the address with a pin. The address is a map link
// unless `link` is false (inside something that is already a link).
export function SessionWhen({ s, link = true, style }) {
  return (
    <div data-testid="session-when" style={style}>
      <p data-testid="session-when-line" style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>{whenLine(s)}</p>
      {s.location && (
        <p className="flex items-start gap-1.5" style={{ margin: '3px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
          <MapPin size={14} style={{ flexShrink: 0, marginTop: 2 }} />
          <span style={{ minWidth: 0 }}>{link ? <Place location={s.location} /> : s.location}</span>
        </p>
      )}
    </div>
  )
}

export function Place({ location }) {
  const href = mapsUrl(location)
  if (!href) return <span>{location}</span>
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" data-testid="session-place-link"
      style={{ color: 'var(--link)', textDecoration: 'underline', textUnderlineOffset: 2 }}>
      {location}
    </a>
  )
}

export function coverUrl(g) {
  return `${WORKER_URL}/preview/${encodeURIComponent(g.cover_r2_key)}?share_token=${g.share_token}`
}
