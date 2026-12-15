import { useEffect, useRef, useState } from 'react'
import { Send } from 'lucide-react'
import { authorKey } from '../../utils/shotListChat.js'

// Messaging-style comments for the client shot list page (v1.7.0 step 6d,
// mockups "Shot list: layout options", locked Dec 14). One component for the
// three places comments show: the whole-list conversation, the pose sheet on
// phones and the pose side panel on desktops.
//   - your own messages: accent-colored bubbles on the right, "You · time"
//   - the photographer: dark bubbles with the Photographer tag and their photo
//   - everyone else: on the left with their photo (or initials) and name
//   - day dividers; back-to-back messages from one person are grouped
// Uses the page's --bk-* branding variables. dark = on the black larger view.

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

function Bubble({ c, first, dark, studioName, avatarUrl, testId, actions }) {
  const when = timeLabel(new Date(c.created_at))
  const meta = { fontSize: 11, color: dark ? 'rgba(255,255,255,0.5)' : 'var(--bk-muted)', marginTop: 3 }
  const text = { padding: '9px 13px', fontSize: 14, lineHeight: 1.45, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }

  if (c.mine) {
    return (
      <div data-testid={testId} data-from="me" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
        <div style={{ ...text, maxWidth: '80%', borderRadius: '18px 18px 4px 18px', background: 'var(--bk-accent)', color: 'var(--bk-accent-button-text, #fff)' }}>{c.body}</div>
        <span style={meta}>You · {when}{actions?.(c)}</span>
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
    <div data-testid={testId} data-from={studio ? 'photographer' : 'other'} style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
      {first ? <ChatAvatar name={name} url={avatarUrl(c.avatar_key)} /> : <span style={{ width: 30, flexShrink: 0 }} />}
      <div style={{ maxWidth: '80%', minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
        {first && (
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 12, fontWeight: 600, marginBottom: 3, color: dark ? 'rgba(255,255,255,0.85)' : 'var(--bk-ink)' }}>
            {name}
            {studio && (
              <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', padding: '1px 6px', borderRadius: 999, background: 'rgba(var(--bk-accent-rgb), 0.14)', color: dark ? '#fff' : 'var(--bk-accent)' }}>Photographer</span>
            )}
          </span>
        )}
        <div style={{ ...text, borderRadius: '18px 18px 18px 4px', ...bubble }}>{c.body}</div>
        <span style={meta}>{when}{actions?.(c)}</span>
      </div>
    </div>
  )
}

// One conversation. fill: the messages scroll on their own (newest in
// view) and the box stays at the bottom. The photographer's Session page
// card uses it too (step 7a), with itemTestId and actions (a Hide link
// under each message); there "You" is the photographer.
export default function ShotListChat({ comments, canComment, onPost, placeholder, dark, fill, testId, studioName, avatarUrl, emptyText, itemTestId = 'client-comment', actions, before }) {
  const [body, setBody] = useState('')
  const [posting, setPosting] = useState(false)
  const [error, setError] = useState('')
  const scroller = useRef(null)

  useEffect(() => {
    if (fill && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
  }, [fill, comments.length])

  async function handlePost(e) {
    e.preventDefault()
    const text = body.trim()
    if (!text || posting) return
    setPosting(true)
    setError('')
    try {
      await onPost(text.slice(0, 2000))
      setBody('')
    } catch (err) {
      setError(err.message || 'Couldn’t send that. Please try again.')
    } finally {
      setPosting(false)
    }
  }

  const rows = []
  let lastDay = null, lastKey = null
  for (const c of comments) {
    const d = new Date(c.created_at)
    const day = d.toDateString()
    if (day !== lastDay) {
      rows.push(<p key={`d-${c.id}`} style={{ margin: '4px 0', textAlign: 'center', fontSize: 11, fontWeight: 600, color: dark ? 'rgba(255,255,255,0.45)' : 'var(--bk-muted)' }}>{dayLabel(d)}</p>)
      lastKey = null
    }
    const key = authorKey(c)
    rows.push(<Bubble key={c.id} c={c} first={key !== lastKey} dark={dark} studioName={studioName} avatarUrl={avatarUrl} testId={itemTestId} actions={actions} />)
    lastDay = day
    lastKey = key
  }

  const muted = dark ? 'rgba(255,255,255,0.6)' : 'var(--bk-muted)'
  return (
    <div data-testid={testId} style={{ display: 'flex', flexDirection: 'column', gap: 12, ...(fill ? { height: '100%', minHeight: 0 } : {}) }}>
      <div ref={scroller}
        style={{ display: 'flex', flexDirection: 'column', gap: 10, ...(fill ? { flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', paddingRight: 4 } : {}) }}>
        {before}
        {comments.length === 0 && (
          <p style={{ fontSize: 13, color: muted, margin: 0 }}>{emptyText || (canComment ? 'No messages yet. Start the conversation.' : 'No messages yet.')}</p>
        )}
        {rows}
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
      {error && <p role="alert" style={{ fontSize: 12, color: '#ef4444', margin: 0 }}>{error}</p>}
    </div>
  )
}
