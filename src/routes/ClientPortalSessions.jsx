import { useEffect, useMemo, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { ListChecks, MapPin, Search } from 'lucide-react'
import { usePortalData } from '../hooks/usePortalData.js'
import { PortalScreens, InvoicePortalLayout } from '../components/invoices/PortalInvoiceParts.jsx'
import { listPortalConversations, PORTAL_MESSAGES_CHANGED } from '../utils/portalMessages.js'
import { buildSessionsList, SESSION_FILTERS, whenLine } from '../utils/portalHome.js'
import { Chip, DateTile } from '../components/portal/PortalBits.jsx'

// -- Client Portal Sessions (v1.7.2) -----------------------------------------
// Every session the client has, newest work first, with a filter and search.
// A row shows what is waiting on the client; tapping it opens the session.

const FILTER_LABEL = { all: 'All', upcoming: 'Upcoming', delivered: 'Delivered', past: 'Past' }

// "Shot list: 7 of 12 picked" once the client has joined, "Shot list: 12 poses" before that.
function shotListLine(l) {
  const total = Number(l.pose_count || 0)
  if (l.code_withheld && !l.joined) return 'Shot list: locked'
  if (l.joined) return `Shot list: ${l.picked_count || 0} of ${total} picked`
  return `Shot list: ${total} pose${total === 1 ? '' : 's'}`
}

function Row({ row, token }) {
  const { session, status, open, galleries, shotList } = row
  return (
    <Link to={`/client/${token}/sessions/${session.id}`} data-testid="sessions-row"
      className="flex items-center gap-3.5 flex-wrap"
      style={{ padding: '14px 18px', textDecoration: 'none', borderTop: '1px solid var(--border)' }}>
      {session.session_date
        ? <DateTile dateStr={session.session_date} size={48} />
        : <div style={{ width: 48, height: 48, borderRadius: 12, background: 'var(--surface-raised)', flexShrink: 0 }} />}
      <div className="flex-1 min-w-0" style={{ flexBasis: 180 }}>
        <p style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>{session.name}</p>
        <p data-testid="sessions-row-when" style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>{whenLine(session)}</p>
        {session.location && (
          <p data-testid="sessions-row-place" className="flex items-start gap-1.5" style={{ margin: '3px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
            <MapPin size={14} style={{ flexShrink: 0, marginTop: 2 }} />
            <span style={{ minWidth: 0 }}>{session.location}</span>
          </p>
        )}
        {shotList && (
          <p data-testid="sessions-row-shotlist" className="flex items-center gap-1.5" style={{ margin: '3px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
            <ListChecks size={14} style={{ flexShrink: 0 }} />
            <span>{shotListLine(shotList)}</span>
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Chip tone={status.tone}>{status.label}</Chip>
        {open > 0 && <Chip tone="warn" >{open === 1 ? '1 open item' : `${open} open items`}</Chip>}
        {galleries > 0 && <Chip tone="ok">{galleries === 1 ? '1 gallery' : `${galleries} galleries`}</Chip>}
      </div>
    </Link>
  )
}

function SessionsBody({ token, data }) {
  const [conversations, setConversations] = useState([])
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')

  useEffect(() => {
    let cancelled = false
    function load() {
      listPortalConversations(token)
        .then(list => { if (!cancelled) setConversations(list || []) })
        .catch(() => { if (!cancelled) setConversations([]) })
    }
    load()
    window.addEventListener(PORTAL_MESSAGES_CHANGED, load)
    return () => { cancelled = true; window.removeEventListener(PORTAL_MESSAGES_CHANGED, load) }
  }, [token])

  const list = useMemo(
    () => buildSessionsList(data, token, conversations, { filter, query }),
    [data, token, conversations, filter, query]
  )

  return (
    <div className="space-y-5" style={{ maxWidth: 1080 }} data-testid="portal-sessions">
      <header>
        <h1 style={{ margin: 0, fontSize: 30, fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)' }}>Sessions</h1>
        <p style={{ margin: '6px 0 0', fontSize: 15, color: 'var(--text-muted)' }}>Everything for each of your shoots, in one place.</p>
      </header>

      {/* Search sits above the filters, full width (capped on big screens), so it
          never drops onto its own ragged line when the filters wrap. The filters
          stay on one swipeable row. */}
      <div className="space-y-3">
        <label className="flex items-center gap-2.5" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: '11px 14px', maxWidth: 460 }}>
          <Search size={16} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search sessions" aria-label="Search sessions" data-testid="sessions-search"
            style={{ border: 'none', outline: 'none', background: 'transparent', color: 'var(--text)', fontSize: 15, width: '100%', minWidth: 0 }} />
        </label>
        <div className="flex gap-1.5" role="tablist" aria-label="Filter sessions" style={{ overflowX: 'auto', paddingBottom: 2, scrollbarWidth: 'none' }}>
          {SESSION_FILTERS.map(f => (
            <button key={f} type="button" role="tab" aria-selected={filter === f} data-testid={`sessions-filter-${f}`}
              onClick={() => setFilter(f)}
              style={{
                border: '1px solid var(--border)', borderRadius: 999, padding: '6px 13px', fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0,
                background: filter === f ? 'var(--accent)' : 'var(--surface)',
                color: filter === f ? 'var(--accent-fg)' : 'var(--text-secondary)',
              }}>
              {FILTER_LABEL[f]} <span style={{ opacity: .75 }}>{list.counts[f]}</span>
            </button>
          ))}
        </div>
      </div>

      <section style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, overflow: 'hidden' }}>
        {list.rows.length === 0 ? (
          <p data-testid="sessions-empty" style={{ margin: 0, padding: 28, textAlign: 'center', fontSize: 14, color: 'var(--text-muted)' }}>
            {list.counts.all === 0 ? 'No sessions yet.' : 'No sessions match.'}
          </p>
        ) : list.rows.map((r, i) => (
          <div key={r.session.id} style={i === 0 ? { marginTop: -1 } : undefined}><Row row={r} token={token} /></div>
        ))}
      </section>
    </div>
  )
}

export default function ClientPortalSessions() {
  const { token } = useParams()
  const portal = usePortalData(token)
  return (
    <PortalScreens token={token} portal={portal}>
      {data => (
        <InvoicePortalLayout token={token} data={data}>
          <SessionsBody token={token} data={data} />
        </InvoicePortalLayout>
      )}
    </PortalScreens>
  )
}
