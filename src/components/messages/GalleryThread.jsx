import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronLeft, ExternalLink, Images, MoreHorizontal } from 'lucide-react'
import Chat, { ChatAvatar } from '../chat/Chat.jsx'
import PortalMenu from '../ui/PortalMenu.jsx'
import { supabase } from '../../supabaseClient.js'
import { addPhotographerReply } from '../../utils/galleryApi.js'
import { unlockParam } from '../../utils/poseUnlockStore.js'
import { useLiveTopic, usePhotographerTopic } from '../../hooks/useLiveTopic.js'
import { LIVE_POLL_MS } from '../../utils/liveBus.js'

// v1.7.3: a gallery's comments as a real conversation in Messages. The chips
// along the top pick which conversation you are in: the whole gallery, or one
// photo. Replies go to that conversation. Comments themselves still live in
// gallery_comments; this only reads them and writes replies the same way the
// Activity page does.

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL
const POLL_MS = 8000
const APP_CHAT_VARS = {
  '--bk-surface': 'var(--surface)', '--bk-ink': 'var(--text)', '--bk-muted': 'var(--text-muted)', '--bk-border': 'var(--border)',
  '--bk-bg-subtle': 'var(--surface-raised)', '--bk-accent': '#6366f1', '--bk-accent-rgb': '99, 102, 241', '--bk-accent-button-text': '#ffffff',
}

function viewerName(v) {
  return v?.display_name || (v?.email || '').split('@')[0] || 'Guest'
}

function Chip({ active, unread, onClick, children, testId }) {
  return (
    <button type="button" onClick={onClick} data-testid={testId} aria-pressed={active}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0, maxWidth: 220, padding: '5px 12px 5px 6px', borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13,
        border: `1px solid ${active ? '#6366f1' : 'var(--border)'}`, background: active ? 'rgba(99,102,241,0.10)' : 'var(--surface)', color: 'var(--text)' }}>
      {children}
      {unread && <span data-testid="gallery-thread-unread" style={{ width: 8, height: 8, borderRadius: 999, background: '#dc2626', flexShrink: 0 }} />}
    </button>
  )
}

function Thumb({ image, token }) {
  const box = { width: 28, height: 28, borderRadius: 999, flexShrink: 0, overflow: 'hidden', background: 'var(--surface-raised)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#6366f1' }
  if (!image?.preview_r2_key || !token) return <span style={box}><Images size={15} /></span>
  return <span style={box}><img src={`${WORKER_URL}/preview/${encodeURIComponent(image.preview_r2_key)}?token=${token}${unlockParam()}`} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /></span>
}

export default function GalleryThread({ conv, isMobile, onBack, onChanged }) {
  const navigate = useNavigate()
  const galleryId = conv.gallery_id
  const [rows, setRows] = useState(null)
  const [images, setImages] = useState({})
  const [token, setToken] = useState(null)
  const [error, setError] = useState('')
  const [activeKey, setActiveKey] = useState(null)
  const [readAt] = useState(() => conv.photographer_read_at || null)
  const [seenKeys, setSeenKeys] = useState([])

  useEffect(() => { supabase.auth.getSession().then(({ data: { session } }) => setToken(session?.access_token || null)) }, [])

  const load = useCallback(async () => {
    try {
      const { data, error: err } = await supabase
        .from('gallery_comments')
        .select('id, image_id, body, created_at, viewer_id, photographer_id, gallery_viewers(display_name, email)')
        .eq('gallery_id', galleryId).is('deleted_at', null)
        .order('created_at', { ascending: true }).limit(1000)
      if (err) throw err
      setRows(data || [])
      const ids = [...new Set((data || []).map(r => r.image_id).filter(Boolean))]
      if (ids.length) {
        const { data: imgs } = await supabase.from('gallery_images').select('id, file_name, preview_r2_key, updated_at').in('id', ids)
        setImages(Object.fromEntries((imgs || []).map(i => [i.id, i])))
      }
      setError('')
    } catch (e) {
      setError(e.message || 'Couldn’t load the comments.')
      setRows(prev => prev || [])
    }
  }, [galleryId])

  const liveTopic = usePhotographerTopic()
  const live = useLiveTopic(liveTopic, load)
  useEffect(() => {
    const first = setTimeout(load, 0)
    const t = setInterval(() => { if (document.visibilityState === 'visible') load() }, live ? LIVE_POLL_MS : POLL_MS)
    return () => { clearTimeout(first); clearInterval(t) }
  }, [load, live])

  const threads = useMemo(() => {
    const by = { gallery: [] }
    for (const r of rows || []) (r.image_id ? (by[r.image_id] ||= []) : by.gallery).push(r)
    const last = cs => (cs.length ? cs[cs.length - 1].created_at : '')
    const since = readAt ? Date.parse(readAt) : 0
    const make = (key, title, image) => {
      const cs = by[key] || []
      return { key, title, image, cs, unread: cs.some(c => !c.photographer_id && Date.parse(c.created_at) > since) && !seenKeys.includes(key) }
    }
    return [
      make('gallery', 'Whole gallery', null),
      ...Object.keys(by).filter(k => k !== 'gallery').sort((a, b) => last(by[b]).localeCompare(last(by[a])))
        .map(k => make(k, images[k]?.file_name || 'Photo', images[k] || null)),
    ]
  }, [rows, images, seenKeys, readAt])

  // Opens on the conversation with the newest client message.
  const newestClientKey = useMemo(() => {
    let best = null
    for (const r of rows || []) if (!r.photographer_id && (!best || r.created_at > best.created_at)) best = r
    return best ? (best.image_id || 'gallery') : 'gallery'
  }, [rows])
  const key = activeKey || newestClientKey
  const open = threads.find(t => t.key === key) || threads[0]

  const comments = (open?.cs || []).map(r => ({
    id: r.id, body: r.body, created_at: r.created_at, image_id: r.image_id || null,
    mine: !!r.photographer_id, from_photographer: !!r.photographer_id,
    author: r.photographer_id ? 'You' : viewerName(r.gallery_viewers), author_id: r.viewer_id || null, avatar_key: null,
  }))

  async function handlePost(text) {
    await addPhotographerReply(galleryId, open.key === 'gallery' ? null : open.key, text)
    await load()
    onChanged()
  }

  const title = conv.session?.name || 'Gallery'
  return (
    <div data-testid="messages-thread" style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, background: 'var(--surface)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
        {isMobile && (
          <button type="button" onClick={onBack} aria-label="Back to messages" data-testid="messages-back"
            style={{ background: 'none', border: 'none', color: 'var(--text)', cursor: 'pointer', padding: 4, display: 'inline-flex' }}><ChevronLeft size={22} /></button>
        )}
        <ChatAvatar name={title} url={null} size={36} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Gallery comments</div>
        </div>
        <PortalMenu
          trigger={<button type="button" aria-label="Gallery options" data-testid="messages-menu"
            style={{ width: 34, height: 34, borderRadius: 8, border: 'none', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><MoreHorizontal size={18} /></button>}
          items={[
            { label: 'Open gallery', icon: <ExternalLink size={13} />, onClick: () => navigate(`/galleries/${galleryId}`), testId: 'messages-open-gallery' },
            { label: 'Gallery activity', icon: <ExternalLink size={13} />, onClick: () => navigate(`/galleries/${galleryId}/activity`), testId: 'messages-open-activity' },
          ]} />
      </div>

      <div data-testid="gallery-thread-chips" style={{ display: 'flex', gap: 8, padding: '10px 16px', overflowX: 'auto', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
        {threads.map(t => (
          <Chip key={t.key} active={t.key === open?.key} unread={t.unread && t.key !== open?.key} onClick={() => { setSeenKeys(s => (s.includes(t.key) ? s : [...s, t.key])); setActiveKey(t.key) }} testId="gallery-thread-chip">
            <Thumb image={t.image} token={token} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.title}</span>
          </Chip>
        ))}
      </div>

      <div style={{ ...APP_CHAT_VARS, color: 'var(--text)', flex: 1, minHeight: 0, padding: '14px 16px' }}>
        {rows === null && !error ? (
          <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>Loading…</p>
        ) : (
          <Chat key={open?.key} testId="gallery-thread-chat" itemTestId="gallery-thread-message" comments={comments}
            canComment onPost={handlePost} placeholder={open?.key === 'gallery' ? 'Message about the whole gallery…' : 'Reply about this photo…'}
            emptyText="No messages here yet." studioName="You" avatarUrl={() => null} fill />
        )}
      </div>
      {error && <p role="alert" style={{ margin: 0, padding: '8px 16px', fontSize: 12, color: '#ef4444', flexShrink: 0 }}>{error}</p>}
    </div>
  )
}
