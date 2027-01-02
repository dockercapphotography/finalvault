import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { MessageSquare } from 'lucide-react'
import SessionSection from './SessionSection.jsx'
import Chat from '../chat/Chat.jsx'
import { updateSession } from '../../utils/sessionApi.js'
import { supabase } from '../../supabaseClient.js'
import { getClientAvatarUrl } from '../../utils/crmApi.js'
import { useLiveTopic, usePhotographerTopic } from '../../hooks/useLiveTopic.js'
import { LIVE_POLL_MS } from '../../utils/liveBus.js'
import {
  getSessionConversation, getMessages, sendMessage, markRead, startConversation, isUnread, MESSAGES_CHANGED, setViewingConversation,
} from '../../utils/messagesApi.js'

// Session Detail -> Messages (v1.7.2).
//
// The chat with this session's client, right on the session: read, reply,
// and the per-session switch that turns chat on or off (the client's portal
// stops showing it when it is off; nothing is deleted). Private sessions
// only, and the session needs a client. Everything else about messages
// (hiding, locking, the whole inbox) lives on the Messages page, one tap
// away. It looks again every 8 seconds while the tab is open.

const POLL_MS = 8000

// The chat's colors come from --bk-* variables; here they follow the app's theme.
const CHAT_VARS = {
  '--bk-surface': 'var(--surface)',
  '--bk-ink': 'var(--text)',
  '--bk-muted': 'var(--text-muted)',
  '--bk-border': 'var(--border)',
  '--bk-bg-subtle': 'var(--surface-raised)',
  '--bk-accent': '#6366f1',
  '--bk-accent-rgb': '99, 102, 241',
  '--bk-accent-button-text': '#ffffff',
}

function ChatSwitch({ on, onToggle, disabled }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{on ? 'Chat on' : 'Chat off'}</span>
      <button type="button" role="switch" aria-checked={on} aria-label="Chat for this session" onClick={onToggle} disabled={disabled}
        data-testid="session-chat-switch"
        style={{
          width: 38, height: 22, borderRadius: 999, border: 'none', padding: 2, cursor: disabled ? 'not-allowed' : 'pointer',
          background: on ? '#6366f1' : 'var(--border)', opacity: disabled ? 0.5 : 1, display: 'inline-flex', alignItems: 'center',
          justifyContent: on ? 'flex-end' : 'flex-start', transition: 'background 0.15s',
        }}>
        <span style={{ width: 18, height: 18, borderRadius: 999, background: '#fff', boxShadow: '0 1px 2px rgba(0,0,0,0.25)' }} />
      </button>
    </span>
  )
}

function Note({ children, testId }) {
  return <p data-testid={testId} style={{ margin: 0, padding: '16px 20px', fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>{children}</p>
}

// fill: takes the height of what it is in, instead of its own
export function CardChat({ conv, firstName, avatarKey, onChanged, fill }) {
  const id = conv.id
  const closed = !!conv.closed_at
  // The client's photo, when they have one (the Messages page does the same).
  const [avatarSrc, setAvatarSrc] = useState(null)
  useEffect(() => {
    if (!avatarKey) return undefined
    let cancelled = false
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (cancelled || !session?.access_token) return
      getClientAvatarUrl(avatarKey, session.access_token).then(u => { if (!cancelled) setAvatarSrc(u) })
    })
    return () => { cancelled = true }
  }, [avatarKey])
  useEffect(() => {
    setViewingConversation(id)
    return () => setViewingConversation(null)
  }, [id])
  const [messages, setMessages] = useState(null)
  const [error, setError] = useState('')
  const marked = useRef('')

  const load = useCallback(async () => {
    try {
      setMessages(await getMessages(id))
      setError('')
    } catch (e) {
      setError(e.message || 'Could not load the messages.')
    }
  }, [id])

  const topic = usePhotographerTopic()
  const live = useLiveTopic(topic, load)
  useEffect(() => {
    load()
    const t = setInterval(() => { if (document.visibilityState === 'visible') load() }, live ? LIVE_POLL_MS : POLL_MS)
    return () => clearInterval(t)
  }, [load, live])

  // Seeing the chat reads it (and again when a new client message lands while it is open).
  const readKey = isUnread(conv) ? `${id}:${conv.last_client_message_at}` : ''
  useEffect(() => {
    if (!readKey || marked.current === readKey) return
    marked.current = readKey
    markRead(id).then(onChanged).catch(() => { marked.current = '' })
  }, [readKey, id, onChanged])

  async function handlePost(text) {
    await sendMessage(id, text)
    await load()
    onChanged()
  }

  const chat = (messages || []).map(m => ({ ...m, from_photographer: false }))
  return (
    <div data-testid="session-messages-chat" style={{ ...CHAT_VARS, color: 'var(--text)', ...(fill && { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }) }}>
      <div style={{ padding: '14px 16px', ...(fill && { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }) }}>
        {error && <p role="alert" style={{ margin: '0 0 8px', fontSize: 12, color: 'var(--ink-red, #b91c1c)' }}>{error}</p>}
        {messages === null && !error ? (
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>Loading...</p>
        ) : (
          <Chat testId="session-messages-thread" itemTestId="session-messages-message" comments={chat}
            canComment={!closed} onPost={handlePost} placeholder="Write a reply..."
            emptyText={`No messages yet. Say hello to ${firstName || 'your client'}.`} studioName="You"
            avatarUrl={() => (avatarKey ? avatarSrc : null)} {...(fill ? { fill: true } : { maxHeight: 360 })} />
        )}
      </div>
      <div style={{ padding: '10px 16px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, fontSize: 12, color: 'var(--text-muted)' }}>
        <span data-testid="session-messages-locked">{closed ? `Locked. ${firstName || 'The client'} can read this but not reply. Unlock it in Messages.` : ''}</span>
        <Link to={`/messages/${id}`} data-testid="session-messages-open" style={{ color: 'var(--ink-accent, #6366f1)', fontWeight: 600, textDecoration: 'none', whiteSpace: 'nowrap' }}>
          Open in Messages
        </Link>
      </div>
    </div>
  )
}

export default function SessionMessagesCard({ session, onSessionChange, onToast }) {
  const [conv, setConv] = useState(undefined) // undefined = looking, null = none yet
  const [busy, setBusy] = useState(false)
  const sessionId = session.id
  const hasClient = !!session.client_id
  const chatOn = session.chat_enabled !== false
  const firstName = session.clients?.first_name || ''

  const loadConv = useCallback(async () => {
    try {
      setConv(await getSessionConversation(sessionId))
    } catch {
      setConv(prev => (prev === undefined ? null : prev))
    }
  }, [sessionId])

  const topic = usePhotographerTopic()
  const live = useLiveTopic(hasClient && chatOn ? topic : null, loadConv)
  useEffect(() => {
    if (!hasClient || !chatOn) return undefined
    loadConv()
    const t = setInterval(() => { if (document.visibilityState === 'visible') loadConv() }, live ? LIVE_POLL_MS : POLL_MS)
    window.addEventListener(MESSAGES_CHANGED, loadConv)
    return () => { clearInterval(t); window.removeEventListener(MESSAGES_CHANGED, loadConv) }
  }, [hasClient, chatOn, loadConv, live])

  async function toggle() {
    setBusy(true)
    try {
      await updateSession(sessionId, { chatEnabled: !chatOn })
      onSessionChange({ chat_enabled: !chatOn })
      onToast?.({ message: chatOn ? 'Chat turned off for this session' : 'Chat turned on for this session', type: 'success' })
    } catch (e) {
      onToast?.({ message: e.message || 'Could not change chat', type: 'error' })
    } finally {
      setBusy(false)
    }
  }

  async function start() {
    setBusy(true)
    try {
      await startConversation(sessionId)
      await loadConv()
    } catch (e) {
      onToast?.({ message: e.message || 'Could not start the conversation', type: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const unread = conv && isUnread(conv) ? Math.max(conv.unread_count || 0, 1) : 0
  let summary = 'Chat with your client'
  if (!hasClient) summary = 'Link a client to use chat'
  else if (!chatOn) summary = 'Chat off'
  else if (conv?.last_message_preview) summary = `${conv.last_message_from_photographer ? 'You: ' : ''}${conv.last_message_preview}`
  else if (conv !== undefined) summary = 'No messages yet'

  const sw = <ChatSwitch on={chatOn && hasClient} onToggle={toggle} disabled={busy || !hasClient} />

  let body
  if (!hasClient) {
    body = <Note testId="session-messages-no-client">Link a client to this session to chat with them. Chat appears in the client's portal.</Note>
  } else if (!chatOn) {
    body = <Note testId="session-messages-off">Chat is off for this session{firstName ? `, so ${firstName} doesn't see it in their portal` : ''}. Existing messages are kept. Turn the switch on to bring it back.</Note>
  } else if (conv === undefined) {
    body = <Note>Loading...</Note>
  } else if (conv === null) {
    body = (
      <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'flex-start' }}>
        <p data-testid="session-messages-empty" style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          No messages yet. {firstName ? `${firstName} can message you from their portal, or you can write first.` : 'You can write first.'}
        </p>
        <button type="button" onClick={start} disabled={busy} data-testid="session-messages-start"
          style={{ fontSize: 13, fontWeight: 600, padding: '8px 14px', borderRadius: 8, border: 'none', background: '#6366f1', color: '#fff', cursor: busy ? 'default' : 'pointer', fontFamily: 'inherit', opacity: busy ? 0.7 : 1 }}>
          Start conversation
        </button>
      </div>
    )
  } else {
    body = <CardChat conv={conv} firstName={firstName} avatarKey={session.clients?.avatar_r2_key || null} onChanged={loadConv} />
  }

  return (
    <SessionSection id="session-messages" icon={MessageSquare} title="Messages" testId="session-messages-card"
      summary={summary} badge={unread ? `${unread} new` : null} action={sw}
      phoneAction={<div style={{ display: 'flex', justifyContent: 'flex-end' }}>{sw}</div>}>
      {body}
    </SessionSection>
  )
}
