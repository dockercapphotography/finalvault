/* eslint-disable react-refresh/only-export-components */
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { usePortalTheme } from '../../hooks/usePortalTheme.js'

// -- Client Portal page kit (v1.7.2) -------------------------------------------
// The pieces the section pages (Contracts, Invoices, Questionnaires, Shot
// lists) share, so they all look like Home: a big title, labelled groups,
// and rounded cards with an icon tile, text, and an action on the right.

const TONES = {
  accent: ['var(--accent-soft)', 'var(--link)'],
  warn: ['var(--warning-subtle)', 'var(--warning)'],
  ok: ['var(--success-subtle)', 'var(--success)'],
  bad: ['var(--danger-subtle)', 'var(--danger)'],
  neutral: ['var(--surface-raised)', 'var(--text-secondary)'],
}

// Gate and "link not valid" screens sit outside the portal layout, so they
// bring their own copy of the palette.
export function PortalShell({ children }) {
  const { resolved } = usePortalTheme()
  return (
    <div className="fv-portal min-h-screen" data-pt={resolved} style={{ background: 'var(--bg)', color: 'var(--text)' }}>
      {children}
    </div>
  )
}

export function PortalPage({ title, subtitle, testid, max = 820, children }) {
  return (
    <div className="space-y-6" style={{ maxWidth: max }} data-testid={testid}>
      <header>
        <h1 style={{ margin: 0, fontSize: 30, fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)' }}>{title}</h1>
        {subtitle && <p style={{ margin: '6px 0 0', fontSize: 15, color: 'var(--text-muted)' }}>{subtitle}</p>}
      </header>
      {children}
    </div>
  )
}

export function SectionLabel({ tone = 'neutral', children }) {
  const color = tone === 'warn' ? 'var(--warning)' : tone === 'ok' ? 'var(--success)' : 'var(--text-secondary)'
  return <p style={{ margin: '0 0 10px', fontSize: 14, fontWeight: 700, color }}>{children}</p>
}

export function IconTile({ icon: Icon, tone = 'accent', size = 40 }) {
  const [bg, fg] = TONES[tone]
  return (
    <div className="flex items-center justify-center flex-shrink-0" style={{ width: size, height: size, borderRadius: 12, background: bg, color: fg }}>
      <Icon size={Math.round(size * 0.45)} />
    </div>
  )
}

export const cardStyle = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16 }

export const primaryButton = {
  background: 'var(--accent)', color: 'var(--accent-fg)', textDecoration: 'none',
  fontSize: 13, fontWeight: 600, padding: '9px 18px', borderRadius: 10, border: 'none',
  cursor: 'pointer', whiteSpace: 'nowrap', display: 'inline-block',
}

export const ghostButton = {
  background: 'transparent', color: 'var(--text)', textDecoration: 'none',
  fontSize: 13, fontWeight: 600, padding: '8px 14px', borderRadius: 10,
  border: '1px solid var(--border)', cursor: 'pointer', whiteSpace: 'nowrap', display: 'inline-block',
}

// The grey session name tag used in rows and tables.
export function SessionTag({ children }) {
  return (
    <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-secondary)', background: 'var(--surface-raised)', borderRadius: 6, padding: '3px 8px', whiteSpace: 'nowrap' }}>
      {children}
    </span>
  )
}

// A white card holding one group: a heading (with an optional count chip)
// and divided rows. Use <ListRow> for the rows.
export function GroupCard({ title, count, testid, children }) {
  return (
    <section data-testid={testid} style={{ ...cardStyle, padding: '20px 22px 8px' }}>
      <div className="flex items-center gap-2.5" style={{ marginBottom: 2 }}>
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>{title}</h2>
        {count != null && (
          <span style={{ fontSize: 12, fontWeight: 600, padding: '4px 9px', borderRadius: 999, background: 'var(--warning-subtle)', color: 'var(--warning)' }}>{count}</span>
        )}
      </div>
      {children}
    </section>
  )
}

export function ListRow({ icon: Icon, iconColor = 'var(--text-secondary)', title, meta, action, first = false, testid }) {
  return (
    <div data-testid={testid} className="flex items-center gap-3.5 flex-wrap"
      style={{ padding: '14px 0', borderTop: first ? 'none' : '1px solid var(--border)' }}>
      {Icon && <span style={{ color: iconColor, display: 'flex' }}><Icon size={18} /></span>}
      <div style={{ flex: '1 1 220px', minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: 'var(--text)', overflowWrap: 'anywhere' }}>{title}</p>
        {meta && <div className="flex items-center flex-wrap gap-2" style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>{meta}</div>}
      </div>
      {action && <div className="flex items-center gap-2">{action}</div>}
    </div>
  )
}

export function StatTile({ label, value, chip, tone = 'neutral' }) {
  const [bg, fg] = TONES[tone]
  return (
    <div style={{ ...cardStyle, padding: '18px 20px' }}>
      <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>{label}</p>
      <p style={{ margin: '6px 0 0', fontSize: 26, fontWeight: 700, letterSpacing: '-.01em', color: 'var(--text)' }}>{value}</p>
      {chip && (
        <p style={{ margin: '8px 0 0' }}>
          <span style={{ display: 'inline-block', fontSize: 12, fontWeight: 600, lineHeight: 1, padding: '5px 9px', borderRadius: 999, background: bg, color: fg, whiteSpace: 'nowrap' }}>{chip}</span>
        </p>
      )}
    </div>
  )
}

export function StatusPill({ tone = 'neutral', children }) {
  const [bg, fg] = TONES[tone]
  return <span style={{ display: 'inline-block', fontSize: 12, fontWeight: 600, lineHeight: 1, padding: '5px 9px', borderRadius: 999, background: bg, color: fg, whiteSpace: 'nowrap' }}>{children}</span>
}

export function FilterPills({ options, value, onChange }) {
  return (
    <div className="flex gap-2 flex-wrap" role="tablist">
      {options.map(o => {
        const on = o.id === value
        return (
          <button key={o.id} type="button" role="tab" aria-selected={on} onClick={() => onChange(o.id)}
            style={{ fontSize: 13, fontWeight: 600, padding: '7px 14px', borderRadius: 999, whiteSpace: 'nowrap', cursor: 'pointer',
              background: on ? 'var(--accent-soft)' : 'transparent', color: on ? 'var(--link)' : 'var(--text-secondary)',
              border: `1px solid ${on ? 'var(--accent)' : 'var(--border)'}` }}>
            {o.label} {o.count}
          </button>
        )
      })}
    </div>
  )
}

// One row card. Give it `to` (in-app link) or `href` (plain link) to make the
// whole card a link; or leave both out and put the link in `action`.
//   lines: small grey lines under the title (strings or nodes)
//   action: a node on the right (a button, a chip)
export function ItemCard({ icon, tone = 'accent', title, lines = [], action, to, href, testid, chevron = false, highlight = false }) {
  const body = (
    <>
      <IconTile icon={icon} tone={tone} />
      <div className="flex-1 min-w-0">
        <p style={{ margin: 0, fontSize: 15, fontWeight: 600, color: 'var(--text)', overflowWrap: 'anywhere' }}>{title}</p>
        {lines.filter(Boolean).map((l, i) => (
          <p key={i} style={{ margin: '3px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>{l}</p>
        ))}
      </div>
      {action}
      {chevron && <ChevronRight size={16} className="flex-shrink-0" style={{ color: 'var(--text-muted)' }} />}
    </>
  )
  const style = {
    ...cardStyle, padding: '14px 16px', textDecoration: 'none',
    borderColor: highlight ? 'var(--warning)' : 'var(--border)',
  }
  const cls = 'flex items-center gap-3.5'
  if (to) return <Link to={to} data-testid={testid} className={cls} style={style}>{body}</Link>
  if (href) return <a href={href} data-testid={testid} className={cls} style={style}>{body}</a>
  return <div data-testid={testid} className={cls} style={style}>{body}</div>
}

export function EmptyState({ icon: Icon, title, text, testid }) {
  return (
    <div data-testid={testid} className="flex flex-col items-center justify-center py-16 text-center">
      <Icon size={28} style={{ color: 'var(--text-muted)', marginBottom: 10 }} />
      <p style={{ margin: 0, fontSize: 15, fontWeight: 600, color: 'var(--text)' }}>{title}</p>
      <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-muted)', maxWidth: 360 }}>{text}</p>
    </div>
  )
}

// A session's name as a link to its page ("" when the session is unknown).
export function SessionLink({ token, data, sessionId, fallbackName }) {
  const s = (data?.sessions || []).find(x => x.id === sessionId)
  const name = s?.name || fallbackName
  if (!name) return null
  if (!s) return <span>{name}</span>
  return <Link to={`/client/${token}/sessions/${s.id}`} style={{ color: 'inherit', textDecoration: 'underline', textUnderlineOffset: 2 }}>{name}</Link>
}
