import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Check, ChevronDown, ChevronLeft, Eye, EyeOff, ExternalLink, Globe, Images, ListChecks, Lock, LockOpen, MessageSquare, MoreHorizontal, Search } from 'lucide-react'
import Modal from '../components/ui/Modal.jsx'
import PortalMenu from '../components/ui/PortalMenu.jsx'
import Chat, { ChatAvatar } from '../components/chat/Chat.jsx'
import GalleryThread from '../components/messages/GalleryThread.jsx'
import ClientAvatarCircle from '../components/ui/ClientAvatarCircle.jsx'
import GalleryCoverAvatar from '../components/messages/GalleryCoverAvatar.jsx'
import { supabase } from '../supabaseClient.js'
import { getClientAvatarUrl } from '../utils/crmApi.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useMediaQuery } from '../hooks/useMediaQuery.js'
import { useLiveTopic, usePhotographerTopic } from '../hooks/useLiveTopic.js'
import { LIVE_POLL_MS } from '../utils/liveBus.js'
import {
  listConversations, getConversation, getMessages, getAllMessages, sendMessage, markRead, setClosed, hideMessage, unhideMessage,
  conversationName, isUnread, setViewingConversation, markShotListRead, markGalleryRead,
} from '../utils/messagesApi.js'

// ── Messages (v1.7.2) ────────────────────────────────────────────────────
// Every conversation in one place. This first slice shows the client portal
// conversations (source "portal"); website messages (source "website") use
// the same screens once the website form is added. On a computer the list
// and the open conversation sit side by side; on a phone the list is a page
// and a conversation opens full screen (/messages/:id) with the reply box
// above the keyboard. Mockups: "Messages: inbox, threads and website".
// It looks again every 8 seconds while the tab is open (live updates come
// in a later step).

const POLL_MS = 8000

// The chat's colors come from --bk-* variables; here they follow the app's theme.
const APP_CHAT_VARS = {
  '--bk-surface': 'var(--surface)',
  '--bk-ink': 'var(--text)',
  '--bk-muted': 'var(--text-muted)',
  '--bk-border': 'var(--border)',
  '--bk-bg-subtle': 'var(--surface-raised)',
  '--bk-accent': '#6366f1',
  '--bk-accent-rgb': '99, 102, 241',
  '--bk-accent-button-text': '#ffffff',
}

// All and Unread are pills; the rest are in the Source menu.
const SOURCE_FILTERS = [
  { key: 'portal', label: 'Portal', Icon: MessageSquare },
  { key: 'shot_list', label: 'Shot lists', Icon: ListChecks },
  { key: 'gallery', label: 'Galleries', Icon: Images },
  { key: 'website', label: 'Website', Icon: Globe },
  { key: 'closed', label: 'Locked', Icon: Lock },
]

// Below this width the list and the conversation take turns (one column).
const SINGLE_COLUMN_QUERY = '(max-width: 999px)'

function pillStyle(on) {
  return {
    padding: '5px 12px', borderRadius: 999, fontSize: 13, fontWeight: 500, cursor: 'pointer', whiteSpace: 'nowrap', fontFamily: 'inherit',
    display: 'inline-flex', alignItems: 'center', gap: 4,
    border: '1px solid var(--border)',
    background: on ? 'var(--text)' : 'var(--surface)',
    color: on ? 'var(--surface)' : 'var(--text-secondary)',
  }
}

const SOURCE_LABEL = { portal: 'Portal', website: 'Website', shot_list: 'Shot list', gallery: 'Gallery' }
const SOURCE_STYLE = {
  portal: { background: 'rgba(var(--tint, 99,102,241),0.12)', color: 'var(--ink-indigo, #4f46e5)' },
  website: { background: 'rgba(var(--tint-green, 16,185,129),0.12)', color: 'var(--ink-green, #047857)' },
  shot_list: { background: 'rgba(245,158,11,0.14)', color: 'var(--ink-amber, #b45309)' },
  gallery: { background: 'rgba(14,165,233,0.14)', color: 'var(--ink-blue, #0369a1)' },
}

function whenLabel(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  const days = (now - d) / 86400000
  if (days < 6) return d.toLocaleDateString(undefined, { weekday: 'short' })
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function subjectOf(c) {
  if (c.session?.name) return c.session.name
  if (c.source === 'website') return 'Website message'
  return c.source === 'portal' ? 'General' : ''
}

function ConversationRow({ c, selected, onOpen }) {
  const unread = isUnread(c) && !selected
  const count = Math.max(c.unread_count || 0, 1)
  const name = conversationName(c)
  // Who wrote the last message: "You" for the studio, else the person's first name.
  const theirName = (c.source === 'shot_list' || c.source === 'gallery' ? (c.visitor_name || c.client?.first_name) : (c.client?.first_name || name)) || ''
  const youPrefix = c.last_message_from_photographer ? 'You: ' : (theirName.trim().split(/\s+/)[0] ? `${theirName.trim().split(/\s+/)[0]}: ` : '')
  return (
    <button type="button" onClick={() => onOpen(c)} data-testid="messages-row" data-unread={unread ? 'true' : 'false'}
      aria-current={selected ? 'true' : undefined}
      style={{
        display: 'flex', gap: 12, width: '100%', textAlign: 'left', padding: '13px 16px', cursor: 'pointer',
        border: 'none', borderBottom: '1px solid var(--border)', fontFamily: 'inherit', color: 'var(--text)',
        background: selected ? 'rgba(var(--tint, 99,102,241),0.08)' : 'var(--surface)',
      }}>
      {c.client ? <ClientAvatarCircle client={c.client} size={40} />
        : c.source === 'gallery' ? <GalleryCoverAvatar name={name} coverKey={c.cover_r2_key} size={40} />
        : <ChatAvatar name={name} url={null} size={40} />}
      <span style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
        <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
          <span style={{ fontSize: 14, fontWeight: unread ? 600 : 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
          <span style={{ fontSize: 12, color: 'var(--text-muted)', flexShrink: 0 }}>{whenLabel(c.last_message_at)}</span>
        </span>
        <span style={{ display: 'flex', gap: 8, alignItems: 'center', minWidth: 0 }}>
          <span style={{ fontSize: 11, fontWeight: 600, borderRadius: 999, padding: '2px 8px', flexShrink: 0, ...SOURCE_STYLE[c.source] }}>{SOURCE_LABEL[c.source] || c.source}</span>
          <span style={{ fontSize: 12, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{subjectOf(c)}</span>
        </span>
        <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 13, color: unread ? 'var(--text)' : 'var(--text-muted)', fontWeight: unread ? 600 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {youPrefix}{c.last_message_preview}
          </span>
          {unread && (
            <span aria-label={`${count} unread`} data-testid="messages-row-count"
              style={{ minWidth: 20, height: 20, padding: '0 6px', boxSizing: 'border-box', borderRadius: 999, background: '#6366f1', color: '#fff', fontSize: 11, fontWeight: 700, lineHeight: '20px', textAlign: 'center', flexShrink: 0 }}>
              {count > 99 ? '99+' : count}
            </span>
          )}
        </span>
      </span>
    </button>
  )
}

function Thread({ conv, isMobile, onBack, onChanged }) {
  const [messages, setMessages] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)
  const [showHidden, setShowHidden] = useState(false)
  const [notice, setNotice] = useState(null)
  const navigate = useNavigate()
  const id = conv.id
  const closed = !!conv.closed_at
  const [avatarSrc, setAvatarSrc] = useState(null)
  const avatarKey = conv.client?.avatar_r2_key || null

  useEffect(() => {
    setAvatarSrc(null)
    if (!avatarKey) return undefined
    let cancelled = false
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (cancelled || !session?.access_token) return
      getClientAvatarUrl(avatarKey, session.access_token).then(u => { if (!cancelled) setAvatarSrc(u) })
    })
    return () => { cancelled = true }
  }, [avatarKey])

  const load = useCallback(async () => {
    try {
      setMessages(await (showHidden ? getAllMessages(id) : getMessages(id)))
      setError('')
    } catch (e) {
      setError(e.message || 'Couldn’t load the messages.')
    }
  }, [id, showHidden])

  const liveTopic = usePhotographerTopic()
  const live = useLiveTopic(liveTopic, load)
  useEffect(() => {
    load()
    const t = setInterval(() => { if (document.visibilityState === 'visible') load() }, live ? LIVE_POLL_MS : POLL_MS)
    return () => clearInterval(t)
  }, [load, live])

  async function handlePost(text) {
    await sendMessage(id, text)
    await load()
    onChanged()
  }

  async function handleHide(m) {
    try {
      await hideMessage(m.id)
      setNotice(m.id)
      await load()
      onChanged()
    } catch (e) {
      setError(e.message || 'Couldn’t hide that message.')
    }
  }

  async function handleUnhide(m) {
    try {
      await unhideMessage(m.id)
      setNotice(null)
      await load()
      onChanged()
    } catch (e) {
      setError(e.message || 'Couldn’t unhide that message.')
    }
  }

  async function toggleClosed() {
    setBusy(true)
    try {
      await setClosed(id, !closed)
      setConfirmClose(false)
      onChanged()
    } catch (e) {
      setError(e.message || 'Couldn’t change the conversation.')
    } finally {
      setBusy(false)
    }
  }

  const chat = (messages || []).map(m => ({ ...m, from_photographer: false }))
  const name = conversationName(conv)
  return (
    <div data-testid="messages-thread" style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, background: 'var(--surface)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
        {isMobile && (
          <button type="button" onClick={onBack} aria-label="Back to messages" data-testid="messages-back"
            style={{ background: 'none', border: 'none', color: 'var(--text)', cursor: 'pointer', padding: 4, display: 'inline-flex' }}>
            <ChevronLeft size={22} />
          </button>
        )}
        <ChatAvatar name={name} url={avatarSrc} size={36} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {[subjectOf(conv), SOURCE_LABEL[conv.source]].filter(Boolean).join(' · ')}
          </div>
        </div>
        <PortalMenu
          trigger={
            <button type="button" aria-label="Conversation options" data-testid="messages-menu"
              style={{ width: 34, height: 34, borderRadius: 8, border: 'none', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <MoreHorizontal size={18} />
            </button>
          }
          items={[
            ...(conv.session_id ? [{ label: 'Open session', icon: <ExternalLink size={13} />, onClick: () => navigate(`/sessions/${conv.session_id}`), testId: 'messages-open-session' }] : []),
            { label: showHidden ? 'Hide hidden' : 'Show hidden', icon: showHidden ? <EyeOff size={13} /> : <Eye size={13} />, onClick: () => setShowHidden(v => !v), testId: 'messages-toggle-hidden' },
            closed
              ? { label: 'Unlock chat', icon: <LockOpen size={13} />, onClick: toggleClosed, testId: 'messages-toggle-closed' }
              : { label: 'Lock chat', icon: <Lock size={13} />, onClick: () => setConfirmClose(true), testId: 'messages-toggle-closed' },
          ]} />
      </div>

      <div style={{ ...APP_CHAT_VARS, color: 'var(--text)', flex: 1, minHeight: 0, padding: '14px 16px' }}>
        {messages === null && !error ? (
          <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>Loading…</p>
        ) : (
          <Chat testId="messages-chat" itemTestId="messages-message" comments={chat}
            canComment={!closed} onPost={handlePost} placeholder="Write a reply…"
            emptyText="No messages yet. Say hello." studioName="You"
            avatarUrl={() => avatarSrc} fill
            actions={m => (
              <>
                {' \u00b7 '}
                {m.hidden && (
                  <>
                    <span data-testid="chat-hidden-label" style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', padding: '1px 6px', borderRadius: 999, background: 'rgba(245, 158, 11, 0.16)', color: 'var(--ink-amber, #b45309)' }}>Hidden from client</span>
                    {' \u00b7 '}
                  </>
                )}
                <button type="button" onClick={() => (m.hidden ? handleUnhide(m) : handleHide(m))}
                  aria-label={`${m.hidden ? 'Unhide' : 'Hide'} message from ${m.mine ? 'you' : m.author}`}
                  data-testid={m.hidden ? 'messages-unhide' : 'messages-hide'}
                  style={{ color: 'inherit', background: 'none', border: 'none', cursor: 'pointer', padding: 0, fontSize: 'inherit', fontFamily: 'inherit', textDecoration: 'underline' }}>
                  {m.hidden ? 'Unhide' : 'Hide'}
                </button>
              </>
            )} />
        )}
      </div>

      {notice && (
        <div data-testid="messages-hidden-notice" role="status" style={{ padding: '10px 16px', borderTop: '1px solid var(--border)', background: 'var(--surface-raised)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, fontSize: 13, color: 'var(--text-secondary)', flexShrink: 0 }}>
          <span>Message hidden. {name.split(' ')[0]} can no longer see it.</span>
          <span style={{ display: 'inline-flex', gap: 14, flexShrink: 0 }}>
            <button type="button" onClick={() => handleUnhide({ id: notice })} data-testid="messages-undo-hide"
              style={{ background: 'none', border: 'none', color: 'var(--ink-accent, #6366f1)', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, padding: 0 }}>
              Undo
            </button>
            <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss"
              style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, padding: 0 }}>
              Dismiss
            </button>
          </span>
        </div>
      )}
      {closed && (
        <div data-testid="messages-closed-bar" style={{ padding: '12px 16px', borderTop: '1px solid var(--border)', background: 'var(--surface-raised)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13, color: 'var(--text-muted)', flexShrink: 0 }}>
          <span>Locked. {name.split(' ')[0]} can read this but not reply.</span>
          <button type="button" onClick={toggleClosed} disabled={busy}
            style={{ background: 'none', border: 'none', color: 'var(--ink-accent, #6366f1)', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13 }}>
            Unlock
          </button>
        </div>
      )}
      {error && <p role="alert" style={{ margin: 0, padding: '8px 16px', fontSize: 12, color: 'var(--ink-red, #ef4444)', flexShrink: 0 }}>{error}</p>}
      {confirmClose && (
        <Modal title="Lock this chat?" onClose={() => setConfirmClose(false)} size="sm">
          <p data-testid="messages-close-confirm" style={{ margin: '0 0 16px', fontSize: 14, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
            {name.split(' ')[0]} will still be able to read it, but won't be able to reply. You can unlock it any time.
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" onClick={() => setConfirmClose(false)} data-testid="messages-close-cancel"
              style={{ height: 36, padding: '0 14px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' }}>
              Cancel
            </button>
            <button type="button" onClick={toggleClosed} disabled={busy} data-testid="messages-close-confirm-button"
              style={{ height: 36, padding: '0 14px', borderRadius: 8, border: 'none', background: '#dc2626', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', opacity: busy ? 0.6 : 1 }}>
              Lock chat
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

export default function Messages() {
  useDocumentTitle('Messages')
  const { id } = useParams()
  const navigate = useNavigate()
  const isMobile = useMediaQuery('(max-width: 767px)')
  const singleColumn = useMediaQuery(SINGLE_COLUMN_QUERY)

  const [convos, setConvos] = useState(null)
  const [extra, setExtra] = useState(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const marked = useRef('')

  const load = useCallback(async () => {
    try {
      setConvos(await listConversations())
      setError('')
    } catch (e) {
      setError(e.message || 'Couldn’t load your messages.')
      setConvos(prev => prev || [])
    }
  }, [])

  const liveTopic = usePhotographerTopic()
  const live = useLiveTopic(liveTopic, load)
  useEffect(() => {
    load()
    const t = setInterval(() => { if (document.visibilityState === 'visible') load() }, live ? LIVE_POLL_MS : POLL_MS)
    return () => clearInterval(t)
  }, [load, live])

  // A conversation opened by link that is not in the list yet (just started).
  const inList = convos && id ? convos.find(c => c.id === id) : null
  useEffect(() => {
    if (!id || !convos || inList) return
    let cancelled = false
    getConversation(id).then(c => { if (!cancelled) setExtra(c) }).catch(() => {})
    return () => { cancelled = true }
  }, [id, convos, inList])

  const selected = inList || (extra && extra.id === id ? extra : null)

  // The open conversation does not count as unread while you are looking at it.
  const viewingId = selected?.id || null
  useEffect(() => {
    setViewingConversation(viewingId)
    return () => setViewingConversation(null)
  }, [viewingId])

  // Opening a conversation reads it (and again when a new client message lands while it is open).
  const readKey = selected && isUnread(selected) ? `${selected.id}:${selected.last_client_message_at}` : ''
  useEffect(() => {
    if (!readKey || marked.current === readKey) return
    marked.current = readKey
    // Gallery rows are not portal conversations; their own function reads them.
    const reading = selected.source === 'gallery' ? markGalleryRead(selected.gallery_id) : markRead(selected.id)
    reading.then(load).catch(() => { marked.current = '' })
  }, [readKey, selected, load])

  const unreadTotal = useMemo(() => (convos || []).reduce((n, c) => n + (isUnread(c) && c.id !== viewingId ? Math.max(c.unread_count || 0, 1) : 0), 0), [convos, viewingId])

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (convos || []).filter(c => {
      if (!c.last_message_preview && c.id !== id) return false
      if (filter === 'unread' && !isUnread(c)) return false
      if (filter === 'closed' && !c.closed_at) return false
      if (filter !== 'closed' && filter !== 'unread' && filter !== 'all' && c.source !== filter) return false
      if (filter === 'all' && c.closed_at && false) return false
      if (q && !(`${conversationName(c)} ${subjectOf(c)} ${c.last_message_preview || ''}`.toLowerCase().includes(q))) return false
      return true
    })
  }, [convos, filter, search, id])

  // Shot list rows read their comments and open the session's shot list.
  const open = useCallback(c => {
    if (c.source === 'shot_list') {
      markShotListRead(c.shot_list_id).then(load).catch(() => {})
      navigate(`/sessions/${c.session_id}#shot-list`)
      return
    }
    navigate(`/messages/${c.id}`)
  }, [navigate, load])

  const showList = !singleColumn || !id
  const showThread = !singleColumn || !!id
  const fullBleed = isMobile && !!id
  const sourceFilter = SOURCE_FILTERS.find(s => s.key === filter) || null

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, height: '100%', minHeight: 0 }}>
      {showList && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: 'var(--text)' }}>Messages</h1>
            <p data-testid="messages-subtitle" style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
              {convos === null ? ' ' : `${unreadTotal} unread · ${(convos || []).filter(c => c.last_message_preview).length} conversations`}
            </p>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, height: 36, padding: '0 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', width: isMobile ? '100%' : 260, boxSizing: 'border-box' }}>
            <Search size={14} style={{ color: 'var(--text-muted)' }} />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search messages…" aria-label="Search messages"
              style={{ border: 'none', outline: 'none', background: 'transparent', flex: 1, minWidth: 0, fontSize: 13, color: 'var(--text)', fontFamily: 'inherit' }} />
          </label>
        </div>
      )}

      <div style={{ display: 'flex', border: fullBleed ? 'none' : '1px solid var(--border)', borderRadius: fullBleed ? 0 : 12, overflow: 'hidden', flex: 1, minHeight: 0, margin: fullBleed ? '-1rem -1rem -1rem' : 0, background: 'var(--surface)' }}>
        {showList && (
          <div style={{ width: singleColumn ? '100%' : 'clamp(280px, 40%, 400px)', flexShrink: 0, borderRight: singleColumn ? 'none' : '1px solid var(--border)', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            <div role="tablist" aria-label="Filter messages" style={{ display: 'flex', gap: 6, padding: '10px 16px', borderBottom: '1px solid var(--border)', alignItems: 'center', flexShrink: 0 }}>
              <button type="button" role="tab" aria-selected={filter === 'all'} onClick={() => setFilter('all')} data-testid="messages-filter-all" style={pillStyle(filter === 'all')}>All</button>
              <button type="button" role="tab" aria-selected={filter === 'unread'} onClick={() => setFilter('unread')} data-testid="messages-filter-unread" style={pillStyle(filter === 'unread')}>
                Unread{unreadTotal > 0 ? ` \u00b7 ${unreadTotal}` : ''}
              </button>
              <PortalMenu
                mobileList
                triggerTestId="messages-filter-source"
                triggerLabel={sourceFilter ? `Source: ${sourceFilter.label}` : 'Filter by source'}
                trigger={
                  <button type="button" tabIndex={-1} style={pillStyle(!!sourceFilter)}>
                    {sourceFilter ? sourceFilter.label : 'Source'}
                    <ChevronDown size={13} />
                  </button>
                }
                items={SOURCE_FILTERS.map(s => ({
                  label: s.label,
                  testId: `messages-filter-${s.key}`,
                  selected: s.key === filter,
                  // Computer: a check beside the current source. Phone: the source's icon, and the list adds the check.
                  icon: isMobile
                    ? <s.Icon size={16} />
                    : s.key === filter ? <Check size={13} /> : <span style={{ width: 13, display: 'inline-block' }} />,
                  onClick: () => setFilter(s.key === filter ? 'all' : s.key),
                }))}
              />
            </div>
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }} data-testid="messages-list">
              {convos === null ? (
                <p style={{ margin: 0, padding: 16, fontSize: 13, color: 'var(--text-muted)' }}>Loading…</p>
              ) : shown.length === 0 ? (
                <div data-testid="messages-empty" style={{ padding: '40px 24px', textAlign: 'center', color: 'var(--text-muted)' }}>
                  <MessageSquare size={28} style={{ opacity: 0.5 }} />
                  <p style={{ margin: '10px 0 4px', fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>
                    {filter === 'all' && !search ? 'No messages yet' : 'Nothing here'}
                  </p>
                  <p style={{ margin: 0, fontSize: 13, lineHeight: 1.45 }}>
                    {filter === 'all' && !search
                      ? 'When a client writes to you from their portal or comments on a shot list, it shows up here.'
                      : 'No conversations match.'}
                  </p>
                </div>
              ) : (
                shown.map(c => <ConversationRow key={c.id} c={c} selected={c.id === id} onOpen={open} />)
              )}
              {error && <p role="alert" style={{ margin: 0, padding: 16, fontSize: 12, color: 'var(--ink-red, #ef4444)' }}>{error}</p>}
            </div>
          </div>
        )}

        {showThread && (
          <div style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
            {selected ? (
              selected.source === 'gallery'
                ? <GalleryThread key={selected.id} conv={selected} isMobile={singleColumn} onBack={() => navigate('/messages')} onChanged={load} />
                : <Thread key={selected.id} conv={selected} isMobile={singleColumn} onBack={() => navigate('/messages')} onChanged={load} />
            ) : id && convos ? (
              <p data-testid="messages-not-found" style={{ margin: 0, padding: 24, fontSize: 14, color: 'var(--text-muted)' }}>
                This conversation isn’t available. <Link to="/messages" style={{ color: 'var(--ink-accent, #6366f1)' }}>Back to messages</Link>
              </p>
            ) : (
              <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: 14 }}>
                {convos ? 'Select a conversation' : ''}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
