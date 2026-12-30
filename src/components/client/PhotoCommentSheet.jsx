import { useEffect } from 'react'
import { X } from 'lucide-react'
import Chat from '../chat/Chat.jsx'
import { chatVars } from './galleryChatVars.js'
import { shotListAvatarUrl } from '../../utils/shotListPublicApi.js'

// v1.7.3: the comment sheet that opens from a photo, in the same chat
// bubbles as the Comments tab. It shows this photo's conversation from the
// gallery's shared comment list, so a message posted here also appears on the
// Comments tab straight away.
export default function PhotoCommentSheet({ imageId, comments, theme, canComment, onPost, markSeen, onClose }) {
  const mine = comments.filter(c => c.image_id === imageId)
  const last = mine[mine.length - 1]?.created_at
  useEffect(() => { markSeen(imageId) }, [imageId, last, markSeen])
  const studioName = comments.find(c => c.from_photographer && c.author)?.author || 'Your photographer'
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center" style={{ background: 'rgba(0,0,0,0.5)' }} onClick={onClose}>
      <div data-testid="photo-comment-sheet" onClick={e => e.stopPropagation()}
        style={{ ...chatVars(theme), width: '100%', maxWidth: 520, height: 'min(70vh, 560px)', display: 'flex', flexDirection: 'column', gap: 10,
          padding: 16, borderRadius: '16px 16px 0 0', background: theme.surface, border: `1px solid ${theme.border}`, borderBottom: 'none', color: 'var(--bk-ink)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
          <p style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Comments</p>
          <button type="button" onClick={onClose} aria-label="Close comments" style={{ color: 'var(--bk-muted)', cursor: 'pointer', background: 'none', border: 'none' }}><X size={16} /></button>
        </div>
        <div style={{ flex: 1, minHeight: 0 }}>
          <Chat fill testId="gallery-chat" itemTestId="gallery-comment" comments={mine} canComment={canComment}
            onPost={body => onPost(imageId, body)} studioName={studioName} avatarUrl={shotListAvatarUrl}
            placeholder="Comment on this photo…" emptyText={canComment ? 'No messages yet. Start the conversation.' : 'No messages yet.'} />
        </div>
      </div>
    </div>
  )
}
