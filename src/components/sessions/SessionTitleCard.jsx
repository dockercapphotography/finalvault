import { Link } from 'react-router-dom'
import { CalendarDays, MapPin, User, Edit2, ChevronDown, Check, Users } from 'lucide-react'
import PortalMenu from '../ui/PortalMenu.jsx'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import { SESSION_STATUSES, getStatusConfig } from '../../utils/sessionApi.js'

// The Session page's title card in the New UI (layout A, Dec 15): type and
// kind of session, the name, date / place / client, a status dropdown and
// Edit; under them a row of links that jump to each section (they wrap,
// never scroll sideways; hidden on phones, where sections fold instead).
//
//   sections: [{ id, label, count?, badge? }]  count: a grey number;
//             badge: a red "3 new"-style note
export default function SessionTitleCard({ session, dateString, clientName, onStatusChange, onEdit, sections = [] }) {
  const status = getStatusConfig(session.status)
  const kind = session.mode === 'walkup' ? 'Walk-up session' : 'Private session'
  const phone = useMediaQuery('(max-width: 767px)')

  function jump(id) {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <section className="rounded-2xl" data-testid="session-title-card"
      style={{ background: 'var(--surface)', border: '1px solid var(--border)', padding: '20px 22px' }}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1" style={{ minWidth: 240 }}>
          <p className="text-[11px] font-bold uppercase" style={{ margin: 0, letterSpacing: '0.08em', color: 'var(--accent-ink, var(--accent))' }}>
            {[session.type, kind].filter(Boolean).join(' · ')}
          </p>
          <h1 className="font-semibold" style={{ margin: '4px 0 0', fontSize: 24, lineHeight: 1.25, color: 'var(--text)' }}>{session.name}</h1>
          <div className="flex flex-wrap gap-x-5 gap-y-1.5 mt-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
            {dateString && <span className="inline-flex items-center gap-1.5"><CalendarDays size={14} />{dateString}</span>}
            {session.location && <span className="inline-flex items-center gap-1.5"><MapPin size={14} />{session.location}</span>}
            {clientName && (
              <Link to={`/clients/${session.client_id}`} className="inline-flex items-center gap-1.5" style={{ color: 'var(--accent-ink, var(--accent))', textDecoration: 'none' }}>
                <User size={14} />{clientName}
              </Link>
            )}
            {session.mode === 'walkup' && <span className="inline-flex items-center gap-1.5"><Users size={14} />Walk-up</span>}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <PortalMenu
            trigger={
              <button type="button" data-testid="session-status-menu" aria-label={`Status: ${status.label}`}
                className="inline-flex items-center gap-2 text-sm font-semibold rounded-lg px-3"
                style={{ height: 36, background: `color-mix(in srgb, ${status.color} 9.4%, transparent)`, color: status.color, border: `1px solid color-mix(in srgb, ${status.color} 25%, transparent)`, cursor: 'pointer' }}>
                <span style={{ width: 7, height: 7, borderRadius: 999, background: status.color }} />
                {status.label}
                <ChevronDown size={14} />
              </button>
            }
            mobileList
            items={SESSION_STATUSES.map(s => ({
              label: s.label,
              selected: s.value === session.status,
              // Desktop: a check beside the current status. Phones (list):
              // each status's color dot, and the list adds the check.
              icon: phone
                ? <span style={{ width: 9, height: 9, borderRadius: 999, background: s.color }} />
                : s.value === session.status ? <Check size={13} /> : <span style={{ width: 13, display: 'inline-block' }} />,
              onClick: () => { if (s.value !== session.status) onStatusChange(s.value) },
            }))}
          />
          <button type="button" onClick={onEdit}
            className="inline-flex items-center gap-1.5 text-sm font-medium rounded-lg px-3"
            style={{ height: 36, background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', cursor: 'pointer' }}>
            <Edit2 size={13} />Edit
          </button>
        </div>
      </div>

      {sections.length > 0 && (
        <nav aria-label="Sections" className="hidden md:flex flex-wrap gap-2 mt-4 pt-4" style={{ borderTop: '1px solid var(--border)' }}>
          {sections.map(s => (
            <button key={s.id} type="button" onClick={() => jump(s.id)} data-testid="session-jump"
              className="inline-flex items-center gap-1.5 text-[13px] font-medium rounded-full px-3"
              style={{ height: 30, background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', cursor: 'pointer' }}>
              {s.label}
              {s.count != null && <span style={{ color: 'var(--text-muted)' }}>{s.count}</span>}
              {s.badge && <span className="text-[11px] font-bold rounded-full px-1.5" style={{ background: 'var(--fill-red, #fee2e2)', color: 'var(--ink-red, #b91c1c)' }}>{s.badge}</span>}
            </button>
          ))}
        </nav>
      )}
    </section>
  )
}
