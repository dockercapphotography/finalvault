/* eslint-disable react-refresh/only-export-components */
import { dayOf, formatClock, mapsUrl } from '../../utils/portalHome.js'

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

// "Sun, Jan 17 - 10:00 AM - Riverside Park" with the place as a map link.
export function SessionMeta({ s, style }) {
  const d = dayOf(s.session_date)
  const parts = []
  if (d) parts.push(<span key="d">{d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</span>)
  if (s.start_time) parts.push(<span key="t">{formatClock(s.start_time)}</span>)
  if (s.location) parts.push(<Place key="l" location={s.location} />)
  if (!parts.length) return null
  return (
    <p style={style}>
      {parts.map((p, i) => <span key={i}>{i > 0 && ' \u00b7 '}{p}</span>)}
    </p>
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
