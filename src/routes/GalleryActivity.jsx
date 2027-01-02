import { useState, useEffect, useRef } from 'react'
import { useParams, useNavigate, useLocation } from 'react-router-dom'
import { ArrowLeft, Eye, Heart, HeartOff, MessageCircle, Download, Package, CheckCircle, X, ChevronLeft, ChevronRight, MoreVertical, Trash2 } from 'lucide-react'
import { supabase } from '../supabaseClient.js'
import { getFolderAncestors, buildGalleryCrumbs, addPhotographerReply, getLockedGalleries } from '../utils/galleryApi.js'
import { UnlockBar, LockedGalleryScreen } from '../components/poses/PoseUnlock.jsx'
import { usePoseUnlock } from '../hooks/usePoseUnlock.js'
import GalleryCommentCards from '../components/messages/GalleryCommentCards.jsx'
import { markGalleryRead } from '../utils/messagesApi.js'
import PortalMenu from '../components/ui/PortalMenu.jsx'
import { formatDate } from '../utils/formatters.js'
import BottomSheet from '../components/layout/BottomSheet.jsx'
import { useScrollLock } from '../hooks/useScrollLock.js'
import PageBreadcrumb from '../components/ui/PageBreadcrumb.jsx'
import PaginationFooter from '../components/ui/PaginationFooter.jsx'
import { usePagination } from '../hooks/usePagination.js'
import { useAuthToken } from '../hooks/useAuthToken.js'
import { unlockParam } from '../utils/poseUnlockStore.js'

const ACTION_CONFIG = {
  view:            { icon: Eye,          label: 'Viewed gallery',        color: 'var(--ink-accent, #6366f1)' },
  favorite:        { icon: Heart,        label: 'Favorited a photo',     color: 'var(--ink-red, #ef4444)' },
  unfavorite:      { icon: HeartOff,     label: 'Unfavorited a photo',   color: 'var(--ink-faint, #9ca3af)' },
  comment:         { icon: MessageCircle,label: 'Left a comment',        color: 'var(--ink-amber, #f59e0b)' },
  reply:           { icon: MessageCircle,label: 'You replied',           color: 'var(--ink-accent, #6366f1)' },
  download_single: { icon: Download,     label: 'Downloaded a photo',    color: 'var(--ink-green, #10b981)' },
  download_all:    { icon: Package,      label: 'Downloaded all photos', color: 'var(--ink-green, #10b981)' },
  selection_submitted: { icon: CheckCircle, label: 'Submitted selections', color: 'var(--ink-violet, #8b5cf6)' },
}

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL

function formatDateTime(dateStr) {
  return new Date(dateStr).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit',
  })
}

function timeAgo(dateStr) {
  const diff = Date.now() - new Date(dateStr).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  if (days < 7) return `${days}d ago`
  return formatDate(dateStr)
}

function initials(str) {
  if (!str) return '?'
  const parts = str.split('@')[0].split(/[._-]/)
  return parts.slice(0, 2).map(p => p[0]?.toUpperCase()).join('') || str[0].toUpperCase()
}

const AVATAR_COLORS = [
  { bg: 'rgba(var(--tint, 99,102,241),0.15)',  color: 'var(--ink-accent, #6366f1)' },
  { bg: 'rgba(var(--tint-green, 16,185,129),0.15)',  color: 'var(--ink-green, #10b981)' },
  { bg: 'rgba(245,158,11,0.15)',  color: 'var(--ink-amber, #f59e0b)' },
  { bg: 'rgba(239,68,68,0.15)',   color: 'var(--ink-red, #ef4444)' },
  { bg: 'rgba(139,92,246,0.15)',  color: 'var(--ink-violet, #8b5cf6)' },
  { bg: 'rgba(20,184,166,0.15)',  color: '#14b8a6' },
]

function avatarColor(str) {
  let hash = 0
  for (let i = 0; i < (str || '').length; i++) hash = str.charCodeAt(i) + ((hash << 5) - hash)
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length]
}

// ── Lightbox ──────────────────────────────────────────────────────────────────
function FavoritesLightbox({ images, startIndex, authToken, onClose }) {
  const [index, setIndex] = useState(startIndex)
  const touchStartX = useRef(null)

  useEffect(() => {
    function handleKey(e) {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowLeft') setIndex(i => Math.max(0, i - 1))
      if (e.key === 'ArrowRight') setIndex(i => Math.min(images.length - 1, i + 1))
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [images.length, onClose])

  function handleTouchStart(e) { touchStartX.current = e.touches[0].clientX }
  function handleTouchEnd(e) {
    if (touchStartX.current === null) return
    const dx = e.changedTouches[0].clientX - touchStartX.current
    if (Math.abs(dx) > 50) dx < 0
      ? setIndex(i => Math.min(images.length - 1, i + 1))
      : setIndex(i => Math.max(0, i - 1))
    touchStartX.current = null
  }

  const img = images[index]
  if (!img) return null

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center"
      style={{ background: 'rgba(0,0,0,0.95)' }}
      onClick={onClose}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}>
      <button onClick={onClose}
        className="absolute top-4 right-4 w-9 h-9 rounded-full flex items-center justify-center z-10"
        style={{ background: 'rgba(255,255,255,0.1)', color: '#fff', border: 'none', cursor: 'pointer' }}>
        <X size={16} />
      </button>
      {index > 0 && (
        <button onClick={e => { e.stopPropagation(); setIndex(i => i - 1) }}
          className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full flex items-center justify-center z-10"
          style={{ background: 'rgba(255,255,255,0.1)', color: '#fff', border: 'none', cursor: 'pointer' }}>
          <ChevronLeft size={20} />
        </button>
      )}
      <img
        src={`${WORKER_URL}/preview/${encodeURIComponent(img.preview_r2_key)}?token=${authToken}${unlockParam()}`}
        alt={img.file_name}
        draggable={false}
        onClick={e => e.stopPropagation()}
        style={{ maxHeight: '90vh', maxWidth: '85vw', objectFit: 'contain', borderRadius: 4, userSelect: 'none' }}
      />
      {index < images.length - 1 && (
        <button onClick={e => { e.stopPropagation(); setIndex(i => i + 1) }}
          className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full flex items-center justify-center z-10"
          style={{ background: 'rgba(255,255,255,0.1)', color: '#fff', border: 'none', cursor: 'pointer' }}>
          <ChevronRight size={20} />
        </button>
      )}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1">
        <p className="text-xs px-3 py-1 rounded-full"
          style={{ color: 'rgba(255,255,255,0.6)', background: 'rgba(0,0,0,0.4)' }}>
          {img.file_name}
        </p>
        <p className="text-xs" style={{ color: 'rgba(255,255,255,0.4)' }}>
          {index + 1} of {images.length}
        </p>
      </div>
    </div>
  )
}

// ── Panel Content ─────────────────────────────────────────────────────────────
function PanelContent({ viewer, color, lastUpdated, sortedFaves, totalImages, authToken, onClose, onOpenLightbox, onDeleted, galleryId }) {
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  async function handleDelete() {
    setDeleting(true)
    try {
      await supabase
        .from('gallery_favorites')
        .delete()
        .eq('gallery_id', galleryId)
        .eq('viewer_id', viewer.id)
      onDeleted(viewer.id)
      onClose()
    } catch (err) {
      console.error('Failed to delete favorites:', err)
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  return (
    <>
      {/* Header */}
      <div className="flex items-start justify-between gap-4 px-5 py-4 flex-shrink-0"
        style={{ borderBottom: '1px solid var(--border)' }}>
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-medium flex-shrink-0"
            style={{ background: color.bg, color: color.color }}>
            {initials(viewer.email || viewer.display_name)}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate" style={{ color: 'var(--text)' }}>
              {viewer.email || viewer.display_name || 'Unknown'}
            </p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {sortedFaves.length} of {totalImages ?? '?'} images favorited
            </p>
            {lastUpdated && (
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Updated {formatDateTime(lastUpdated)}
              </p>
            )}
          </div>
        </div>

        {/* ⋮ menu */}
        <div className="relative flex-shrink-0">
          <PortalMenu
            trigger={<MoreVertical size={16} />}
            triggerClassName="w-8 h-8 rounded-lg flex items-center justify-center transition-colors"
            triggerStyle={{ background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer' }}
            triggerLabel="Favorites menu"
            items={[
              {
                label: 'Delete favorites list',
                icon: <Trash2 size={14} />,
                danger: true,
                onClick: () => setConfirmDelete(true),
                confirm: {
                  title: `Delete ${viewer.email || viewer.display_name}'s favorites?`,
                  message: `All ${sortedFaves.length} favorited images will be removed. This cannot be undone.`,
                  confirmLabel: 'Delete',
                  onConfirm: handleDelete,
                },
              },
            ]}
          />
        </div>
      </div>

      {/* Confirm delete — replaces header area */}
      {confirmDelete && (
        <div className="px-5 py-4 flex-shrink-0"
          style={{ background: 'var(--danger-subtle)', borderBottom: '1px solid var(--border)' }}>
          <p className="text-sm font-medium mb-1" style={{ color: 'var(--danger)' }}>
            Delete {viewer.email || viewer.display_name}'s favorites?
          </p>
          <p className="text-xs mb-3" style={{ color: 'var(--danger)', opacity: 0.8 }}>
            All {sortedFaves.length} favorited images will be removed. This cannot be undone.
          </p>
          <div className="flex gap-2">
            <button
              onClick={handleDelete}
              disabled={deleting}
              className="flex-1 py-2 rounded-lg text-sm font-medium"
              style={{ background: 'var(--fill-danger, var(--danger))', color: '#fff', border: 'none', cursor: deleting ? 'not-allowed' : 'pointer', opacity: deleting ? 0.6 : 1 }}>
              {deleting ? 'Deleting…' : 'Delete'}
            </button>
            <button
              onClick={() => setConfirmDelete(false)}
              disabled={deleting}
              className="flex-1 py-2 rounded-lg text-sm"
              style={{ background: 'var(--surface)', color: 'var(--text-muted)', border: '1px solid var(--border)', cursor: 'pointer' }}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Image list */}
      <div className="flex-1 overflow-y-auto" style={{ opacity: confirmDelete ? 0.35 : 1, transition: 'opacity 0.2s' }}>
        {sortedFaves.map((fav, i) => (
          <div key={fav.id}
            className="flex items-center gap-3 px-5 py-3"
            style={{
              borderBottom: '1px solid var(--border)',
              background: i % 2 === 0 ? 'var(--surface)' : 'var(--bg-subtle)',
            }}>
            <button
              onClick={() => !confirmDelete && onOpenLightbox(i)}
              className="flex-shrink-0 rounded-lg overflow-hidden"
              style={{ width: 52, height: 52, background: 'var(--surface-raised)', border: 'none', padding: 0, cursor: confirmDelete ? 'default' : 'pointer' }}>
              <img
                src={`${WORKER_URL}/preview/${encodeURIComponent(fav.preview_r2_key)}?token=${authToken}${unlockParam()}`}
                alt={fav.file_name}
                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                loading="lazy"
              />
            </button>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium truncate" style={{ color: 'var(--text)' }}>{fav.file_name}</p>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{formatDateTime(fav.created_at)}</p>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

// ── Client Favorites Panel ────────────────────────────────────────────────────
function ClientFavoritesPanel({ viewer, favorites, authToken, totalImages, onClose, onDeleted, galleryId }) {
  const [lightboxIndex, setLightboxIndex] = useState(null)
  const [visible, setVisible] = useState(false)
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < 768)
  const color = avatarColor(viewer.email || viewer.display_name)

  useEffect(() => {
    function onResize() { setIsMobile(window.innerWidth < 768) }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])


  useScrollLock(true)

  useEffect(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true)))
    function handleKey(e) { if (e.key === 'Escape') handleClose() }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [])

  function handleClose() {
    setVisible(false)
    setTimeout(onClose, 280)
  }

  const sortedFaves = [...favorites].sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
  const lastUpdated = sortedFaves[0]?.created_at

  const panelProps = { viewer, color, lastUpdated, sortedFaves, totalImages, authToken, onClose: handleClose, onOpenLightbox: setLightboxIndex, onDeleted, galleryId }

  return (
    <>


      {/* Mobile: bottom sheet */}
      {isMobile && (
        <BottomSheet open={true} onClose={handleClose}>
          <PanelContent {...panelProps} />
        </BottomSheet>
      )}

      {/* Desktop: right slide-in */}
      {!isMobile && (
        <>
          <div
            className="fixed inset-0 z-40"
            style={{
              background: 'rgba(0,0,0,0.15)',
              opacity: visible ? 1 : 0,
              transition: 'opacity 0.28s cubic-bezier(0.32,0.72,0,1)',
            }}
            onClick={handleClose}
          />
          <div
            className="fixed top-0 right-0 bottom-0 z-50 flex flex-col"
            style={{
              width: 400,
              background: 'var(--surface)',
              borderLeft: '1px solid var(--border)',
              transform: visible ? 'translateX(0)' : 'translateX(100%)',
              transition: 'transform 0.28s cubic-bezier(0.32,0.72,0,1)',
              boxShadow: '-8px 0 32px rgba(0,0,0,0.08)',
            }}>
            <PanelContent {...panelProps} />
          </div>
        </>
      )}

      {lightboxIndex !== null && (
        <FavoritesLightbox
          images={sortedFaves}
          startIndex={lightboxIndex}
          authToken={authToken}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </>
  )
}

// ── Client Favorites Section ──────────────────────────────────────────────────
function ClientFavoritesSection({ galleryId, authToken, totalImages }) {
  const [viewerFavorites, setViewerFavorites] = useState([])
  const [loading, setLoading] = useState(true)
  const [openViewer, setOpenViewer] = useState(null)

  useEffect(() => {
    loadFavorites()
  }, [galleryId])

  async function loadFavorites() {
    const { data } = await supabase
      .from('gallery_favorites')
      .select(`
        id, image_id, viewer_id, created_at,
        gallery_viewers ( id, email, display_name ),
        gallery_images ( id, file_name, preview_r2_key, deleted_at )
      `)
      .eq('gallery_id', galleryId)
      .order('created_at', { ascending: false })

    if (!data) { setLoading(false); return }

    const byViewer = new Map()
    for (const fav of data) {
      const v = fav.gallery_viewers
      if (!v) continue
      if (!byViewer.has(v.id)) byViewer.set(v.id, { viewer: v, favorites: [] })
      // A deleted photo's file is gone; 144 removes its favorites, and this
      // keeps any that slip through from showing as a broken image.
      if (fav.gallery_images && !fav.gallery_images.deleted_at) {
        byViewer.get(v.id).favorites.push({
          id: fav.id,
          created_at: fav.created_at,
          ...fav.gallery_images,
        })
      }
    }

    setViewerFavorites([...byViewer.values()])
    setLoading(false)
  }

  function handleDeleted(viewerId) {
    setViewerFavorites(prev => prev.filter(vf => vf.viewer.id !== viewerId))
    setOpenViewer(null)
  }

  if (loading || viewerFavorites.length === 0) return null

  return (
    <div className="space-y-3">
      <h2 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Client favorites</h2>
      <div className="space-y-2">
        {viewerFavorites.map(({ viewer, favorites }) => {
          const lastUpdated = favorites[0]?.created_at
          const color = avatarColor(viewer.email || viewer.display_name)
          return (
            <button key={viewer.id}
              onClick={() => setOpenViewer({ viewer, favorites })}
              className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-left"
              style={{ background: 'var(--surface)', border: '1px solid var(--border)', cursor: 'pointer' }}>
              <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-medium flex-shrink-0"
                style={{ background: color.bg, color: color.color }}>
                {initials(viewer.email || viewer.display_name)}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate" style={{ color: 'var(--text)' }}>
                  {viewer.email || viewer.display_name || 'Unknown'}
                </p>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {favorites.length} image{favorites.length !== 1 ? 's' : ''}
                  {lastUpdated && ` · Updated ${formatDateTime(lastUpdated)}`}
                </p>
              </div>
              <ChevronRight size={15} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
            </button>
          )
        })}
      </div>

      {openViewer && (
        <ClientFavoritesPanel
          viewer={openViewer.viewer}
          favorites={openViewer.favorites}
          authToken={authToken}
          totalImages={totalImages}
          galleryId={galleryId}
          onClose={() => setOpenViewer(null)}
          onDeleted={handleDeleted}
        />
      )}
    </div>
  )
}

// ── Main ──────────────────────────────────────────────────────────────────────
export default function GalleryActivity() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const [gallery, setGallery] = useState(null)
  const [lockedGate, setLockedGate] = useState(null)   // set while the gallery is locked and hidden
  const { unlocked: poseUnlocked } = usePoseUnlock()
  const [folderAncestors, setFolderAncestors] = useState([])
  const [activity, setActivity] = useState([])
  const [totalCount, setTotalCount] = useState(0)
  const [stats, setStats] = useState({ views: 0, favorites: 0, downloads: 0, uniqueViewers: 0 })
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState(location.state?.filter === 'comment' ? 'comment' : 'all')
  // Kept current: the favorites' image links carry it, and it expires hourly.
  const authToken = useAuthToken()
  const [replyingTo, setReplyingTo] = useState(null)
  const [replyText, setReplyText] = useState('')
  const [sendingReply, setSendingReply] = useState(false)

  const pagination = usePagination({ totalCount, initialPageSize: 25, resetKey: `${id}|${filter}` })
  const { page, setPage, pageSize, setPageSize, totalPages, from, to, rangeStart, rangeEnd } = pagination

  // Same out-of-order-response guard as ZipJobMonitorSection's loadJobs
  // -- filter clicks and pagination can each independently trigger a
  // refetch in quick succession; without this, a stale earlier request
  // resolving after a newer one would silently overwrite correct,
  // more-recent filtered results.
  const feedRequestSeq = useRef(0)

  // Gallery info + auth token load once per gallery. Stats are lifetime
  // totals for the WHOLE gallery (not scoped to the current filter tab
  // or page) so they only need to refresh when the gallery itself
  // changes -- not on every page/filter click.
  useEffect(() => { loadGallery(); loadStats() }, [id, poseUnlocked])
  // Looking at a gallery's activity is reading its comments (clears the Messages badge).
  useEffect(() => { markGalleryRead(id).catch(() => {}) }, [id])
  // The feed itself IS scoped to page/filter -- server-side, via the
  // gallery_activity_feed view (see sql/032) -- so it reloads whenever
  // any of those change.
  useEffect(() => { loadFeed() }, [id, filter, page, pageSize, poseUnlocked])

  async function loadGallery() {
    try {
      const { data: g } = await supabase.from('galleries')
        .select('id, title, folder_id, is_locked, image_count:gallery_images!gallery_images_gallery_id_fkey(count)')
        .is('image_count.deleted_at', null)
        .eq('id', id).single()
      if (!g) {
        // Missing can mean locked right now: ask for the PIN instead of a blank page.
        const stub = await getLockedGalleries().then(l => l.find(x => x.id === id)).catch(() => null)
        setLockedGate(stub || null)
        return
      }
      setLockedGate(null)
      setGallery(g)
      // Folder context: prefer what GalleryDetail relayed via navigation
      // state, otherwise fetch fresh from the gallery's folder_id. Fetching
      // as a fallback keeps the breadcrumb correct even on a direct link
      // or hard refresh to this page.
      if (location.state?.folderAncestors) {
        setFolderAncestors(location.state.folderAncestors)
      } else if (g?.folder_id !== undefined) {
        getFolderAncestors(g.folder_id).then(setFolderAncestors).catch(() => setFolderAncestors([]))
      }
    } catch (err) {
      console.error(err)
    }
  }

  // Lifetime totals for the whole gallery -- deliberately queried
  // straight against gallery_activity_log (not the paginated feed view,
  // and not derived from whatever page happens to be in state), so these
  // stay accurate regardless of which page/filter the feed below is on.
  // This is also a real improvement over the old behavior: the previous
  // version derived these from an array capped at .limit(200), so a
  // gallery with more than 200 combined events/replies had silently
  // undercounted stats. These are true totals now.
  async function loadStats() {
    try {
      const [viewsRes, favRes, dlSingleRes, dlAllRes, viewerRes] = await Promise.all([
        supabase.from('gallery_activity_log').select('id', { count: 'exact', head: true }).eq('gallery_id', id).eq('action', 'view'),
        supabase.from('gallery_activity_log').select('id', { count: 'exact', head: true }).eq('gallery_id', id).eq('action', 'favorite'),
        supabase.from('gallery_activity_log').select('id', { count: 'exact', head: true }).eq('gallery_id', id).eq('action', 'download_single'),
        supabase.from('gallery_activity_log').select('id', { count: 'exact', head: true }).eq('gallery_id', id).eq('action', 'download_all'),
        // Narrow payload (just the viewer identity fields, not full rows)
        // for the unique-viewers count -- still needs real rows rather
        // than a count() since "unique" requires deduping actual values,
        // which PostgREST can't do server-side without an RPC.
        supabase.from('gallery_activity_log')
          .select('gallery_viewers(email, display_name)')
          .eq('gallery_id', id)
          .not('viewer_id', 'is', null),
      ])
      const uniqueViewers = new Set(
        (viewerRes.data || [])
          .map(r => r.gallery_viewers?.email || r.gallery_viewers?.display_name)
          .filter(Boolean)
      ).size
      setStats({
        views: viewsRes.count || 0,
        favorites: favRes.count || 0,
        downloads: (dlSingleRes.count || 0) + (dlAllRes.count || 0),
        uniqueViewers,
      })
    } catch (err) {
      console.error('Failed to load activity stats:', err)
    }
  }

  // The feed itself -- paginated + filtered server-side against
  // gallery_activity_feed (sql/032), which unions gallery_activity_log
  // and photographer replies from gallery_comments into one orderable
  // resource. Each row is reshaped into the same {gallery_viewers,
  // gallery_images} nested shape the render code below already expects,
  // so nothing past this function needed to change.
  async function loadFeed() {
    const mySeq = ++feedRequestSeq.current
    try {
      setLoading(true)
      let query = supabase
        .from('gallery_activity_feed')
        .select('id, action, occurred_at, image_id, viewer_id, metadata, viewer_email, viewer_display_name, image_file_name, image_preview_r2_key, comment_body', { count: 'exact' })
        .eq('gallery_id', id)
        .order('occurred_at', { ascending: false })
        .range(from, to)

      if (filter === 'download') query = query.in('action', ['download_single', 'download_all'])
      else if (filter !== 'all') query = query.eq('action', filter)

      const { data, count, error } = await query
      if (error) throw error

      // A newer request has since started -- this response is stale.
      if (mySeq !== feedRequestSeq.current) return

      setActivity((data || []).map(row => ({
        id: row.id,
        action: row.action,
        occurred_at: row.occurred_at,
        image_id: row.image_id,
        viewer_id: row.viewer_id,
        metadata: row.metadata,
        comment_body: row.comment_body,
        gallery_viewers: (row.viewer_email || row.viewer_display_name)
          ? { email: row.viewer_email, display_name: row.viewer_display_name }
          : null,
        gallery_images: row.image_file_name
          ? { file_name: row.image_file_name, preview_r2_key: row.image_preview_r2_key }
          : null,
      })))
      setTotalCount(count || 0)
    } catch (err) {
      console.error(err)
    } finally {
      if (mySeq === feedRequestSeq.current) setLoading(false)
    }
  }

  async function handleReply(log) {
    if (!replyText.trim() || sendingReply) return
    setSendingReply(true)
    try {
      await addPhotographerReply(id, log.image_id || null, replyText.trim())
      setReplyText('')
      setReplyingTo(null)
      // A new reply is the newest event in the gallery -- jump back to
      // page 1 so it's actually visible, then refetch that page for
      // real rather than splicing a local object into state. Replies
      // are persisted for real in gallery_comments, so this isn't just
      // a client-side illusion.
      if (page === 0) await loadFeed()
      else setPage(0)
    } catch (err) {
      console.error(err)
    } finally {
      setSendingReply(false)
    }
  }

  // Filtering now happens server-side in loadFeed() (see gallery_id/
  // action query above) -- `activity` IS already the filtered, current
  // page. `filtered` kept as an alias purely so the render code below
  // (unchanged) doesn't need every reference renamed.
  const filtered = activity

  const totalImages = gallery?.image_count?.[0]?.count ?? null

  if (lockedGate) return <LockedGalleryScreen name={lockedGate.title} onUnlocked={() => {}} />

  return (
    <div className="max-w-3xl space-y-5">
      {gallery?.is_locked && <UnlockBar />}
      <PageBreadcrumb crumbs={gallery ? buildGalleryCrumbs(gallery, folderAncestors, 'Activity') : [{ label: 'Galleries', to: '/' }, { label: 'Activity' }]} />

      <div>
        <h1 className="text-xl font-semibold" style={{ color: 'var(--text)' }}>Activity</h1>
        {gallery && <p className="text-sm mt-0.5" style={{ color: 'var(--text-muted)' }}>{gallery.title}</p>}
      </div>

      <div className="grid grid-cols-2 gap-2">
        {[
          { label: 'Total Views',     value: stats.views },
          { label: 'Unique Visitors', value: stats.uniqueViewers },
          { label: 'Favorites',       value: stats.favorites },
          { label: 'Downloads',       value: stats.downloads },
        ].map(s => (
          <div key={s.label} className="rounded-xl px-4 py-3 flex items-center gap-3"
            style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
            <p className="text-xl font-bold" style={{ color: 'var(--text)' }}>{s.value}</p>
            <p className="text-xs leading-tight" style={{ color: 'var(--text-muted)' }}>{s.label}</p>
          </div>
        ))}
      </div>

      {!loading && authToken && (
        <ClientFavoritesSection
          galleryId={id}
          authToken={authToken}
          totalImages={totalImages}
        />
      )}

      {!loading && <div style={{ borderTop: '1px solid var(--border)' }} />}

      <div className="flex items-center gap-1.5 md:gap-2 w-full">
        {[
          { id: 'all',      label: 'All' },
          { id: 'view',     label: 'Views' },
          { id: 'favorite', label: 'Favorites' },
          { id: 'download', label: 'Downloads' },
          { id: 'comment',  label: 'Comments' },
        ].map(f => (
          <button key={f.id} onClick={() => setFilter(f.id)}
            className="px-2 py-1 md:px-3 md:py-1.5 rounded-lg text-[11px] md:text-sm font-medium transition-colors truncate min-w-0"
            style={{
              background: filter === f.id ? '#6366f1' : 'var(--surface)',
              color: filter === f.id ? '#fff' : 'var(--text-muted)',
              border: `1px solid ${filter === f.id ? '#6366f1' : 'var(--border)'}`,
              cursor: 'pointer',
            }}>
            {f.label}
          </button>
        ))}
      </div>

      {filter === 'comment' ? (
        <GalleryCommentCards galleryId={id} />
      ) : (<>
      {loading ? (
        <div className="flex items-center justify-center py-12">
          <div className="w-5 h-5 border-2 border-t-transparent rounded-full animate-spin"
            style={{ borderColor: '#6366f1', borderTopColor: 'transparent' }} />
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No activity yet.</p>
        </div>
      ) : (
        <div className="space-y-1">
          {filtered.map(log => {
            const cfg = ACTION_CONFIG[log.action] || ACTION_CONFIG.view
            const Icon = cfg.icon
            const name = log.gallery_viewers?.email || log.gallery_viewers?.display_name || 'Someone'
            const fileName = log.gallery_images?.file_name
            const previewKey = log.gallery_images?.preview_r2_key
            return (
              <div key={log.id} className="flex items-center gap-3 px-3 py-2.5 rounded-xl"
                style={{ background: 'var(--surface)' }}>
                <div className="w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0"
                  style={{ background: `color-mix(in srgb, ${cfg.color} 9.4%, transparent)` }}>
                  <Icon size={13} style={{ color: cfg.color }} />
                </div>
                {previewKey && authToken && (
                  <img
                    src={`${WORKER_URL}/preview/${encodeURIComponent(previewKey)}?token=${authToken}${unlockParam()}`}
                    alt={fileName}
                    className="w-7 h-7 rounded object-cover flex-shrink-0"
                    style={{ objectFit: 'cover' }}
                    // The activity log keeps history for deleted photos, whose
                    // files are gone: hide the thumbnail instead of a broken image.
                    onError={e => { e.currentTarget.style.display = 'none' }}
                  />
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-sm truncate" style={{ color: 'var(--text)' }}>
                    {log.action === 'reply'
                      ? cfg.label
                      : <><span className="font-medium">{name}</span>{' '}{cfg.label.toLowerCase()}</>}
                  </p>
                  {fileName && (
                    <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>{fileName}</p>
                  )}
                  {log.comment_body && (
                    <p className="text-xs italic truncate" style={{ color: 'var(--text-muted)' }}>
                      "{log.comment_body}"
                    </p>
                  )}
                  {log.action === 'comment' && replyingTo === log.id && (
                    <div className="flex gap-2 mt-2" onClick={e => e.stopPropagation()}>
                      <input
                        value={replyText}
                        onChange={e => setReplyText(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && handleReply(log)}
                        placeholder="Write a reply…"
                        autoFocus
                        className="flex-1 text-xs rounded-lg px-2 py-1.5"
                        style={{ background: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--text)', outline: 'none' }}
                      />
                      <button
                        onClick={() => handleReply(log)}
                        disabled={!replyText.trim() || sendingReply}
                        className="text-xs font-medium px-2 py-1.5 rounded-lg flex-shrink-0 enabled:hover:brightness-90 transition-[filter]"
                        style={{ background: '#6366f1', color: 'white', opacity: (!replyText.trim() || sendingReply) ? 0.5 : 1 }}
                      >
                        Send
                      </button>
                    </div>
                  )}
                </div>
                {log.action === 'comment' && (
                  <button
                    onClick={() => { setReplyingTo(replyingTo === log.id ? null : log.id); setReplyText('') }}
                    className="text-xs font-medium flex-shrink-0 px-2 py-1 rounded-lg hover:opacity-70 transition-opacity"
                    style={{ color: 'var(--ink-accent, #6366f1)' }}
                  >
                    {replyingTo === log.id ? 'Cancel' : 'Reply'}
                  </button>
                )}
                <p className="text-xs flex-shrink-0" style={{ color: 'var(--text-muted)' }}>
                  {timeAgo(log.occurred_at)}
                </p>
              </div>
            )
          })}
        </div>
      )}

      <PaginationFooter
        page={page} setPage={setPage}
        pageSize={pageSize} setPageSize={setPageSize}
        totalPages={totalPages} rangeStart={rangeStart} rangeEnd={rangeEnd} totalCount={totalCount}
      />
      </>)}
    </div>
  )
}
