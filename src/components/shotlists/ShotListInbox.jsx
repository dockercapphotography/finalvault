import { useState } from 'react'
import { ArrowLeft, ListChecks, ImageOff } from 'lucide-react'
import ShotListComments from './ShotListComments.jsx'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'

// The shot list card's Comments tab in the New UI (Dec 15 mockups): one
// conversation for the whole list and one per pose that has messages,
// newest first, like a messaging app. Desktop: the list on the left and
// the open conversation on the right, its reply box pinned at the bottom.
// Phone: the list; tapping a conversation opens it with a back arrow.
//
//   items      shot list items (for names and pose conversations)
//   nameOf     (item) => display name
//   previewOf  (item) => { url, failed }
//   onOpenPose (item) => opens the pose view
export default function ShotListInbox({ list, items, nameOf, previewOf, onChangeComments, onOpenPose, onToast }) {
  const desktop = useMediaQuery('(min-width: 768px)')
  const [openKey, setOpenKey] = useState(desktop ? 'list' : null)

  const byKey = { list: [] }
  for (const c of list.comments) (c.item_id ? (byKey[c.item_id] ||= []) : byKey.list).push(c)
  const latest = cs => cs.reduce((m, c) => (c.created_at > m ? c.created_at : m), '')
  const rows = [
    { key: 'list', title: 'The whole list', item: null, comments: byKey.list },
    ...items.filter(i => byKey[i.id]?.length)
      .map(i => ({ key: i.id, title: nameOf(i), item: i, comments: byKey[i.id] }))
      .sort((a, b) => latest(b.comments).localeCompare(latest(a.comments))),
  ]
  const open = rows.find(r => r.key === openKey) || (desktop ? rows[0] : null)

  function who(c) {
    return c.photographer_id ? 'You' : (c.viewer?.display_name || 'Client')
  }
  function when(iso) {
    if (!iso) return ''
    const d = new Date(iso)
    const today = new Date().toDateString() === d.toDateString()
    return today ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  }

  const listView = (
    <div className="flex flex-col gap-1 p-2" data-testid="shot-list-inbox">
      {rows.map(r => {
        const last = r.comments[r.comments.length - 1]
        const preview = r.item ? previewOf(r.item) : null
        const active = desktop && open?.key === r.key
        return (
          <button key={r.key} type="button" onClick={() => setOpenKey(r.key)} data-testid="shot-list-conversation" aria-pressed={active}
            className="flex items-center gap-3 w-full text-left rounded-xl px-2.5 py-2"
            style={{ background: active ? 'rgba(var(--tint, 99,102,241),0.1)' : 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text)' }}>
            <span className="flex items-center justify-center rounded-lg overflow-hidden shrink-0"
              style={{ width: 40, height: 48, background: r.item ? 'var(--surface-raised)' : 'rgba(var(--tint, 99,102,241),0.1)', color: 'var(--accent-ink, var(--accent))' }}>
              {!r.item ? <ListChecks size={17} />
                : preview?.url ? <img src={preview.url} alt="" className="w-full h-full" style={{ objectFit: 'cover' }} />
                : preview?.failed ? <ImageOff size={15} style={{ color: 'var(--text-muted)' }} /> : null}
            </span>
            <span className="flex-1 min-w-0">
              <span className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-semibold truncate">{r.title}</span>
                <span className="text-[11px] shrink-0" style={{ color: 'var(--text-muted)' }}>{when(last?.created_at)}</span>
              </span>
              <span className="block text-xs truncate mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                {last ? `${who(last)}: ${last.body}` : 'No messages yet'}
              </span>
            </span>
          </button>
        )
      })}
    </div>
  )

  const chat = open && (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center gap-3 px-4 py-2.5 shrink-0" style={{ borderBottom: '1px solid var(--border)' }}>
        {!desktop && (
          <button type="button" onClick={() => setOpenKey(null)} aria-label="Back to conversations" className="flex items-center justify-center rounded-lg"
            style={{ width: 36, height: 36, background: 'var(--surface-raised)', border: 'none', color: 'var(--text)', cursor: 'pointer' }}><ArrowLeft size={17} /></button>
        )}
        <p className="flex-1 min-w-0 truncate text-sm font-semibold" style={{ color: 'var(--text)', margin: 0 }}>{open.title}</p>
        {open.item && (
          <button type="button" onClick={() => onOpenPose(open.item)} className="text-xs font-medium rounded-lg px-2.5 py-1.5"
            style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', cursor: 'pointer' }}>Open pose</button>
        )}
      </div>
      <div className="flex-1 min-h-0 px-4 py-3">
        <ShotListComments key={open.key} listId={list.id} itemId={open.item?.id || null} comments={open.comments} allComments={list.comments}
          onChange={onChangeComments} onToast={onToast} fill
          testId={open.item ? 'shot-list-inbox-thread' : 'shot-list-list-comments'}
          placeholder={open.item ? `Reply on ${open.title}…` : 'Write to everyone on the list…'}
          emptyText={list.allow_comments ? 'Nothing yet.' : 'Comments are turned off in Settings.'} />
      </div>
    </div>
  )

  if (desktop) {
    return (
      <div className="grid" style={{ gridTemplateColumns: '300px minmax(0, 1fr)', height: 520 }}>
        <div className="overflow-y-auto" style={{ borderRight: '1px solid var(--border)' }}>{listView}</div>
        <div className="min-h-0">{chat}</div>
      </div>
    )
  }
  return open ? <div style={{ height: 520 }}>{chat}</div> : listView
}
