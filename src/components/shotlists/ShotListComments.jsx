import { useState } from 'react'
import { MessageCircle, X } from 'lucide-react'
import Button from '../ui/Button.jsx'
import { replyOnShotList, hideShotListComment } from '../../utils/shotListApi.js'

// Comments section at the bottom of the Shot List card (v1.7.0 step 6b).
//
// Shows what clients wrote, on a pose or on the whole list, oldest first,
// with the newest few shown until "Show all". Reply on a comment answers on
// the same pose (or on the list); Hide removes a comment for everyone.
// Clients see the photographer's replies under the studio name.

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

export default function ShotListComments({ list, poseName, onChange, onToast }) {
  const [showAll, setShowAll] = useState(false)
  const [target, setTarget] = useState(null) // item id, or null for the whole list
  const [body, setBody] = useState('')
  const [saving, setSaving] = useState(false)

  const comments = list.comments
  const shown = showAll ? comments : comments.slice(-SHOWN)
  const itemExists = id => list.items.some(i => i.id === id)

  async function handleReply(e) {
    e.preventDefault()
    const text = body.trim()
    if (!text) return
    setSaving(true)
    try {
      const reply = await replyOnShotList(list.id, target, text.slice(0, 2000))
      onChange([...comments, reply])
      setBody('')
      setTarget(null)
    } catch (err) {
      onToast?.({ message: err.message || 'Couldn’t post the reply.', type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  async function handleHide(comment) {
    try {
      await hideShotListComment(comment.id)
      onChange(comments.filter(c => c.id !== comment.id))
      onToast?.({ message: 'Comment hidden', type: 'success' })
    } catch (err) {
      onToast?.({ message: err.message || 'Couldn’t hide the comment.', type: 'error' })
    }
  }

  return (
    <div className="px-5 py-4" style={{ borderTop: '1px solid var(--border)' }} data-testid="shot-list-comments">
      <p className="text-sm font-semibold mb-3 flex items-center gap-1.5" style={{ color: 'var(--text)' }}>
        <MessageCircle size={14} />Comments
        <span className="font-normal text-xs" style={{ color: 'var(--text-muted)' }}>{comments.length}</span>
      </p>

      {comments.length === 0 ? (
        <p className="text-sm mb-3" style={{ color: 'var(--text-muted)' }}>
          {list.allow_comments ? 'No comments yet. Clients can comment on a pose or on the whole list.' : 'Comments are turned off in Settings.'}
        </p>
      ) : (
        <div className="space-y-3 mb-3">
          {comments.length > SHOWN && !showAll && (
            <button type="button" onClick={() => setShowAll(true)} className="text-xs"
              style={{ color: 'var(--accent)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
              Show all {comments.length} comments
            </button>
          )}
          {shown.map(c => {
            const mine = !!c.photographer_id
            return (
              <div key={c.id} data-testid="shot-list-comment" className="text-sm">
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  <span className="font-semibold" style={{ color: 'var(--text)' }}>{mine ? 'You' : (c.viewer?.display_name || 'Client')}</span>
                  {' · '}{c.item_id ? (itemExists(c.item_id) ? `on ${poseName(c.item_id)}` : 'on a removed pose') : 'on the list'}
                  {' · '}{timeAgo(c.created_at)}
                </p>
                <p className="mt-0.5" style={{ color: 'var(--text)', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{c.body}</p>
                <div className="flex gap-3 mt-1">
                  {!mine && (
                    <button type="button" onClick={() => setTarget(c.item_id && itemExists(c.item_id) ? c.item_id : null)}
                      className="text-xs" aria-label={`Reply to ${c.viewer?.display_name || 'client'}`}
                      style={{ color: 'var(--accent)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
                      Reply
                    </button>
                  )}
                  <button type="button" onClick={() => handleHide(c)} className="text-xs"
                    aria-label={`Hide comment from ${mine ? 'you' : (c.viewer?.display_name || 'client')}`}
                    style={{ color: 'var(--text-muted)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
                    Hide
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <form onSubmit={handleReply} className="space-y-2">
        <p className="text-xs flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }} data-testid="shot-list-reply-target">
          {target ? (
            <>
              Replying on {poseName(target)}
              <button type="button" onClick={() => setTarget(null)} aria-label="Reply on the whole list instead"
                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, color: 'var(--text-muted)', display: 'flex' }}>
                <X size={12} />
              </button>
            </>
          ) : 'Write to everyone on the list'}
        </p>
        <div className="flex gap-2 items-end">
          <textarea value={body} onChange={e => setBody(e.target.value)} rows={2} maxLength={2000}
            placeholder="Write a reply…" aria-label="Write a reply"
            className="flex-1 text-sm rounded-lg px-3 py-2"
            style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', outline: 'none', resize: 'vertical', fontFamily: 'inherit' }} />
          <Button type="submit" disabled={saving || !body.trim()}>{saving ? 'Posting…' : 'Post'}</Button>
        </div>
      </form>
    </div>
  )
}
