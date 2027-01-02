import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import Chat from '../chat/Chat.jsx'
import GalleryPhotoThumb from './GalleryPhotoThumb.jsx'
import { addPhotographerReply } from '../../utils/galleryApi.js'
import { useGalleryThreads, groupThreads, toChat } from '../../hooks/useGalleryThreads.js'

// v1.7.3: Activity > Comments. One card per photo (and one for the whole
// gallery, when it has comments): the whole back-and-forth in chat bubbles, a
// reply box right there, and a link that opens the same conversation in
// Messages. Newest activity first.
const APP_CHAT_VARS = {
  '--bk-surface': 'var(--surface)', '--bk-ink': 'var(--text)', '--bk-muted': 'var(--text-muted)', '--bk-border': 'var(--border)',
  '--bk-bg-subtle': 'var(--surface-raised)', '--bk-accent': '#6366f1', '--bk-accent-rgb': '99, 102, 241', '--bk-accent-button-text': '#ffffff',
}

function ago(value) {
  const s = Math.max(0, Math.round((Date.now() - Date.parse(value)) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export default function GalleryCommentCards({ galleryId }) {
  const { rows, images, token, error, reload } = useGalleryThreads(galleryId)
  const cards = useMemo(() => groupThreads(rows, images, null).filter(t => t.cs.length)
    .sort((a, b) => b.last.created_at.localeCompare(a.last.created_at)), [rows, images])

  if (rows === null && !error) {
    return <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0, padding: '24px 0', textAlign: 'center' }}>Loading…</p>
  }
  if (!cards.length) {
    return <div className="py-12 text-center"><p className="text-sm" style={{ color: 'var(--text-muted)' }}>No comments yet.</p></div>
  }
  return (
    <div data-testid="gallery-comment-cards" style={{ ...APP_CHAT_VARS, display: 'flex', flexDirection: 'column', gap: 16 }}>
      {cards.map(t => (
        <section key={t.key} data-testid="gallery-comment-card"
          style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <GalleryPhotoThumb image={t.image} token={token} size={56} radius={12} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.title}</div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
                {t.cs.length} {t.cs.length === 1 ? 'comment' : 'comments'} · last {ago(t.last.created_at)}
              </div>
            </div>
            <Link to={`/messages/gallery:${galleryId}`} data-testid="gallery-card-open-messages"
              style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink-accent, #6366f1)', textDecoration: 'none', whiteSpace: 'nowrap' }}>Open in Messages</Link>
          </div>
          <Chat testId="gallery-card-chat" itemTestId="gallery-card-message" comments={toChat(t.cs)} maxHeight={320}
            canComment placeholder={t.image ? 'Write a reply…' : 'Message about the whole gallery…'} studioName="You" avatarUrl={() => null}
            onPost={async text => { await addPhotographerReply(galleryId, t.key === 'gallery' ? null : t.key, text); await reload() }} />
        </section>
      ))}
      {error && <p role="alert" style={{ margin: 0, fontSize: 12, color: 'var(--ink-red, #ef4444)' }}>{error}</p>}
    </div>
  )
}
