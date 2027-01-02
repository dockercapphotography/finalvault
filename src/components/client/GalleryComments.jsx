import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ChevronRight, ImageOff, Images, MessageCircle } from 'lucide-react'
import Chat, { FaceStack } from '../chat/Chat.jsx'
import { participants, namesSentence } from '../../utils/chat.js'
import { getPreviewUrl } from '../../utils/clientApi.js'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import { chatVars } from './galleryChatVars.js'
import { shotListAvatarUrl } from '../../utils/shotListPublicApi.js'

// v1.7.3: the Comments tab in the client's gallery. Same idea as the shot list
// page's Comments tab: "The whole gallery" first, then one conversation per
// photo that has messages, newest first, in the same chat bubbles. On a
// desktop the list sits on the left and the open conversation on the right;
// on a phone they take turns, with a back arrow.
//
// The gallery's own theme colors the chat (the chat reads --bk-* variables).
//
//   comments   every comment the client may see (see useGalleryComments)
//   images     the gallery's photos (for the thumbnails)
//   canComment the viewer can write (not in the photographer's preview)
//   onPost     (imageId | null, body) => Promise
//   unreadIn / markSeen   from useGalleryComments
//   photosOnly no conversation about the whole gallery (a person's own link)

// Height of the phone's bottom nav, which the open chat must stop above.
const NAV_H = 76

function shortWhen(value) {
  const d = new Date(value)
  if (d.toDateString() === new Date().toDateString()) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function Thumb({ image, token }) {
  const [failed, setFailed] = useState(false)
  const box = { width: 48, height: 48, borderRadius: 10, flexShrink: 0, background: 'var(--bk-bg-subtle)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }
  if (!image) return <span style={{ ...box, background: 'rgba(var(--bk-accent-rgb), 0.12)', color: 'var(--bk-accent)' }}><Images size={22} /></span>
  if (failed) return <span style={box}><ImageOff size={16} style={{ color: 'var(--bk-muted)' }} /></span>
  return <span style={box}><img src={getPreviewUrl(image.preview_r2_key, token, image.updated_at)} alt="" onError={() => setFailed(true)} draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /></span>
}

function Row({ r, active, onClick, token, canComment, studioName }) {
  const last = r.comments[r.comments.length - 1]
  const who = last ? (last.mine ? 'You' : (last.from_photographer ? studioName : last.author)) : ''
  return (
    <button type="button" onClick={onClick} data-testid="gallery-conversation" aria-label={`Open ${r.title}`} aria-pressed={active}
      style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', padding: '10px 12px', borderRadius: 14, textAlign: 'left', fontFamily: 'inherit', cursor: 'pointer', color: 'var(--bk-ink)',
        border: `1px solid ${active ? 'var(--bk-accent)' : 'var(--bk-border)'}`, background: 'var(--bk-surface)' }}>
      <Thumb image={r.image} token={token} />
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
          <b style={{ fontSize: 14 }}>{r.title}</b>
          {last && <span style={{ fontSize: 11, color: 'var(--bk-muted)', whiteSpace: 'nowrap' }}>{shortWhen(last.created_at)}</span>}
        </span>
        <span style={{ fontSize: 13, color: 'var(--bk-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {last ? <><b style={{ color: 'var(--bk-ink)', fontWeight: 600 }}>{who}:</b> {last.body}</> : (canComment ? 'Start the conversation' : 'No messages yet')}
        </span>
      </span>
      {r.unread > 0 && (
        <span data-testid="gallery-conversation-unread" style={{ minWidth: 20, height: 20, padding: '0 6px', boxSizing: 'border-box', borderRadius: 999, background: '#dc2626', color: '#fff', fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{r.unread}</span>
      )}
      <ChevronRight size={18} style={{ color: 'var(--bk-muted)', flexShrink: 0 }} />
    </button>
  )
}

export default function GalleryComments({ comments, images, token, theme, canComment, onPost, unreadIn, markSeen, onBack, photosOnly = false }) {
  const desktop = useMediaQuery('(min-width: 768px)')
  const [openKey, setOpenKey] = useState(null)
  // On a phone the open chat fills the screen from where it starts down to the
  // bottom nav, so the message box is never hidden underneath it.
  const phoneBox = useRef(null)
  const [phoneH, setPhoneH] = useState(null)
  useLayoutEffect(() => {
    const el = phoneBox.current
    if (!el) return undefined
    const fit = () => {
      const top = Math.max(0, el.getBoundingClientRect().top)
      const vh = window.visualViewport?.height || window.innerHeight
      setPhoneH(Math.max(320, Math.round(vh - top - NAV_H)))
    }
    fit()
    window.addEventListener('resize', fit)
    window.visualViewport?.addEventListener('resize', fit)
    return () => { window.removeEventListener('resize', fit); window.visualViewport?.removeEventListener('resize', fit) }
  })

  const studioName = useMemo(() => comments.find(c => c.from_photographer && c.author)?.author || 'Your photographer', [comments])
  const rows = useMemo(() => {
    const imageById = new Map(images.map(i => [i.id, i]))
    const by = { gallery: [] }
    for (const c of comments) {
      if (!c.image_id) by.gallery.push(c)
      else if (imageById.has(c.image_id)) (by[c.image_id] ||= []).push(c)
    }
    const latest = cs => cs.reduce((m, c) => (c.created_at > m ? c.created_at : m), '')
    const make = (key, title, image, cs) => ({
      key, title, image, comments: cs, unread: unreadIn(key, cs),
      people: participants(cs, { studioName, avatarUrl: shotListAvatarUrl }),
    })
    return [
      ...(photosOnly ? [] : [make('gallery', 'The whole gallery', null, by.gallery)]),
      ...Object.keys(by).filter(k => k !== 'gallery')
        .sort((a, b) => latest(by[b]).localeCompare(latest(by[a])))
        .map((k, i) => make(k, `Photo ${images.findIndex(x => x.id === k) + 1}`, imageById.get(k), by[k])),
    ]
  }, [comments, images, unreadIn, studioName, photosOnly])

  const open = rows.find(r => r.key === openKey) || (desktop && rows[0]) || null

  // Reading a conversation clears its badge, and keeps clearing it as new messages arrive while it is open.
  const openLast = open?.comments[open.comments.length - 1]?.created_at
  useEffect(() => { if (open) markSeen(open.key) }, [open?.key, openLast, markSeen]) // eslint-disable-line react-hooks/exhaustive-deps

  const list = (
    <section data-testid="gallery-conversations" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {rows.map(r => (
        <Row key={r.key} r={r} active={desktop && open?.key === r.key} onClick={() => setOpenKey(r.key)} token={token} canComment={canComment} studioName={studioName} />
      ))}
      {rows.length === (photosOnly ? 0 : 1) && (
        <p style={{ fontSize: 13, color: 'var(--bk-muted)', margin: '6px 0 0' }}>To talk about one photo, open it and tap the comment button.</p>
      )}
    </section>
  )

  const chat = open && (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, paddingBottom: 12, flexShrink: 0 }}>
        {!desktop && (
          <button type="button" onClick={() => setOpenKey(null)} aria-label="Back to comments"
            style={{ width: 36, height: 36, borderRadius: 999, border: 'none', background: 'var(--bk-bg-subtle)', color: 'var(--bk-ink)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><ArrowLeft size={18} /></button>
        )}
        <Thumb image={open.image} token={token} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>{open.title}</p>
          <p style={{ margin: '1px 0 0', fontSize: 12, color: 'var(--bk-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {open.people.length ? namesSentence(open.people) : (open.image ? 'Only you and your photographer see these' : 'Questions about the whole gallery go here')}
          </p>
        </div>
        {open.people.length > 0 && <FaceStack people={open.people} />}
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>
        <Chat key={open.key} fill testId="gallery-chat" itemTestId="gallery-comment" comments={open.comments}
          canComment={canComment} onPost={body => onPost(open.image ? open.image.id : null, body)}
          studioName={studioName} avatarUrl={shotListAvatarUrl}
          placeholder={open.image ? 'Comment on this photo…' : 'Message your photographer…'}
          emptyText={canComment ? 'No messages yet. Start the conversation.' : 'No messages yet.'} />
      </div>
    </div>
  )

  return (
    <div data-testid="gallery-comments-view" style={{ ...chatVars(theme), color: 'var(--bk-ink)', padding: '20px 16px 28px', maxWidth: 980, margin: '0 auto' }}>
      {(desktop || !open) && (
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 14 }}>
          <div>
            <h2 style={{ fontSize: 22, fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}><MessageCircle size={20} />Comments</h2>
            <p style={{ fontSize: 13, color: 'var(--bk-muted)', margin: '2px 0 0' }}>Each photo has its own conversation with your photographer</p>
          </div>
          {onBack && (
            <button type="button" onClick={onBack} data-testid="gallery-comments-back"
              style={{ padding: '7px 14px', borderRadius: 999, border: '1px solid var(--bk-border)', background: 'transparent', color: 'var(--bk-ink)', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' }}>Back to photos</button>
          )}
        </div>
      )}
      {desktop ? (
        <div style={{ display: 'grid', gridTemplateColumns: '320px minmax(0, 1fr)', gap: 20, height: 560 }}>
          <div style={{ overflowY: 'auto' }}>{list}</div>
          <div style={{ minHeight: 0, border: '1px solid var(--bk-border)', borderRadius: 16, padding: 16, background: 'var(--bk-surface)' }}>{chat}</div>
        </div>
      ) : open ? (
        <div ref={phoneBox} style={{ height: phoneH || 'calc(100svh - 360px)', minHeight: 320 }}>{chat}</div>
      ) : list}
    </div>
  )
}
