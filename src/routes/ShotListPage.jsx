import { useCallback, useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Heart, Lock, X, ChevronLeft, ChevronRight, ImageOff } from 'lucide-react'
import { useBookingBranding } from '../utils/bookingBranding.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import BrandHeader from '../components/booking/BrandHeader.jsx'
import BookingCover from '../components/booking/BookingCover.jsx'
import { LoadingScreen, ErrorScreen } from './SubmitForm.jsx'
import {
  getShotListByToken, joinShotList, toggleShotListFavorite, shotListImageUrl,
  getStoredShotListViewer, forgetShotListViewer,
} from '../utils/shotListPublicApi.js'

// Client shot list page, /poses/:token (v1.7.0 step 6a).
//
// Branded like the review and submit pages (BookingCover pattern +
// BrandHeader, --bk-* variables). A visitor gives their name and email
// once per browser; after that they see the photographer's note, the
// poses in their sections, and can favorite poses (everyone on the list
// sees who favorited what). A locked list can still be viewed. Comments
// and the visitor's own uploads come in later steps.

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

function PoseTile({ item, src, canFavorite, showFavorites, onOpen, onToggle }) {
  const [failed, setFailed] = useState(false)
  const name = item.title?.trim() || 'Pose'
  return (
    <div data-testid="client-pose" data-item-id={item.id}
      style={{ background: 'var(--bk-surface)', border: '1px solid var(--bk-border)', borderRadius: 14, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
      <button type="button" onClick={() => onOpen(item)} aria-label={`Open ${name}`}
        style={{ display: 'block', padding: 0, border: 'none', background: 'var(--bk-bg-subtle)', cursor: 'zoom-in', aspectRatio: '4 / 5', width: '100%' }}>
        {failed ? (
          <span style={{ display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', color: 'var(--bk-muted)' }}><ImageOff size={20} /></span>
        ) : (
          <img src={src} alt={name} loading="lazy" onError={() => setFailed(true)}
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
        )}
      </button>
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
      </div>
    </div>
  )
}

function Lightbox({ items, index, srcFor, canFavorite, showFavorites, onToggle, onMove, onClose }) {
  const item = items[index]
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') onMove(1)
      if (e.key === 'ArrowLeft') onMove(-1)
    }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [onClose, onMove])
  if (!item) return null
  const name = item.title?.trim() || 'Pose'
  const navBtn = { position: 'absolute', top: '50%', transform: 'translateY(-50%)', width: 44, height: 44, borderRadius: 999, border: 'none', background: 'rgba(255,255,255,0.15)', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }
  return (
    <div role="dialog" aria-label={name} data-testid="client-pose-lightbox"
      style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(10,10,10,0.92)', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', color: '#fff' }}>
        <span style={{ fontSize: 13, opacity: 0.8 }}>{index + 1} / {items.length}</span>
        <button type="button" onClick={onClose} aria-label="Close"
          style={{ width: 40, height: 40, borderRadius: 999, border: 'none', background: 'rgba(255,255,255,0.15)', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <X size={20} />
        </button>
      </div>
      <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 56px' }}
        onClick={e => { if (e.target === e.currentTarget) onClose() }}>
        <img src={srcFor(item)} alt={name} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: 6 }} />
        {items.length > 1 && (
          <>
            <button type="button" onClick={() => onMove(-1)} aria-label="Previous pose" style={{ ...navBtn, left: 8 }}><ChevronLeft size={22} /></button>
            <button type="button" onClick={() => onMove(1)} aria-label="Next pose" style={{ ...navBtn, right: 8 }}><ChevronRight size={22} /></button>
          </>
        )}
      </div>
      <div style={{ padding: '14px 20px 20px', color: '#fff', maxWidth: 720, width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <p style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>{name}</p>
          {showFavorites && <FavoriteButton item={item} canFavorite={canFavorite} onToggle={onToggle} large />}
        </div>
        {item.note && <p style={{ fontSize: 14, margin: 0, opacity: 0.9, lineHeight: 1.5 }}>{item.note}</p>}
        {item.tags.length > 0 && <p style={{ fontSize: 12, margin: 0, opacity: 0.7 }}>{item.tags.join(' · ')}</p>}
        {showFavorites && item.favorited_by.length > 0 && (
          <p style={{ fontSize: 12, margin: 0, opacity: 0.7 }}>Favorited by {namesLine(item.favorited_by)}</p>
        )}
      </div>
    </div>
  )
}

export default function ShotListPage() {
  const { token } = useParams()
  const [data, setData] = useState(undefined) // undefined loading, null unavailable
  const [viewer, setViewer] = useState(() => getStoredShotListViewer(token))
  const [open, setOpen] = useState(null)      // index into allItems
  const [actionError, setActionError] = useState('')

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

  const sections = useMemo(() => {
    if (!data) return []
    const items = data.items || []
    const top = { id: null, title: null, items: items.filter(i => !i.section_id) }
    return [top, ...(data.sections || []).map(s => ({ ...s, items: items.filter(i => i.section_id === s.id) }))]
      .filter(g => g.items.length > 0)
  }, [data])
  const allItems = useMemo(() => sections.flatMap(s => s.items), [sections])

  const srcFor = useCallback(item => shotListImageUrl(item.image_key, token, viewer?.id), [token, viewer])
  const moveOpen = useCallback(dir => setOpen(i => (i + dir + allItems.length) % allItems.length), [allItems.length])
  const closeOpen = useCallback(() => setOpen(null), [])

  if (data === undefined) return <LoadingScreen />
  if (!data) return <ErrorScreen title="Shot list unavailable" message="This link is wrong, or the shot list isn't shared right now. Check with your photographer." />

  const showFavorites = data.allow_favorites
  const canFavorite = showFavorites && !data.is_locked && !!viewer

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

  const signedIn = !!viewer && !!data.viewer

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

            {allItems.length === 0 ? (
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
                      canFavorite={canFavorite} showFavorites={showFavorites}
                      onOpen={it => setOpen(allItems.indexOf(it))} onToggle={handleToggle} />
                  ))}
                </div>
              </section>
            ))}
          </>
        )}
        <FinalVaultFooter />
      </div>

      {open !== null && (
        <Lightbox items={allItems} index={open} srcFor={srcFor} canFavorite={canFavorite} showFavorites={showFavorites}
          onToggle={handleToggle} onMove={moveOpen} onClose={closeOpen} />
      )}
    </div>
  )
}
