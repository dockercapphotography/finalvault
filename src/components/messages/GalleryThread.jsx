import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronLeft, ExternalLink, MoreHorizontal } from 'lucide-react'
import Chat, { ChatAvatar } from '../chat/Chat.jsx'
import PortalMenu from '../ui/PortalMenu.jsx'
import GalleryPhotoThumb from './GalleryPhotoThumb.jsx'
import GalleryCoverAvatar from './GalleryCoverAvatar.jsx'
import { addPhotographerReply } from '../../utils/galleryApi.js'
import { getClientAvatarUrl } from '../../utils/crmApi.js'
import { supabase } from '../../supabaseClient.js'
import { useGalleryThreads, groupThreads, toChat } from '../../hooks/useGalleryThreads.js'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'

// v1.7.3: a gallery's comments as a conversation in Messages. On a wide
// screen the photos are a list on the left (thumbnail, last message, unread
// count) and the open conversation is beside it. On a narrower screen they
// take turns: the photo list, then the chat with a back arrow. Replies go to
// the conversation you are in: the whole gallery, or one photo.
const APP_CHAT_VARS = {
  '--bk-surface': 'var(--surface)', '--bk-ink': 'var(--text)', '--bk-muted': 'var(--text-muted)', '--bk-border': 'var(--border)',
  '--bk-bg-subtle': 'var(--surface-raised)', '--bk-accent': '#6366f1', '--bk-accent-rgb': '99, 102, 241', '--bk-accent-button-text': '#ffffff',
}

function shortWhen(value) {
  const d = new Date(value)
  if (d.toDateString() === new Date().toDateString()) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function PhotoRow({ t, active, token, onClick }) {
  const last = t.last
  const preview = last ? `${last.photographer_id ? 'You: ' : ''}${last.body}` : 'No messages yet'
  return (
    <button type="button" onClick={onClick} data-testid="gallery-thread-row" aria-current={active ? 'true' : undefined}
      style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '11px 14px', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', color: 'var(--text)',
        border: 'none', borderBottom: '1px solid var(--border)', background: active ? 'rgba(var(--tint, 99,102,241),0.08)' : 'var(--surface)' }}>
      <GalleryPhotoThumb image={t.image} token={token} />
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
          <span style={{ fontSize: 13.5, fontWeight: t.unread ? 700 : 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.title}</span>
          {last && <span style={{ fontSize: 11.5, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{shortWhen(last.created_at)}</span>}
        </span>
        <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 12.5, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{preview}</span>
          {t.unread > 0 && (
            <span data-testid="gallery-thread-unread" style={{ minWidth: 18, height: 18, padding: '0 5px', boxSizing: 'border-box', borderRadius: 999, background: '#6366f1', color: '#fff', fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{t.unread}</span>
          )}
        </span>
      </span>
    </button>
  )
}

export default function GalleryThread({ conv, isMobile, onBack, onChanged }) {
  const navigate = useNavigate()
  const galleryId = conv.gallery_id
  const wide = useMediaQuery('(min-width: 1280px)')
  const { rows, images, token, error, reload } = useGalleryThreads(galleryId)
  const [readAt] = useState(() => conv.photographer_read_at || null)
  const [seen, setSeen] = useState([])
  const [activeKey, setActiveKey] = useState(null)

  // The client's photo, when the gallery has one linked. Shown beside their comments.
  const [clientAvatar, setClientAvatar] = useState(null)
  const avatarKey = conv.client?.avatar_r2_key || null
  useEffect(() => {
    let cancelled = false
    if (!avatarKey) return undefined
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) getClientAvatarUrl(avatarKey, session.access_token).then(u => { if (!cancelled) setClientAvatar(u) })
    })
    return () => { cancelled = true }
  }, [avatarKey])
  // Only when one person is commenting, so a second guest never wears the client's face.
  // The same person visiting twice is several guest records, so count by email (or name).
  const oneCommenter = useMemo(() => new Set((rows || []).filter(r => r.viewer_id)
    .map(r => (r.gallery_viewers?.email || r.gallery_viewers?.display_name || r.viewer_id).toLowerCase())).size <= 1, [rows])

  // Each guest's own photo: a saved client with the same email as the guest.
  const guestEmails = useMemo(() => [...new Set((rows || []).map(r => r.gallery_viewers?.email).filter(Boolean))].sort().join('|'), [rows])
  const [keyByEmail, setKeyByEmail] = useState({})
  const [photos, setPhotos] = useState({})
  useEffect(() => {
    if (!guestEmails) return
    const list = guestEmails.split('|')
    let cancelled = false
    supabase.from('clients').select('email, avatar_r2_key').in('email', [...new Set([...list, ...list.map(e => e.toLowerCase())])])
      .then(({ data }) => {
        if (cancelled || !data) return
        setKeyByEmail(Object.fromEntries(data.filter(c => c.email && c.avatar_r2_key).map(c => [c.email.toLowerCase(), c.avatar_r2_key])))
      })
    return () => { cancelled = true }
  }, [guestEmails])
  useEffect(() => {
    const need = Object.values(keyByEmail).filter(k => !photos[k])
    if (!need.length) return
    let cancelled = false
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (cancelled || !session) return
      need.forEach(k => getClientAvatarUrl(k, session.access_token).then(u => { if (!cancelled && u) setPhotos(p => ({ ...p, [k]: u })) }))
    })
    return () => { cancelled = true }
  }, [keyByEmail, photos])

  const threads = useMemo(() => groupThreads(rows, images, readAt).map(t => (seen.includes(t.key) ? { ...t, unread: 0 } : t)), [rows, images, readAt, seen])
  const newestClientKey = useMemo(() => {
    let best = null
    for (const r of rows || []) if (!r.photographer_id && (!best || r.created_at > best.created_at)) best = r
    return best ? (best.image_id || 'gallery') : 'gallery'
  }, [rows])

  // Wide: always a conversation open (the newest from a client to start). Narrow: the list until you pick one.
  const key = activeKey || (wide ? newestClientKey : null)
  const open = key ? threads.find(t => t.key === key) : null
  const pick = k => { setSeen(s => (s.includes(k) ? s : [...s, k])); setActiveKey(k) }

  async function handlePost(text) {
    await addPhotographerReply(galleryId, open.key === 'gallery' ? null : open.key, text)
    await reload()
    onChanged()
  }

  const title = conv.session?.name || 'Gallery'
  const count = (rows || []).length
  const menu = (
    <PortalMenu
      trigger={<button type="button" aria-label="Gallery options" data-testid="messages-menu"
        style={{ width: 34, height: 34, borderRadius: 8, border: 'none', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><MoreHorizontal size={18} /></button>}
      items={[
        { label: 'Open gallery', icon: <ExternalLink size={13} />, onClick: () => navigate(`/galleries/${galleryId}`), testId: 'messages-open-gallery' },
        { label: 'Gallery activity', icon: <ExternalLink size={13} />, onClick: () => navigate(`/galleries/${galleryId}/activity`), testId: 'messages-open-activity' },
      ]} />
  )
  const list = (
    <div data-testid="gallery-thread-list" style={{ overflowY: 'auto', height: '100%', background: 'var(--surface)' }}>
      {threads.filter(t => t.key === 'gallery' || t.cs.length).map(t => (
        <PhotoRow key={t.key} t={t} active={wide && open?.key === t.key} token={token} onClick={() => pick(t.key)} />
      ))}
    </div>
  )
  const chat = open && (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 20px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
        {!wide && (
          <button type="button" onClick={() => setActiveKey(null)} aria-label="Back to photos" data-testid="gallery-thread-back"
            style={{ background: 'none', border: 'none', color: 'var(--text)', cursor: 'pointer', padding: 4, display: 'inline-flex' }}><ChevronLeft size={22} /></button>
        )}
        <GalleryPhotoThumb image={open.image} token={token} size={40} />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 14.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{open.title}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{open.image ? 'Photo conversation' : 'Comments about the whole gallery'}</div>
        </div>
        {!wide && <span style={{ marginLeft: 'auto' }}>{menu}</span>}
      </div>
      <div style={{ ...APP_CHAT_VARS, color: 'var(--text)', flex: 1, minHeight: 0, padding: '14px 20px' }}>
        <Chat key={open.key} testId="gallery-thread-chat" itemTestId="gallery-thread-message" comments={toChat(open.cs).map((c, i) => {
            const e = (open.cs[i].gallery_viewers?.email || '').toLowerCase()
            return keyByEmail[e] ? { ...c, avatar_key: keyByEmail[e] } : c
          })}
          canComment onPost={handlePost} placeholder={open.image ? 'Reply about this photo…' : 'Message about the whole gallery…'}
          emptyText="No messages here yet." studioName="You" avatarUrl={key => (key ? photos[key] || null : (oneCommenter ? clientAvatar : null))} fill />
      </div>
    </div>
  )

  return (
    <div data-testid="messages-thread" style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, background: 'var(--surface)' }}>
      {(wide || !open) && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
          {isMobile && (
            <button type="button" onClick={onBack} aria-label="Back to messages" data-testid="messages-back"
              style={{ background: 'none', border: 'none', color: 'var(--text)', cursor: 'pointer', padding: 4, display: 'inline-flex' }}><ChevronLeft size={22} /></button>
          )}
          <GalleryCoverAvatar name={title} coverKey={conv.cover_r2_key} size={36} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Gallery comments{rows ? ` · ${count} ${count === 1 ? 'comment' : 'comments'}` : ''}</div>
          </div>
          {menu}
        </div>
      )}

      <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        {rows === null && !error ? (
          <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0, padding: 16 }}>Loading…</p>
        ) : wide ? (
          <>
            <div style={{ width: 290, flexShrink: 0, borderRight: '1px solid var(--border)', minHeight: 0 }}>{list}</div>
            <div style={{ flex: 1, minWidth: 0, minHeight: 0 }}>{chat}</div>
          </>
        ) : (
          <div style={{ flex: 1, minWidth: 0, minHeight: 0 }}>{open ? chat : list}</div>
        )}
      </div>
      {error && <p role="alert" style={{ margin: 0, padding: '8px 16px', fontSize: 12, color: 'var(--ink-red, #ef4444)', flexShrink: 0 }}>{error}</p>}
    </div>
  )
}
