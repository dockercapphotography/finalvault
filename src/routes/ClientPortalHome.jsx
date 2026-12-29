import { useEffect, useMemo, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { Check, MessageSquare } from 'lucide-react'
import { usePortalData } from '../hooks/usePortalData.js'
import { PortalScreens, InvoicePortalLayout } from '../components/invoices/PortalInvoiceParts.jsx'
import { listPortalConversations, PORTAL_MESSAGES_CHANGED } from '../utils/portalMessages.js'
import { buildHome, clientFirstName, dayOf, formatClock, isPendingSession, mapsUrl } from '../utils/portalHome.js'

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL

// -- Client Portal Home (v1.7.2) ---------------------------------------------
// The first screen a client sees: a big card for a gallery they have not
// opened yet, then only the sessions that need something from them, each with
// its to-dos right there. When nothing is waiting it says so and shows the
// latest gallery instead. See utils/portalHome.js for what counts.

const btnPrimary = {
  background: 'var(--accent)', color: 'var(--accent-fg)', textDecoration: 'none',
  fontSize: 14, fontWeight: 600, padding: '8px 15px', borderRadius: 8, border: 'none',
  cursor: 'pointer', whiteSpace: 'nowrap', display: 'inline-block',
}

function Chip({ tone = 'accent', children }) {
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

function DateTile({ dateStr, size = 56 }) {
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
function SessionMeta({ s, style }) {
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

function Place({ location }) {
  const href = mapsUrl(location)
  if (!href) return <span>{location}</span>
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" data-testid="session-place-link"
      style={{ color: 'var(--link)', textDecoration: 'underline', textUnderlineOffset: 2 }}>
      {location}
    </a>
  )
}

function coverUrl(g) {
  return `${WORKER_URL}/preview/${encodeURIComponent(g.cover_r2_key)}?share_token=${g.share_token}`
}

function Hero({ gallery }) {
  const hasCodes = gallery.require_password || gallery.require_download_pin
  return (
    <section data-testid="portal-home-hero" className="relative overflow-hidden"
      style={{ borderRadius: 18, background: 'linear-gradient(135deg, #312e81, #1e1b4b)', minHeight: 220 }}>
      {gallery.cover_r2_key && (
        <img src={coverUrl(gallery)} alt="" className="absolute inset-0 w-full h-full"
          style={{ objectFit: 'cover', objectPosition: `${(gallery.cover_focus_x ?? 0.5) * 100}% ${(gallery.cover_focus_y ?? 0.5) * 100}%` }}
          onError={e => { e.currentTarget.style.display = 'none' }} />
      )}
      <div className="relative flex flex-wrap items-end justify-between gap-3.5"
        style={{ minHeight: 220, padding: '90px 24px 20px', color: '#fff',
          background: 'linear-gradient(to top, rgba(11,14,20,.95) 0%, rgba(11,14,20,.7) 65%, rgba(11,14,20,0))' }}>
        <div className="min-w-0">
          <p style={{ margin: '0 0 6px', fontSize: 12, fontWeight: 700, letterSpacing: '.1em', textTransform: 'uppercase' }}>New gallery</p>
          <p style={{ margin: 0, fontSize: 26, fontWeight: 700, letterSpacing: '-.01em', lineHeight: 1.15 }}>{gallery.title}</p>
          {hasCodes && (
            <p style={{ margin: '8px 0 0', fontSize: 12, opacity: .9 }}>
              {gallery.require_password && gallery.plain_password && <>Password <span className="font-mono font-semibold">{gallery.plain_password}</span></>}
              {gallery.require_password && gallery.require_download_pin && gallery.plain_password && gallery.plain_download_pin && ' \u00b7 '}
              {gallery.require_download_pin && gallery.plain_download_pin && <>Download PIN <span className="font-mono font-semibold">{gallery.plain_download_pin}</span></>}
            </p>
          )}
        </div>
        <a href={`/g/${gallery.share_token}`} target="_blank" rel="noopener noreferrer"
          style={{ textDecoration: 'none', fontSize: 14, fontWeight: 600, background: '#fff', color: '#101828', padding: '11px 20px', borderRadius: 10, whiteSpace: 'nowrap' }}>
          Open gallery
        </a>
      </div>
    </section>
  )
}

function TodoAction({ todo }) {
  if (todo.to) return <Link to={todo.to} style={btnPrimary}>{todo.action}</Link>
  return <a href={todo.href} style={btnPrimary}>{todo.action}</a>
}

function TodoRow({ todo, first }) {
  return (
    <div className="flex items-center gap-3" style={{ padding: '12px 0', borderTop: first ? 'none' : '1px solid var(--border)' }} data-testid={`home-todo-${todo.kind}`}>
      <div className="flex-1 min-w-0">
        <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>{todo.title}</p>
        {todo.detail && (
          <p style={{ margin: '3px 0 0', fontSize: 12, color: todo.overdue ? 'var(--danger)' : 'var(--text-muted)' }}>{todo.detail}</p>
        )}
      </div>
      <TodoAction todo={todo} />
    </div>
  )
}

function AttentionCard({ group, token }) {
  const { session, todos, unread } = group
  const name = session ? session.name : 'Other items'
  const rows = [...todos]
  if (unread) {
    rows.push({
      key: `msg-${session.id}`, kind: 'message', title: 'You have a new message',
      detail: unread.last_message_preview || '', action: 'Read', to: `/client/${token}/messages/${session.id}`,
    })
  }
  return (
    <article data-testid="home-attention-card" className="flex flex-col gap-1"
      style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: 20 }}>
      <div className="flex items-center gap-3.5 flex-wrap">
        {session?.session_date && <DateTile dateStr={session.session_date} />}
        <div className="flex-1 min-w-0" style={{ flexBasis: 200 }}>
          <div className="flex flex-wrap gap-1.5 mb-1.5">
            {todos.length > 0 && <Chip tone={todos.some(t => t.overdue) ? 'bad' : 'warn'}>{todos.length === 1 ? '1 thing to do' : `${todos.length} things to do`}</Chip>}
            {unread && <Chip tone="accent">New message</Chip>}
            {session && isPendingSession(session) && <Chip tone="neutral">Pending</Chip>}
          </div>
          <p style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text)' }}>{name}</p>
          {session
            ? <SessionMeta s={session} style={{ margin: '3px 0 0', fontSize: 13, color: 'var(--text-muted)' }} />
            : <p style={{ margin: '3px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>Not tied to a session</p>}
        </div>
      </div>
      <div style={{ borderTop: '1px solid var(--border)', marginTop: 12 }}>
        {rows.map((t, i) => <TodoRow key={t.key} todo={t} first={i === 0} />)}
      </div>
    </article>
  )
}

function NextShoot({ session }) {
  const pending = isPendingSession(session)
  const place = [session.start_time && formatClock(session.start_time)].filter(Boolean)
  return (
    <section data-testid="home-next-shoot" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: 20 }}>
      <div className="flex items-center justify-between gap-2" style={{ marginBottom: 12 }}>
        <p style={{ margin: 0, fontSize: 12, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>Next shoot</p>
        {pending && <Chip tone="neutral">Pending</Chip>}
      </div>
      <div className="flex items-center gap-3.5">
        <DateTile dateStr={session.session_date} size={60} />
        <div className="min-w-0">
          <p style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>{session.name}</p>
          <p style={{ margin: '3px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
            {place.join('')}{place.length > 0 && session.location ? ' \u00b7 ' : ''}{session.location && <Place location={session.location} />}
          </p>
        </div>
      </div>
      {pending && (
        <p style={{ margin: '12px 0 0', fontSize: 12, lineHeight: 1.5, color: 'var(--text-muted)' }}>
          Waiting for your photographer to confirm this one.
        </p>
      )}
    </section>
  )
}

function MessagesCard({ token, home }) {
  const target = home.latestUnread ? `/client/${token}/messages/${home.latestUnread.session_id}` : `/client/${token}/messages`
  return (
    <section data-testid="home-messages-card" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: 20 }}>
      <div className="flex items-center gap-2 mb-2.5">
        <MessageSquare size={16} style={{ color: 'var(--text-secondary)' }} />
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--text)', flex: 1 }}>Messages</h2>
        {home.unreadCount > 0 ? <Chip tone="accent">{home.unreadCount} new</Chip> : <Chip tone="ok">Up to date</Chip>}
      </div>
      {home.latestUnread?.last_message_preview && (
        <p style={{ margin: '0 0 12px', fontSize: 13, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
          {home.latestUnread.session_name}: {home.latestUnread.last_message_preview}
        </p>
      )}
      <Link to={target} style={{ fontSize: 13, fontWeight: 600, color: 'var(--link)', textDecoration: 'none' }}>
        {home.unreadCount > 0 ? 'Read and reply' : 'Open messages'}
      </Link>
    </section>
  )
}

function AllSet({ latest }) {
  return (
    <>
      <section data-testid="home-all-set" className="flex items-center gap-4 flex-wrap"
        style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: 24 }}>
        <div className="flex items-center justify-center flex-shrink-0"
          style={{ width: 44, height: 44, borderRadius: '50%', background: 'var(--success-subtle)', color: 'var(--success)' }}>
          <Check size={22} />
        </div>
        <div className="flex-1" style={{ flexBasis: 240 }}>
          <p style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text)' }}>You are all set</p>
          <p style={{ margin: '4px 0 0', fontSize: 14, color: 'var(--text-muted)' }}>Nothing needs your attention right now.</p>
        </div>
      </section>
      {latest && (
        <section className="flex flex-wrap overflow-hidden" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16 }}>
          {latest.cover_r2_key && (
            <div style={{ flex: '1 1 240px', maxWidth: 320, minWidth: 200, minHeight: 150, position: 'relative', background: 'var(--surface-raised)' }}>
              <img src={coverUrl(latest)} alt="" className="absolute inset-0 w-full h-full"
                style={{ objectFit: 'cover', objectPosition: `${(latest.cover_focus_x ?? 0.5) * 100}% ${(latest.cover_focus_y ?? 0.5) * 100}%` }}
                onError={e => { e.currentTarget.style.display = 'none' }} />
            </div>
          )}
          <div className="flex flex-col gap-2 justify-center min-w-0" style={{ flex: '2 1 260px', padding: 22 }}>
            <p style={{ margin: 0, fontSize: 12, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>Latest gallery</p>
            <p style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text)' }}>{latest.title}</p>
            <div>
              <a href={`/g/${latest.share_token}`} target="_blank" rel="noopener noreferrer" style={btnPrimary}>Open gallery</a>
            </div>
          </div>
        </section>
      )}
    </>
  )
}

function HomeBody({ token, data }) {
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

  const home = useMemo(() => buildHome(data, token, conversations), [data, token, conversations])
  const first = clientFirstName(data)
  const hasChat = conversations.length > 0
  const showRail = !!home.nextShoot || hasChat

  const attentionCount = home.groups.filter(g => g.session).length

  return (
    <div className="space-y-6" style={{ maxWidth: 1080 }} data-testid="portal-home">
      <header>
        <h1 style={{ margin: 0, fontSize: 30, fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)' }}>
          {first ? `Hi ${first}` : 'Welcome'}
        </h1>
        <p style={{ margin: '6px 0 0', fontSize: 15, color: 'var(--text-muted)' }}>Here is what is happening with your sessions.</p>
      </header>

      <div className="flex flex-wrap gap-6 items-start">
        <div className="flex flex-col gap-5 min-w-0" style={{ flex: '999 1 520px' }}>
          {home.hero && <Hero gallery={home.hero} />}

          {home.allSet ? (
            <AllSet latest={home.hero ? null : home.latest} />
          ) : (
            <>
              <div className="flex items-baseline justify-between">
                <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>Needs your attention</h2>
                {attentionCount > 0 && (
                  <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{attentionCount === 1 ? '1 session' : `${attentionCount} sessions`}</span>
                )}
              </div>
              {home.groups.map(g => <AttentionCard key={g.session?.id || 'other'} group={g} token={token} />)}
              {home.quietSessions > 0 && (
                <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
                  {home.quietSessions === 1 ? '1 other session is all done.' : `${home.quietSessions} other sessions are all done.`}
                </p>
              )}
            </>
          )}
        </div>

        {showRail && (
          <aside className="flex flex-col gap-4 min-w-0" style={{ flex: '1 1 280px', maxWidth: 340 }}>
            {home.nextShoot && <NextShoot session={home.nextShoot} />}
            {hasChat && <MessagesCard token={token} home={home} />}
          </aside>
        )}
      </div>
    </div>
  )
}

export default function ClientPortalHome() {
  const { token } = useParams()
  const portal = usePortalData(token)
  return (
    <PortalScreens token={token} portal={portal}>
      {data => (
        <InvoicePortalLayout token={token} data={data}>
          <HomeBody token={token} data={data} />
        </InvoicePortalLayout>
      )}
    </PortalScreens>
  )
}
