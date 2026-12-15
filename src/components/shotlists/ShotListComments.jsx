import { useState } from 'react'
import ShotListChat from './ShotListChat.jsx'
import { replyOnShotList, hideShotListComment } from '../../utils/shotListApi.js'

// One conversation on the Shot List card (v1.7.0): either a pose's (itemId)
// or the whole list's (itemId null). Since step 7a it reads like the
// client page -- the same ShotListChat bubbles, seen from the photographer's
// side: your replies on the right, clients on the left with their name and
// photo (the session's own client, matched by email) or initials. Each
// message has a Hide link. Clients see your replies under the studio name.
// Used in the pose detail panel and at the bottom of the Shot List card.
//
// Props:
//   listId, itemId : where replies go
//   comments       : this conversation's comments (already filtered)
//   allComments    : every comment on the list, so onChange can hand back the whole set
//   onChange       : (allComments) => void
//   placeholder    : reply box placeholder
//   emptyText      : shown when there are no comments
//   avatarFor      : (comment) => photo URL or null
//   onToast

const SHOWN = 5

// The chat's colors come from the page's --bk-* variables; on the card
// they follow the app's own theme.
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

export default function ShotListComments({ listId, itemId = null, comments, allComments, onChange, placeholder = 'Write a reply…', emptyText, onToast, testId = 'shot-list-comments', avatarFor }) {
  const [showAll, setShowAll] = useState(false)
  const shown = showAll ? comments : comments.slice(-SHOWN)

  // The photographer's own replies are "You" here.
  const chat = shown.map(c => ({
    id: c.id,
    body: c.body,
    created_at: c.created_at,
    mine: !!c.photographer_id,
    from_photographer: false,
    author: c.viewer?.display_name || 'Client',
    author_id: c.viewer_id || null,
    avatar_key: c.id,
    raw: c,
  }))
  const urls = Object.fromEntries(shown.map(c => [c.id, avatarFor?.(c) || null]))

  async function handleReply(text) {
    try {
      const reply = await replyOnShotList(listId, itemId, text)
      onChange([...allComments, reply])
    } catch (err) {
      throw new Error(err.message || 'Couldn’t post the reply.')
    }
  }

  async function handleHide(comment) {
    try {
      await hideShotListComment(comment.id)
      onChange(allComments.filter(c => c.id !== comment.id))
      onToast?.({ message: 'Comment hidden', type: 'success' })
    } catch (err) {
      onToast?.({ message: err.message || 'Couldn’t hide the comment.', type: 'error' })
    }
  }

  return (
    <div style={{ ...APP_CHAT_VARS, color: 'var(--text)' }}>
      <ShotListChat testId={testId} itemTestId="shot-list-comment" comments={chat}
        canComment onPost={handleReply} placeholder={placeholder}
        emptyText={emptyText || 'No comments yet.'} studioName="You"
        avatarUrl={key => urls[key] || null}
        before={comments.length > SHOWN && !showAll ? (
          <button type="button" onClick={() => setShowAll(true)} className="text-xs self-start"
            style={{ color: 'var(--accent)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
            Show all {comments.length} comments
          </button>
        ) : null}
        actions={c => (
          <>
            {' · '}
            <button type="button" onClick={() => handleHide(c.raw)}
              aria-label={`Hide comment from ${c.mine ? 'you' : c.author}`}
              style={{ color: 'inherit', background: 'none', border: 'none', cursor: 'pointer', padding: 0, fontSize: 'inherit', fontFamily: 'inherit', textDecoration: 'underline' }}>
              Hide
            </button>
          </>
        )} />
    </div>
  )
}
