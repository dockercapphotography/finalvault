import { useState, useEffect, useRef } from 'react'
import { useScrollLock } from '../hooks/useScrollLock.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { Heart, Download, X, ChevronDown, ChevronLeft, ChevronRight, MessageCircle, Images, Layers, Check, Lock } from 'lucide-react'
import GalleryGuide from '../components/client/GalleryGuide.jsx'
import GalleryComments from '../components/client/GalleryComments.jsx'
import PhotoCommentSheet from '../components/client/PhotoCommentSheet.jsx'
import { useGalleryComments } from '../hooks/useGalleryComments.js'
import MobileBottomNav from '../components/layout/MobileBottomNav.jsx'
import { BOTTOM_INSET } from '../utils/bottomInset.js'
import BottomSheet from '../components/layout/BottomSheet.jsx'
import { useMediaQuery } from '../hooks/useMediaQuery.js'
import { TransformWrapper, TransformComponent } from 'react-zoom-pan-pinch'
import {
  getGalleryByToken, getClientGalleryContent, getOwnGalleryContent, getStoredGalleryPassword, getViewerFromSession,
  getViewerFavorites, toggleFavorite,
  getPreviewUrl, downloadWebSize, downloadHiRes, downloadZip, verifyDownloadPin, logActivity,
  queueZip, shouldQueueZip, getGalleryPhotographerEmail, personalAccess
} from '../utils/clientApi.js'
import { getPersonPhotos } from '../utils/photoPeopleApi.js'
import { fetchPhotos, handOver } from '../utils/personDownloads.js'
import { getTheme } from '../utils/themes.js'
import { getStoredDownloadPin, clearStoredDownloadPin } from '../utils/portalGalleryAccess.js'

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL

function noContext(e) { e.preventDefault() }
const LABELLED = 'h-9 px-3.5 rounded-lg flex items-center justify-center gap-2 text-sm font-medium whitespace-nowrap'

function DownloadMenu({ allowWebSize, allowHires, onDownload, loading, label }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const hasBoth = allowWebSize && allowHires

  useEffect(() => {
    if (!open) return
    const handler = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  if (!allowWebSize && !allowHires) return null

  if (!hasBoth) {
    return (
      <button onClick={() => onDownload(!!allowHires)} disabled={loading}
        aria-label={label || 'Download'} className={label ? LABELLED : 'w-9 h-9 rounded-full flex items-center justify-center'}
        style={{ ...(label ? { background: 'var(--accent)', color: '#fff', border: 'none' } : { background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' }), opacity: loading ? 0.5 : 1, cursor: loading ? 'not-allowed' : 'pointer' }}>
        <Download size={label ? 15 : 16} />{label}
      </button>
    )
  }

  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(!open)} disabled={loading}
        aria-label={label || 'Download'} aria-expanded={open} className={label ? LABELLED : 'w-9 h-9 rounded-full flex items-center justify-center'}
        style={{ ...(label ? { background: 'var(--accent)', color: '#fff', border: 'none' } : { background: open ? 'var(--surface-raised)' : 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' }), opacity: loading ? 0.5 : 1, cursor: loading ? 'not-allowed' : 'pointer' }}>
        <Download size={label ? 15 : 16} />{label}{label && <ChevronDown size={14} />}
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 rounded-xl shadow-lg overflow-hidden z-40 w-36"
          style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
          {allowWebSize && (
            <button onClick={() => { onDownload(false); setOpen(false) }}
              className="w-full text-left px-4 py-2.5 text-sm"
              style={{ color: 'var(--text)', background: 'transparent', border: 'none', cursor: 'pointer' }}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-raised)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
              Web Size
            </button>
          )}
          {allowHires && (
            <button onClick={() => { onDownload(true); setOpen(false) }}
              className="w-full text-left px-4 py-2.5 text-sm"
              style={{ color: 'var(--text)', background: 'transparent', border: 'none', cursor: 'pointer' }}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-raised)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
              High Resolution
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function GridDownloadButton({ allowWebSize, allowHires, onDownload }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const hasBoth = allowWebSize && allowHires

  useEffect(() => {
    if (!open) return
    const handler = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  function handleClick(e) {
    e.stopPropagation()
    if (hasBoth) { setOpen(!open); return }
    onDownload(!!allowHires)
  }

  return (
    <div ref={ref} className="relative">
      <button onClick={handleClick}
        className="w-7 h-7 rounded-full flex items-center justify-center"
        style={{ background: 'rgba(0,0,0,0.5)', cursor: 'pointer' }}>
        <Download size={13} style={{ color: '#fff' }} />
      </button>
      {open && (
        <div className="absolute bottom-full right-0 mb-1 rounded-xl shadow-lg overflow-hidden w-28 z-50"
          style={{ background: 'rgba(20,20,20,0.95)', border: '1px solid rgba(255,255,255,0.1)' }}>
          {allowWebSize && (
            <button onClick={e => { e.stopPropagation(); onDownload(false); setOpen(false) }}
              className="w-full text-left px-3 py-2 text-xs"
              style={{ color: '#fff', background: 'transparent', border: 'none', cursor: 'pointer' }}
              onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.1)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
              Web Size
            </button>
          )}
          {allowHires && (
            <button onClick={e => { e.stopPropagation(); onDownload(true); setOpen(false) }}
              className="w-full text-left px-3 py-2 text-xs"
              style={{ color: '#fff', background: 'transparent', border: 'none', cursor: 'pointer' }}
              onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.1)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
              High Res
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function LightboxDownloadButton({ allowWebSize, allowHires, onDownload }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const hasBoth = allowWebSize && allowHires

  useEffect(() => {
    if (!open) return
    const handler = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  function handleClick(e) {
    e.stopPropagation()
    if (hasBoth) { setOpen(!open); return }
    onDownload(!!allowHires)
  }

  return (
    <div ref={ref} className="relative">
      <button onClick={handleClick}
        className="w-9 h-9 rounded-full flex items-center justify-center"
        style={{ background: 'rgba(255,255,255,0.1)', color: '#fff', cursor: 'pointer' }}
        onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.2)'}
        onMouseLeave={e => e.currentTarget.style.background = 'rgba(255,255,255,0.1)'}>
        <Download size={16} />
      </button>
      {open && (
        <div className="absolute top-full right-0 mt-1 rounded-xl shadow-lg overflow-hidden w-32 z-50"
          style={{ background: 'rgba(20,20,20,0.95)', border: '1px solid rgba(255,255,255,0.1)' }}>
          {allowWebSize && (
            <button onClick={e => { e.stopPropagation(); onDownload(false); setOpen(false) }}
              className="w-full text-left px-4 py-2.5 text-sm"
              style={{ color: '#fff', background: 'transparent', border: 'none', cursor: 'pointer' }}
              onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.1)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
              Web Size
            </button>
          )}
          {allowHires && (
            <button onClick={e => { e.stopPropagation(); onDownload(true); setOpen(false) }}
              className="w-full text-left px-4 py-2.5 text-sm"
              style={{ color: '#fff', background: 'transparent', border: 'none', cursor: 'pointer' }}
              onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.1)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
              High Resolution
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function Lightbox({ images, index, onClose, onPrev, onNext, favorites, onToggleFavorite, allowDownloads, allowWebSize, allowHires, onDownload, allowComments, onComment, token }) {
  const image = images[index]
  const touchStartX = useRef(null)
  const touchStartY = useRef(null)
  const scaleRef = useRef(1)
  const [isZoomed, setIsZoomed] = useState(false)

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  useEffect(() => {
    function handleKey(e) {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowLeft') onPrev()
      if (e.key === 'ArrowRight') onNext()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [onClose, onPrev, onNext])

  function handleTouchStart(e) {
    if (scaleRef.current > 1) return
    touchStartX.current = e.touches[0].clientX
    touchStartY.current = e.touches[0].clientY
  }

  function handleTouchEnd(e) {
    if (touchStartX.current === null || scaleRef.current > 1) return
    const dx = e.changedTouches[0].clientX - touchStartX.current
    const dy = Math.abs(e.changedTouches[0].clientY - touchStartY.current)
    if (Math.abs(dx) > 50 && dy < 80) {
      if (dx < 0) onNext()
      else onPrev()
    }
    touchStartX.current = null
    touchStartY.current = null
  }

  if (!image) return null
  const isFav = favorites.has(image.id)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ background: 'rgba(0,0,0,0.95)' }}
      onContextMenu={noContext}
      onClick={onClose}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}>

      <div className="absolute top-4 right-4 flex items-center gap-2 z-20"
        onClick={e => e.stopPropagation()}>
        {allowDownloads && image.allow_downloads !== false && (
          <LightboxDownloadButton
            allowWebSize={allowWebSize}
            allowHires={allowHires}
            onDownload={hires => onDownload(image, hires)}
          />
        )}
        <button onClick={() => onToggleFavorite(image.id)} data-testid="lightbox-favorite"
          aria-label={isFav ? 'Remove from favorites' : 'Add to favorites'}
          className="w-9 h-9 rounded-full flex items-center justify-center"
          style={{ background: isFav ? 'rgba(239,68,68,0.3)' : 'rgba(255,255,255,0.1)', color: isFav ? '#ef4444' : '#fff', cursor: 'pointer' }}>
          <Heart size={16} fill={isFav ? '#ef4444' : 'none'} />
        </button>
        {allowComments && !image.look_only && (
          <button onClick={() => onComment(image.id)}
            className="w-9 h-9 rounded-full flex items-center justify-center"
            style={{ background: 'rgba(255,255,255,0.1)', color: '#fff', cursor: 'pointer' }}>
            <MessageCircle size={16} />
          </button>
        )}
        <button onClick={onClose}
          className="w-9 h-9 rounded-full flex items-center justify-center"
          style={{ background: 'rgba(255,255,255,0.1)', color: '#fff', cursor: 'pointer' }}>
          <X size={16} />
        </button>
      </div>

      {index > 0 && (
        <button onClick={e => { e.stopPropagation(); onPrev() }}
          className="absolute left-4 w-10 h-10 rounded-full flex items-center justify-center z-20"
          style={{ background: 'rgba(255,255,255,0.1)', color: '#fff', cursor: 'pointer' }}>
          <ChevronLeft size={20} />
        </button>
      )}

      <div className="relative" onClick={e => e.stopPropagation()}>
        <TransformWrapper
          key={index}
          initialScale={1}
          minScale={1}
          maxScale={4}
          doubleClick={{ mode: 'toggle' }}
          onTransformed={(_, state) => {
            scaleRef.current = state.scale
            setIsZoomed(state.scale > 1)
          }}
          wheel={{ step: 0.1 }}
          panning={{ disabled: !isZoomed }}
        >
          <TransformComponent
            wrapperStyle={{ maxHeight: '90vh', maxWidth: '90vw' }}
            contentStyle={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <img
              src={getPreviewUrl(image.preview_r2_key, token, image.updated_at)}
              alt=""
              draggable={false}
              onContextMenu={noContext}
              style={{
                maxHeight: '90vh',
                maxWidth: '90vw',
                objectFit: 'contain',
                borderRadius: 4,
                display: 'block',
                userSelect: 'none',
                animation: 'lbFadeIn 0.18s ease',
              }}
            />
          </TransformComponent>
        </TransformWrapper>
      </div>

      {index < images.length - 1 && (
        <button onClick={e => { e.stopPropagation(); onNext() }}
          className="absolute right-4 w-10 h-10 rounded-full flex items-center justify-center z-20"
          style={{ background: 'rgba(255,255,255,0.1)', color: '#fff', cursor: 'pointer' }}>
          <ChevronRight size={20} />
        </button>
      )}

      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 text-xs"
        style={{ color: 'rgba(255,255,255,0.5)' }}>
        {index + 1} / {images.length}
      </div>

      <style>{`@keyframes lbFadeIn { from { opacity: 0 } to { opacity: 1 } }`}</style>
    </div>
  )
}

function PinGate({ onSubmit, onCancel, error, loading }) {
  const [pin, setPin] = useState('')
  return (
    <div className="fixed inset-0 z-60 flex items-center justify-center px-4"
      style={{ background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(4px)' }}
      onClick={onCancel}>
      <style>{`.pin-input::placeholder { color: rgba(240,240,240,0.15); } .comment-input::placeholder { color: rgba(240,240,240,0.3); } body { scrollbar-width: none; } body::-webkit-scrollbar { display: none; }`}</style>
      <div className="w-full max-w-xs rounded-2xl p-6 space-y-4"
        style={{ background: '#1e1e1e', border: '1px solid #333' }}
        onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <p className="font-semibold" style={{ color: '#f0f0f0' }}>Download PIN required</p>
          <button onClick={onCancel} style={{ color: '#9ca3af', cursor: 'pointer' }}><X size={16} /></button>
        </div>
        <p className="text-sm" style={{ color: '#9ca3af' }}>Enter the 4-digit PIN to download</p>
        <input type="text" inputMode="numeric" pattern="[0-9]*" maxLength={4} value={pin}
          onChange={e => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
          placeholder="••••" autoFocus
          className="pin-input w-full text-center text-2xl tracking-widest font-mono rounded-xl py-3"
          style={{
            background: '#2a2a2a',
            border: '1px solid #444',
            color: '#f0f0f0',
            outline: 'none',
            WebkitAppearance: 'none',
            WebkitTextFillColor: '#f0f0f0',
          }}
        />
        {error && <p className="text-sm text-center" style={{ color: '#f87171' }}>{error}</p>}
        <div className="flex gap-2">
          <button onClick={() => onSubmit(pin)} disabled={pin.length !== 4 || loading}
            className="flex-1 py-2.5 rounded-xl font-medium text-sm"
            style={{ background: '#6366f1', color: '#fff', opacity: pin.length !== 4 || loading ? 0.5 : 1, cursor: pin.length !== 4 || loading ? 'not-allowed' : 'pointer' }}>
            {loading ? 'Verifying…' : 'Download'}
          </button>
          <button onClick={onCancel} className="px-4 py-2.5 rounded-xl text-sm font-medium"
            style={{ background: '#2a2a2a', color: '#f0f0f0', cursor: 'pointer', border: '1px solid #444' }}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 MB'
  const mb = bytes / (1024 * 1024)
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb.toFixed(0)} MB`
}

function ZipProgressModal({ hires, progress, total, bytes, totalBytes, queued, notifyEmail }) {
  // Async hi-res path (spec section 6): once a job is queued, there's no
  // progress to show -- just confirm and let the person close the page.
  if (queued) {
    return (
      <div className="fixed inset-0 z-60 flex items-center justify-center px-4"
        style={{ background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(4px)' }}>
        <div className="w-full max-w-xs rounded-2xl p-6 space-y-5"
          style={{ background: '#1e1e1e', border: '1px solid #333' }}>
          <div className="flex flex-col items-center gap-3 pt-1">
            <div className="w-12 h-12 rounded-full flex items-center justify-center"
              style={{ background: 'rgba(34,197,94,0.15)' }}>
              <Download size={22} style={{ color: '#22c55e' }} />
            </div>
            <div className="text-center space-y-1">
              <p className="font-semibold text-sm" style={{ color: '#f0f0f0' }}>
                We're preparing your download
              </p>
              <p className="text-xs" style={{ color: '#9ca3af' }}>
                You'll get an email at {notifyEmail} when it's ready. You can close this page.
              </p>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const pct = total > 0 && progress != null ? Math.round((progress / total) * 100) : 0
  const done = progress != null && progress >= total

  // Hi-res tracks real progress in bytes downloaded rather than photo count,
  // since the archive streams back as one response. Fall back to an
  // indeterminate bar only if we have no file-size data to estimate against.
  const hasByteProgress = hires && totalBytes > 0
  const bytePct = hasByteProgress ? Math.min(100, Math.round((bytes / totalBytes) * 100)) : 0
  const hiresDone = done || (hasByteProgress && bytePct >= 100)

  return (
    <div className="fixed inset-0 z-60 flex items-center justify-center px-4"
      style={{ background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(4px)' }}>
      <div className="w-full max-w-xs rounded-2xl p-6 space-y-5"
        style={{ background: '#1e1e1e', border: '1px solid #333' }}>

        {/* Icon + title */}
        <div className="flex flex-col items-center gap-3 pt-1">
          <div className="w-12 h-12 rounded-full flex items-center justify-center"
            style={{ background: done ? 'rgba(99,102,241,0.2)' : 'rgba(99,102,241,0.1)' }}>
            {(hires ? !hiresDone : !done) ? (
              <div className="w-5 h-5 border-2 rounded-full animate-spin"
                style={{ borderColor: '#6366f1', borderTopColor: 'transparent' }} />
            ) : (
              <Download size={22} style={{ color: '#6366f1' }} />
            )}
          </div>
          <div className="text-center space-y-1">
            <p className="font-semibold text-sm" style={{ color: '#f0f0f0' }}>
              {hires
                ? (hiresDone ? 'Download ready!' : 'Packaging your photos…')
                : (done ? 'Download ready!' : 'Processing photos…')}
            </p>
            <p className="text-xs" style={{ color: '#9ca3af' }}>
              {hires
                ? (hiresDone
                    ? 'Your ZIP file is downloading now.'
                    : hasByteProgress
                      ? `${formatBytes(bytes)} of ~${formatBytes(totalBytes)}`
                      : `Packaging ${total} photo${total !== 1 ? 's' : ''} — this may take a moment.`)
                : (done
                    ? 'Your ZIP file is downloading now.'
                    : `Processing photo ${Math.min((progress ?? 0) + 1, total)} of ${total}`)}
            </p>
          </div>
        </div>

        {/* Web size — real progress bar (photo count based) */}
        {!hires && (
          <div className="space-y-1.5">
            <div className="w-full h-2 rounded-full overflow-hidden" style={{ background: '#2a2a2a' }}>
              <div className="h-full rounded-full transition-all duration-300"
                style={{ width: `${pct}%`, background: '#6366f1' }} />
            </div>
            <div className="flex justify-between text-xs" style={{ color: '#6b7280' }}>
              <span>{progress ?? 0} of {total} photos</span>
              <span>{pct}%</span>
            </div>
          </div>
        )}

        {/* Hires — real progress bar (byte based) when we have an estimate, otherwise indeterminate pulse */}
        {hires && !hiresDone && hasByteProgress && (
          <div className="space-y-1.5">
            <div className="w-full h-2 rounded-full overflow-hidden" style={{ background: '#2a2a2a' }}>
              <div className="h-full rounded-full transition-all duration-300"
                style={{ width: `${bytePct}%`, background: '#6366f1' }} />
            </div>
            <div className="flex justify-end text-xs" style={{ color: '#6b7280' }}>
              <span>{bytePct}%</span>
            </div>
          </div>
        )}

        <p className="text-xs text-center" style={{ color: '#4b5563' }}>
          Please keep this window open until complete.
        </p>
      </div>
    </div>
  )
}

// personal: someone's own link to a shared gallery (/photos/:token, sql/198).
// Their photos are the first tab, everyone else's the second, to look at only.
export default function ClientGalleryView({ personal = false }) {
  const { token: linkToken } = useParams()
  const token = personal ? personalAccess(linkToken) : linkToken
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const isPreview = searchParams.get(personal ? 'look' : 'preview') === '1'

  const [gallery, setGallery] = useState(null)
  const [images, setImages] = useState([])
  const [viewer, setViewer] = useState(null)
  const [favorites, setFavorites] = useState(new Set())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [heroUrl, setHeroUrl] = useState(null)
  const [lightboxIndex, setLightboxIndex] = useState(null)
  // The lightbox keeps the list it opened with, so un-hearting a photo in
  // the favorites view doesn't pull it out from under the viewer.
  const [lightboxImages, setLightboxImages] = useState([])
  // v1.7.0: "My favorites" view (phone bottom bar or desktop toggle), and
  // which phone sheet is open: 'sets' | 'download' | null.
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [sheet, setSheet] = useState(null)
  const desktop = useMediaQuery('(min-width: 768px)')
  const [activeCommentImageId, setActiveCommentImageId] = useState(null)
  // v1.7.3: the Comments tab (every conversation in one place), like the shot list page's.
  const [commentsView, setCommentsView] = useState(false)
  const galleryComments = useGalleryComments({
    galleryId: gallery?.id, viewerId: viewer?.id, token,
    enabled: !!gallery && !!gallery.allow_comments, active: commentsView || !!activeCommentImageId,
  })
  const [showPinGate, setShowPinGate] = useState(false)
  const [pinError, setPinError] = useState('')
  const [pinLoading, setPinLoading] = useState(false)
  const [pendingDownload, setPendingDownload] = useState(null)
  const [downloadingZip, setDownloadingZip] = useState(false)
  const [zipProgress, setZipProgress] = useState(null)  // { current, total, hires }
  const [sets, setSets] = useState([])
  const [activeSetId, setActiveSetId] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [ready, setReady] = useState(null) // personal: files waiting for one more tap on an iPhone

  useEffect(() => { load() }, [token])
  useDocumentTitle(gallery?.title, { suffix: false })

  async function loadPersonal() {
    const d = await getPersonPhotos(linkToken, isPreview)
    if (!d) { setError('These photos can’t be found. Check that you opened the whole link from the email.'); return }
    if (d.closed) { setError(`These photos aren’t online any more. Ask ${d.studio || 'your photographer'} if you still need them.`); return }
    const all = [...d.mine.map(i => ({ ...i, set_id: 'mine' })), ...d.others.map(i => ({ ...i, set_id: 'others', look_only: true }))]
    setGallery(d.gallery); setImages(all); setViewer(d.viewer)
    setSets([{ id: 'mine', name: `Your photos (${d.mine.length})` }, ...(d.others.length ? [{ id: 'others', name: `Everyone else (${d.others.length})` }] : [])])
    setActiveSetId('mine')
    const cover = d.gallery.cover_r2_key || d.mine[0]?.preview_r2_key
    if (cover) setHeroUrl(getPreviewUrl(cover, token))
    if (!d.viewer) return
    setFavorites(await getViewerFavorites(d.gallery.id, d.viewer.id).catch(() => new Set()))
    logActivity(d.gallery.id, d.viewer.id, 'view')
  }

  async function load() {
    try {
      setLoading(true)
      if (personal) { await loadPersonal(); return }
      const g = await getGalleryByToken(token)
      if (!g || !g.is_active) { navigate(`/g/${token}`, { replace: true }); return }
      const v = getViewerFromSession(g.id)
      if (!v && !isPreview) { navigate(`/g/${token}`, { replace: true }); return }
      // Photos come from the server only with the right password (sql/103);
      // preview mode uses the photographer's own login instead.
      const contentPromise = isPreview
        ? getOwnGalleryContent(g.id)
        : getClientGalleryContent(token, g.require_password ? getStoredGalleryPassword(g.id) : null)
      const [content, favs] = await Promise.all([contentPromise, v ? getViewerFavorites(g.id, v.id) : Promise.resolve(new Set())])
      if (!content || content.password_required) { navigate(`/g/${token}`, { replace: true }); return }
      const imgs = content.images || []
      const setsData = content.sets || []
      setGallery(g); setImages(imgs); setViewer(v); setFavorites(favs)
      setSets(setsData)
      if (setsData.length > 0) setActiveSetId(setsData[0].id)
      if (!isPreview && v) logActivity(g.id, v.id, 'view')
      if (g.cover_r2_key) {
        setHeroUrl(`${WORKER_URL}/preview/${encodeURIComponent(g.cover_r2_key)}?share_token=${token}`)
      } else if (g.cover_image_id && imgs.length > 0) {
        const coverImg = imgs.find(i => i.id === g.cover_image_id) || imgs[0]
        if (coverImg) setHeroUrl(getPreviewUrl(coverImg.preview_r2_key, token, coverImg.updated_at))
      } else if (imgs.length > 0) {
        setHeroUrl(getPreviewUrl(imgs[0].preview_r2_key, token, imgs[0].updated_at))
      }
    } catch { setError('Could not load gallery.') }
    finally { setLoading(false) }
  }

  async function handleToggleFavorite(imageId) {
    if (!gallery.allow_favorites || !viewer) return
    const nowFav = await toggleFavorite(gallery.id, imageId, viewer.id)
    setFavorites(prev => { const next = new Set(prev); nowFav ? next.add(imageId) : next.delete(imageId); return next })
    if (!isPreview) logActivity(gallery.id, viewer.id, nowFav ? 'favorite' : 'unfavorite', imageId)
  }

  function handleDownloadSingle(image, hires = false) {
    if (!gallery.allow_downloads || image.allow_downloads === false) return
    if (gallery.require_download_pin) {
      requestPin({ type: 'single', image, hires })
    } else {
      if (hires) downloadHiRes(image.original_r2_key, image.file_name, token, null)
      else downloadWebSize(image.original_r2_key, image.file_name.replace(/\.[^.]+$/, '_web.jpg'), token, null, image.watermark_id, image.web_r2_key || null)
      if (!isPreview) logActivity(gallery.id, viewer?.id, 'download_single', image.id)
    }
  }

  // Photos that can be downloaded: downloads on for the photo and its set.
  const downloadableImages = images.filter(i => i.allow_downloads !== false)

  // v1.7.0: the phone Download sheet can also zip just your favorites.
  const downloadableFavorites = downloadableImages.filter(i => favorites.has(i.id))

  // which: 'all' (Download all) or 'favorites'.
  function handleDownloadZip(hires = false, which = 'all') {
    const list = which === 'favorites' ? downloadableFavorites : downloadableImages
    if (!gallery.allow_downloads || !list.length) return
    if (personal) savePersonal(list, hires)
    else if (gallery.require_download_pin) requestPin({ type: 'zip', hires, which })
    else doZipDownload(null, hires, which)
  }

  // Someone's own photos: a handful, so they are fetched one by one. An iPhone
  // then offers to save them to Photos, other devices get a ZIP.
  async function savePersonal(list, hires, files = null) {
    setReady(null)
    try {
      if (!files) {
        setDownloadingZip(true)
        setZipProgress({ current: 0, total: list.length, hires: false })
        files = await fetchPhotos(linkToken, list.map(i => ({ file: i.original_r2_key, name: i.file_name })), hires, current => setZipProgress({ current, total: list.length, hires: false }))
      }
      if (await handOver(files, `${gallery.title.replace(/[^\p{L}\p{N}]+/gu, '_') || 'photos'}.zip`) === 'tap') setReady({ list, hires, files })
      else if (!isPreview) logActivity(gallery.id, viewer?.id, 'download_all')
    } catch { setReady({ list, hires, failed: true }) }
    finally { setDownloadingZip(false); setZipProgress(null) }
  }

  async function doZipDownload(pin = null, hires = false, which = 'all') {
    // v1.7.0 (145): photos with downloads off (their own switch or their
    // set's) stay out of Download all; the image server refuses them too.
    const favs = which === 'favorites'
    const images = favs ? downloadableFavorites : downloadableImages
    const zipTitle = favs ? `${gallery.title} - Favorites` : gallery.title
    const logMeta = favs ? { favorites: true } : null
    const total = images.length
    const size = hires ? 'hires' : 'web'
    // Threshold is measured against ORIGINAL file sizes for both hi-res
    // and web-size (same 25 images / 250MB threshold reused as-is, per
    // the v1.5.8 decision) -- computed regardless of size now, not just
    // for hires.
    const estimatedTotalBytes = images.reduce((sum, i) => sum + (i.file_size || 0), 0)

    // Downloads above the sync threshold (25 images AND 250MB, whichever
    // hits first) queue an async job instead of processing inline --
    // spec section 7, question 1, extended to web-size in v1.5.8. Small
    // galleries keep the instant synchronous path below.
    if (shouldQueueZip(total, estimatedTotalBytes)) {
      // Preview mode has no gallery_viewers record -- no name-gate runs
      // when a photographer previews their own gallery -- so fall back
      // to their own account email in that case.
      let notifyEmail = viewer?.email
      if (!notifyEmail && isPreview) {
        notifyEmail = await getGalleryPhotographerEmail(gallery.id)
      }
      if (!notifyEmail) {
        console.error('No email available to notify for async ZIP download')
        return
      }

      setDownloadingZip(true)
      setZipProgress({ queued: true, notifyEmail })
      try {
        const keys = images.map(i => i.original_r2_key)
        const names = images.map(i => i.file_name)
        await queueZip(token, keys, names, notifyEmail, viewer?.id || null, size, pin)
        // Logged as 'download_all', same as the synchronous path below --
        // 'download_all_queued' was never in gallery_activity_log's action
        // CHECK constraint, so every insert was rejected (23514) and queued
        // downloads never reached the activity feed, bell, or push.
        if (!isPreview) logActivity(gallery.id, viewer?.id, 'download_all', null, logMeta)
        await new Promise(r => setTimeout(r, 3000))
      } catch (err) { console.error(err) }
      finally { setDownloadingZip(false); setZipProgress(null) }
      return
    }

    setDownloadingZip(true)
    setZipProgress({ current: 0, total, hires, bytes: 0, totalBytes: estimatedTotalBytes })
    try {
      const keys = images.map(i => i.original_r2_key)
      const names = hires ? images.map(i => i.file_name) : images.map(i => i.file_name.replace(/\.[^.]+$/, '_web.jpg'))
      const watermarkIds = images.map(i => i.watermark_id || null)
      const webKeys = images.map(i => i.web_r2_key || null)
      await downloadZip(
        gallery.id, token, keys, names, zipTitle, pin,
        hires ? 'hires' : 'web',
        watermarkIds,
        webKeys,
        hires
          ? (bytes) => setZipProgress(prev => ({ ...prev, bytes }))
          : (current, t) => setZipProgress(prev => ({ ...prev, current }))
      )
      if (!isPreview) logActivity(gallery.id, viewer?.id, 'download_all', null, logMeta)
      // Show completion state briefly before closing
      setZipProgress(prev => ({ ...prev, current: total, bytes: prev.totalBytes || prev.bytes }))
      await new Promise(r => setTimeout(r, 1200))
    } catch (err) { console.error(err) }
    finally { setDownloadingZip(false); setZipProgress(null) }
  }

  // Runs the download a PIN was needed for.
  async function runPinned(pending, pin) {
    if (pending?.type === 'single') {
      if (pending.hires) await downloadHiRes(pending.image.original_r2_key, pending.image.file_name, token, pin)
      else await downloadWebSize(pending.image.original_r2_key, pending.image.file_name.replace(/\.[^.]+$/, '_web.jpg'), token, pin, pending.image.watermark_id, pending.image.web_r2_key || null)
      if (!isPreview) logActivity(gallery.id, viewer?.id, 'download_single', pending.image.id)
    } else {
      await doZipDownload(pin, pending?.hires || false, pending?.which || 'all')
    }
  }

  // v1.7.2: a client who opened this gallery from their portal has the PIN
  // saved on this device. Try it first (the database still checks it); only
  // ask when there is none or it is out of date.
  async function requestPin(pending) {
    const saved = getStoredDownloadPin(gallery.id)
    if (saved) {
      let valid = false
      try { valid = await verifyDownloadPin(gallery.id, saved) } catch { valid = false }
      if (valid) {
        try { await runPinned(pending, saved) } catch (err) { console.error(err) }
        return
      }
      clearStoredDownloadPin(gallery.id)
    }
    setPendingDownload(pending)
    setShowPinGate(true)
  }

  async function handlePinSubmit(pin) {
    setPinLoading(true); setPinError('')
    try {
      const valid = await verifyDownloadPin(gallery.id, pin)
      if (!valid) { setPinError('Incorrect PIN. Please try again.'); return }
      setShowPinGate(false)
      if (pendingDownload?.type === 'single') {
        if (pendingDownload.hires) await downloadHiRes(pendingDownload.image.original_r2_key, pendingDownload.image.file_name, token, pin)
        else await downloadWebSize(pendingDownload.image.original_r2_key, pendingDownload.image.file_name.replace(/\.[^.]+$/, '_web.jpg'), token, pin, pendingDownload.image.watermark_id, pendingDownload.image.web_r2_key || null)
        if (!isPreview) logActivity(gallery.id, viewer?.id, 'download_single', pendingDownload.image.id)
      } else {
        await doZipDownload(pin, pendingDownload?.hires || false, pendingDownload?.which || 'all')
      }
      setPendingDownload(null)
    } catch (err) { setPinError(err?.message?.includes('Too many attempts') ? err.message : 'Something went wrong.') }
    finally { setPinLoading(false) }
  }

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center" style={{ background: '#fff' }}>
      <div className="w-5 h-5 border-2 border-t-transparent rounded-full animate-spin" style={{ borderColor: '#6366f1', borderTopColor: 'transparent' }} />
    </div>
  )

  if (error || !gallery) return (
    <div className="min-h-screen flex items-center justify-center px-4" style={{ background: '#fff' }}>
      <p className="text-sm text-center max-w-sm" style={{ color: '#6b7280' }}>{error || 'Gallery not found.'}</p>
    </div>
  )

  // Favorites view: every hearted photo, across all sets, in gallery order.
  const activeImages = favoritesOnly
    ? images.filter(i => favorites.has(i.id))
    : activeSetId ? images.filter(i => i.set_id === activeSetId) : images
  const activeSet = sets.find(s => s.id === activeSetId)
  const canDownloadAll = gallery.allow_downloads && downloadableImages.length > 0 && (gallery.download_watermarked || gallery.allow_hires_download)

  // v1.7.0 phone bottom bar (same MobileBottomNav as the shot list page).
  // Only what the gallery offers; with nothing beyond Photos (one set, no
  // favorites, no downloads) there's no bar at all.
  const navItems = [
    { label: 'Photos', icon: Images, testId: 'gallery-nav-photos', active: !favoritesOnly && !commentsView && sheet !== 'sets' && sheet !== 'download',
      onClick: () => { setSheet(null); setFavoritesOnly(false); setCommentsView(false) } },
    ...(sets.length > 1 && !personal ? [{ label: 'Sets', icon: Layers, testId: 'gallery-nav-sets', active: sheet === 'sets', onClick: () => setSheet('sets') }] : []),
    ...(gallery.allow_favorites ? [{ label: 'Favorites', icon: Heart, testId: 'gallery-nav-favorites', active: favoritesOnly && !commentsView && !sheet,
      badge: favorites.size || null, onClick: () => { setSheet(null); setCommentsView(false); setFavoritesOnly(true) } }] : []),
    ...(gallery.allow_comments ? [{ label: 'Comments', icon: MessageCircle, testId: 'gallery-nav-comments', active: commentsView && !sheet,
      badge: commentsView ? 0 : (galleryComments.unreadTotal || null), onClick: () => { setSheet(null); setFavoritesOnly(false); setCommentsView(true) } }] : []),
    ...(canDownloadAll ? [{ label: 'Download', icon: Download, testId: 'gallery-nav-download', active: sheet === 'download', onClick: () => setSheet('download') }] : []),
  ]
  const showNav = !desktop && navItems.length > 1
  // On phones the Sets sheet replaces the sideways tabs.
  const showTabs = sets.length >= 1 && (personal || !(showNav && sets.length > 1))
  const viewLabel = commentsView ? 'Comments' : favoritesOnly ? 'My favorites' : (sets.length > 1 && !desktop && !personal ? activeSet?.name : null)

  function chooseSet(id) {
    setActiveSetId(id)
    setFavoritesOnly(false)
    setCommentsView(false)
  }
  const theme = getTheme(gallery.theme_color || 'light')
  const gridCols = gallery.grid_size === 'large' ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
  const gridGap = gallery.grid_spacing === 'large' ? 'gap-4' : 'gap-1'
  const gridPad = gallery.grid_spacing === 'large' ? 'p-4' : 'p-1'
  const themeStyle = { '--bg': theme.bg, '--surface': theme.surface, '--surface-raised': theme.surface, '--text': theme.text, '--text-muted': theme.muted, '--text-secondary': theme.muted, '--border': theme.border, '--accent': theme.accent }
  const eventDateStr = gallery.event_date ? new Date(gallery.event_date).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) : null

  return (
    <div className="min-h-screen" style={{ background: theme.bg, ...themeStyle, overflowX: "hidden", minHeight: "100svh", paddingBottom: showNav ? `calc(60px + ${BOTTOM_INSET})` : undefined }} onContextMenu={noContext}>

      {isPreview && (
        <div style={{ background: '#6366f1', color: '#fff', textAlign: 'center', padding: '8px 16px', fontSize: 13, fontWeight: 500, letterSpacing: '0.01em' }}>
          {personal ? 'Preview Mode — This is what this person sees' : 'Preview Mode — This is how your client sees the gallery'}
        </div>
      )}

      {heroUrl && (
        <div className="relative w-full overflow-hidden" style={personal ? { height: '58svh', minHeight: 300 } : { height: '100svh', minHeight: 500 }}>
          <img src={heroUrl} alt="" draggable={false} onContextMenu={noContext} className="w-full h-full"
            style={{ objectFit: 'cover', objectPosition: `${(gallery.cover_focus_x ?? 0.5) * 100}% ${(gallery.cover_focus_y ?? 0.5) * 100}%`, userSelect: 'none' }}
          />
          <div className="absolute inset-0" style={{ zIndex: 1 }} onContextMenu={noContext} />
          <div className="absolute inset-0 pointer-events-none"
            style={{ background: 'linear-gradient(to top, rgba(0,0,0,0.7) 0%, rgba(0,0,0,0.1) 60%, transparent 100%)', zIndex: 2 }} />
          <div className="absolute bottom-0 left-0 right-0 px-8 pb-8 pointer-events-none" style={{ zIndex: 3 }}>
            <h1 className="text-3xl font-bold mb-1" style={{ color: '#fff' }}>{gallery.title}</h1>
            <p className="text-sm" style={{ color: 'rgba(255,255,255,0.75)' }}>
              {[gallery.client_name, gallery.event_name, eventDateStr].filter(Boolean).join(' · ')}
            </p>
          </div>
        </div>
      )}

      <div className="sticky top-0 z-30 px-4 py-3 flex items-center justify-between"
        style={{ background: theme.bg, borderBottom: `1px solid ${theme.border}`, maxWidth: "100%", boxSizing: "border-box" }}>
        <h1 className="text-sm font-semibold truncate" style={{ color: theme.text }}>
          {gallery.title}
          {viewLabel && <span data-testid="gallery-view-label" style={{ color: theme.muted, fontWeight: 400 }}> · {viewLabel}</span>}
        </h1>
        {/* Hidden only when every photo is view only (145). On phones with
            the bottom bar, Download lives there instead. */}
        {gallery.allow_downloads && !(images.length > 0 && downloadableImages.length === 0) && !(showNav && canDownloadAll) && (
          <DownloadMenu allowWebSize={gallery.download_watermarked} allowHires={gallery.allow_hires_download} onDownload={handleDownloadZip} loading={downloadingZip}
            label={personal ? (downloadableImages.length === 1 ? 'Download your photo' : `Download your ${downloadableImages.length}`) : null} />
        )}
      </div>

      {/* Set tabs -- shown even with just one set (v1.5.5) so the tab
          bar stays consistent whether a gallery has one collection or
          several, rather than appearing/disappearing based on count. */}
      {(showTabs || (desktop && gallery.allow_comments)) && (
        <div className="flex items-center"
          style={{ borderBottom: `1px solid ${theme.border}`, background: theme.bg }}>
          <div className="flex items-center px-4 overflow-x-auto flex-1 min-w-0">
            {(showTabs ? sets : []).map(set => (
              <button
                key={set.id}
                onClick={() => chooseSet(set.id)}
                className="px-4 py-3 text-sm font-medium whitespace-nowrap transition-colors relative"
                style={{
                  color: activeSetId === set.id && !favoritesOnly && !commentsView ? theme.text : theme.muted,
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                }}>
                {set.name}
                {activeSetId === set.id && !favoritesOnly && !commentsView && (
                  <div className="absolute bottom-0 left-0 right-0 h-0.5 rounded-full"
                    style={{ background: theme.accent }} />
                )}
              </button>
            ))}
          </div>
          {/* v1.7.0: desktop "My favorites" view (phones use the bottom bar). */}
          {desktop && gallery.allow_favorites && (
            <button onClick={() => { setCommentsView(false); setFavoritesOnly(f => !f) }} data-testid="gallery-favorites-toggle"
              aria-pressed={favoritesOnly ? 'true' : 'false'}
              className="mr-4 my-2 px-3 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0"
              style={{
                border: `1px solid ${favoritesOnly ? theme.accent : theme.border}`,
                color: favoritesOnly ? theme.accent : theme.muted,
                background: 'transparent', cursor: 'pointer',
              }}>
              <Heart size={12} fill={favoritesOnly ? 'currentColor' : 'none'} />
              My favorites{favorites.size ? ` (${favorites.size})` : ''}
            </button>
          )}
          {desktop && gallery.allow_comments && (
            <button onClick={() => { setFavoritesOnly(false); setCommentsView(v => !v) }} data-testid="gallery-comments-toggle"
              aria-pressed={commentsView ? 'true' : 'false'}
              className="mr-4 my-2 px-3 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0"
              style={{
                border: `1px solid ${commentsView ? theme.accent : theme.border}`,
                color: commentsView ? theme.accent : theme.muted,
                background: 'transparent', cursor: 'pointer',
              }}>
              <MessageCircle size={12} />
              All comments{!commentsView && galleryComments.unreadTotal ? ` (${galleryComments.unreadTotal} new)` : ''}
            </button>
          )}
        </div>
      )}

      {commentsView && (
        <GalleryComments comments={galleryComments.comments} images={personal ? images.filter(i => !i.look_only) : images} token={token} theme={theme}
          canComment={!!viewer && !isPreview && !!gallery.allow_comments} onPost={galleryComments.post}
          unreadIn={galleryComments.unreadIn} markSeen={galleryComments.markSeen}
          onBack={() => setCommentsView(false)} photosOnly={personal} />
      )}

      {/* Favorites view with nothing hearted yet. */}
      {!commentsView && favoritesOnly && activeImages.length === 0 && (
        <div className="px-6 py-16 text-center" data-testid="gallery-favorites-empty">
          <Heart size={22} style={{ color: theme.muted, margin: '0 auto 10px' }} />
          <p className="text-sm font-medium" style={{ color: theme.text }}>No favorites yet</p>
          <p className="text-xs mt-1" style={{ color: theme.muted }}>Tap the heart on a photo to add it here.</p>
        </div>
      )}

      {!commentsView && <div className={`${gridPad} grid ${gridCols} ${gridGap}`}>
        {activeImages.map((image, i) => (
          <div key={image.id} data-testid="client-image" className="relative overflow-hidden rounded-lg group" style={{ cursor: 'pointer' }} onClick={() => { setLightboxImages(activeImages); setLightboxIndex(i) }}>
            <img src={getPreviewUrl(image.preview_r2_key, token, image.updated_at)} alt="" loading="lazy" draggable={false} onContextMenu={noContext}
              className="w-full block aspect-square" style={{ objectFit: 'cover', userSelect: 'none', pointerEvents: 'none' }} />
            <div className="absolute inset-0 flex items-end justify-between p-2 opacity-0 group-hover:opacity-100 transition-opacity"
              style={{ background: 'linear-gradient(to top, rgba(0,0,0,0.5) 0%, transparent 60%)', zIndex: 2 }} onContextMenu={noContext}>
              <div className="flex items-center gap-1.5">
                {gallery.allow_favorites && (
                  <button onClick={e => { e.stopPropagation(); handleToggleFavorite(image.id) }}
                    className="w-7 h-7 rounded-full flex items-center justify-center"
                    style={{ background: 'rgba(0,0,0,0.4)', cursor: 'pointer' }}>
                    <Heart size={13} fill={favorites.has(image.id) ? '#ef4444' : 'none'} style={{ color: favorites.has(image.id) ? '#ef4444' : '#fff' }} />
                  </button>
                )}
                {gallery.allow_comments && !image.look_only && (
                  <button onClick={e => { e.stopPropagation(); setActiveCommentImageId(image.id) }}
                    className="w-7 h-7 rounded-full flex items-center justify-center"
                    style={{ background: 'rgba(0,0,0,0.4)', cursor: 'pointer' }}>
                    <MessageCircle size={13} style={{ color: '#fff' }} />
                  </button>
                )}
              </div>
              {gallery.allow_downloads && image.allow_downloads !== false && (
                <div onClick={e => e.stopPropagation()} data-testid="client-image-download">
                  <GridDownloadButton allowWebSize={gallery.download_watermarked} allowHires={gallery.allow_hires_download} onDownload={hires => handleDownloadSingle(image, hires)} />
                </div>
              )}
            </div>
          </div>
        ))}
      </div>}

      {lightboxIndex !== null && (
        <Lightbox images={lightboxImages} index={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onPrev={() => setLightboxIndex(i => Math.max(0, i - 1))}
          onNext={() => setLightboxIndex(i => Math.min(lightboxImages.length - 1, i + 1))}
          favorites={favorites} onToggleFavorite={handleToggleFavorite}
          allowDownloads={gallery.allow_downloads} allowWebSize={gallery.download_watermarked} allowHires={gallery.allow_hires_download}
          onDownload={handleDownloadSingle} allowComments={gallery.allow_comments} onComment={setActiveCommentImageId} token={token}
        />
      )}

      {activeCommentImageId && (
        <PhotoCommentSheet imageId={activeCommentImageId} comments={galleryComments.comments} theme={theme}
          canComment={!!viewer && !isPreview && !!gallery.allow_comments} onPost={galleryComments.post}
          markSeen={galleryComments.markSeen} onClose={() => setActiveCommentImageId(null)} />
      )}

      {showPinGate && (
        <PinGate onSubmit={handlePinSubmit} onCancel={() => { setShowPinGate(false); setPinError(''); setPendingDownload(null) }} error={pinError} loading={pinLoading} />
      )}

      {downloadingZip && zipProgress && (
        <ZipProgressModal
          hires={zipProgress.hires}
          progress={zipProgress.current}
          total={zipProgress.total}
          bytes={zipProgress.bytes}
          totalBytes={zipProgress.totalBytes}
          queued={zipProgress.queued}
          notifyEmail={zipProgress.notifyEmail}
        />
      )}

      {ready && (
        <div className="fixed inset-0 z-60 flex items-center justify-center px-4" style={{ background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(4px)' }}>
          <div role="dialog" aria-modal="true" aria-label="Download" className="w-full max-w-xs rounded-2xl p-6 flex flex-col gap-4 text-center" style={{ background: '#1e1e1e', border: '1px solid #333' }}>
            <p className="font-semibold text-sm" style={{ color: '#f0f0f0' }}>{ready.failed ? 'That download didn’t work' : ready.list.length === 1 ? 'Your photo is ready' : `Your ${ready.list.length} photos are ready`}</p>
            {ready.failed && <p className="text-xs" style={{ color: '#9ca3af' }}>Check your connection and try again.</p>}
            <div className="flex gap-2">
              <button onClick={() => savePersonal(ready.list, ready.hires, ready.files)} className="flex-1 py-2.5 rounded-xl font-medium text-sm" style={{ background: '#6366f1', color: '#fff', cursor: 'pointer' }}>{ready.failed ? 'Try again' : 'Save'}</button>
              <button onClick={() => setReady(null)} className="px-4 py-2.5 rounded-xl text-sm font-medium" style={{ background: '#2a2a2a', color: '#f0f0f0', cursor: 'pointer', border: '1px solid #444' }}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {showNav && (
        <MobileBottomNav items={navItems} activeColor={theme.text} inactiveColor={theme.muted}
          navStyle={{ background: theme.bg, borderTop: `1px solid ${theme.border}` }} />
      )}

      {/* Sheets are portaled out of this page, so they get its theme too. */}
      <BottomSheet open={showNav && sheet === 'sets'} onClose={() => setSheet(null)} zIndex={50}
        sheetStyle={{ ...themeStyle, background: theme.bg, borderColor: theme.border }}>
        <div className="px-5 pb-6" data-testid="gallery-sets-sheet">
          <p className="text-sm font-semibold py-2" style={{ color: theme.text }}>Sets</p>
          {sets.map(set => {
            const count = images.filter(i => i.set_id === set.id).length
            const current = set.id === activeSetId && !favoritesOnly
            return (
              <button key={set.id} onClick={() => { chooseSet(set.id); setSheet(null) }}
                className="w-full flex items-center justify-between py-3.5 text-sm text-left"
                style={{ color: theme.text, fontWeight: current ? 600 : 400, background: 'none', border: 'none', borderBottom: `1px solid ${theme.border}`, cursor: 'pointer' }}>
                <span className="truncate">{set.name}</span>
                <span className="flex items-center gap-2 shrink-0 text-xs" style={{ color: theme.muted }}>
                  {gallery.allow_downloads && set.allow_downloads === false && <Lock size={12} aria-label="View only" />}
                  {count}
                  {current && <Check size={14} style={{ color: theme.accent }} />}
                </span>
              </button>
            )
          })}
        </div>
      </BottomSheet>

      <BottomSheet open={showNav && sheet === 'download'} onClose={() => setSheet(null)} zIndex={50}
        sheetStyle={{ ...themeStyle, background: theme.bg, borderColor: theme.border }}>
        <div className="px-5 pb-6" data-testid="gallery-download-sheet">
          <p className="text-sm font-semibold py-2" style={{ color: theme.text }}>Download</p>
          {[
            { key: 'all', label: personal ? 'Your photos' : 'All photos', count: downloadableImages.length },
            ...(gallery.allow_favorites ? [{ key: 'favorites', label: 'My favorites', count: downloadableFavorites.length }] : []),
          ].map(row => (
            <div key={row.key} data-testid={`gallery-download-${row.key}`} className="flex items-center justify-between gap-3 py-3"
              style={{ borderBottom: `1px solid ${theme.border}` }}>
              <span className="text-sm min-w-0" style={{ color: theme.text }}>
                {row.label} <span className="text-xs" style={{ color: theme.muted }}>· {row.count}</span>
              </span>
              <span className="flex gap-2 shrink-0">
                {[
                  ...(gallery.download_watermarked ? [{ hires: false, label: gallery.allow_hires_download ? 'Web size' : 'Download' }] : []),
                  ...(gallery.allow_hires_download ? [{ hires: true, label: gallery.download_watermarked ? 'Hi-res' : 'Download' }] : []),
                ].map(opt => (
                  <button key={opt.label} disabled={!row.count || downloadingZip}
                    onClick={() => { setSheet(null); handleDownloadZip(opt.hires, row.key) }}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium"
                    style={{ border: `1px solid ${theme.border}`, color: theme.text, background: 'transparent', opacity: !row.count ? 0.4 : 1, cursor: !row.count ? 'not-allowed' : 'pointer' }}>
                    {opt.label}
                  </button>
                ))}
              </span>
            </div>
          ))}
          {!personal && images.length > downloadableImages.length && (
            <p className="text-xs pt-3" style={{ color: theme.muted }}>
              {images.length - downloadableImages.length} view-only photo{images.length - downloadableImages.length !== 1 ? 's are' : ' is'} left out.
            </p>
          )}
        </div>
      </BottomSheet>

      {gallery && gallery.show_guide && (
        <GalleryGuide gallery={gallery} />
      )}


    </div>
  )
}
