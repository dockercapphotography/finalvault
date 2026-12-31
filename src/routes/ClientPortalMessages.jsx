import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { ChevronLeft, MessageSquare } from 'lucide-react'
import Chat from '../components/chat/Chat.jsx'
import { getPortalData } from '../utils/clientApi.js'
import {
  listPortalConversations, getPortalMessages, sendPortalMessage, markPortalRead, GENERAL,
} from '../utils/portalMessages.js'
import { useMediaQuery } from '../hooks/useMediaQuery.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { pendingInvoiceCount } from '../utils/portalInvoices.js'
import { pendingShotListCount } from '../utils/portalShotLists.js'
import PortalPasswordGate from '../components/layout/PortalPasswordGate.jsx'
import ClientPortalLayout from '../components/layout/ClientPortalLayout.jsx'

// Client portal: Messages (v1.7.2, sql/157). One conversation per session
// with chat on. One session: the conversation opens straight away. Several:
// a list of sessions beside the conversation on a computer, a list and then
// a full-screen conversation on a phone (/client/:token/messages/:sessionId).
// Messages are text only. It looks again every 8 seconds while open.

import { useLiveTopic } from '../hooks/useLiveTopic.js'
import { LIVE_POLL_MS } from '../utils/liveBus.js'
import { newGalleryCount, needsSignature, lastMessageLine } from '../utils/portalHome.js'
import { PortalShell } from '../components/portal/PortalKit.jsx'

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL
const POLL_MS = 8000

// The chat's colors come from --bk-* variables; here they follow the portal's theme.
const CHAT_VARS = {
  '--bk-surface': 'var(--surface)',
  '--bk-ink': 'var(--text)',
  '--bk-muted': 'var(--text-muted)',
  '--bk-border': 'var(--border)',
  '--bk-bg-subtle': 'var(--surface-raised)',
  '--bk-accent': 'var(--accent)',
  '--bk-accent-rgb': 'var(--accent-rgb, 79, 70, 229)',
  '--bk-accent-button-text': 'var(--accent-fg)',
}

function dateLabel(d) {
  if (!d) return ''
  return new Date(`${d}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function whenLabel(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function SessionRow({ c, selected, onOpen }) {
  return (
    <button type="button" onClick={() => onOpen(c.session_id)} data-testid="portal-messages-row"
      data-unread={c.unread ? 'true' : 'false'} aria-current={selected ? 'true' : undefined}
      style={{
        display: 'flex', flexDirection: 'column', gap: 3, width: '100%', textAlign: 'left', padding: '14px 16px',
        cursor: 'pointer', border: 'none', borderBottom: '1px solid var(--border)', fontFamily: 'inherit', color: 'var(--text)',
        background: selected ? 'var(--accent-soft)' : 'var(--surface)',
      }}>
      <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
        <span style={{ fontSize: 14, fontWeight: c.unread || selected ? 700 : 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.session_name}</span>
        <span style={{ fontSize: 12, color: 'var(--text-muted)', flexShrink: 0 }}>{whenLabel(c.last_message_at)}</span>
      </span>
      <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 13, color: c.unread ? 'var(--text)' : 'var(--text-muted)', fontWeight: c.unread ? 600 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {c.last_message_preview ? (m => (m.who ? `${m.who}: ${m.text}` : m.text))(lastMessageLine(c)) : (dateLabel(c.session_date) || 'Say hello')}
        </span>
        {c.unread && (
          <span aria-label={`${Math.max(c.unread_count || 0, 1)} unread`} data-testid="portal-messages-row-count"
            style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--accent)', flexShrink: 0 }} />
        )}
      </span>
    </button>
  )
}

function Thread({ token, conv, place, showBack, onBack, onChanged }) {
  const sessionId = conv.session_id
  const [state, setState] = useState({ messages: null, closed: false })
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const data = await getPortalMessages(token, sessionId)
      setState({ messages: data.messages || [], closed: !!data.closed })
      setError('')
    } catch (e) {
      setError(e.message || 'Could not load the messages.')
    }
  }, [token, sessionId])

  const live = useLiveTopic(token ? `portal:${token}` : null, load)
  useEffect(() => {
    load()
    const t = setInterval(() => { if (document.visibilityState === 'visible') load() }, live ? LIVE_POLL_MS : POLL_MS)
    return () => clearInterval(t)
  }, [load, live])

  // Opening the conversation reads it (and again when a reply lands while it is open).
  const readKey = conv.unread ? `${sessionId}:${conv.last_message_at}` : ''
  const marked = useRef('')
  useEffect(() => {
    if (!readKey || marked.current === readKey) return
    marked.current = readKey
    markPortalRead(token, sessionId).then(onChanged).catch(() => { marked.current = '' })
  }, [readKey, token, sessionId, onChanged])

  async function handlePost(text) {
    await sendPortalMessage(token, sessionId, text)
    await load()
    onChanged()
  }

  const messages = state.messages
  const studioName = useMemo(() => (messages || []).find(m => m.from_photographer)?.author || 'Your photographer', [messages])
  const avatarUrl = useCallback(key => (key ? `${WORKER_URL}/avatar/${encodeURIComponent(key)}` : null), [])

  return (
    <div data-testid="portal-messages-thread" style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, background: 'var(--surface)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 20px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
        {showBack && (
          <button type="button" onClick={onBack} aria-label="Back to messages" data-testid="portal-messages-back"
            style={{ background: 'none', border: 'none', color: 'var(--text)', cursor: 'pointer', padding: 4, display: 'inline-flex' }}>
            <ChevronLeft size={22} />
          </button>
        )}
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{conv.session_name}</div>
          {(conv.session_date || place) && (
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{[conv.session_date && dateLabel(conv.session_date), place].filter(Boolean).join(' \u00b7 ')}</div>
          )}
        </div>
        {sessionId !== GENERAL && (
          <Link to={`/client/${token}/sessions/${sessionId}`} data-testid="portal-messages-open-session"
            style={{ marginLeft: 'auto', flexShrink: 0, fontSize: 13, fontWeight: 600, color: 'var(--link)', textDecoration: 'none' }}>
            Open session
          </Link>
        )}
      </div>

      <div style={{ ...CHAT_VARS, color: 'var(--text)', flex: 1, minHeight: 0, padding: '14px 16px' }}>
        {messages === null && !error ? (
          <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>Loading…</p>
        ) : (
          <Chat testId="portal-messages-chat" itemTestId="portal-messages-message" comments={messages || []}
            canComment={!state.closed} onPost={handlePost} placeholder="Write a message…"
            emptyText="No messages yet. Write to your photographer below."
            studioName={studioName} avatarUrl={avatarUrl} fill />
        )}
      </div>

      {state.closed && (
        <div data-testid="portal-messages-closed" style={{ padding: '12px 16px', borderTop: '1px solid var(--border)', background: 'var(--surface-raised)', fontSize: 13, color: 'var(--text-muted)', flexShrink: 0 }}>
          This chat is locked. You can still read it, but you can't reply.
        </div>
      )}
      {error && <p role="alert" style={{ margin: 0, padding: '8px 16px', fontSize: 12, color: 'var(--danger)', flexShrink: 0 }}>{error}</p>}
    </div>
  )
}

export default function ClientPortalMessages() {
  useDocumentTitle('Messages')
  const { token, sessionId } = useParams()
  const navigate = useNavigate()
  const isMobile = useMediaQuery('(max-width: 767px)')

  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [gateResult, setGateResult] = useState(null)
  const [convos, setConvos] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      setNotFound(false)
      try {
        const result = await getPortalData(token)
        if (cancelled) return
        if (result?.password_required) { setGateResult(result); return }
        if (!result) { setNotFound(true); return }
        setData(result)
      } catch {
        if (!cancelled) setNotFound(true)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => { cancelled = true }
  }, [token])

  const ready = !!data
  const loadConvos = useCallback(async () => {
    try {
      setConvos(await listPortalConversations(token))
      setError('')
    } catch (e) {
      setError(e.message || 'Could not load your messages.')
      setConvos(prev => prev || [])
    }
  }, [token])

  const live = useLiveTopic(ready && token ? `portal:${token}` : null, loadConvos)
  useEffect(() => {
    if (!ready) return undefined
    loadConvos()
    const t = setInterval(() => { if (document.visibilityState === 'visible') loadConvos() }, live ? LIVE_POLL_MS : POLL_MS)
    return () => clearInterval(t)
  }, [ready, loadConvos, live])

  if (notFound) {
    return (
      <PortalShell>
        <div className="min-h-screen flex items-center justify-center px-4">
          <div className="text-center max-w-sm">
            <p className="text-base font-medium" style={{ color: 'var(--text)' }}>This link isn't valid</p>
            <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
              The link may have been regenerated. Contact your photographer for an updated link.
            </p>
          </div>
        </div>
      </PortalShell>
    )
  }

  if (gateResult) {
    return (
      <PortalPasswordGate token={token} gateResult={gateResult}
        onUnlock={result => { setGateResult(null); setData(result) }} />
    )
  }

  if (loading || !data) {
    return (
      <ClientPortalLayout token={token} pendingContracts={0} pendingQuestionnaires={0}>
        <div className="flex items-center justify-center py-24">
          <div className="w-5 h-5 border-2 border-t-transparent rounded-full animate-spin"
            style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} />
        </div>
      </ClientPortalLayout>
    )
  }

  const list = convos || []
  const single = list.length === 1
  // One session opens straight away; on a computer the first of several does too.
  const autoId = list.length > 0 && (single || !isMobile) ? list[0].session_id : null
  const activeId = sessionId || autoId
  const active = list.find(c => c.session_id === activeId) || null

  // A phone with one session has no list to go back to: /messages goes to it.
  if (convos && single && isMobile && !sessionId) {
    return <Navigate to={`/client/${token}/messages/${list[0].session_id}`} replace />
  }

  const showList = list.length > 1 && (!isMobile || !sessionId)
  const showThread = !isMobile || !!sessionId
  const open = id => navigate(`/client/${token}/messages/${id}`)

  return (
    <ClientPortalLayout
      fill
      token={token}
      photographerId={data.client?.photographer_id}
      pendingContracts={(data.contracts || []).filter(needsSignature).length}
      pendingQuestionnaires={(data.pending_questionnaires || []).length}
      pendingInvoices={pendingInvoiceCount(data)}
      pendingGalleries={newGalleryCount(data)}
      pendingShotLists={pendingShotListCount(data)}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, height: '100%', minHeight: 0, maxWidth: 1080 }}>
        {!(isMobile && sessionId) && (
          <div>
            <h1 style={{ margin: 0, fontSize: 30, fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)' }}>Messages</h1>
            {list.length > 0 && (
              <p style={{ color: 'var(--text-muted)', margin: '6px 0 0', fontSize: 15 }}>
                Write to your photographer, in General or about a session.
              </p>
            )}
          </div>
        )}

        {convos === null ? (
          <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>Loading…</p>
        ) : list.length === 0 ? (
          <div data-testid="portal-messages-empty" className="flex flex-col items-center justify-center py-16 text-center">
            <MessageSquare size={28} style={{ color: 'var(--text-muted)', marginBottom: 10 }} />
            <p className="text-sm font-medium" style={{ color: 'var(--text)', margin: 0 }}>No messages yet</p>
            <p className="text-xs" style={{ color: 'var(--text-muted)', margin: '4px 0 0', maxWidth: 320 }}>
              Messages are turned off for now. Contact your photographer another way.
            </p>
            {error && <p role="alert" style={{ margin: '12px 0 0', fontSize: 12, color: 'var(--danger)' }}>{error}</p>}
          </div>
        ) : (
          <div style={{ display: 'flex', border: isMobile && sessionId ? 'none' : '1px solid var(--border)', borderRadius: isMobile && sessionId ? 0 : 16, overflow: 'hidden', flex: 1, minHeight: 0, margin: isMobile && sessionId ? '-1.75rem' : 0, background: 'var(--surface)' }}>
            {showList && (
              <div data-testid="portal-messages-list" style={{ width: isMobile ? '100%' : 300, flexShrink: 0, borderRight: isMobile ? 'none' : '1px solid var(--border)', overflowY: 'auto', minHeight: 0 }}>
                <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border)', fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>Conversations</div>
                {list.map(c => <SessionRow key={c.session_id} c={c} selected={c.session_id === activeId} onOpen={open} />)}
              </div>
            )}
            {showThread && (
              <div style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
                {active ? (
                  <Thread key={active.session_id} token={token} conv={active}
                    place={(data.sessions || []).find(x => x.id === active.session_id)?.location || ''}
                    showBack={isMobile && !single} onBack={() => navigate(`/client/${token}/messages`)} onChanged={loadConvos} />
                ) : (
                  <p data-testid="portal-messages-not-found" style={{ margin: 0, padding: 24, fontSize: 14, color: 'var(--text-muted)' }}>
                    This conversation is not available. <Link to={`/client/${token}/messages`} style={{ color: 'var(--link)' }}>Back to messages</Link>
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </ClientPortalLayout>
  )
}
