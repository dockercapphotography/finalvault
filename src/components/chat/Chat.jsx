import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Send, ArrowDown } from 'lucide-react'
import { authorKey } from '../../utils/chat.js'

// Shared chat (v1.7.2 step 0: moved here from shotlists/ShotListChat.jsx; studioTag
// names the label on the studio's messages). Messaging-style comments for the client shot list page (v1.7.0 step 6d,
// mockups "Shot list: layout options", locked Dec 14). One component for the
// three places comments show: the whole-list conversation, the pose sheet on
// phones and the pose side panel on desktops.
//   - your own messages: accent-colored bubbles on the right, "You · time"
//   - the photographer: dark bubbles with the Photographer tag and their photo
//   - everyone else: on the left with their photo (or initials) and name
//   - day dividers; back-to-back messages from one person are grouped
// Uses the page's --bk-* branding variables. dark = on the black larger view.
//
// Scrolling (Dec 15): with fill (fills its parent) or maxHeight, the
// messages scroll on their own and the reply box stays underneath. It opens
// at the newest message and stays pinned there while photos load and new
// messages arrive, unless the reader has scrolled up; then a "New messages"
// button takes them down. Sending always scrolls to your message.

const AVATAR_COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#14b8a6'] // as ClientAvatarCircle

function avatarColor(str) {
  let hash = 0
  for (let i = 0; i < (str || '').length; i++) hash = str.charCodeAt(i) + ((hash << 5) - hash)
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length]
}

function initials(name) {
  const parts = (name || '?').trim().split(/\s+/)
  return ((parts[0]?.[0] || '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

// A round profile photo, or colored initials when there is none (or it
// fails to load).
export function ChatAvatar({ name, url, size = 30, ring }) {
  const [failed, setFailed] = useState(false)
  const base = {
    width: size, height: size, borderRadius: 999, flexShrink: 0, overflow: 'hidden', display: 'inline-flex',
    alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', ...(ring ? { border: `2px solid ${ring}` } : {}),
  }
  if (url && !failed) {
    return (
      <span data-testid="chat-avatar" data-has-photo="true" style={base}>
        <img src={url} alt="" onError={() => setFailed(true)} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      </span>
    )
  }
  return (
    <span data-testid="chat-avatar" aria-hidden="true"
      style={{ ...base, background: avatarColor(name), color: '#fff', fontSize: Math.round(size * 0.38), fontWeight: 700 }}>
      {initials(name)}
    </span>
  )
}

// Up to three faces, overlapping, for a conversation's participants.
export function FaceStack({ people, ring = 'var(--bk-surface)' }) {
  return (
    <span style={{ display: 'inline-flex' }}>
      {people.slice(0, 3).map((p, i) => (
        <span key={p.key} style={{ marginLeft: i ? -7 : 0, display: 'inline-flex' }}>
          <ChatAvatar name={p.name} url={p.url} size={22} ring={ring} />
        </span>
      ))}
    </span>
  )
}

function dayLabel(d) {
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  if (d.toDateString() === today.toDateString()) return 'Today'
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}

function timeLabel(d) {
  return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

// Messages from one person this close together are a burst: one time, under the last.
const BURST_MS = 5 * 60 * 1000

function Bubble({ c, first, dark, studioName, studioTag, avatarUrl, testId, actions, grouped, revealed, onToggle }) {
  const when = timeLabel(new Date(c.created_at))
  const meta = { fontSize: 11, color: dark ? 'rgba(255,255,255,0.5)' : 'var(--bk-muted)', marginTop: 3 }
  const text = { padding: '9px 13px', fontSize: 14, lineHeight: 1.45, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }
  // A message the studio hid from the client (only listed under "Show hidden").
  const hid = !!c.hidden
  // Inside a burst the time is tucked away until the message is tapped.
  const tuck = grouped && !revealed && !hid
  const tap = grouped && !hid ? {
    role: 'button', tabIndex: 0, 'aria-expanded': !!revealed,
    onClick: () => onToggle(c.id),
    onKeyDown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(c.id) } },
  } : null
  const tapStyle = tap ? { cursor: 'pointer' } : null
  const closer = tuck ? { marginBottom: -6 } : null
  const hiddenBubble = hid ? { opacity: 0.6, border: '1.5px dashed var(--bk-muted)' } : null

  if (c.mine) {
    return (
      <div data-testid={testId} data-from="me" data-hidden={hid ? 'true' : undefined} style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', ...closer }}>
        <div {...tap} style={{ ...text, maxWidth: '80%', borderRadius: '18px 18px 4px 18px', background: 'var(--bk-accent)', color: 'var(--bk-accent-button-text, #fff)', ...hiddenBubble, ...tapStyle }}>{c.body}</div>
        {!tuck && <span style={meta}>You · {when}{actions?.(c)}</span>}
      </div>
    )
  }

  const studio = c.from_photographer
  const name = studio ? studioName : c.author
  const bubble = studio
    ? (dark ? { background: '#fff', color: '#111827' } : { background: 'var(--bk-ink)', color: 'var(--bk-surface)' })
    : (dark
      ? { background: 'rgba(255,255,255,0.12)', color: '#fff' }
      : { background: 'color-mix(in srgb, var(--bk-ink) 6%, var(--bk-surface))', color: 'var(--bk-ink)' })
  return (
    <div data-testid={testId} data-from={studio ? 'photographer' : 'other'} data-hidden={hid ? 'true' : undefined} style={{ display: 'flex', gap: 8, alignItems: 'flex-end', ...closer }}>
      {first ? <ChatAvatar name={name} url={avatarUrl(c.avatar_key)} /> : <span style={{ width: 30, flexShrink: 0 }} />}
      <div style={{ maxWidth: '80%', minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
        {first && (
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 12, fontWeight: 600, marginBottom: 3, color: dark ? 'rgba(255,255,255,0.85)' : 'var(--bk-ink)' }}>
            {name}
            {studio && (
              <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', padding: '1px 6px', borderRadius: 999, background: 'rgba(var(--bk-accent-rgb), 0.14)', color: dark ? '#fff' : 'var(--bk-accent)' }}>{studioTag}</span>
            )}
          </span>
        )}
        <div {...tap} style={{ ...text, borderRadius: '18px 18px 18px 4px', ...bubble, ...hiddenBubble, ...tapStyle }}>{c.body}</div>
        {!tuck && <span style={meta}>{when}{actions?.(c)}</span>}
      </div>
    </div>
  )
}

// One conversation. fill / maxHeight: the messages scroll on their own
// (newest in view) and the box stays at the bottom. The photographer's Session page
// card uses it too (step 7a), with itemTestId and actions (a Hide link
// under each message); there "You" is the photographer.
export default function Chat({ comments, canComment, onPost, placeholder, dark, fill, maxHeight, testId, studioName, studioTag = 'Photographer', avatarUrl, emptyText, itemTestId = 'client-comment', actions, before, openAtTop }) {
  const [body, setBody] = useState('')
  const [posting, setPosting] = useState(false)
  const [error, setError] = useState('')
  const [newCount, setNewCount] = useState(0)
  const [revealed, setRevealed] = useState(null)
  const toggleReveal = id => setRevealed(r => (r === id ? null : id))
  const scroller = useRef(null)
  const content = useRef(null)
  const atBottom = useRef(true)
  const seenCount = useRef(comments.length)
  const scrolls = !!(fill || maxHeight)

  const toBottom = useCallback(() => {
    const el = scroller.current
    if (!el) return
    el.scrollTop = el.scrollHeight
    atBottom.current = true
    setNewCount(0)
  }, [])

  function handleScroll() {
    const el = scroller.current
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
    if (atBottom.current) setNewCount(0)
  }

  // Open at the newest message (or at the top, when the conversation sits
  // under a photo: openAtTop).
  useLayoutEffect(() => {
    if (!scrolls) return
    if (!openAtTop) return toBottom()
    const el = scroller.current
    atBottom.current = !!el && el.scrollHeight <= el.clientHeight + 1
  }, [scrolls, toBottom, openAtTop])

  // New messages: follow them if the reader is at the bottom (or wrote the
  // last one); otherwise count them for the button.
  useLayoutEffect(() => {
    const added = comments.length - seenCount.current
    seenCount.current = comments.length
    if (!scrolls || added <= 0) return
    if (atBottom.current || comments[comments.length - 1]?.mine) toBottom()
    else setNewCount(n => n + added)
  }, [comments, scrolls, toBottom])

  // Photos and avatars load after the first paint and grow the messages;
  // stay at the bottom while they do.
  useEffect(() => {
    if (!scrolls || !content.current || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => { if (atBottom.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight })
    ro.observe(content.current)
    return () => ro.disconnect()
  }, [scrolls])

  async function handlePost(e) {
    e.preventDefault()
    const text = body.trim()
    if (!text || posting) return
    setPosting(true)
    setError('')
    try {
      await onPost(text.slice(0, 2000))
      setBody('')
      atBottom.current = true
    } catch (err) {
      setError(err.message || 'Couldn’t send that. Please try again.')
    } finally {
      setPosting(false)
    }
  }

  const rows = []
  let lastDay = null, lastKey = null
  for (let i = 0; i < comments.length; i++) {
    const c = comments[i]
    const next = comments[i + 1]
    const d = new Date(c.created_at)
    const day = d.toDateString()
    if (day !== lastDay) {
      rows.push(<p key={`d-${c.id}`} style={{ margin: '4px 0', textAlign: 'center', fontSize: 11, fontWeight: 600, color: dark ? 'rgba(255,255,255,0.45)' : 'var(--bk-muted)' }}>{dayLabel(d)}</p>)
      lastKey = null
    }
    const key = authorKey(c)
    const grouped = !!next && authorKey(next) === key && new Date(next.created_at).toDateString() === day && new Date(next.created_at) - d < BURST_MS
    rows.push(<Bubble key={c.id} c={c} first={key !== lastKey} dark={dark} studioName={studioName} studioTag={studioTag} avatarUrl={avatarUrl} testId={itemTestId} actions={actions} grouped={grouped} revealed={revealed === c.id} onToggle={toggleReveal} />)
    lastDay = day
    lastKey = key
  }

  const muted = dark ? 'rgba(255,255,255,0.6)' : 'var(--bk-muted)'
  return (
    <div data-testid={testId} style={{ display: 'flex', flexDirection: 'column', gap: 12, ...(fill ? { height: '100%', minHeight: 0 } : {}) }}>
      <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', ...(fill ? { flex: 1, minHeight: 0 } : {}) }}>
        <div ref={scroller} onScroll={scrolls ? handleScroll : undefined} data-testid={testId ? `${testId}-scroller` : undefined}
          style={scrolls ? { flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', paddingRight: 4, ...(maxHeight && !fill ? { maxHeight } : {}) } : undefined}>
          <div ref={content} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {before}
            {comments.length === 0 && (
              <p style={{ fontSize: 13, color: muted, margin: 0 }}>{emptyText || (canComment ? 'No messages yet. Start the conversation.' : 'No messages yet.')}</p>
            )}
            {rows}
          </div>
        </div>
        {newCount > 0 && (
          <button type="button" onClick={toBottom} data-testid="chat-new-messages"
            style={{ position: 'absolute', bottom: 8, left: '50%', transform: 'translateX(-50%)', display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 999, border: 'none', background: 'var(--bk-accent)', color: 'var(--bk-accent-button-text, #fff)', fontSize: 13, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', boxShadow: '0 4px 14px rgba(0,0,0,0.18)' }}>
            <ArrowDown size={14} />{newCount === 1 ? '1 new message' : `${newCount} new messages`}
          </button>
        )}
      </div>
      {canComment && (
        <form onSubmit={handlePost} style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
          <textarea value={body} onChange={e => setBody(e.target.value)} rows={1} maxLength={2000}
            placeholder={placeholder} aria-label={placeholder}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handlePost(e) } }}
            style={{
              flex: 1, minHeight: 44, maxHeight: 140, padding: '11px 16px', borderRadius: 22, resize: 'none', boxSizing: 'border-box',
              fontSize: 15, fontFamily: 'inherit', outline: 'none', lineHeight: 1.4,
              ...(dark
                ? { background: 'rgba(255,255,255,0.1)', border: '1.5px solid rgba(255,255,255,0.2)', color: '#fff' }
                : { background: 'var(--bk-bg-subtle)', border: '1.5px solid var(--bk-border)', color: 'var(--bk-ink)' }),
            }} />
          <button type="submit" aria-label="Post" disabled={posting || !body.trim()}
            style={{ width: 44, height: 44, flexShrink: 0, borderRadius: 999, border: 'none', background: 'var(--bk-accent)', color: 'var(--bk-accent-button-text, #fff)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', opacity: posting || !body.trim() ? 0.5 : 1 }}>
            <Send size={18} />
          </button>
        </form>
      )}
      {error && <p role="alert" style={{ fontSize: 12, color: 'var(--ink-red, #ef4444)', margin: 0 }}>{error}</p>}
    </div>
  )
}
