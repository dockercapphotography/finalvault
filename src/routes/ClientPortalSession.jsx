import { useEffect, useMemo, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { ArrowLeft, MessageSquare } from 'lucide-react'
import { usePortalData } from '../hooks/usePortalData.js'
import { PortalScreens, InvoicePortalLayout } from '../components/invoices/PortalInvoiceParts.jsx'
import { listPortalConversations, PORTAL_MESSAGES_CHANGED } from '../utils/portalMessages.js'
import { dayOf, formatClock, needsSignature, sessionItems, sessionProgress, sessionStatus, todosFor } from '../utils/portalHome.js'
import { portalShotListUrl } from '../utils/portalShotLists.js'
import { btnPrimary, Chip, coverUrl, Place } from '../components/portal/PortalBits.jsx'
import CopyCode from '../components/portal/CopyCode.jsx'

// -- Client Portal Session page (v1.7.2) -------------------------------------
// Everything for one shoot: how ready the client is, the paperwork, the shot
// list, messages, details and photos.

const card = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: 20 }
const cardTitle = { margin: '0 0 12px', fontSize: 15, fontWeight: 700, color: 'var(--text)' }
const linkStyle = { fontSize: 13, fontWeight: 600, color: 'var(--link)', textDecoration: 'none' }

function money(n) {
  return Number(n || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
}

function Line({ title, detail, chip, action }) {
  return (
    <div className="flex items-center gap-3 flex-wrap" style={{ padding: '10px 0', borderTop: '1px solid var(--border)' }}>
      <div className="flex-1 min-w-0" style={{ flexBasis: 160 }}>
        <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>{title}</p>
        {detail && <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--text-muted)' }}>{detail}</p>}
      </div>
      {chip}
      {action}
    </div>
  )
}

function Progress({ progress, todos }) {
  if (!progress) return null
  const pct = Math.round((progress.done / progress.total) * 100)
  const complete = progress.done === progress.total
  return (
    <section data-testid="session-progress" style={card}>
      <div className="flex items-center justify-between gap-2" style={{ marginBottom: 10 }}>
        <h2 style={{ ...cardTitle, margin: 0 }}>Getting ready</h2>
        <Chip tone={complete ? 'ok' : 'warn'}>{complete ? 'All done' : `${progress.done} of ${progress.total} done`}</Chip>
      </div>
      <div style={{ height: 8, borderRadius: 999, background: 'var(--surface-raised)', overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: complete ? 'var(--success)' : 'var(--accent)' }} />
      </div>
      {todos.length > 0 && (
        <div style={{ marginTop: 10 }}>
          {todos.map(t => (
            <div key={t.key} className="flex items-center gap-3" style={{ padding: '10px 0', borderTop: '1px solid var(--border)' }} data-testid={`session-todo-${t.kind}`}>
              <div className="flex-1 min-w-0">
                <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>{t.title}</p>
                {t.detail && <p style={{ margin: '2px 0 0', fontSize: 12, color: t.overdue ? 'var(--danger)' : 'var(--text-muted)' }}>{t.detail}</p>}
              </div>
              {t.to ? <Link to={t.to} style={btnPrimary}>{t.action}</Link> : <a href={t.href} style={btnPrimary}>{t.action}</a>}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function Paperwork({ items, token }) {
  const { contracts, invoices, questionnaires } = items
  if (!contracts.length && !invoices.length && !questionnaires.length) return null
  return (
    <section data-testid="session-paperwork" style={card}>
      <h2 style={{ ...cardTitle, marginBottom: 2 }}>Paperwork</h2>
      {contracts.map(c => (
        <Line key={`c${c.id}`} title={c.title || 'Agreement'}
          chip={needsSignature(c) ? <Chip tone="warn">Needs signature</Chip> : <Chip tone="ok">{c.status === 'signed' ? 'Signed' : 'Signed, waiting for the studio'}</Chip>}
          action={<Link to={`/client/${token}/contracts/${c.id}`} style={linkStyle}>{needsSignature(c) ? 'Sign' : 'View'}</Link>} />
      ))}
      {invoices.map(i => {
        const owing = Number(i.balance_due) > 0
        return (
          <Line key={`i${i.id}`} title={`Invoice #${i.invoice_number}`} detail={owing ? `${money(i.balance_due)} left` : money(i.total)}
            chip={owing ? <Chip tone={i.is_overdue ? 'bad' : 'warn'}>{i.is_overdue ? 'Overdue' : 'To pay'}</Chip> : <Chip tone="ok">Paid</Chip>}
            action={<Link to={`/client/${token}/invoices/${i.id}`} style={linkStyle}>{owing ? 'Pay' : 'View'}</Link>} />
        )
      })}
      {questionnaires.map(q => (
        <Line key={`q${q.questionnaire_id}`} title="Complete your Questionnaire" detail={q.questionnaire_name || ''} chip={<Chip tone="warn">To fill in</Chip>}
          action={<a href={`/submit/${q.submit_token}?q=${q.questionnaire_id}`} style={linkStyle}>Fill in</a>} />
      ))}
    </section>
  )
}

function ShotLists({ items, data }) {
  if (!items.shotLists.length) return null
  return (
    <section data-testid="session-shotlist" style={card}>
      <h2 style={{ ...cardTitle, marginBottom: 2 }}>Shot list</h2>
      {items.shotLists.map(l => (
        <Line key={l.id} title={l.pose_count == null ? 'Shot list' : `${l.pose_count} pose${Number(l.pose_count) === 1 ? '' : 's'}`}
          detail={l.intro_note ? l.intro_note : (l.joined ? 'You have joined' : 'Pick poses you like')}
          chip={l.access_code ? <CopyCode label="Code" value={l.access_code} /> : (l.joined ? <Chip tone="ok">Joined</Chip> : <Chip tone="warn">Not joined</Chip>)}
          action={<a href={portalShotListUrl(l, data.client)} style={linkStyle}>Open</a>} />
      ))}
    </section>
  )
}

function Photos({ items }) {
  if (!items.galleries.length) return null
  return (
    <section data-testid="session-photos" style={card}>
      <h2 style={cardTitle}>Photos</h2>
      <div className="flex flex-col gap-3">
        {items.galleries.map(g => (
          <div key={g.id} className="flex items-center gap-3 flex-wrap">
            {g.cover_r2_key
              ? <img src={coverUrl(g)} alt="" style={{ width: 72, height: 54, objectFit: 'cover', borderRadius: 10, flexShrink: 0 }} onError={e => { e.currentTarget.style.display = 'none' }} />
              : <div style={{ width: 72, height: 54, borderRadius: 10, background: 'var(--surface-raised)', flexShrink: 0 }} />}
            <div className="flex-1 min-w-0" style={{ flexBasis: 160 }}>
              <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>{g.title}</p>
              <div className="flex flex-wrap gap-1.5" style={{ marginTop: 6 }}>
                {g.require_password && g.plain_password && <CopyCode label="Password" value={g.plain_password} />}
                {g.require_download_pin && g.plain_download_pin && <CopyCode label="Download PIN" value={g.plain_download_pin} />}
              </div>
            </div>
            <a href={`/g/${g.share_token}`} target="_blank" rel="noopener noreferrer" style={btnPrimary}>Open gallery</a>
          </div>
        ))}
      </div>
    </section>
  )
}

function Details({ session }) {
  const d = dayOf(session.session_date)
  const when = d ? d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : 'Not set yet'
  const time = session.start_time
    ? `${formatClock(session.start_time)}${session.end_time ? ` to ${formatClock(session.end_time)}` : ''}`
    : null
  const rows = [['Date', when], time && ['Time', time], session.location && ['Place', <Place key="p" location={session.location} />]].filter(Boolean)
  return (
    <section data-testid="session-details" style={card}>
      <h2 style={cardTitle}>Details</h2>
      <dl style={{ margin: 0 }}>
        {rows.map(([k, v]) => (
          <div key={k} className="flex gap-3" style={{ padding: '7px 0', borderTop: '1px solid var(--border)', fontSize: 14 }}>
            <dt style={{ width: 64, color: 'var(--text-muted)', flexShrink: 0 }}>{k}</dt>
            <dd style={{ margin: 0, color: 'var(--text)' }}>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function Messages({ token, session, conversation }) {
  if (!conversation) return null
  return (
    <section data-testid="session-messages" style={card}>
      <div className="flex items-center gap-2 mb-2.5">
        <MessageSquare size={16} style={{ color: 'var(--text-secondary)' }} />
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--text)', flex: 1 }}>Messages</h2>
        {conversation.unread ? <Chip tone="accent">New</Chip> : null}
      </div>
      {conversation.last_message_preview && (
        <p style={{ margin: '0 0 12px', fontSize: 13, lineHeight: 1.5, color: 'var(--text-secondary)' }}>{conversation.last_message_preview}</p>
      )}
      <Link to={`/client/${token}/messages/${session.id}`} style={linkStyle}>{conversation.unread ? 'Read and reply' : 'Open messages'}</Link>
    </section>
  )
}

function SessionBody({ token, data, sessionId }) {
  const [conversations, setConversations] = useState([])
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

  const session = (data.sessions || []).find(s => s.id === sessionId)
  const items = useMemo(() => sessionItems(data, sessionId), [data, sessionId])
  const progress = useMemo(() => sessionProgress(data, sessionId), [data, sessionId])
  const todos = useMemo(() => todosFor(data, sessionId, token), [data, sessionId, token])
  const conversation = conversations.find(c => c.session_id === sessionId) || null

  if (!session) {
    return (
      <div style={{ maxWidth: 560 }} data-testid="session-not-found">
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, color: 'var(--text)' }}>Session not found</h1>
        <p style={{ margin: '8px 0 14px', fontSize: 14, color: 'var(--text-muted)' }}>This session is not on your portal.</p>
        <Link to={`/client/${token}/sessions`} style={linkStyle}>Back to sessions</Link>
      </div>
    )
  }

  const status = sessionStatus(session)
  const pending = session.status === 'inquiry'
  return (
    <div className="space-y-5" style={{ maxWidth: 1080 }} data-testid="portal-session">
      <Link to={`/client/${token}/sessions`} className="inline-flex items-center gap-1.5" style={linkStyle}>
        <ArrowLeft size={14} /> All sessions
      </Link>
      <header>
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 style={{ margin: 0, fontSize: 30, fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)' }}>{session.name}</h1>
          <Chip tone={status.tone}>{status.label}</Chip>
        </div>
        {pending && <p style={{ margin: '8px 0 0', fontSize: 14, color: 'var(--text-muted)' }}>Waiting for your photographer to confirm this one.</p>}
      </header>

      <div className="grid gap-5 items-start lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex flex-col gap-5 min-w-0">
          <Progress progress={progress} todos={todos} />
          <Photos items={items} />
          <Paperwork items={items} token={token} />
          <ShotLists items={items} data={data} />
        </div>
        <aside className="grid gap-5 min-w-0 items-start sm:grid-cols-2 lg:grid-cols-1">
          <Details session={session} />
          <Messages token={token} session={session} conversation={conversation} />
        </aside>
      </div>
    </div>
  )
}

export default function ClientPortalSession() {
  const { token, sessionId } = useParams()
  const portal = usePortalData(token)
  return (
    <PortalScreens token={token} portal={portal}>
      {data => (
        <InvoicePortalLayout token={token} data={data}>
          <SessionBody token={token} data={data} sessionId={sessionId} />
        </InvoicePortalLayout>
      )}
    </PortalScreens>
  )
}
