import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X, ChevronLeft, ChevronRight, Heart, ImageOff, StickyNote } from 'lucide-react'
import BottomSheet from '../layout/BottomSheet.jsx'
import ShotListComments from './ShotListComments.jsx'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import { useNewUi } from '../../hooks/useNewUi.js'
import { useScrollLock } from '../../hooks/useScrollLock.js'

// Pose detail panel for the Shot List card (v1.7.0, layout option A).
//
// Opens when a pose thumbnail on the card is clicked. Shows the pose large,
// who favorited it, the photographer's note, and the pose's comments with
// a reply box. Desktop: a panel floating on the right that stays open while
// the page scrolls and other poses are clicked. Phone: the shared
// BottomSheet, like the Pose Library's details.
//
// The header stays put and the reply box stays at the bottom (Dec 15): the
// photo, favorites and note scroll together with the messages above it.
//
// New UI (Dec 15 mockups): desktop opens a window with the photo on the
// left and the favorites, note and conversation on the right, so nothing
// needs scrolling to be seen; phones get a full screen with a small photo
// and the conversation filling the rest. The reply box stays at the bottom.

export default function ShotListPoseDetail({
  list, item, name, previewUrl, previewFailed, favoritedBy, comments,
  onChangeComments, onEditNote, onPrev, onNext, onClose, onToast, avatarFor,
}) {
  const desktop = useMediaQuery('(min-width: 768px)')
  const newUi = useNewUi()
  useScrollLock(newUi)

  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') onClose()
      if (e.target.closest?.('textarea, input')) return
      if (e.key === 'ArrowRight' && onNext) onNext()
      if (e.key === 'ArrowLeft' && onPrev) onPrev()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose, onPrev, onNext])

  // On a phone the note dialog would open behind the sheet, so the sheet
  // closes first.
  function handleEditNote() {
    onEditNote()
    if (!desktop) onClose()
  }

  if (newUi) {
    const favs = (
      <div className="flex items-center gap-2 flex-wrap text-xs" data-testid="shot-list-pose-favorites">
        <Heart size={14} style={{ color: 'var(--ink-rose, #f43f5e)', flexShrink: 0 }} fill={favoritedBy.length ? 'var(--ink-rose, #f43f5e)' : 'none'} />
        {favoritedBy.length === 0 ? (
          <span style={{ color: 'var(--text-muted)' }}>No favorites yet</span>
        ) : (
          <span style={{ color: 'var(--text)' }}><span style={{ color: 'var(--text-muted)' }}>Favorited by </span>{favoritedBy.join(', ')}</span>
        )}
      </div>
    )
    const note = (
      <div className="flex items-start gap-2 text-xs rounded-lg px-3 py-2" style={{ background: item.note ? 'rgba(245,158,11,0.1)' : 'var(--surface-raised)' }}>
        <StickyNote size={13} style={{ color: item.note ? 'var(--ink-amber, #b45309)' : 'var(--text-muted)', marginTop: 1, flexShrink: 0 }} />
        {item.note ? (
          <p className="flex-1" style={{ color: 'var(--text)', margin: 0 }} data-testid="shot-list-pose-note">
            {item.note}{' '}
            <button type="button" onClick={handleEditNote} className="text-xs" style={{ color: 'var(--accent-ink, var(--accent))', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>Edit</button>
          </p>
        ) : (
          <button type="button" onClick={handleEditNote} className="text-xs" style={{ color: 'var(--accent-ink, var(--accent))', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>Add a note for this pose</button>
        )}
      </div>
    )
    const chat = (
      <ShotListComments key={item.id} listId={list.id} itemId={item.id} comments={comments} allComments={list.comments}
        onChange={onChangeComments} onToast={onToast} testId="shot-list-pose-comments" avatarFor={avatarFor}
        placeholder={`Reply on ${name}…`} fill
        emptyText={list.allow_comments ? 'No comments on this pose yet.' : 'Comments are turned off in Settings.'} />
    )
    const photo = previewUrl
      ? <img src={previewUrl} alt={name} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: 10, display: 'block' }} />
      : <span style={{ color: 'var(--text-muted)' }}>{previewFailed ? <ImageOff size={22} /> : null}</span>
    const roundBtn = { width: 40, height: 40, borderRadius: 999, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }

    if (desktop) {
      return createPortal(
        <div className="fixed inset-0 z-40 flex items-center justify-center p-6" style={{ background: 'rgba(17,24,39,0.45)' }}
          onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
          <div role="dialog" aria-label={name} data-testid="shot-list-pose-detail"
            className="grid rounded-2xl overflow-hidden shadow-2xl w-full"
            style={{ maxWidth: 1080, height: 'min(680px, calc(100vh - 48px))', gridTemplateColumns: 'minmax(0, 1fr) 420px', background: 'var(--surface)' }}>
            <div className="relative flex items-center justify-center p-10" style={{ background: 'var(--surface-raised)', minHeight: 0 }}>
              {photo}
              <button type="button" onClick={onPrev} disabled={!onPrev} aria-label="Previous pose"
                style={{ ...roundBtn, position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', opacity: onPrev ? 1 : 0.35 }}><ChevronLeft size={18} /></button>
              <button type="button" onClick={onNext} disabled={!onNext} aria-label="Next pose"
                style={{ ...roundBtn, position: 'absolute', right: 14, top: '50%', transform: 'translateY(-50%)', opacity: onNext ? 1 : 0.35 }}><ChevronRight size={18} /></button>
            </div>
            <div className="flex flex-col min-h-0" style={{ borderLeft: '1px solid var(--border)' }}>
              <div className="px-5 py-4 space-y-3 shrink-0" style={{ borderBottom: '1px solid var(--border)' }}>
                <div className="flex items-center gap-2">
                  <h2 className="flex-1 min-w-0 truncate text-base font-semibold" style={{ color: 'var(--text)', margin: 0 }}>{name}</h2>
                  <button type="button" onClick={onClose} aria-label="Close" className="flex items-center justify-center rounded-lg"
                    style={{ width: 32, height: 32, background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}><X size={18} /></button>
                </div>
                {favs}
                {note}
              </div>
              <div className="flex-1 min-h-0 px-5 py-3">{chat}</div>
            </div>
          </div>
        </div>,
        document.body,
      )
    }
    return createPortal(
      <div role="dialog" aria-label={name} data-testid="shot-list-pose-detail" className="fixed inset-0 z-40 flex flex-col" style={{ background: 'var(--surface)' }}>
        <div className="flex items-center gap-2 px-3 py-2.5 shrink-0" style={{ borderBottom: '1px solid var(--border)' }}>
          <button type="button" onClick={onClose} aria-label="Close" className="flex items-center justify-center rounded-lg"
            style={{ width: 40, height: 40, background: 'var(--surface-raised)', border: 'none', color: 'var(--text)', cursor: 'pointer' }}><X size={18} /></button>
          <h2 className="flex-1 min-w-0 truncate text-[15px] font-semibold" style={{ color: 'var(--text)', margin: 0 }}>{name}</h2>
          <button type="button" onClick={onPrev} disabled={!onPrev} aria-label="Previous pose" style={{ ...roundBtn, borderRadius: 10, opacity: onPrev ? 1 : 0.35 }}><ChevronLeft size={18} /></button>
          <button type="button" onClick={onNext} disabled={!onNext} aria-label="Next pose" style={{ ...roundBtn, borderRadius: 10, opacity: onNext ? 1 : 0.35 }}><ChevronRight size={18} /></button>
        </div>
        <div className="flex gap-3 p-3 shrink-0" style={{ borderBottom: '1px solid var(--border)' }}>
          <div className="flex items-center justify-center rounded-lg shrink-0" style={{ width: 112, height: 140, background: 'var(--surface-raised)' }}>{photo}</div>
          <div className="flex-1 min-w-0 space-y-2">{favs}{note}</div>
        </div>
        <div className="flex-1 min-h-0 px-3 pt-3" style={{ paddingBottom: 'calc(12px + env(safe-area-inset-bottom))' }}>{chat}</div>
      </div>,
      document.body,
    )
  }

  const navBtn = 'flex items-center justify-center rounded-lg'
  const navStyle = { width: 32, height: 32, color: 'var(--text-secondary)', background: 'none', border: 'none', cursor: 'pointer' }

  const content = (
    <div data-testid="shot-list-pose-detail" aria-label={name}
      style={{ display: 'flex', flexDirection: 'column', minHeight: 0, ...(desktop ? { flex: 1 } : { height: 'calc(92dvh - 28px)' }) }}>
      <div className="flex items-center gap-1 px-4 py-3 shrink-0" style={{ borderBottom: '1px solid var(--border)' }}>
        <h2 className="text-sm font-semibold truncate flex-1 min-w-0" style={{ color: 'var(--text)' }}>{name}</h2>
        <button type="button" onClick={onPrev} disabled={!onPrev} aria-label="Previous pose" className={navBtn} style={{ ...navStyle, opacity: onPrev ? 1 : 0.3 }}><ChevronLeft size={16} /></button>
        <button type="button" onClick={onNext} disabled={!onNext} aria-label="Next pose" className={navBtn} style={{ ...navStyle, opacity: onNext ? 1 : 0.3 }}><ChevronRight size={16} /></button>
        {desktop && (
          <button type="button" onClick={onClose} aria-label="Close" className={navBtn} style={navStyle}><X size={16} /></button>
        )}
      </div>

      <div className="px-4 pt-0 pb-4" style={{ flex: 1, minHeight: 0 }}>
      <ShotListComments key={item.id} listId={list.id} itemId={item.id} comments={comments} allComments={list.comments}
        onChange={onChangeComments} onToast={onToast} testId="shot-list-pose-comments" avatarFor={avatarFor}
        placeholder={`Reply on ${name}…`} fill openAtTop
        emptyText={list.allow_comments ? 'No comments on this pose yet.' : 'Comments are turned off in Settings.'}
        before={<>
      <div className="-mx-4" style={{ background: 'var(--surface-raised)' }}>
        {previewUrl ? (
          <img src={previewUrl} alt={name} className="w-full block" style={{ height: desktop ? 260 : 300, objectFit: 'contain' }} />
        ) : (
          <div className="flex items-center justify-center" style={{ height: desktop ? 260 : 300, color: 'var(--text-muted)' }}>
            {previewFailed ? <ImageOff size={20} /> : null}
          </div>
        )}
      </div>

      <div className="py-4 space-y-4">
        <div className="flex items-center gap-2 flex-wrap text-xs" data-testid="shot-list-pose-favorites">
          <Heart size={14} style={{ color: 'var(--ink-rose, #f43f5e)' }} fill={favoritedBy.length ? 'var(--ink-rose, #f43f5e)' : 'none'} />
          {favoritedBy.length === 0 ? (
            <span style={{ color: 'var(--text-muted)' }}>No favorites yet</span>
          ) : (
            <>
              <span style={{ color: 'var(--text-muted)' }}>Favorited by</span>
              {favoritedBy.map((n, i) => (
                <span key={`${n}-${i}`} className="inline-flex items-center gap-1.5 rounded-full pl-0.5 pr-2.5 py-0.5"
                  style={{ background: 'var(--surface-raised)', color: 'var(--text)' }}>
                  <span className="flex items-center justify-center rounded-full text-[10px] font-bold"
                    style={{ width: 20, height: 20, background: i % 2 ? '#c7d2fe' : '#fecdd3', color: 'var(--ink-strong, #111827)' }}>
                    {n.trim().charAt(0).toUpperCase() || '?'}
                  </span>
                  {n}
                </span>
              ))}
            </>
          )}
        </div>

        <div className="flex items-start gap-2 text-xs">
          <StickyNote size={13} style={{ color: 'var(--text-muted)', marginTop: 1, flexShrink: 0 }} />
          {item.note ? (
            <p className="flex-1" style={{ color: 'var(--text)' }} data-testid="shot-list-pose-note">
              {item.note}{' '}
              <button type="button" onClick={handleEditNote} className="text-xs" style={{ color: 'var(--accent-ink, var(--accent))', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>Edit</button>
            </p>
          ) : (
            <button type="button" onClick={handleEditNote} className="text-xs" style={{ color: 'var(--accent-ink, var(--accent))', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>Add a note for this pose</button>
          )}
        </div>

        <p className="text-sm font-semibold pt-3" style={{ color: 'var(--text)', borderTop: '1px solid var(--border)', margin: 0 }}>
          Comments <span className="font-normal text-xs" style={{ color: 'var(--text-muted)' }}>{comments.length}</span>
        </p>
      </div>
        </>} />
      </div>
    </div>
  )

  if (!desktop) {
    return (
      <BottomSheet open onClose={onClose} maxHeight="92dvh">
        {content}
      </BottomSheet>
    )
  }

  return (
    <aside className="fixed z-40 rounded-2xl overflow-hidden shadow-xl flex flex-col"
      style={{ top: 80, right: 16, bottom: 16, width: 400, background: 'var(--surface)', border: '1px solid var(--border)' }}>
      {content}
    </aside>
  )
}
