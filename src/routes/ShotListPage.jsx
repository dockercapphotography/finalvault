import { useCallback, useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Heart, Lock, X, ChevronLeft, ChevronRight, ChevronUp, ChevronDown, ImageOff, MessageCircle, ImagePlus, Clock } from 'lucide-react'
import { useBookingBranding } from '../utils/bookingBranding.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useScrollLock } from '../hooks/useScrollLock.js'
import { useSwipe } from '../hooks/useSwipe.js'
import { useMediaQuery } from '../hooks/useMediaQuery.js'
import BottomSheet from '../components/layout/BottomSheet.jsx'
import BrandHeader from '../components/booking/BrandHeader.jsx'
import BookingCover from '../components/booking/BookingCover.jsx'
import { LoadingScreen, ErrorScreen } from './SubmitForm.jsx'
import {
  getShotListByToken, joinShotList, toggleShotListFavorite, shotListImageUrl,
  getStoredShotListViewer, forgetShotListViewer, addShotListComment, uploadShotListReference,
} from '../utils/shotListPublicApi.js'

// Client shot list page, /poses/:token (v1.7.0 step 6a).
//
// Branded like the review and submit pages (BookingCover pattern +
// BrandHeader, --bk-* variables). A visitor gives their name and email
// once per browser; after that they see the photographer's note, the
// poses in their sections, and can favorite poses (everyone on the list
// sees who favorited what) and comment, on a pose (in its larger view) or
// on the whole list (at the bottom). A locked list can still be viewed and
// read. Visitors can also add their own reference photos (step 6c), shown in
// "Shared by the group"; with approval on, each person sees their own
// pending ones marked "Waiting for approval" until the photographer decides.

const TOP_SCRIM = 'linear-gradient(180deg, rgba(20,17,13,0.6) 0%, rgba(20,17,13,0) 100%)'
const NAME_MAX = 80
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const inputStyle = {
  width: '100%', padding: '13px 16px', border: '1.5px solid var(--bk-border)', borderRadius: 10,
  fontSize: 16, color: 'var(--bk-ink)', outline: 'none', boxSizing: 'border-box',
  background: 'var(--bk-bg-subtle)', fontFamily: 'inherit',
}

function formatDate(value) {
  if (!value) return null
  const [y, m, d] = value.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
}

// Removes one copy of name (two visitors can share a first name).
function withoutOne(names, name) {
  const i = names.lastIndexOf(name)
  return i < 0 ? names : [...names.slice(0, i), ...names.slice(i + 1)]
}

// Library poses have a name; a client's upload is named after who shared it.
function itemName(item) {
  if (item.source === 'client') return `Shared by ${item.uploaded_by || 'a guest'}`
  return item.title?.trim() || 'Pose'
}

function namesLine(names) {
  if (names.length <= 3) return names.join(', ')
  return `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`
}

function CoverHeader({ branding }) {
  return (
    <div style={{ position: 'relative' }}>
      <BookingCover height={170} />
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 90, background: TOP_SCRIM }} />
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, padding: '16px 20px 0' }}>
        <BrandHeader branding={branding} overlay />
      </div>
    </div>
  )
}

function FinalVaultFooter() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 28 }}>
      <img src="/finalvault_logo.svg" alt="FinalVault" width="22" height="22" style={{ opacity: 0.7 }} />
      <span style={{ fontFamily: "'Montserrat', sans-serif", fontWeight: 700, fontSize: '13px', letterSpacing: '0.1em', textTransform: 'uppercase', color: '#9ca3af' }}>FinalVault</span>
    </div>
  )
}

function TitleCard({ data, studioName, children }) {
  const date = formatDate(data.session?.session_date)
  return (
    <div style={{ maxWidth: 960, margin: '-44px auto 0', padding: '0 16px', position: 'relative', zIndex: 2 }}>
      <div className="rounded-2xl p-5" style={{ background: 'var(--bk-surface)', border: '1px solid var(--bk-border)', position: 'relative', overflow: 'hidden', paddingLeft: 22 }}>
        <div style={{ position: 'absolute', top: 0, left: 0, bottom: 0, width: 4, background: 'var(--bk-accent)' }} />
        <p style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--bk-accent)', margin: 0 }}>
          Shot list{data.session?.type ? ` · ${data.session.type}` : ''}
        </p>
        <h1 style={{ fontSize: 22, fontFamily: 'var(--bk-font-display)', fontWeight: 700, color: 'var(--bk-ink)', margin: '4px 0 0', letterSpacing: '-0.01em' }}>
          {data.session?.name || 'Your session'}
        </h1>
        <p style={{ fontSize: 13, color: 'var(--bk-muted)', margin: '6px 0 0', lineHeight: 1.6 }}>
          {date ? `${date} · ` : ''}from {studioName}
        </p>
        {children}
      </div>
    </div>
  )
}

function JoinForm({ token, onJoined }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    const n = name.trim(), em = email.trim()
    if (!n) return setError('Please enter your name.')
    if (!EMAIL_RE.test(em)) return setError('Please enter a valid email address.')
    setSaving(true)
    setError('')
    try {
      onJoined(await joinShotList(token, { name: n.slice(0, NAME_MAX), email: em }))
    } catch {
      setError('Something went wrong. Please try again.')
      setSaving(false)
    }
  }

  const labelStyle = { display: 'block', fontSize: 14, fontWeight: 600, color: 'var(--bk-ink)', marginBottom: 6 }
  return (
    <form onSubmit={handleSubmit} data-testid="shot-list-join"
      style={{ background: 'var(--bk-surface)', border: '1px solid var(--bk-border)', borderRadius: 16, padding: '24px 22px', display: 'flex', flexDirection: 'column', gap: 18 }}>
      <p style={{ fontSize: 14, color: 'var(--bk-muted)', margin: 0, lineHeight: 1.6 }}>
        Tell us who you are to see the poses. Everyone on this list can see your name next to the poses you favorite.
      </p>
      <div>
        <label htmlFor="sl-name" style={labelStyle}>Your name</label>
        <input id="sl-name" value={name} onChange={e => setName(e.target.value)} autoComplete="name" style={inputStyle} />
      </div>
      <div>
        <label htmlFor="sl-email" style={labelStyle}>Email</label>
        <input id="sl-email" type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" style={inputStyle} />
        <p style={{ fontSize: 12, color: 'var(--bk-muted)', margin: '6px 0 0' }}>Use the same email on another device to pick up where you left off.</p>
      </div>
      {error && <p role="alert" style={{ fontSize: 13, color: '#ef4444', margin: 0 }}>{error}</p>}
      <button type="submit" disabled={saving}
        style={{ padding: '13px 16px', borderRadius: 10, border: 'none', background: 'var(--bk-accent)', color: 'var(--bk-accent-button-text, #fff)', fontSize: 15, fontWeight: 600, cursor: saving ? 'default' : 'pointer', opacity: saving ? 0.7 : 1, fontFamily: 'inherit' }}>
        {saving ? 'One moment…' : 'See the shot list'}
      </button>
    </form>
  )
}

function timeAgo(value) {
  const then = new Date(value)
  const mins = Math.round((Date.now() - then.getTime()) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours} h ago`
  return then.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

// Comments on a pose or on the whole list, oldest first, with a box to add
// one. dark = inside the larger view.
function CommentThread({ comments, studioName, canComment, onPost, placeholder, dark, testId, fill }) {
  const [body, setBody] = useState('')
  const [posting, setPosting] = useState(false)
  const [error, setError] = useState('')
  const ink = dark ? '#fff' : 'var(--bk-ink)'
  const muted = dark ? 'rgba(255,255,255,0.65)' : 'var(--bk-muted)'

  async function handlePost(e) {
    e.preventDefault()
    const text = body.trim()
    if (!text) return
    setPosting(true)
    setError('')
    try {
      await onPost(text.slice(0, 2000))
      setBody('')
    } catch (err) {
      setError(err.message || 'Couldn’t post that. Please try again.')
    } finally {
      setPosting(false)
    }
  }

  return (
    <div data-testid={testId} style={{ display: 'flex', flexDirection: 'column', gap: 10, ...(fill ? { height: '100%', minHeight: 0 } : {}) }}>
      {/* fill: the comments scroll on their own and the box stays at the bottom */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, ...(fill ? { flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', paddingRight: 4 } : {}) }}>
      {fill && comments.length === 0 && (
        <p style={{ fontSize: 13, color: muted, margin: 0 }}>No comments yet{canComment ? '. Be the first.' : '.'}</p>
      )}
      {comments.map(c => (
        <div key={c.id} data-testid="client-comment" style={{ fontSize: 13, lineHeight: 1.5, color: ink }}>
          <span style={{ fontWeight: 600 }}>{c.from_photographer ? studioName : c.author}</span>
          {c.from_photographer && (
            <span style={{ fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', marginLeft: 6, padding: '1px 6px', borderRadius: 999, background: dark ? 'rgba(255,255,255,0.18)' : 'var(--bk-bg-subtle)', color: dark ? '#fff' : 'var(--bk-accent)' }}>Photographer</span>
          )}
          <span style={{ color: muted, fontSize: 11, marginLeft: 6 }}>{timeAgo(c.created_at)}</span>
          <p style={{ margin: '2px 0 0', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{c.body}</p>
        </div>
      ))}
      </div>
      {canComment && (
        <form onSubmit={handlePost} style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
          <textarea value={body} onChange={e => setBody(e.target.value)} rows={1} maxLength={2000}
            placeholder={placeholder} aria-label={placeholder}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handlePost(e) } }}
            style={{ ...inputStyle, padding: '10px 12px', fontSize: 15, resize: 'vertical', minHeight: 42,
              ...(dark ? { background: 'rgba(255,255,255,0.1)', border: '1.5px solid rgba(255,255,255,0.25)', color: '#fff' } : {}) }} />
          <button type="submit" disabled={posting || !body.trim()}
            style={{ padding: '10px 16px', borderRadius: 10, border: 'none', background: 'var(--bk-accent)', color: 'var(--bk-accent-button-text, #fff)', fontSize: 14, fontWeight: 600, cursor: 'pointer', opacity: posting || !body.trim() ? 0.5 : 1, fontFamily: 'inherit', flexShrink: 0 }}>
            {posting ? 'Posting…' : 'Post'}
          </button>
        </form>
      )}
      {error && <p role="alert" style={{ fontSize: 12, color: '#ef4444', margin: 0 }}>{error}</p>}
    </div>
  )
}

function FavoriteButton({ item, canFavorite, onToggle, large }) {
  const count = item.favorited_by.length
  const on = item.favorited_by_me
  return (
    <button type="button" onClick={e => { e.stopPropagation(); onToggle(item) }} disabled={!canFavorite}
      aria-pressed={on} aria-label={on ? 'Remove from favorites' : 'Add to favorites'}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 5, padding: large ? '8px 14px' : '5px 10px', borderRadius: 999,
        border: `1.5px solid ${on ? 'var(--bk-accent)' : 'var(--bk-border)'}`,
        background: on ? 'var(--bk-accent)' : 'var(--bk-surface)', color: on ? 'var(--bk-accent-button-text, #fff)' : 'var(--bk-ink)',
        fontSize: large ? 14 : 13, fontWeight: 600, cursor: canFavorite ? 'pointer' : 'default', opacity: canFavorite ? 1 : 0.6, fontFamily: 'inherit',
      }}>
      <Heart size={large ? 16 : 14} fill={on ? 'currentColor' : 'none'} />
      {count > 0 ? count : (large ? 'Favorite' : '')}
    </button>
  )
}

function PoseTile({ item, src, canFavorite, showFavorites, commentCount, onOpen, onToggle }) {
  const [failed, setFailed] = useState(false)
  const name = itemName(item)
  return (
    <div data-testid="client-pose" data-item-id={item.id}
      style={{ position: 'relative', background: 'var(--bk-surface)', border: '1px solid var(--bk-border)', borderRadius: 14, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
      <button type="button" onClick={() => onOpen(item)} aria-label={`Open ${name}`}
        style={{ display: 'block', padding: 0, border: 'none', background: 'var(--bk-bg-subtle)', cursor: 'zoom-in', aspectRatio: '4 / 5', width: '100%' }}>
        {failed ? (
          <span style={{ display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', color: 'var(--bk-muted)' }}><ImageOff size={20} /></span>
        ) : (
          <img src={src} alt={name} loading="lazy" onError={() => setFailed(true)}
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
        )}
      </button>
      {item.status === 'pending' && (
        <span data-testid="client-pose-pending" style={{ position: 'absolute', top: 8, left: 8, display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 8px', borderRadius: 999, background: 'rgba(17,24,39,0.75)', color: '#fff', fontSize: 11, fontWeight: 600 }}>
          <Clock size={11} />Waiting for approval
        </span>
      )}
      <div style={{ padding: '10px 12px 12px', display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
          <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--bk-ink)', margin: 0, lineHeight: 1.35 }}>{name}</p>
          {showFavorites && <FavoriteButton item={item} canFavorite={canFavorite} onToggle={onToggle} />}
        </div>
        {item.note && <p style={{ fontSize: 13, color: 'var(--bk-ink)', margin: 0, lineHeight: 1.5 }}>{item.note}</p>}
        {item.tags.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {item.tags.slice(0, 4).map(t => (
              <span key={t} style={{ fontSize: 11, padding: '2px 8px', borderRadius: 999, background: 'var(--bk-bg-subtle)', color: 'var(--bk-muted)' }}>{t}</span>
            ))}
          </div>
        )}
        {showFavorites && item.favorited_by.length > 0 && (
          <p data-testid="client-pose-favorited-by" style={{ fontSize: 12, color: 'var(--bk-muted)', margin: 'auto 0 0' }}>
            <Heart size={11} style={{ display: 'inline', verticalAlign: '-1px', marginRight: 4 }} />{namesLine(item.favorited_by)}
          </p>
        )}
        {commentCount > 0 && (
          <button type="button" onClick={() => onOpen(item)} data-testid="client-pose-comment-count"
            style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--bk-muted)', background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', marginTop: showFavorites && item.favorited_by.length > 0 ? 0 : 'auto' }}>
            <MessageCircle size={12} />{commentCount} {commentCount === 1 ? 'comment' : 'comments'}
          </button>
        )}
      </div>
    </div>
  )
}

const iconBtn = { width: 40, height: 40, borderRadius: 999, border: 'none', background: 'rgba(255,255,255,0.15)', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }

// The larger view of a pose (layout option A, chosen Dec 14).
// Desktop: the photo keeps the full height on the left; name, favorite,
// note, tags, who favorited it and the comments sit in a column on the
// right, where the comments scroll on their own and the box stays at the
// bottom. Phone: the photo comes first, with a bar that pulls up the shared
// BottomSheet (slides up, drag the handle down or tap outside to close) in
// the page's own colors, where the comments scroll. Swipe left or right (phone) or use the arrows / keys to move
// between poses.
function Lightbox({ items, index, srcFor, canFavorite, showFavorites, onToggle, onMove, onClose, comments, bkVars }) {
  const item = items[index]
  const desktop = useMediaQuery('(min-width: 768px)')
  const [sheetOpen, setSheetOpen] = useState(false)
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') { if (sheetOpen) setSheetOpen(false); else onClose() }
      // Arrows move between poses, but not while typing a comment.
      if (e.target.closest?.('textarea, input')) return
      if (e.key === 'ArrowRight') onMove(1)
      if (e.key === 'ArrowLeft') onMove(-1)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose, onMove, sheetOpen])
  // The page behind stays put, on phones too (useScrollLock also blocks the
  // touch scrolling iOS allows under a fixed overlay); the comments still
  // scroll.
  useScrollLock(true)
  const many = items.length > 1
  const swipe = useSwipe({ onLeft: () => onMove(1), onRight: () => onMove(-1), enabled: many && !sheetOpen })
  if (!item) return null
  const name = itemName(item)
  // A pending upload can't be favorited yet (toggle_shot_list_favorite only
  // takes approved poses).
  const showFav = showFavorites && item.status === 'approved'
  const itemComments = comments ? (comments.byItem[item.id] || []) : []
  const showThread = !!comments && (comments.canComment || itemComments.length > 0)
  const navBtn = { ...iconBtn, width: 44, height: 44, position: 'absolute', top: '50%', transform: 'translateY(-50%)' }

  const thread = showThread && (
    <CommentThread key={item.id} dark fill testId="client-pose-comments" comments={itemComments}
      studioName={comments.studioName} canComment={comments.canComment}
      placeholder="Comment on this pose…" onPost={text => comments.onPost(item.id, text)} />
  )
  const details = (
    <>
      {item.note && <p style={{ fontSize: 14, margin: 0, opacity: 0.9, lineHeight: 1.5 }}>{item.note}</p>}
      {item.tags.length > 0 && <p style={{ fontSize: 12, margin: 0, opacity: 0.65 }}>{item.tags.join(' · ')}</p>}
      {showFav && item.favorited_by.length > 0 && (
        <p data-testid="client-pose-lightbox-favorited-by" style={{ fontSize: 12, margin: 0, opacity: 0.75, display: 'flex', alignItems: 'center', gap: 5 }}>
          <Heart size={12} fill="#fda4af" style={{ color: '#fda4af' }} />Favorited by {namesLine(item.favorited_by)}
        </p>
      )}
    </>
  )
  const photo = (
    <div {...swipe} style={{ position: 'relative', flex: 1, minHeight: 0, minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: desktop ? '56px 72px' : '0 12px' }}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <img src={srcFor(item)} alt={name} draggable={false} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: 6 }} />
      {many && desktop && (
        <>
          <button type="button" onClick={() => onMove(-1)} aria-label="Previous pose" style={{ ...navBtn, left: 14 }}><ChevronLeft size={22} /></button>
          <button type="button" onClick={() => onMove(1)} aria-label="Next pose" style={{ ...navBtn, right: 14 }}><ChevronRight size={22} /></button>
        </>
      )}
      {desktop && <span style={{ position: 'absolute', top: 18, left: 22, color: 'rgba(255,255,255,0.8)', fontSize: 13 }}>{index + 1} / {items.length}</span>}
    </div>
  )

  if (desktop) {
    return (
      <div role="dialog" aria-label={name} data-testid="client-pose-lightbox"
        style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(10,10,10,0.92)', display: 'flex' }}>
        {photo}
        <aside data-testid="client-pose-panel" style={{ width: 380, flexShrink: 0, background: '#18181b', color: '#fff', display: 'flex', flexDirection: 'column', borderLeft: '1px solid rgba(255,255,255,0.08)' }}>
          <div style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>{name}</h2>
            <button type="button" onClick={onClose} aria-label="Close" style={iconBtn}><X size={18} /></button>
          </div>
          <div style={{ padding: '0 20px 14px', display: 'flex', flexDirection: 'column', gap: 10, borderBottom: showThread ? '1px solid rgba(255,255,255,0.1)' : 'none' }}>
            {showFav && <div><FavoriteButton item={item} canFavorite={canFavorite} onToggle={onToggle} large /></div>}
            {details}
          </div>
          {showThread && (
            <div style={{ flex: 1, minHeight: 0, padding: '14px 20px 18px', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <p style={{ margin: 0, fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.6)' }}>
                {itemComments.length} {itemComments.length === 1 ? 'comment' : 'comments'}
              </p>
              <div style={{ flex: 1, minHeight: 0 }}>{thread}</div>
            </div>
          )}
        </aside>
      </div>
    )
  }

  // Phone
  const barLabel = [
    showThread ? `${itemComments.length} ${itemComments.length === 1 ? 'comment' : 'comments'}` : null,
    showFav && item.favorited_by.length > 0 ? `${namesLine(item.favorited_by)} favorited` : null,
  ].filter(Boolean).join(' · ')
  return (
    <div role="dialog" aria-label={name} data-testid="client-pose-lightbox"
      style={{ position: 'fixed', inset: 0, zIndex: 60, background: '#0b0b0b', display: 'flex', flexDirection: 'column', color: '#fff' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px' }}>
        <span style={{ fontSize: 13, opacity: 0.8 }}>{index + 1} / {items.length}</span>
        <button type="button" onClick={onClose} aria-label="Close" style={iconBtn}><X size={18} /></button>
      </div>
      {photo}
      <div style={{ padding: '14px 18px 22px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <p style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>{name}</p>
          {showFav && <FavoriteButton item={item} canFavorite={canFavorite} onToggle={onToggle} large />}
        </div>
        {item.note && <p style={{ fontSize: 14, margin: 0, opacity: 0.9, lineHeight: 1.5 }}>{item.note}</p>}
        {item.tags.length > 0 && <p style={{ fontSize: 12, margin: 0, opacity: 0.65 }}>{item.tags.join(' · ')}</p>}
        {barLabel && (
          <button type="button" onClick={() => setSheetOpen(true)} data-testid="client-pose-comments-bar"
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, width: '100%', minHeight: 50, padding: '0 16px', borderRadius: 14, border: 'none', background: 'rgba(255,255,255,0.12)', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <MessageCircle size={16} style={{ flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{barLabel}</span>
            </span>
            <ChevronUp size={16} style={{ flexShrink: 0 }} />
          </button>
        )}
        {many && <p style={{ margin: 0, textAlign: 'center', fontSize: 11, opacity: 0.5 }}>Swipe left or right for the next pose</p>}
      </div>

      <BottomSheet open={sheetOpen} onClose={() => setSheetOpen(false)} maxHeight="78dvh" zIndex={70}
        sheetStyle={{ ...bkVars, background: 'var(--bk-surface)', borderColor: 'var(--bk-border)', color: 'var(--bk-ink)', fontFamily: 'var(--bk-font-body)' }}>
        <div data-testid="client-pose-sheet" style={{ padding: '0 18px 24px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <p style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>{name}</p>
            <button type="button" onClick={() => setSheetOpen(false)} aria-label="Back to the photo"
              style={{ ...iconBtn, background: 'var(--bk-bg-subtle)', color: 'var(--bk-ink)' }}><ChevronDown size={18} /></button>
          </div>
          {showFav && item.favorited_by.length > 0 && (
            <p style={{ margin: 0, fontSize: 12, color: 'var(--bk-muted)', display: 'flex', alignItems: 'center', gap: 5 }}>
              <Heart size={12} fill="#f43f5e" style={{ color: '#f43f5e' }} />Favorited by {namesLine(item.favorited_by)}
            </p>
          )}
          {showThread && (
            <div style={{ borderTop: '1px solid var(--bk-border)', paddingTop: 12 }}>
              <CommentThread key={item.id} testId="client-pose-comments" comments={itemComments}
                studioName={comments.studioName} canComment={comments.canComment}
                placeholder="Comment on this pose…" onPost={text => comments.onPost(item.id, text)} />
            </div>
          )}
        </div>
      </BottomSheet>
    </div>
  )
}

export default function ShotListPage() {
  const { token } = useParams()
  const [data, setData] = useState(undefined) // undefined loading, null unavailable
  const [viewer, setViewer] = useState(() => getStoredShotListViewer(token))
  const [open, setOpen] = useState(null)      // index into allItems
  const [actionError, setActionError] = useState('')
  const [uploading, setUploading] = useState(null)   // { n, of } while adding photos
  const [uploadError, setUploadError] = useState('')

  const branding = data?.branding || { has_microsite: false, studio_name: null, logo_r2_key: null }
  const { bkVars } = useBookingBranding(branding)
  const studioName = branding.studio_name || 'Your photographer'
  useDocumentTitle(data?.session?.name ? `Shot list · ${data.session.name}` : 'Shot list', { suffix: false })

  // Applies a loaded list. A viewer the list doesn't know any more (removed
  // by the photographer) has to sign in again.
  const apply = useCallback((result, viewerId) => {
    if (result && viewerId && !result.viewer) {
      forgetShotListViewer(token)
      setViewer(null)
    }
    setData(result)
  }, [token])

  const load = useCallback(viewerId => getShotListByToken(token, viewerId)
    .then(result => apply(result, viewerId))
    .catch(() => setData(null)), [token, apply])

  // First load, with whoever this browser remembers. Same cancelled-flag
  // shape as ReviewForm.jsx, so a stale response is never applied.
  useEffect(() => {
    let cancelled = false
    const viewerId = getStoredShotListViewer(token)?.id || null
    getShotListByToken(token, viewerId)
      .then(result => { if (!cancelled) apply(result, viewerId) })
      .catch(() => { if (!cancelled) setData(null) })
    return () => { cancelled = true }
  }, [token, apply])

  // The photographer's poses (top group, then sections), and the clients'
  // own uploads in their own group at the end.
  const clientItems = useMemo(() => (data?.items || []).filter(i => i.source === 'client'), [data])
  const sections = useMemo(() => {
    if (!data) return []
    const items = (data.items || []).filter(i => i.source !== 'client')
    const top = { id: null, title: null, items: items.filter(i => !i.section_id) }
    return [top, ...(data.sections || []).map(s => ({ ...s, items: items.filter(i => i.section_id === s.id) }))]
      .filter(g => g.items.length > 0)
  }, [data])
  const allItems = useMemo(() => [...sections.flatMap(s => s.items), ...clientItems], [sections, clientItems])

  // Comments on each pose, and on the whole list (item_id null).
  const commentsByItem = useMemo(() => {
    const by = { list: [] }
    for (const c of data?.comments || []) (c.item_id ? (by[c.item_id] ||= []) : by.list).push(c)
    return by
  }, [data])

  const srcFor = useCallback(item => shotListImageUrl(item.image_key, token, viewer?.id), [token, viewer])
  const moveOpen = useCallback(dir => setOpen(i => (i + dir + allItems.length) % allItems.length), [allItems.length])
  const closeOpen = useCallback(() => setOpen(null), [])

  if (data === undefined) return <LoadingScreen />
  if (!data) return <ErrorScreen title="Shot list unavailable" message="This link is wrong, or the shot list isn't shared right now. Check with your photographer." />

  const showFavorites = data.allow_favorites
  const canFavorite = showFavorites && !data.is_locked && !!viewer
  const showComments = data.allow_comments
  const canComment = showComments && !data.is_locked && !!viewer

  async function handleJoined(v) {
    setViewer(v)
    await load(v.id)
  }

  function handleNotMe() {
    forgetShotListViewer(token)
    setViewer(null)
    load(null)
  }

  async function handleToggle(item) {
    if (!canFavorite) return
    const myName = data.viewer?.display_name || viewer.display_name || 'You'
    const flip = it => it.id !== item.id ? it : {
      ...it,
      favorited_by_me: !it.favorited_by_me,
      favorited_by: it.favorited_by_me ? withoutOne(it.favorited_by, myName) : [...it.favorited_by, myName],
    }
    setActionError('')
    setData(d => ({ ...d, items: d.items.map(flip) }))
    try {
      await toggleShotListFavorite(viewer.id, item.id)
    } catch (err) {
      setActionError(err.message?.includes('locked') ? 'This shot list was just locked, so favorites are closed.' : 'Couldn’t save that. Please try again.')
      load(viewer.id)
    }
  }

  async function handlePostComment(itemId, text) {
    try {
      const comment = await addShotListComment(viewer.id, itemId, text)
      setData(d => ({ ...d, comments: [...(d.comments || []), comment] }))
    } catch (err) {
      load(viewer.id)
      if (err.message?.includes('locked')) throw new Error('This shot list was just locked, so comments are closed.')
      if (err.message?.includes('turned off')) throw new Error('Comments have been turned off for this shot list.')
      throw new Error('Couldn’t post that. Please try again.')
    }
  }

  const signedIn = !!viewer && !!data.viewer
  const canUpload = data.allow_uploads && !data.is_locked && signedIn
  const uploadsLeft = Math.max(0, (data.max_uploads_per_viewer || 0) - (data.viewer?.uploads_used || 0))
  const showUploads = signedIn && (canUpload || clientItems.length > 0)

  // Adds the chosen photos one at a time, up to the person's limit.
  async function handleUpload(files) {
    const list = [...files].slice(0, uploadsLeft)
    if (!list.length) return
    setUploadError('')
    try {
      for (let n = 0; n < list.length; n++) {
        setUploading({ n: n + 1, of: list.length })
        await uploadShotListReference(token, viewer.id, list[n])
      }
      if (files.length > list.length) setUploadError(`Only ${list.length} added: that's your limit for this shot list.`)
    } catch (err) {
      setUploadError(err.message || 'Couldn’t add that photo. Please try again.')
    } finally {
      setUploading(null)
      load(viewer.id)
    }
  }
  const lightboxComments = showComments
    ? { byItem: commentsByItem, canComment, studioName, onPost: handlePostComment }
    : null

  return (
    <div style={{ ...bkVars, minHeight: '100vh', background: 'var(--bk-bg)', color: 'var(--bk-ink)', fontFamily: 'var(--bk-font-body)' }}>
      <CoverHeader branding={branding} />
      <TitleCard data={data} studioName={studioName}>
        {data.intro_note && (
          <p data-testid="shot-list-intro" style={{ fontSize: 14, color: 'var(--bk-ink)', margin: '14px 0 0', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
            {data.intro_note}
          </p>
        )}
        {signedIn && (
          <p style={{ fontSize: 12, color: 'var(--bk-muted)', margin: '14px 0 0' }}>
            Signed in as {data.viewer.display_name || 'you'} ·{' '}
            <button type="button" onClick={handleNotMe}
              style={{ background: 'none', border: 'none', padding: 0, color: 'var(--bk-accent)', cursor: 'pointer', fontSize: 12, fontFamily: 'inherit' }}>
              Not you?
            </button>
          </p>
        )}
      </TitleCard>

      <div style={{ maxWidth: 960, margin: '0 auto', padding: '20px 16px 60px' }}>
        {!signedIn ? (
          <div style={{ maxWidth: 520, margin: '0 auto' }}>
            <JoinForm token={token} onJoined={handleJoined} />
          </div>
        ) : (
          <>
            {data.is_locked && (
              <div data-testid="shot-list-locked" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 14px', borderRadius: 12, background: 'var(--bk-bg-subtle)', border: '1px solid var(--bk-border)', fontSize: 13, color: 'var(--bk-muted)', marginBottom: 16 }}>
                <Lock size={14} /> {studioName} has locked this shot list. You can still look through it.
              </div>
            )}
            {showFavorites && !data.is_locked && allItems.length > 0 && (
              <p style={{ fontSize: 13, color: 'var(--bk-muted)', margin: '0 0 16px' }}>
                Tap the heart on the poses you like. Everyone on this list can see the favorites.
              </p>
            )}
            {actionError && <p role="alert" style={{ fontSize: 13, color: '#ef4444', margin: '0 0 12px' }}>{actionError}</p>}

            {allItems.length === 0 && !showUploads ? (
              <p style={{ fontSize: 14, color: 'var(--bk-muted)', textAlign: 'center', padding: '40px 0' }}>
                {studioName} hasn’t added any poses yet. Check back soon.
              </p>
            ) : sections.map(group => (
              <section key={group.id || 'top'} style={{ marginBottom: 28 }} data-testid={group.id ? 'client-section' : 'client-top'}>
                {group.title && (
                  <h2 style={{ fontSize: 17, fontFamily: 'var(--bk-font-display)', fontWeight: 700, color: 'var(--bk-ink)', margin: '0 0 12px' }}>{group.title}</h2>
                )}
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                  {group.items.map(item => (
                    <PoseTile key={item.id} item={item} src={srcFor(item)}
                      canFavorite={canFavorite} showFavorites={showFavorites && item.status === 'approved'}
                      commentCount={showComments ? (commentsByItem[item.id]?.length || 0) : 0}
                      onOpen={it => setOpen(allItems.indexOf(it))} onToggle={handleToggle} />
                  ))}
                </div>
              </section>
            ))}

            {showUploads && (
              <section data-testid="client-uploads" style={{ marginBottom: 28 }}>
                <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', margin: '0 0 12px' }}>
                  <div>
                    <h2 style={{ fontSize: 17, fontFamily: 'var(--bk-font-display)', fontWeight: 700, color: 'var(--bk-ink)', margin: 0 }}>Shared by the group</h2>
                    <p style={{ fontSize: 13, color: 'var(--bk-muted)', margin: '4px 0 0' }}>
                      {canUpload
                        ? `Got a pose you love? Add a reference photo.${data.require_upload_approval ? ` ${studioName} will look at it before everyone sees it.` : ''}`
                        : 'Reference photos people on this list have added.'}
                    </p>
                  </div>
                  {canUpload && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span data-testid="client-uploads-left" style={{ fontSize: 12, color: 'var(--bk-muted)' }}>
                        {uploadsLeft} of {data.max_uploads_per_viewer} left
                      </span>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '10px 14px', borderRadius: 10, background: uploadsLeft && !uploading ? 'var(--bk-accent)' : 'var(--bk-bg-subtle)', color: uploadsLeft && !uploading ? 'var(--bk-accent-button-text, #fff)' : 'var(--bk-muted)', fontSize: 14, fontWeight: 600, cursor: uploadsLeft && !uploading ? 'pointer' : 'default' }}>
                        <ImagePlus size={16} />
                        {uploading ? `Adding ${uploading.n} of ${uploading.of}…` : 'Add a reference photo'}
                        <input type="file" accept="image/*" multiple disabled={!uploadsLeft || !!uploading}
                          aria-label="Add a reference photo"
                          onChange={e => { const f = [...(e.target.files || [])]; e.target.value = ''; handleUpload(f) }}
                          style={{ position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' }} />
                      </label>
                    </div>
                  )}
                </div>
                {uploadError && <p role="alert" style={{ fontSize: 13, color: '#ef4444', margin: '0 0 12px' }}>{uploadError}</p>}
                {clientItems.length === 0 ? (
                  <p style={{ fontSize: 13, color: 'var(--bk-muted)', margin: 0, padding: '18px 16px', borderRadius: 12, border: '1.5px dashed var(--bk-border)', textAlign: 'center' }}>
                    Nothing shared yet.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                    {clientItems.map(item => (
                      <PoseTile key={item.id} item={item} src={srcFor(item)}
                        canFavorite={canFavorite} showFavorites={showFavorites && item.status === 'approved'}
                        commentCount={showComments ? (commentsByItem[item.id]?.length || 0) : 0}
                        onOpen={it => setOpen(allItems.indexOf(it))} onToggle={handleToggle} />
                    ))}
                  </div>
                )}
              </section>
            )}

            {showComments && (canComment || commentsByItem.list.length > 0) && (
              <section data-testid="client-list-comments"
                style={{ background: 'var(--bk-surface)', border: '1px solid var(--bk-border)', borderRadius: 16, padding: '18px 20px', marginTop: 8 }}>
                <h2 style={{ fontSize: 17, fontFamily: 'var(--bk-font-display)', fontWeight: 700, color: 'var(--bk-ink)', margin: '0 0 4px' }}>Comments</h2>
                <p style={{ fontSize: 13, color: 'var(--bk-muted)', margin: '0 0 14px' }}>
                  Questions or ideas about the whole shoot. To comment on one pose, open it.
                </p>
                <CommentThread comments={commentsByItem.list} studioName={studioName} canComment={canComment}
                  placeholder="Add a comment…" onPost={text => handlePostComment(null, text)} testId="client-list-thread" />
              </section>
            )}
          </>
        )}
        <FinalVaultFooter />
      </div>

      {open !== null && (
        <Lightbox items={allItems} index={open} srcFor={srcFor} canFavorite={canFavorite} showFavorites={showFavorites}
          comments={lightboxComments} bkVars={bkVars}
          onToggle={handleToggle} onMove={moveOpen} onClose={closeOpen} />
      )}
    </div>
  )
}
