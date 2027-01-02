import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Bookmark, BookmarkX, Check, Download, Images, LayoutDashboard, Megaphone } from 'lucide-react'
import Button from '../ui/Button.jsx'
import ConfirmDialog from '../ui/ConfirmDialog.jsx'
import PageHeader from '../ui/PageHeader.jsx'
import UnderlineTabs from '../ui/UnderlineTabs.jsx'
import BulkActionBar from '../images/BulkActionBar.jsx'
import BookmarkViewer from './BookmarkViewer.jsx'
import { useAuthToken } from '../../hooks/useAuthToken.js'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import { usePoseUnlock } from '../../hooks/usePoseUnlock.js'
import { unlockParam } from '../../utils/poseUnlockStore.js'
import { getBookmarkedGalleryCards, getBookmarkedPhotos, removeBookmarks, restoreBookmarks } from '../../utils/bookmarkApi.js'
import { downloadPhotos } from '../../utils/photoDownload.js'
import { formatDate } from '../../utils/formatters.js'
import { BOTTOM_INSET } from '../../utils/bottomInset.js'
import './bookmarks.css'

// Bookmarked in the New UI: photos large enough to judge, that can go straight
// into a collage or an ad, and the bookmarked galleries.

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL
const muted = { color: 'var(--text-secondary)' }
const text = (a, b) => (a || '').localeCompare(b || '', undefined, { numeric: true, sensitivity: 'base' })
const newest = (a, b) => b.bookmarked_at.localeCompare(a.bookmarked_at)
const PHOTO_SORTS = {
  new: ['Recently bookmarked', newest], old: ['First bookmarked', (a, b) => newest(b, a)],
  gallery: ['Gallery', (a, b) => text(a.gallery_title, b.gallery_title) || text(a.file_name, b.file_name)], name: ['File name', (a, b) => text(a.file_name, b.file_name)],
}
const GALLERY_SORTS = {
  new: PHOTO_SORTS.new, old: PHOTO_SORTS.old, name: ['Name', (a, b) => text(a.title, b.title)],
  date: ['Event date', (a, b) => (b.event_date || '').localeCompare(a.event_date || '') || newest(a, b)],
}
const options = sorts => Object.entries(sorts).map(([value, [label]]) => ({ value, label }))
const photosOf = n => `${n} ${n === 1 ? 'photo' : 'photos'}`

export default function BookmarkedPage() {
  const navigate = useNavigate()
  const phone = useMediaQuery('(max-width: 767px)')
  const token = useAuthToken()
  const { unlocked } = usePoseUnlock()
  const [params, setParams] = useSearchParams()
  const [data, setData] = useState(null) // { photos, galleries }
  const [failed, setFailed] = useState(false)
  const [again, setAgain] = useState(0)
  const [query, setQuery] = useState('')
  const [from, setFrom] = useState(null) // gallery id
  const [sort, setSort] = useState('new')
  const [gallerySort, setGallerySort] = useState('new')
  const [picked, setPicked] = useState([]) // photo ids, in the order they were picked
  const [selecting, setSelecting] = useState(false)
  const [open, setOpen] = useState(null) // photo id in the viewer
  const [asking, setAsking] = useState(null) // { kind, items }: remove these?
  const [note, setNote] = useState(null) // { text, bad, undo, stay }
  const last = useRef(null)
  const held = useRef(null)

  useEffect(() => {
    let gone = false
    Promise.all([getBookmarkedPhotos(), getBookmarkedGalleryCards()])
      .then(([photos, galleries]) => { if (!gone) { setData({ photos, galleries }); setFailed(false) } }, err => { console.error(err); if (!gone) setFailed(true) })
    return () => { gone = true }
  }, [again, unlocked])

  useEffect(() => {
    if (!note || note.stay) return undefined
    const t = setTimeout(() => setNote(null), note.undo ? 7000 : 5000)
    return () => clearTimeout(t)
  }, [note])

  const photos = data?.photos || [], galleries = data?.galleries || []
  const asked = params.get('tab')
  const tab = asked === 'galleries' || asked === 'photos' ? asked : data && !photos.length && galleries.length ? 'galleries' : 'photos'
  const q = query.trim().toLowerCase()
  const shown = photos.filter(p => (!from || p.gallery_id === from) && (!q || p.file_name.toLowerCase().includes(q) || p.gallery_title.toLowerCase().includes(q))).sort(PHOTO_SORTS[sort][1])
  const cards = galleries.filter(g => !q || [g.title, g.client_name].some(t => t?.toLowerCase().includes(q))).sort(GALLERY_SORTS[gallerySort][1])
  const places = [...new Map(photos.map(p => [p.gallery_id, p.gallery_title])).entries()].sort((a, b) => text(a[1], b[1]))
  // Only what can still be seen counts as picked.
  const chosen = picked.map(id => shown.find(p => p.id === id)).filter(Boolean)
  const at = shown.findIndex(p => p.id === open)
  const picking = selecting || chosen.length > 0
  const src = p => (token && p.preview_r2_key ? `${WORKER_URL}/preview/${encodeURIComponent(p.preview_r2_key)}?token=${token}${unlockParam()}&t=${encodeURIComponent(p.updated_at || '')}` : undefined)

  const stop = () => { setPicked([]); setSelecting(false); last.current = null }
  function change(id) { stop(); setQuery(''); setFrom(null); setParams({ tab: id }, { replace: true }) }

  function pick(p, shift) {
    const on = !picked.includes(p.id), a = shift ? shown.findIndex(x => x.id === last.current) : -1, b = shown.indexOf(p)
    const group = (a >= 0 ? shown.slice(Math.min(a, b), Math.max(a, b) + 1) : [p]).map(x => x.id)
    setPicked(list => (a >= 0 || on ? [...list, ...group.filter(id => !list.includes(id))] : list.filter(id => id !== p.id)))
    last.current = p.id
  }

  // A long press starts selecting on a phone. The tap that ends it is swallowed.
  const hold = p => (phone ? {
    onTouchStart: () => { if (!picking) held.current = { t: setTimeout(() => { held.current = { done: true }; setSelecting(true); pick(p) }, 450) } },
    onTouchMove: () => clearTimeout(held.current?.t),
    onTouchEnd: e => { clearTimeout(held.current?.t); if (held.current?.done) e.preventDefault(); held.current = null },
    onContextMenu: e => e.preventDefault(),
  } : {})

  async function remove(kind, items) {
    const ids = new Set(items.map(i => i.id)), before = data
    setData(d => ({ ...d, [kind]: d[kind].filter(i => !ids.has(i.id)) }))
    if (kind === 'photos') { stop(); setOpen(null) }
    try {
      await removeBookmarks(kind, [...ids])
      const what = kind === 'photos' ? photosOf(items.length) : items[0].title
      setNote({
        text: `Removed ${what} from Bookmarked`,
        undo: async () => {
          setNote(null)
          try { await restoreBookmarks(kind, items); setData(d => ({ ...d, [kind]: [...d[kind].filter(i => !ids.has(i.id)), ...items] })) } catch { setNote({ bad: true, text: 'That couldn’t be undone. Check your connection.' }) }
        },
      })
    } catch {
      setData(before)
      setNote({ bad: true, text: 'That couldn’t be removed. Check your connection.' })
    }
  }

  async function download(list, originals) {
    stop()
    const say = (n, all) => setNote({ stay: true, text: all === 1 ? 'Downloading…' : `Downloading ${Math.min(n + 1, all)} of ${all}…` })
    try {
      const missing = await downloadPhotos(list, { originals, zipName: 'Bookmarked photos', onProgress: say })
      setNote(missing ? { bad: true, text: `${photosOf(missing)} couldn’t be downloaded.` } : { text: list.length === 1 ? 'Photo downloaded' : `${photosOf(list.length)} downloaded` })
    } catch (err) {
      setNote({ bad: true, text: err.message })
    }
  }

  const ids = chosen.map(p => p.id)
  const actions = [
    { key: 'collage', label: phone ? 'Collage' : 'Make a collage', icon: LayoutDashboard, onClick: () => navigate(`/tools/collage/${crypto.randomUUID()}`, { state: { isNew: true, photos: ids } }) },
    { key: 'ad', label: phone ? 'Ad' : 'Make an ad', icon: Megaphone, onClick: () => navigate('/tools/ads/new', { state: { photos: ids } }) },
    { key: 'download', label: 'Download', title: `Download ${photosOf(chosen.length)}`, icon: Download, menu: [
      { key: 'web', label: 'Web size', icon: Download, onClick: () => download(chosen, false) },
      { key: 'originals', label: chosen.length > 1 ? 'Originals' : 'Original', icon: Download, onClick: () => download(chosen, true) },
    ] },
    { key: 'remove', label: 'Remove', icon: BookmarkX, danger: true, onClick: () => setAsking({ kind: 'photos', items: chosen }) },
  ]

  const list = tab === 'photos' ? photos : galleries, found = tab === 'photos' ? shown : cards
  const sorting = tab === 'photos' ? { value: sort, onChange: setSort, options: options(PHOTO_SORTS) } : { value: gallerySort, onChange: setGallerySort, options: options(GALLERY_SORTS) }
  return (
    <div className="space-y-5" data-testid="bookmarked-page">
      <PageHeader title="Bookmarked"
        tabs={<UnderlineTabs label="Bookmarked" active={tab} onChange={change} tabs={[{ id: 'photos', label: data ? `Photos ${photos.length}` : 'Photos' }, { id: 'galleries', label: data ? `Galleries ${galleries.length}` : 'Galleries' }]} />}
        mobileMenu={tab === 'photos' && photos.length > 0 ? <button type="button" onClick={() => setSelecting(true)} className="h-11 px-2 text-base font-medium" style={{ background: 'none', border: 'none', color: 'var(--accent-ink, var(--accent))', visibility: picking ? 'hidden' : undefined }}>Select</button> : undefined}
        search={list.length ? { value: query, onChange: setQuery, placeholder: tab === 'photos' ? 'Search photos and galleries' : 'Search galleries and clients' } : undefined}
        filterSections={list.length ? [
          ...(tab === 'photos' && places.length > 1 ? [{ key: 'gallery', label: 'Gallery', type: 'select', value: from, onChange: setFrom, options: places.map(([value, label]) => ({ value, label })) }] : []),
          { key: 'sort', label: 'Sort by', type: 'sort', ...sorting },
        ] : undefined}
        onClearAllFilters={() => setFrom(null)} />

      {failed && !data ? <div role="alert" className="flex flex-wrap items-center gap-3 px-4 py-3 rounded-xl text-sm" style={{ background: 'var(--danger-subtle)', color: 'var(--danger)' }}>Your bookmarks couldn&rsquo;t be loaded. Check your connection.<Button size="sm" variant="secondary" onClick={() => setAgain(n => n + 1)}>Try again</Button></div>
        : !data ? <div className="flex justify-center py-24"><div className="w-5 h-5 border-2 rounded-full animate-spin" style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} /></div>
          : !list.length ? (
            <div className="flex flex-col items-center py-24 text-center">
              <Bookmark size={26} style={{ color: 'var(--text-muted)' }} />
              <h2 className="font-medium mt-4 mb-1" style={{ color: 'var(--text)' }}>{tab === 'photos' ? 'No bookmarked photos yet' : 'No bookmarked galleries yet'}</h2>
              <p className="text-sm" style={{ ...muted, maxWidth: 380 }}>{tab === 'photos' ? 'Open a gallery and use the bookmark on a photo. Your best ones are then together here, ready for a collage or an ad.' : 'Use the bookmark on a gallery to find it here.'}</p>
            </div>
          ) : !found.length ? (
            <div className="py-12 text-center text-sm" style={muted}>
              <p style={{ margin: '0 0 8px' }}>Nothing matches your search.</p>
              <button type="button" onClick={() => { setQuery(''); setFrom(null) }} className="font-medium" style={{ color: 'var(--accent-ink, var(--accent))', background: 'none', border: 'none' }}>Clear filters</button>
            </div>
          ) : tab === 'photos' ? (
            <div className={`fv-marks ${picking ? 'picking' : ''}`}>
              {shown.map(p => {
                const on = picked.includes(p.id)
                return (
                  <figure key={p.id} className="fv-mark" data-testid="bookmarked-photo" data-on={on || undefined}>
                    <div className="fv-mark-pic">
                      <button type="button" aria-pressed={picking ? on : undefined} aria-label={picking ? `Select ${p.file_name}` : `Open ${p.file_name}`} {...hold(p)}
                        onClick={e => (picking || e.shiftKey ? pick(p, e.shiftKey) : setOpen(p.id))}>
                        {src(p) && <img src={src(p)} alt="" loading="lazy" draggable={false} />}
                      </button>
                      <button type="button" className="fv-mark-check" aria-pressed={on} aria-label={`Select ${p.file_name}`} tabIndex={picking ? -1 : 0} onClick={e => pick(p, e.shiftKey)}>{on && <Check size={15} strokeWidth={2.5} />}</button>
                    </div>
                    <figcaption className="text-sm truncate" style={muted}>{p.gallery_title}</figcaption>
                  </figure>
                )
              })}
            </div>
          ) : (
            <div className="fv-marks galleries">
              {cards.map(g => (
                <div key={g.id} className="fv-mark" data-testid="bookmarked-gallery">
                  <div className="fv-mark-pic">
                    <button type="button" aria-label={`Open ${g.title}`} onClick={() => navigate(`/galleries/${g.id}`)}>
                      {g.cover_key && token ? <img src={src({ preview_r2_key: g.cover_key })} alt="" loading="lazy" /> : <Images size={26} style={{ color: 'var(--text-muted)' }} />}
                    </button>
                    <button type="button" className="fv-mark-saved" aria-label={`Remove ${g.title} from Bookmarked`} title="Remove from Bookmarked" onClick={() => setAsking({ kind: 'galleries', items: [g] })}><Bookmark size={16} fill="currentColor" /></button>
                  </div>
                  <b className="block font-semibold truncate mt-2.5" style={{ fontSize: 15, color: 'var(--text)' }}>{g.title}</b>
                  <span className="block text-sm truncate" style={muted}>{[g.event_date && formatDate(g.event_date), photosOf(g.photos)].filter(Boolean).join(', ')}</span>
                </div>
              ))}
            </div>
          )}

      {tab === 'photos' && (phone ? picking : chosen.length > 0) && (
        <BulkActionBar phoneBar count={chosen.length} totalCount={shown.length} onClearSelection={stop} onSelectAll={() => setPicked([...ids, ...shown.map(p => p.id).filter(id => !ids.includes(id))])} extraActions={actions} />
      )}
      {at >= 0 && <BookmarkViewer photos={shown} index={at} src={src} onIndex={i => setOpen(shown[i].id)} onClose={() => setOpen(null)} onRemove={p => setAsking({ kind: 'photos', items: [p] })} onDownload={(p, o) => download([p], o)} onOpenGallery={p => navigate(`/galleries/${p.gallery_id}`, { state: { from: '/bookmarked?tab=photos' } })} />}
      {asking && (
        <ConfirmDialog title={asking.kind === 'galleries' ? `Remove "${asking.items[0].title}" from Bookmarked?` : `Remove ${asking.items.length === 1 ? 'this photo' : `${asking.items.length} photos`} from Bookmarked?`}
          message={asking.kind === 'galleries' ? 'The gallery itself stays.' : asking.items.length === 1 ? 'The photo stays in its gallery.' : 'The photos stay in their galleries.'}
          confirmLabel="Remove" busyLabel="Removing…" onConfirm={() => remove(asking.kind, asking.items)} onClose={() => setAsking(null)} />
      )}
      {note && (
        <div role={note.bad ? 'alert' : 'status'} data-testid="bookmark-note" className="fv-mark-note text-sm" style={{ '--inset': BOTTOM_INSET }}>
          <span className="min-w-0">{note.text}</span>{note.undo && <button type="button" onClick={note.undo}>Undo</button>}
        </div>
      )}
    </div>
  )
}
