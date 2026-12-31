import { useCallback, useEffect, useState } from 'react'
import { MessageSquare } from 'lucide-react'
import { CardChat } from '../sessions/SessionMessagesCard.jsx'
import { useLiveTopic, usePhotographerTopic } from '../../hooks/useLiveTopic.js'
import { LIVE_POLL_MS } from '../../utils/liveBus.js'
import { getGeneralConversation, startGeneralConversation, isUnread, MESSAGES_CHANGED } from '../../utils/messagesApi.js'

// Client page -> Messages (v1.7.3).
//
// The General conversation with this client (the one that is not about a
// session): read it, write first, reply. The client sees it in their portal
// as "General". It follows the client's Messages switch (in the Client portal
// card below): off means no new conversation here. Session chats stay on the
// Session page; everything else is in the Messages inbox.

const POLL_MS = 8000

function Note({ children, testId }) {
  return <p data-testid={testId} style={{ margin: 0, padding: '16px 20px', fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>{children}</p>
}

export default function ClientMessagesCard({ client, onToast }) {
  const [conv, setConv] = useState(undefined) // undefined = looking, null = none yet
  const [busy, setBusy] = useState(false)
  const clientId = client.id
  const hasPortal = !!client.portal_token
  const chatOn = client.chat_enabled !== false
  const active = hasPortal
  const firstName = client.first_name || ''

  const loadConv = useCallback(async () => {
    try {
      setConv(await getGeneralConversation(clientId))
    } catch {
      setConv(prev => (prev === undefined ? null : prev))
    }
  }, [clientId])

  const topic = usePhotographerTopic()
  const live = useLiveTopic(active ? topic : null, loadConv)
  useEffect(() => {
    if (!active) return undefined
    loadConv()
    const t = setInterval(() => { if (document.visibilityState === 'visible') loadConv() }, live ? LIVE_POLL_MS : POLL_MS)
    window.addEventListener(MESSAGES_CHANGED, loadConv)
    return () => { clearInterval(t); window.removeEventListener(MESSAGES_CHANGED, loadConv) }
  }, [active, loadConv, live])

  async function start() {
    setBusy(true)
    try {
      await startGeneralConversation(clientId)
      await loadConv()
    } catch (e) {
      onToast?.({ message: e.message || 'Could not start the conversation', type: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const unread = conv && isUnread(conv) ? Math.max(conv.unread_count || 0, 1) : 0
  let summary = `General conversation with ${firstName || 'this client'}`
  if (!hasPortal) summary = 'Needs the portal link'
  else if (!chatOn && !conv) summary = 'Messages off'
  else if (conv?.last_message_preview) summary = `${conv.last_message_from_photographer ? 'You: ' : ''}${conv.last_message_preview}`
  else if (conv !== undefined) summary = 'No messages yet'

  let body
  if (!hasPortal) {
    body = <Note testId="client-messages-no-portal">Create this client's portal link below first. Messages show up in their portal as General.</Note>
  } else if (conv === undefined) {
    body = <Note>Loading...</Note>
  } else if (!conv && !chatOn) {
    body = <Note testId="client-messages-off">Messages are off for this client{firstName ? `, so ${firstName} doesn't see General in their portal` : ''}. Turn Messages on in the Client portal card below to bring it back.</Note>
  } else if (!conv) {
    body = (
      <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'flex-start' }}>
        <p data-testid="client-messages-empty" style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          No messages yet. {firstName ? `${firstName} can write to you from their portal, or you can write first.` : 'You can write first.'}
        </p>
        <button type="button" onClick={start} disabled={busy} data-testid="client-messages-start"
          style={{ fontSize: 13, fontWeight: 600, padding: '8px 14px', borderRadius: 8, border: 'none', background: '#6366f1', color: '#fff', cursor: busy ? 'default' : 'pointer', fontFamily: 'inherit', opacity: busy ? 0.7 : 1 }}>
          Start conversation
        </button>
      </div>
    )
  } else {
    body = <CardChat conv={conv} firstName={firstName} avatarKey={client.avatar_r2_key || null} onChanged={loadConv} />
  }

  return (
    <div className="rounded-2xl overflow-hidden" style={{ border: '1px solid var(--border)' }} data-testid="client-messages-card">
      <div className="px-5 py-4 flex items-center gap-3" style={{ borderBottom: '1px solid var(--border)', background: 'var(--bg-subtle)' }}>
        <MessageSquare size={16} style={{ color: 'var(--accent)', flexShrink: 0 }} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="font-medium text-sm" style={{ color: 'var(--text)', margin: 0 }}>Messages</h3>
            {unread > 0 && (
              <span className="text-[11px] font-bold rounded-full px-1.5" style={{ background: '#fee2e2', color: '#b91c1c' }}>{unread} new</span>
            )}
          </div>
          <p className="text-xs mt-0.5 truncate" data-testid="client-messages-summary" style={{ color: 'var(--text-muted)', margin: 0 }}>{summary}</p>
        </div>
      </div>
      <div style={{ background: 'var(--surface)' }}>{body}</div>
    </div>
  )
}
