import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Heart, Lock, X, ChevronLeft, ChevronRight, ChevronUp, ChevronDown, ImageOff, MessageCircle, ImagePlus, Clock, LayoutGrid, Users, Camera, ArrowLeft } from 'lucide-react'
import { useBookingBranding } from '../utils/bookingBranding.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useScrollLock } from '../hooks/useScrollLock.js'
import { useKeyboardInset } from '../hooks/useKeyboardInset.js'
import { useSwipe } from '../hooks/useSwipe.js'
import { useMediaQuery } from '../hooks/useMediaQuery.js'
import BottomSheet from '../components/layout/BottomSheet.jsx'
import MobileBottomNav from '../components/layout/MobileBottomNav.jsx'
import ShotListChat, { FaceStack } from '../components/shotlists/ShotListChat.jsx'
import { participants, namesSentence } from '../utils/shotListChat.js'
import BrandHeader from '../components/booking/BrandHeader.jsx'
import BookingCover from '../components/booking/BookingCover.jsx'
import { LoadingScreen, ErrorScreen } from './SubmitForm.jsx'
import {
  getShotListByToken, joinShotList, toggleShotListFavorite, shotListImageUrl,
  getStoredShotListViewer, forgetShotListViewer, addShotListComment, uploadShotListReference, shotListAvatarUrl,
  getStoredShotListCode, storeShotListCode, forgetShotListCode,
  markShotListOpen,
} from '../utils/shotListPublicApi.js'

// Client shot list page, /poses/:token (v1.7.0 step 6a).
//
// Branded like the review and submit pages (BookingCover pattern +
// BrandHeader, --bk-* variables). A visitor gives their name and email
// once per browser; after that they see the photographer's note, the
// poses in their sections, and can favorite poses (everyone on the list
// sees who favorited what) and comment, on a pose (in its larger view) or
// on the whole list (at the bottom). A locked list can still be viewed and
// read. Visitors can also add their own pose ideas (step 6c), shown in "From
// the group"; with approval on, each person sees their own pending ones
// marked "Waiting for approval" until the photographer decides.
//
// Layout (step 6d, locked Dec 14 -- design canvas "Shot list: layout
// options"): on desktops a toolbar of filters (All / Poses / From the group /
// My favorites) with "Add a photo", and the whole-list conversation at the
// bottom; on phones the shared MobileBottomNav (Poses / From group / Add
// photo / Favorites / Comments), where Comments lists the conversations
// ("The whole list" first, then one per pose). Comments read like a
// messaging app (ShotListChat), with the photographer's profile photo;
// everyone else shows as initials (sql/138).
//
// Access code (sql/138, optional per list): until the visitor has joined,
// a list with a code only answers with its title and branding, and the page
// asks for the code first (CodeForm). A code that worked is remembered per
// link and sent with the name and email; after joining, the viewer id is
// enough.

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

// Library poses have a name; a client's photo is named after who shared it.
function itemName(item) {
  if (item.source === 'client') return item.mine ? 'Your idea' : `${item.uploaded_by || 'Someone'}'s idea`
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

// ?n= and ?e= (from the client portal's Open button) fill the form in.
function JoinForm({ token, code, onJoined, onCodeRejected }) {
  const [name, setName] = useState(() => new URLSearchParams(window.location.search).get('n')?.slice(0, 80) || '')
  const [email, setEmail] = useState(() => new URLSearchParams(window.location.search).get('e')?.slice(0, 254) || '')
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
      onJoined(await joinShotList(token, { name: n.slice(0, NAME_MAX), email: em, code }))
    } catch (err) {
      setSaving(false)
      if (err.message?.includes('Access code')) return onCodeRejected()
      if (err.message?.includes('Too many attempts')) return setError(err.message)
      setError('Something went wrong. Please try again.')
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

// The list's access code, asked before the name and email (sql/138).
function CodeForm({ token, studioName, initialError, onUnlocked }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState(initialError || '')
  const [saving, setSaving] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    const c = code.trim()
    if (!c) return setError('Please enter the access code.')
    setSaving(true)
    setError('')
    try {
      const result = await getShotListByToken(token, null, c)
      if (!result) return setError('This shot list isn’t shared right now.')
      if (result.too_many_attempts) return setError('Too many attempts. Please wait a few minutes and try again.')
      if (result.code_required) return setError('That code didn’t work. Check it and try again.')
      storeShotListCode(token, c)
      onUnlocked(result, c)
    } catch {
      setError('Something went wrong. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} data-testid="shot-list-code"
      style={{ background: 'var(--bk-surface)', border: '1px solid var(--bk-border)', borderRadius: 16, padding: '24px 22px', display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <span style={{ flexShrink: 0, width: 36, height: 36, borderRadius: 10, background: 'var(--bk-bg-subtle)', color: 'var(--bk-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Lock size={16} />
        </span>
        <p style={{ fontSize: 14, color: 'var(--bk-muted)', margin: 0, lineHeight: 1.6 }}>
          This shot list has an access code. {studioName} sent it to you with the link.
        </p>
      </div>
      <div>
        <label htmlFor="sl-code" style={{ display: 'block', fontSize: 14, fontWeight: 600, color: 'var(--bk-ink)', marginBottom: 6 }}>Access code</label>
        <input id="sl-code" value={code} onChange={e => { setCode(e.target.value); setError('') }} autoComplete="off" autoCapitalize="characters" spellCheck={false} style={inputStyle} />
      </div>
      {error && <p role="alert" style={{ fontSize: 13, color: '#ef4444', margin: 0 }}>{error}</p>}
      <button type="submit" disabled={saving}
        style={{ padding: '13px 16px', borderRadius: 10, border: 'none', background: 'var(--bk-accent)', color: 'var(--bk-accent-button-text, #fff)', fontSize: 15, fontWeight: 600, cursor: saving ? 'default' : 'pointer', opacity: saving ? 0.7 : 1, fontFamily: 'inherit' }}>
        {saving ? 'One moment…' : 'Continue'}
      </button>
    </form>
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
// note, tags, who favorited it and the pose's conversation sit in a column
// on the right (messages scroll, the box stays at the bottom). Phone: the
// photo comes first, with a bar that pulls up the shared BottomSheet in the
// page's own colors, holding the conversation. startWithComments opens that
// sheet straight away (from the Comments tab). Swipe left or right (phone)
// or use the arrows / keys to move between poses.
function Lightbox({ items, index, srcFor, canFavorite, showFavorites, onToggle, onMove, onClose, comments, bkVars, startWithComments }) {
  const item = items[index]
  const desktop = useMediaQuery('(min-width: 768px)')
  const [sheetOpen, setSheetOpen] = useState(!!startWithComments)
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
  // The page behind stays put, on phones too; the messages still scroll.
  useScrollLock(true)
  const many = items.length > 1
  const swipe = useSwipe({ onLeft: () => onMove(1), onRight: () => onMove(-1), enabled: many && !sheetOpen })
  const itemId = item?.id
  const conversationShown = !!comments && (desktop || sheetOpen)
  const markSeen = comments?.markSeen
  const byItem = comments?.byItem
  // Reading a pose's conversation clears its "new" count (again when new
  // messages load while it's open).
  useEffect(() => {
    if (conversationShown && itemId) markSeen(itemId)
  }, [conversationShown, itemId, markSeen, byItem])
  const keyboard = useKeyboardInset(!desktop && sheetOpen)
  if (!item) return null
  const name = itemName(item)
  // A pending upload can't be favorited yet (toggle_shot_list_favorite only
  // takes approved poses).
  const showFav = showFavorites && item.status === 'approved'
  const itemComments = comments ? (comments.byItem[item.id] || []) : []
  const showThread = !!comments && (comments.canComment || itemComments.length > 0)
  const people = comments ? participants(itemComments, comments) : []
  const navBtn = { ...iconBtn, width: 44, height: 44, position: 'absolute', top: '50%', transform: 'translateY(-50%)' }

  const chat = dark => (
    <ShotListChat key={item.id} dark={dark} fill testId="client-pose-comments" comments={itemComments}
      studioName={comments.studioName} avatarUrl={comments.avatarUrl} canComment={comments.canComment}
      placeholder="Message about this pose…" onPost={text => comments.onPost(item.id, text)} />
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
        <aside data-testid="client-pose-panel" style={{ width: 400, flexShrink: 0, background: '#18181b', color: '#fff', display: 'flex', flexDirection: 'column', borderLeft: '1px solid rgba(255,255,255,0.08)' }}>
          <div style={{ padding: '16px 20px', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ minWidth: 0 }}>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>{name}</h2>
              {people.length > 0 && <p style={{ margin: '2px 0 0', fontSize: 12, color: 'rgba(255,255,255,0.6)' }}>{namesSentence(people)}</p>}
            </div>
            <button type="button" onClick={onClose} aria-label="Close" style={iconBtn}><X size={18} /></button>
          </div>
          <div style={{ padding: '0 20px 14px', display: 'flex', flexDirection: 'column', gap: 10, borderBottom: showThread ? '1px solid rgba(255,255,255,0.1)' : 'none' }}>
            {showFav && <div><FavoriteButton item={item} canFavorite={canFavorite} onToggle={onToggle} large /></div>}
            {details}
          </div>
          {showThread && <div style={{ flex: 1, minHeight: 0, padding: '14px 18px 18px' }}>{chat(true)}</div>}
        </aside>
      </div>
    )
  }

  // Phone
  const barLabel = [
    showThread ? (itemComments.length ? `${itemComments.length} ${itemComments.length === 1 ? 'message' : 'messages'}` : 'Start a conversation') : null,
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

      {/* The messages scroll inside a fixed height with the box under them;
          the sheet rises above the keyboard. */}
      <BottomSheet open={sheetOpen} onClose={() => setSheetOpen(false)} maxHeight="80dvh" zIndex={70}
        sheetStyle={{ ...bkVars, background: 'var(--bk-surface)', borderColor: 'var(--bk-border)', color: 'var(--bk-ink)', fontFamily: 'var(--bk-font-body)', ...(keyboard ? { bottom: keyboard, maxHeight: `calc(100dvh - ${keyboard}px - 24px)` } : {}) }}>
        <div data-testid="client-pose-sheet" style={{ padding: '0 16px 20px', display: 'flex', flexDirection: 'column', gap: 12, boxSizing: 'border-box', height: showThread ? (keyboard ? `calc(100dvh - ${keyboard}px - 52px)` : 'calc(80dvh - 28px)') : undefined }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingBottom: 10, borderBottom: '1px solid var(--bk-border)', flexShrink: 0 }}>
            <img src={srcFor(item)} alt="" style={{ width: 34, height: 42, objectFit: 'cover', borderRadius: 6, flexShrink: 0 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>{name}</p>
              <p style={{ margin: '1px 0 0', fontSize: 12, color: 'var(--bk-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {people.length > 0 ? namesSentence(people) : showFav && item.favorited_by.length > 0 ? `Favorited by ${namesLine(item.favorited_by)}` : 'No messages yet'}
              </p>
            </div>
            <button type="button" onClick={() => setSheetOpen(false)} aria-label="Back to the photo"
              style={{ ...iconBtn, background: 'var(--bk-bg-subtle)', color: 'var(--bk-ink)' }}><ChevronDown size={18} /></button>
          </div>
          {showThread && <div style={{ flex: 1, minHeight: 0 }}>{chat(false)}</div>}
        </div>
      </BottomSheet>
    </div>
  )
}

// The whole-list conversation, full screen on phones (from the Comments tab).
function ListChatScreen({ comments, people, chatProps, onBack }) {
  useScrollLock(true)
  const keyboard = useKeyboardInset()
  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onBack() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onBack])
  return (
    <div role="dialog" aria-label="The whole list" data-testid="client-list-chat-screen"
      style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: keyboard, zIndex: 60, background: 'var(--bk-bg)', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', background: 'var(--bk-surface)', borderBottom: '1px solid var(--bk-border)' }}>
        <button type="button" onClick={onBack} aria-label="Back to comments"
          style={{ ...iconBtn, background: 'var(--bk-bg-subtle)', color: 'var(--bk-ink)' }}><ArrowLeft size={20} /></button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>The whole list</p>
          <p style={{ margin: '1px 0 0', fontSize: 12, color: 'var(--bk-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {people.length ? namesSentence(people) : 'Everyone on the shot list sees these'}
          </p>
        </div>
        {people.length > 0 && <FaceStack people={people} />}
      </div>
      <div style={{ flex: 1, minHeight: 0, padding: keyboard ? '14px 14px 10px' : '14px 14px calc(14px + env(safe-area-inset-bottom))' }}>
        <ShotListChat fill testId="client-list-chat" comments={comments} {...chatProps}
          placeholder="Message everyone…" emptyText="Questions about the whole shoot go here: outfits, timing, what to bring." />
      </div>
    </div>
  )
}

function ConversationRow({ r, onClick, srcFor, canComment }) {
  const last = r.comments[r.comments.length - 1]
  return (
    <button type="button" onClick={onClick} data-testid="client-conversation" aria-label={`Open ${r.title}`}
      style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', padding: '10px 12px', borderRadius: 14, border: '1px solid var(--bk-border)', background: 'var(--bk-surface)', color: 'var(--bk-ink)', textAlign: 'left', fontFamily: 'inherit', cursor: 'pointer' }}>
      {r.item ? (
        <img src={srcFor(r.item)} alt="" style={{ width: 48, height: 60, objectFit: 'cover', borderRadius: 8, flexShrink: 0, background: 'var(--bk-bg-subtle)' }} />
      ) : (
        <span style={{ width: 48, height: 48, borderRadius: 12, flexShrink: 0, background: 'rgba(var(--bk-accent-rgb), 0.12)', color: 'var(--bk-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Users size={22} /></span>
      )}
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
          <b style={{ fontSize: 14 }}>{r.title}</b>
          {last && <span style={{ fontSize: 11, color: 'var(--bk-muted)', whiteSpace: 'nowrap' }}>{shortWhen(last.created_at)}</span>}
        </span>
        <span style={{ fontSize: 13, color: 'var(--bk-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {last ? <><b style={{ color: 'var(--bk-ink)', fontWeight: 600 }}>{last.mine ? 'You' : r.nameOf(last)}:</b> {last.body}</> : (canComment ? 'Start the conversation' : 'No messages yet')}
        </span>
        {r.comments.length > 0 && (
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--bk-muted)' }}>
            <FaceStack people={r.people} />{r.comments.length} {r.comments.length === 1 ? 'message' : 'messages'}
          </span>
        )}
      </span>
      {r.unread > 0 && (
        <span data-testid="client-conversation-unread" style={{ minWidth: 20, height: 20, padding: '0 6px', boxSizing: 'border-box', borderRadius: 999, background: '#dc2626', color: '#fff', fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{r.unread}</span>
      )}
      <ChevronRight size={18} style={{ color: 'var(--bk-muted)', flexShrink: 0 }} />
    </button>
  )
}

// Comments tab on phones: "The whole list" pinned first, then one row per
// pose that has messages, newest first (option 3, chosen Dec 14).
function Conversations({ rows, onOpenList, onOpenItem, srcFor, canComment }) {
  const listRow = rows.find(r => r.key === 'list')
  const poseRows = rows.filter(r => r.key !== 'list')
  return (
    <section data-testid="client-conversations" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div>
        <h2 style={{ fontSize: 22, fontFamily: 'var(--bk-font-display)', fontWeight: 700, color: 'var(--bk-ink)', margin: 0 }}>Comments</h2>
        <p style={{ fontSize: 13, color: 'var(--bk-muted)', margin: '2px 0 0' }}>Each pose has its own conversation</p>
      </div>
      {listRow && <ConversationRow r={listRow} onClick={onOpenList} srcFor={srcFor} canComment={canComment} />}
      {poseRows.length > 0 && (
        <>
          <p style={{ margin: '6px 0 0', fontSize: 12, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--bk-muted)' }}>On poses</p>
          {poseRows.map(r => <ConversationRow key={r.key} r={r} onClick={() => onOpenItem(r.item)} srcFor={srcFor} canComment={canComment} />)}
        </>
      )}
      {poseRows.length === 0 && (
        <p style={{ fontSize: 13, color: 'var(--bk-muted)', margin: '6px 0 0' }}>To talk about one pose, open it and tap the messages bar under the photo.</p>
      )}
    </section>
  )
}

function shortWhen(value) {
  const d = new Date(value)
  if (d.toDateString() === new Date().toDateString()) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

// Remembers, per browser, when each conversation was last read (key 'list'
// or a pose id), so the Comments tab can count what's new. The first visit
// counts nothing as new.
// How often an open page checks for new comments, favorites and photos.
const LIVE_MS = 8000

function useSeen(token) {
  const storageKey = `fv-shotlist-seen-${token}`
  const [seen, setSeen] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) || 'null')
      if (stored && typeof stored === 'object') return stored
    } catch { /* storage unavailable */ }
    const fresh = { init: new Date().toISOString() }
    try { localStorage.setItem(storageKey, JSON.stringify(fresh)) } catch { /* storage unavailable */ }
    return fresh
  })
  const markSeen = useCallback(key => {
    setSeen(prev => {
      const next = { ...prev, [key]: new Date().toISOString() }
      try { localStorage.setItem(storageKey, JSON.stringify(next)) } catch { /* storage unavailable */ }
      return next
    })
  }, [storageKey])
  const unreadIn = useCallback((key, comments) => {
    // Compared as times: the database sends its own offset (e.g. -05:00).
    const since = Date.parse(seen[key] || seen.init)
    return comments.filter(c => !c.mine && Date.parse(c.created_at) > since).length
  }, [seen])
  return { markSeen, unreadIn }
}

// A filter chip on the desktop toolbar.
function Chip({ label, count, active, onClick, testId }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} data-testid={testId}
      style={{ height: 36, padding: '0 14px', borderRadius: 999, border: `1px solid ${active ? 'var(--bk-ink)' : 'var(--bk-border)'}`, background: active ? 'var(--bk-ink)' : 'var(--bk-surface)', color: active ? 'var(--bk-surface)' : 'var(--bk-ink)', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      {label}<span style={{ fontWeight: 500, opacity: 0.7 }}>{count}</span>
    </button>
  )
}

// A hidden file input inside a label, styled as a button.
function PickPhotos({ label, onPick, disabled, multiple = true, capture, primary, testId, icon: Icon = ImagePlus, full }) {
  const on = !disabled
  return (
    <label data-testid={testId}
      style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, height: 44, padding: '0 16px', borderRadius: 12, fontSize: 14, fontWeight: 600, cursor: on ? 'pointer' : 'default', width: full ? '100%' : undefined, boxSizing: 'border-box',
        ...(primary
          ? { background: on ? 'var(--bk-accent)' : 'var(--bk-bg-subtle)', color: on ? 'var(--bk-accent-button-text, #fff)' : 'var(--bk-muted)' }
          : { background: 'var(--bk-surface)', border: '1px solid var(--bk-border)', color: on ? 'var(--bk-ink)' : 'var(--bk-muted)' }) }}>
      <Icon size={18} />{label}
      <input type="file" accept="image/*" multiple={multiple} capture={capture} disabled={disabled} aria-label={label}
        onChange={e => { const f = [...(e.target.files || [])]; e.target.value = ''; onPick(f) }}
        style={{ position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden', pointerEvents: 'none' }} />
    </label>
  )
}

function PoseGrid({ items, tileProps }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
      {items.map(item => <PoseTile key={item.id} item={item} {...tileProps(item)} />)}
    </div>
  )
}

function SectionTitle({ title, sub, big }) {
  return (
    <div style={{ margin: '0 0 12px' }}>
      <h2 style={{ fontSize: big ? 22 : 17, fontFamily: 'var(--bk-font-display)', fontWeight: 700, color: 'var(--bk-ink)', margin: 0 }}>{title}</h2>
      {sub && <p style={{ fontSize: 13, color: 'var(--bk-muted)', margin: '3px 0 0' }}>{sub}</p>}
    </div>
  )
}

// The photographer's poses in groups: the top group (no section), then
// each section; empty groups left out.
function groupSections(data) {
  if (!data) return []
  const items = (data.items || []).filter(i => i.source !== 'client')
  const top = { id: null, title: null, items: items.filter(i => !i.section_id) }
  return [top, ...(data.sections || []).map(s => ({ ...s, items: items.filter(i => i.section_id === s.id) }))]
    .filter(g => g.items.length > 0)
}

// Every item in page order (the larger view's next/previous order).
function orderedItems(data) {
  return [...groupSections(data).flatMap(s => s.items), ...(data?.items || []).filter(i => i.source === 'client')]
}

export default function ShotListPage() {
  const { token } = useParams()
  const desktop = useMediaQuery('(min-width: 768px)')
  const [data, setData] = useState(undefined) // undefined loading, null unavailable
  const [viewer, setViewer] = useState(() => getStoredShotListViewer(token))
  const [code, setCode] = useState(() => getStoredShotListCode(token))
  const [codeNote, setCodeNote] = useState('')
  const [open, setOpen] = useState(null)      // { index, comments } into allItems
  const [view, setView] = useState('all')     // all | poses | group | favorites | comments
  const [listChat, setListChat] = useState(false)
  const [addSheet, setAddSheet] = useState(false)
  const [actionError, setActionError] = useState('')
  const [uploading, setUploading] = useState(null)   // { n, of } while adding photos
  const [uploadNote, setUploadNote] = useState(null) // { error, text }
  const { markSeen, unreadIn } = useSeen(token)

  const branding = data?.branding || { has_microsite: false, studio_name: null, logo_r2_key: null }
  const { bkVars } = useBookingBranding(branding)
  const studioName = branding.studio_name || 'Your photographer'
  useDocumentTitle(data?.session?.name ? `Shot list · ${data.session.name}` : 'Shot list', { suffix: false })

  // Applies a loaded list. A viewer the list doesn't know any more (removed
  // by the photographer) has to sign in again.
  // A remembered code that no longer works (the photographer changed it)
  // is forgotten, and the code screen says so.
  // ?c={pose id} or ?c=list (a reply email's button) opens that
  // conversation the first time the list loads for someone on it.
  const deepLink = useRef(new URLSearchParams(window.location.search).get('c'))
  const apply = useCallback((result, viewerId, sentCode) => {
    if (deepLink.current && result && !result.code_required && result.viewer) {
      const target = deepLink.current
      deepLink.current = null
      if (target === 'list') {
        if (window.matchMedia('(min-width: 768px)').matches) {
          setTimeout(() => document.querySelector('[data-testid="client-list-comments"]')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300)
        } else setListChat(true)
      } else {
        const index = orderedItems(result).findIndex(i => i.id === target)
        if (index >= 0) setOpen({ index, comments: true })
      }
    }
    if (result && viewerId && !result.viewer) {
      forgetShotListViewer(token)
      setViewer(null)
    }
    if (result?.code_required && sentCode) {
      forgetShotListCode(token)
      setCode(null)
      setCodeNote(result.too_many_attempts
        ? 'Too many attempts. Please wait a few minutes and try again.'
        : 'The access code has changed. Please enter the new one.')
    }
    setData(result)
  }, [token])

  const load = useCallback((viewerId, withCode = getStoredShotListCode(token)) => getShotListByToken(token, viewerId, viewerId ? null : withCode)
    .then(result => apply(result, viewerId, viewerId ? null : withCode))
    .catch(() => setData(null)), [token, apply])

  // First load, with whoever this browser remembers. Same cancelled-flag
  // shape as ReviewForm.jsx, so a stale response is never applied.
  useEffect(() => {
    let cancelled = false
    const viewerId = getStoredShotListViewer(token)?.id || null
    const storedCode = viewerId ? null : getStoredShotListCode(token)
    getShotListByToken(token, viewerId, storedCode)
      .then(result => { if (!cancelled) apply(result, viewerId, storedCode) })
      .catch(() => { if (!cancelled) setData(null) })
    return () => { cancelled = true }
  }, [token, apply])

  // Live updates (Dec 15): once someone has joined, the list is fetched
  // again every few seconds while the page is visible, so new comments,
  // favorites and photos appear without a refresh. Visitors aren't signed
  // in and can't use Supabase Realtime (tables are closed to them, sql/135),
  // so this asks the same access-checked function. Paused in the
  // background; checks straight away when the page is shown again.
  const joinedId = data && !data.code_required && data.viewer ? viewer?.id : null
  useEffect(() => {
    if (!joinedId) return
    let stopped = false, timer = null, busy = false
    async function tick() {
      clearTimeout(timer)
      if (!busy && document.visibilityState === 'visible') {
        busy = true
        try {
          const result = await getShotListByToken(token, joinedId)
          if (!stopped && result) apply(result, joinedId, null)
        } catch { /* try again next time */ }
        openedPing()
        busy = false
      }
      if (!stopped) timer = setTimeout(tick, LIVE_MS)
    }
    // Reply emails (sql/142) skip people who've had the list open since the
    // reply; this tells the studio, at most every 30 seconds.
    let lastPing = 0
    function openedPing() {
      if (document.visibilityState !== 'visible' || Date.now() - lastPing < 30_000) return
      lastPing = Date.now()
      markShotListOpen(token, joinedId)
    }
    openedPing()
    function onVisible() { if (document.visibilityState === 'visible') tick() }
    timer = setTimeout(tick, LIVE_MS)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [token, joinedId, apply])

  // The photographer's poses (top group, then sections), and the clients'
  // own photos ("From the group") after them.
  const clientItems = useMemo(() => (data?.items || []).filter(i => i.source === 'client'), [data])
  const sections = useMemo(() => groupSections(data), [data])
  const allItems = useMemo(() => [...sections.flatMap(s => s.items), ...clientItems], [sections, clientItems])
  const favoriteItems = useMemo(() => allItems.filter(i => i.favorited_by_me), [allItems])

  // Messages on each pose, and on the whole list (item_id null).
  const commentsByItem = useMemo(() => {
    const by = { list: [] }
    for (const c of data?.comments || []) (c.item_id ? (by[c.item_id] ||= []) : by.list).push(c)
    return by
  }, [data])

  const srcFor = useCallback(item => shotListImageUrl(item.image_key, token, viewer?.id), [token, viewer])
  const avatarUrl = useCallback(key => shotListAvatarUrl(key), [])
  const moveOpen = useCallback(dir => setOpen(o => ({ index: (o.index + dir + allItems.length) % allItems.length, comments: false })), [allItems.length])
  const closeOpen = useCallback(() => setOpen(null), [])
  const closeListChat = useCallback(() => setListChat(false), [])

  // The whole-list conversation is read while it's open, including what
  // arrives live (pose conversations do this in the Lightbox).
  const listCount = commentsByItem.list.length
  useEffect(() => { if (listChat) markSeen('list') }, [listChat, listCount, markSeen])

  if (data === undefined) return <LoadingScreen />
  if (!data) return <ErrorScreen title="Shot list unavailable" message="This link is wrong, or the shot list isn't shared right now. Check with your photographer." />

  if (data.code_required) {
    return (
      <div style={{ ...bkVars, minHeight: '100vh', background: 'var(--bk-bg)', color: 'var(--bk-ink)', fontFamily: 'var(--bk-font-body)' }}>
        <CoverHeader branding={branding} />
        <TitleCard data={data} studioName={studioName} />
        <div style={{ maxWidth: 520, margin: '0 auto', padding: '20px 16px 60px' }}>
          <CodeForm token={token} studioName={studioName}
            initialError={data.too_many_attempts ? 'Too many attempts. Please wait a few minutes and try again.' : codeNote}
            onUnlocked={(result, c) => { setCode(c); setCodeNote(''); setData(result) }} />
        </div>
      </div>
    )
  }

  const showFavorites = data.allow_favorites
  const canFavorite = showFavorites && !data.is_locked && !!viewer
  const showComments = data.allow_comments
  const canComment = showComments && !data.is_locked && !!viewer
  const signedIn = !!viewer && !!data.viewer
  const canUpload = data.allow_uploads && !data.is_locked && signedIn
  const showGroup = data.allow_uploads || clientItems.length > 0
  const uploadsLeft = Math.max(0, (data.max_uploads_per_viewer || 0) - (data.viewer?.uploads_used || 0))
  // On phones there is no "All": the bottom menu picks one part at a time.
  const current = !desktop && view === 'all' ? 'poses' : (desktop && view === 'comments' ? 'all' : view)

  async function handleJoined(v) {
    setViewer(v)
    await load(v.id)
  }

  function handleNotMe() {
    forgetShotListViewer(token)
    setViewer(null)
    load(null)
  }

  // The code changed between unlocking and joining: ask for it again.
  function handleCodeRejected() {
    load(null)
  }

  function choose(next) {
    setView(next)
    if (!desktop) window.scrollTo({ top: 0 })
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
      // The server's answer has no photo or author id; fill them in so the
      // new bubble groups with the person's earlier ones.
      const mine = { ...comment, author_id: comment.author_id ?? data.viewer.id, avatar_key: comment.avatar_key ?? data.viewer.avatar_key ?? null }
      setData(d => ({ ...d, comments: [...(d.comments || []), mine] }))
    } catch (err) {
      load(viewer.id)
      if (err.message?.includes('locked')) throw new Error('This shot list was just locked, so comments are closed.')
      if (err.message?.includes('turned off')) throw new Error('Comments have been turned off for this shot list.')
      throw new Error('Couldn’t send that. Please try again.')
    }
  }

  // Adds the chosen photos one at a time, up to the person's limit, then
  // shows them in "From the group".
  async function handleUpload(files) {
    const list = [...files].slice(0, uploadsLeft)
    if (!list.length) return
    setUploadNote(null)
    let note = null
    try {
      for (let n = 0; n < list.length; n++) {
        setUploading({ n: n + 1, of: list.length })
        await uploadShotListReference(token, viewer.id, list[n])
      }
      if (files.length > list.length) note = { error: true, text: `Only ${list.length} added: that's your limit for this shot list.` }
      else if (data.require_upload_approval) note = { error: false, text: `Thanks! ${studioName} will look at ${list.length === 1 ? 'it' : 'them'} before everyone sees ${list.length === 1 ? 'it' : 'them'}.` }
    } catch (err) {
      note = { error: true, text: err.message || 'Couldn’t add that photo. Please try again.' }
    } finally {
      setUploading(null)
      setAddSheet(false)
      setUploadNote(note)
      if (!desktop || view !== 'all') setView('group')
      load(viewer.id)
    }
  }

  const chatProps = { studioName, avatarUrl, canComment, onPost: text => handlePostComment(null, text) }
  const lightboxComments = showComments
    ? { byItem: commentsByItem, canComment, studioName, avatarUrl, onPost: handlePostComment, markSeen }
    : null
  const nameOf = c => (c.from_photographer ? studioName : c.author)
  const conversationRows = !showComments ? [] : [
    ...(canComment || commentsByItem.list.length ? [{
      key: 'list', title: 'The whole list', item: null, comments: commentsByItem.list,
      people: participants(commentsByItem.list, { studioName, avatarUrl }), unread: unreadIn('list', commentsByItem.list), nameOf,
    }] : []),
    ...allItems.filter(i => commentsByItem[i.id]?.length).map(i => ({
      key: i.id, title: itemName(i), item: i, comments: commentsByItem[i.id],
      people: participants(commentsByItem[i.id], { studioName, avatarUrl }), unread: unreadIn(i.id, commentsByItem[i.id]), nameOf,
    })).sort((a, b) => Date.parse(b.comments[b.comments.length - 1].created_at) - Date.parse(a.comments[a.comments.length - 1].created_at)),
  ]
  const unreadTotal = conversationRows.reduce((n, r) => n + r.unread, 0)
  const openItem = (item, withComments) => {
    const index = allItems.indexOf(item)
    if (index >= 0) setOpen({ index, comments: !!withComments })
  }
  const tileProps = item => ({
    src: srcFor(item), canFavorite, showFavorites: showFavorites && item.status === 'approved',
    commentCount: showComments ? (commentsByItem[item.id]?.length || 0) : 0,
    onOpen: it => openItem(it, false), onToggle: handleToggle,
  })

  const groupSub = canUpload
    ? `Pose ideas people on this list have shared.${data.require_upload_approval ? ` ${studioName} looks at each one before everyone sees it.` : ''}`
    : 'Pose ideas people on this list have shared.'
  const posesPart = sections.length === 0 ? (
    <p style={{ fontSize: 14, color: 'var(--bk-muted)', textAlign: 'center', padding: '40px 0' }}>
      {studioName} hasn’t added any poses yet. Check back soon.
    </p>
  ) : sections.map(group => (
    <section key={group.id || 'top'} style={{ marginBottom: 28 }} data-testid={group.id ? 'client-section' : 'client-top'}>
      {group.title && <SectionTitle title={group.title} />}
      <PoseGrid items={group.items} tileProps={tileProps} />
    </section>
  ))
  const groupPart = (
    <section data-testid="client-uploads" style={{ marginBottom: 28 }}>
      <SectionTitle title="From the group" sub={groupSub} big={!desktop} />
      {clientItems.length === 0 ? (
        <p style={{ fontSize: 13, color: 'var(--bk-muted)', margin: 0 }}>
          Nothing shared yet.{canUpload ? ` Tap “Add photo” to share a pose you’d love to try.` : ''}
        </p>
      ) : <PoseGrid items={clientItems} tileProps={tileProps} />}
    </section>
  )
  const favoritesPart = (
    <section data-testid="client-favorites" style={{ marginBottom: 28 }}>
      <SectionTitle title="Your favorites" sub={favoriteItems.length ? `${favoriteItems.length} ${favoriteItems.length === 1 ? 'pose' : 'poses'}` : null} big={!desktop} />
      {favoriteItems.length === 0
        ? <p style={{ fontSize: 13, color: 'var(--bk-muted)', margin: 0 }}>Tap the heart on the poses you like and they’ll show up here.</p>
        : <PoseGrid items={favoriteItems} tileProps={tileProps} />}
    </section>
  )

  const uploadStatus = (uploading || uploadNote) && (
    <p role={uploadNote?.error ? 'alert' : 'status'} data-testid="client-upload-status"
      style={{ fontSize: 13, color: uploadNote?.error ? '#ef4444' : 'var(--bk-muted)', margin: '0 0 14px' }}>
      {uploading ? `Adding ${uploading.n} of ${uploading.of}…` : uploadNote.text}
    </p>
  )

  const navItems = [
    { label: 'Poses', icon: LayoutGrid, onClick: () => choose('poses'), active: current === 'poses', testId: 'nav-poses' },
    ...(showGroup ? [{ label: 'From group', icon: Users, onClick: () => choose('group'), active: current === 'group', testId: 'nav-group' }] : []),
    ...(canUpload ? [{ label: 'Add photo', icon: ImagePlus, onClick: () => setAddSheet(true), color: 'var(--bk-accent)', testId: 'nav-add' }] : []),
    ...(showFavorites ? [{ label: 'Favorites', icon: Heart, onClick: () => choose('favorites'), active: current === 'favorites', testId: 'nav-favorites' }] : []),
    ...(showComments ? [{ label: 'Comments', icon: MessageCircle, onClick: () => choose('comments'), active: current === 'comments', testId: 'nav-comments', badge: current === 'comments' ? 0 : unreadTotal }] : []),
  ]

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

      <div style={{ maxWidth: 960, margin: '0 auto', padding: signedIn && !desktop ? '20px 16px calc(96px + env(safe-area-inset-bottom))' : '20px 16px 60px' }}>
        {!signedIn ? (
          <div style={{ maxWidth: 520, margin: '0 auto' }}>
            <JoinForm token={token} code={data.requires_code ? code : null} onJoined={handleJoined} onCodeRejected={handleCodeRejected} />
          </div>
        ) : (
          <>
            {data.is_locked && (
              <div data-testid="shot-list-locked" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 14px', borderRadius: 12, background: 'var(--bk-bg-subtle)', border: '1px solid var(--bk-border)', fontSize: 13, color: 'var(--bk-muted)', marginBottom: 16 }}>
                <Lock size={14} /> {studioName} has locked this shot list. You can still look through it.
              </div>
            )}

            {desktop && (
              <div data-testid="shot-list-toolbar"
                style={{ position: 'sticky', top: 0, zIndex: 20, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '10px 12px', borderRadius: 14, background: 'var(--bk-surface)', border: '1px solid var(--bk-border)', marginBottom: 16 }}>
                <Chip label="All" count={allItems.length} active={current === 'all'} onClick={() => choose('all')} testId="filter-all" />
                <Chip label="Poses" count={allItems.length - clientItems.length} active={current === 'poses'} onClick={() => choose('poses')} testId="filter-poses" />
                {showGroup && <Chip label="From the group" count={clientItems.length} active={current === 'group'} onClick={() => choose('group')} testId="filter-group" />}
                {showFavorites && <Chip label="My favorites" count={favoriteItems.length} active={current === 'favorites'} onClick={() => choose('favorites')} testId="filter-favorites" />}
                {canUpload && (
                  <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                    <span data-testid="client-uploads-left" style={{ fontSize: 12, color: 'var(--bk-muted)' }}>{uploadsLeft} of {data.max_uploads_per_viewer} left</span>
                    <PickPhotos label="Add a photo" primary onPick={handleUpload} disabled={!uploadsLeft || !!uploading} testId="client-add-photo" />
                  </span>
                )}
              </div>
            )}

            {showFavorites && !data.is_locked && allItems.length > 0 && (current === 'all' || current === 'poses') && (
              <p style={{ fontSize: 13, color: 'var(--bk-muted)', margin: '0 0 16px' }}>
                Tap the heart on the poses you like. Everyone on this list can see the favorites.
              </p>
            )}
            {actionError && <p role="alert" style={{ fontSize: 13, color: '#ef4444', margin: '0 0 12px' }}>{actionError}</p>}
            {uploadStatus}

            {current === 'all' && <>{posesPart}{clientItems.length > 0 && groupPart}</>}
            {current === 'poses' && posesPart}
            {current === 'group' && groupPart}
            {current === 'favorites' && favoritesPart}
            {current === 'comments' && (
              <Conversations rows={conversationRows} srcFor={srcFor} canComment={canComment}
                onOpenList={() => { markSeen('list'); setListChat(true) }} onOpenItem={item => openItem(item, true)} />
            )}

            {desktop && showComments && (canComment || commentsByItem.list.length > 0) && (
              <section data-testid="client-list-comments"
                style={{ background: 'var(--bk-surface)', border: '1px solid var(--bk-border)', borderRadius: 16, padding: '18px 20px', marginTop: 8 }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 14 }}>
                  <div>
                    <h2 style={{ fontSize: 17, fontFamily: 'var(--bk-font-display)', fontWeight: 700, color: 'var(--bk-ink)', margin: 0 }}>Comments on the whole list</h2>
                    <p style={{ fontSize: 13, color: 'var(--bk-muted)', margin: '3px 0 0' }}>For the whole shoot: outfits, timing, what to bring. To talk about one pose, open it.</p>
                  </div>
                  {commentsByItem.list.length > 0 && <FaceStack people={participants(commentsByItem.list, { studioName, avatarUrl })} />}
                </div>
                <ShotListChat comments={commentsByItem.list} {...chatProps} maxHeight={460} placeholder="Message everyone…" testId="client-list-thread" />
              </section>
            )}
          </>
        )}
        <FinalVaultFooter />
      </div>

      {signedIn && !desktop && (
        <MobileBottomNav items={navItems} activeColor="var(--bk-ink)" inactiveColor="var(--bk-muted)"
          navStyle={{ background: 'var(--bk-surface)', borderTop: '1px solid var(--bk-border)' }} />
      )}

      <BottomSheet open={addSheet && !desktop} onClose={() => { if (!uploading) setAddSheet(false) }} zIndex={50}
        sheetStyle={{ ...bkVars, background: 'var(--bk-surface)', borderColor: 'var(--bk-border)', color: 'var(--bk-ink)', fontFamily: 'var(--bk-font-body)' }}>
        <div data-testid="client-add-sheet" style={{ padding: '0 18px 24px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Share a pose idea</p>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--bk-muted)', lineHeight: 1.5 }}>
            A photo of a pose you’d love to try.{data.require_upload_approval ? ` ${studioName} looks at each one before everyone sees it.` : ''}
          </p>
          <p data-testid="client-uploads-left" style={{ margin: 0, fontSize: 12, fontWeight: 600, color: 'var(--bk-muted)' }}>{uploadsLeft} of {data.max_uploads_per_viewer} left</p>
          {uploading ? (
            <p role="status" style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Adding {uploading.n} of {uploading.of}…</p>
          ) : uploadsLeft > 0 ? (
            <>
              <PickPhotos label="Take a photo" primary full capture="environment" multiple={false} icon={Camera} onPick={handleUpload} />
              <PickPhotos label="Choose from your photos" full onPick={handleUpload} />
            </>
          ) : (
            <p style={{ margin: 0, fontSize: 14 }}>You’ve shared as many as you can for this shot list.</p>
          )}
        </div>
      </BottomSheet>

      {listChat && !desktop && (
        <div style={{ ...bkVars, color: 'var(--bk-ink)', fontFamily: 'var(--bk-font-body)' }}>
          <ListChatScreen comments={commentsByItem.list} people={participants(commentsByItem.list, { studioName, avatarUrl })}
            chatProps={chatProps} onBack={closeListChat} />
        </div>
      )}

      {open !== null && (
        <Lightbox items={allItems} index={open.index} srcFor={srcFor} canFavorite={canFavorite} showFavorites={showFavorites}
          comments={lightboxComments} bkVars={bkVars} startWithComments={open.comments}
          onToggle={handleToggle} onMove={moveOpen} onClose={closeOpen} />
      )}
    </div>
  )
}
