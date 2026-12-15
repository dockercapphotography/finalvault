import { useState } from 'react'
import Button from '../ui/Button.jsx'
import { replyOnShotList, hideShotListComment } from '../../utils/shotListApi.js'

// One comment thread on the Shot List (v1.7.0): either a pose's (itemId)
// or the whole list's (itemId null). Shows who said what, oldest first
// (the newest few until "Show all"), Hide on each, and a box to post a
// reply to the same place. Clients see the photographer's replies under
// the studio name. Used in the pose detail panel and at the bottom of the
// Shot List card.
//
// Props:
//   listId, itemId : where replies go
//   comments       : this thread's comments (already filtered)
//   allComments    : every comment on the list, so onChange can hand back the whole set
//   onChange       : (allComments) => void
//   placeholder    : reply box placeholder
//   emptyText      : shown when there are no comments
//   onToast

const SHOWN = 5

function timeAgo(value) {
  const then = new Date(value)
  const mins = Math.round((Date.now() - then.getTime()) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours} h ago`
  return then.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export default function ShotListComments({ listId, itemId = null, comments, allComments, onChange, placeholder = 'Write a reply…', emptyText, onToast, testId = 'shot-list-comments' }) {
  const [showAll, setShowAll] = useState(false)
  const [body, setBody] = useState('')
  const [saving, setSaving] = useState(false)

  const shown = showAll ? comments : comments.slice(-SHOWN)

  async function handleReply(e) {
    e.preventDefault()
    const text = body.trim()
    if (!text) return
    setSaving(true)
    try {
      const reply = await replyOnShotList(listId, itemId, text.slice(0, 2000))
      onChange([...allComments, reply])
      setBody('')
    } catch (err) {
      onToast?.({ message: err.message || 'Couldn’t post the reply.', type: 'error' })
    } finally {
      setSaving(false)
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
    <div className="space-y-3" data-testid={testId}>
      {comments.length === 0 ? (
        emptyText ? <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{emptyText}</p> : null
      ) : (
        <div className="space-y-3">
          {comments.length > SHOWN && !showAll && (
            <button type="button" onClick={() => setShowAll(true)} className="text-xs"
              style={{ color: 'var(--accent)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
              Show all {comments.length} comments
            </button>
          )}
          {shown.map(c => {
            const mine = !!c.photographer_id
            const who = mine ? 'You' : (c.viewer?.display_name || 'Client')
            return (
              <div key={c.id} data-testid="shot-list-comment" className="text-sm">
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  <span className="font-semibold" style={{ color: 'var(--text)' }}>{who}</span>
                  {' · '}{timeAgo(c.created_at)}
                </p>
                <p className="mt-0.5" style={{ color: 'var(--text)', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{c.body}</p>
                <button type="button" onClick={() => handleHide(c)} className="text-xs mt-1"
                  aria-label={`Hide comment from ${mine ? 'you' : who}`}
                  style={{ color: 'var(--text-muted)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
                  Hide
                </button>
              </div>
            )
          })}
        </div>
      )}

      <form onSubmit={handleReply} className="flex gap-2 items-end">
        <textarea value={body} onChange={e => setBody(e.target.value)} rows={2} maxLength={2000}
          placeholder={placeholder} aria-label={placeholder}
          className="flex-1 text-sm rounded-lg px-3 py-2"
          style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', outline: 'none', resize: 'vertical', fontFamily: 'inherit', minWidth: 0 }} />
        <Button type="submit" disabled={saving || !body.trim()}>{saving ? 'Posting…' : 'Post'}</Button>
      </form>
    </div>
  )
}
