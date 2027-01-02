import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronsUpDown, Heart, Images, Lock, Search, Upload, X } from 'lucide-react'
import { supabase } from '../../supabaseClient.js'
import { getGalleries } from '../../utils/galleryApi.js'
import { getImages } from '../../utils/imageApi.js'
import { getSets } from '../../utils/gallerySetApi.js'
import { unlockParam } from '../../utils/poseUnlockStore.js'
import { BOTTOM_INSET } from '../../utils/bottomInset.js'
import { useAuthToken } from '../../hooks/useAuthToken.js'
import { usePoseUnlock } from '../../hooks/usePoseUnlock.js'
import { useScrollLock } from '../../hooks/useScrollLock.js'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import PinDialog from '../poses/PoseUnlock.jsx'
import Button from '../ui/Button.jsx'
import { IconButton, fieldStyle } from './controls.jsx'

// Pick photos from any of the photographer's galleries. Shared by the Tools
// editors. The selection is kept while moving between galleries, and the
// numbers show the order the photos will be used in. A click adds a photo or
// takes it off again, with or without Ctrl or Cmd; Shift does the same for
// every photo since the last click.
//
//   existing : Set of photo ids already in the project (marked, still pickable)
//   many     : false when only one photo will be used
//   accept   : file types for the Upload button; leave out to hide it
//   onAdd(rows)     : gallery_images rows plus gallery_title and gallery_locked
//   onUpload(files) : files chosen with the Upload button

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL

function Thumb({ r2Key, token, alt = '' }) {
  if (!r2Key) return <Images size={16} style={{ color: 'var(--text-muted)' }} />
  if (!token) return null
  return <img src={`${WORKER_URL}/preview/${encodeURIComponent(r2Key)}?token=${token}${unlockParam()}`} alt={alt} loading="lazy" className="w-full h-full object-cover" />
}

export default function GalleryPhotoPicker({ existing = new Set(), accept, many = true, onAdd, onUpload, onClose }) {
  const phone = useMediaQuery('(max-width: 767px)')
  const token = useAuthToken()
  const { unlocked } = usePoseUnlock()
  const [galleries, setGalleries] = useState(null)
  const [query, setQuery] = useState('')
  const [galleryId, setGalleryId] = useState(null)
  const [content, setContent] = useState(null) // { images, sets, favorites }
  const [error, setError] = useState(null)
  const [filter, setFilter] = useState('all')
  const [picked, setPicked] = useState([])
  const [pinFor, setPinFor] = useState(null)
  const [choosing, setChoosing] = useState(false) // phone: the gallery list is open
  const fileRef = useRef(null)
  const last = useRef(null) // { id, on }: the last click, where Shift starts
  const ctrlAt = useRef(0)
  useScrollLock(true)

  // Again after a PIN unlock: locked galleries then come back in full.
  useEffect(() => {
    let cancelled = false
    getGalleries({ includeLocked: true }).then(list => {
      if (cancelled) return
      setGalleries(list)
      setGalleryId(id => id || list.find(g => !g.locked_stub && g.image_count?.[0]?.count > 0)?.id || null)
    }).catch(() => { if (!cancelled) setError('Your galleries could not be loaded.') })
    return () => { cancelled = true }
  }, [unlocked])

  useEffect(() => {
    if (!galleryId) return undefined
    let cancelled = false
    setContent(null)
    setError(null)
    setFilter('all')
    Promise.all([
      getImages(galleryId),
      getSets(galleryId),
      supabase.from('gallery_favorites').select('image_id').eq('gallery_id', galleryId).then(r => r.data || []),
    ]).then(([images, sets, favs]) => {
      if (!cancelled) setContent({ images, sets, favorites: new Set(favs.map(f => f.image_id)) })
    }).catch(() => { if (!cancelled) setError('The photos in this gallery could not be loaded.') })
    return () => { cancelled = true }
  }, [galleryId])

  useEffect(() => {
    if (pinFor) return undefined
    const onKey = e => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose, pinFor])

  const gallery = galleries?.find(g => g.id === galleryId)
  const listed = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (galleries || []).filter(g => !q || [g.title, g.client_name, g.event_name].some(t => t?.toLowerCase().includes(q)))
  }, [galleries, query])

  const chips = [['all', 'All photos']]
  if (content?.favorites.size) chips.push(['favorites', 'Client favorites'])
  content?.sets.forEach(s => { if (content.images.some(i => i.set_id === s.id)) chips.push([s.id, s.name]) })
  const shown = (content?.images || []).filter(i => filter === 'all' || (filter === 'favorites' ? content.favorites.has(i.id) : i.set_id === filter))

  function openGallery(g) {
    if (g.locked_stub) { setPinFor(g); return }
    setGalleryId(g.id)
    setChoosing(false)
  }

  function pick(img, shift) {
    const to = shown.indexOf(img), from = shift && last.current ? shown.findIndex(i => i.id === last.current.id) : -1
    const range = from >= 0
    const group = range ? shown.slice(Math.min(from, to), Math.max(from, to) + 1) : [img]
    const on = range ? last.current.on : !picked.some(p => p.id === img.id)
    set(group, on)
    last.current = { id: img.id, on }
  }
  function set(group, on) {
    const ids = new Set(group.map(i => i.id))
    setPicked(list => {
      if (!on) return list.filter(p => !ids.has(p.id))
      const have = new Set(list.map(p => p.id))
      return [...list, ...group.filter(i => !have.has(i.id)).map(i => ({ ...i, gallery_id: galleryId, gallery_title: gallery?.title, gallery_locked: !!gallery?.is_locked }))]
    })
  }

  // Everything in view: the gallery, one of its sets, or the favorites.
  const pickedIds = new Set(picked.map(p => p.id))
  const allIn = shown.length > 0 && shown.every(i => pickedIds.has(i.id))
  const selectAll = many && shown.length > 1 && (
    <Button size="sm" variant="secondary" className="shrink-0 whitespace-nowrap" onClick={() => { set(shown, !allIn); last.current = null }}>
      <span data-testid="photo-picker-all">{allIn ? 'Select none' : `Select all ${shown.length}`}</span>
    </Button>
  )

  // On a Mac, Ctrl and a click is a right click. Some browsers send both.
  function onContextMenu(e, img) {
    if (!e.ctrlKey) return
    e.preventDefault()
    ctrlAt.current = e.timeStamp
    pick(img, e.shiftKey)
  }
  function onClick(e, img) {
    if (e.ctrlKey && e.timeStamp - ctrlAt.current < 500) return
    pick(img, e.shiftKey)
  }

  const n = picked.length
  const addLabel = n ? `Add ${n} photo${n === 1 ? '' : 's'}` : 'Add photos'

  const galleryList = (
    <div className="flex flex-col gap-3 min-h-0" style={phone ? { flex: 1 } : { width: 288, borderRight: '1px solid var(--border)', padding: '16px 12px' }}>
      <div className="relative shrink-0">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
        <input type="text" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search galleries..." aria-label="Search galleries"
          style={{ ...fieldStyle, paddingLeft: 34, height: phone ? 44 : 36 }} data-testid="photo-picker-search" />
      </div>
      <div className="flex flex-col gap-0.5 overflow-y-auto min-h-0" data-testid="photo-picker-galleries">
        {galleries && listed.length === 0 && <p className="text-sm px-2 py-6 text-center" style={{ color: 'var(--text-secondary)' }}>{query ? 'No galleries match.' : 'No galleries yet.'}</p>}
        {listed.map(g => {
          const on = g.id === galleryId
          const inIt = picked.filter(p => p.gallery_id === g.id).length
          const count = g.image_count?.[0]?.count ?? 0
          return (
            <button key={g.id} type="button" onClick={() => openGallery(g)} aria-pressed={on}
              className={`flex items-center gap-3 p-2 rounded-lg text-left shrink-0 ${on ? '' : 'fv-ghost'}`}
              style={{ border: 'none', background: on ? 'rgba(var(--tint, 99,102,241),0.1)' : 'transparent', color: 'var(--text)' }}>
              <span className="w-11 h-11 rounded-md overflow-hidden shrink-0 flex items-center justify-center" style={{ background: 'var(--surface-raised)' }}>
                {g.locked_stub ? <Lock size={16} style={{ color: 'var(--text-muted)' }} /> : <Thumb r2Key={g.cover_r2_key || g.gallery_images?.preview_r2_key} token={token} />}
              </span>
              <span className="flex-1 min-w-0">
                <span className={`block text-sm truncate ${on ? 'font-semibold' : 'font-medium'}`}>{g.title}</span>
                <span className="block text-xs" style={{ color: g.locked_stub ? 'var(--accent-ink, var(--accent))' : 'var(--text-secondary)' }}>
                  {g.locked_stub ? 'Unlock with your PIN' : `${count} photo${count === 1 ? '' : 's'}`}
                </span>
              </span>
              {inIt > 0 && <span className="text-xs font-semibold" style={{ color: 'var(--accent-ink, var(--accent))' }}>{inIt}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )

  const grid = (
    <div className="flex-1 min-w-0 flex flex-col min-h-0" style={{ padding: phone ? 0 : '16px 20px 0' }}>
      <div className="flex items-center gap-4 shrink-0" style={{ paddingBottom: 12 }}>
      {!phone && <h3 className="text-sm font-semibold truncate" style={{ color: 'var(--text)', margin: 0, minWidth: 120 }}>{gallery?.title || ''}</h3>}
      <div className="flex items-center gap-2 overflow-x-auto flex-1 min-w-0">
        {chips.length > 1 && chips.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}
            className="inline-flex items-center gap-1.5 rounded-full text-sm font-medium whitespace-nowrap shrink-0"
            style={{
              height: phone ? 40 : 32, padding: '0 14px', border: `1px solid ${filter === id ? 'var(--accent)' : 'var(--border-strong)'}`,
              background: filter === id ? 'rgba(var(--tint, 99,102,241),0.1)' : 'var(--surface)', color: filter === id ? 'var(--accent-ink, var(--accent))' : 'var(--text)',
            }}>
            {id === 'favorites' && <Heart size={13} />}{label}
          </button>
        ))}
      </div>
      {!phone && selectAll}
      </div>
      {phone && selectAll && <div className="flex justify-end shrink-0" style={{ paddingBottom: 10 }}>{selectAll}</div>}
      <div className="overflow-y-auto flex-1 min-h-0" style={{ padding: '4px 4px 16px' }}>
        {error ? <p className="text-sm text-center py-16" style={{ color: 'var(--danger)' }}>{error}</p>
          : galleries && !galleryId ? <p className="text-sm text-center py-16" style={{ color: 'var(--text-secondary)' }}>No photos in your galleries yet.{accept ? ' You can upload some instead.' : ''}</p>
            : !content ? <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 rounded-full animate-spin" style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} /></div>
              : shown.length === 0 ? <p className="text-sm text-center py-16" style={{ color: 'var(--text-secondary)' }}>No photos here.</p>
                : (
                  <div className="grid gap-2.5 select-none" style={{ gridTemplateColumns: `repeat(${phone ? 3 : 5}, minmax(0, 1fr))` }} data-testid="photo-picker-grid">
                    {shown.map(img => {
                      const at = picked.findIndex(p => p.id === img.id)
                      return (
                        <button key={img.id} type="button" onClick={e => onClick(e, img)} onContextMenu={e => onContextMenu(e, img)} aria-pressed={at >= 0} aria-label={img.file_name || 'Photo'} title={img.file_name}
                          className="relative rounded-lg overflow-hidden"
                          style={{ aspectRatio: '1', padding: 0, border: 'none', background: 'var(--surface-raised)', boxShadow: at >= 0 ? '0 0 0 2px var(--surface), 0 0 0 4px var(--accent)' : 'none' }}>
                          <Thumb r2Key={img.preview_r2_key} token={token} />
                          {at >= 0 && (
                            <span className="absolute top-1.5 right-1.5 flex items-center justify-center rounded-full text-xs font-semibold"
                              style={{ minWidth: 22, height: 22, padding: '0 5px', background: 'var(--accent)', color: '#fff', boxShadow: '0 0 0 2px #fff' }}>{at + 1}</span>
                          )}
                          {at < 0 && existing.has(img.id) && (
                            <span className="absolute top-1.5 right-1.5 flex items-center justify-center rounded-full" title="Already added"
                              style={{ width: 22, height: 22, background: 'rgba(0,0,0,0.6)', color: '#fff' }}><Check size={13} /></span>
                          )}
                          {content.favorites.has(img.id) && (
                            <span className="absolute left-1.5 bottom-1.5 flex items-center justify-center rounded-full"
                              style={{ width: 22, height: 22, background: 'rgba(0,0,0,0.6)', color: '#fff' }}><Heart size={12} fill="#fff" /></span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                )}
      </div>
    </div>
  )

  const upload = accept && (
    <>
      <input ref={fileRef} type="file" multiple accept={accept} className="hidden" data-testid="photo-picker-file"
        onChange={e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) onUpload(files) }} />
      <Button variant="secondary" onClick={() => fileRef.current?.click()}><Upload size={15} />{phone ? 'Upload' : 'Upload from this computer'}</Button>
    </>
  )

  return createPortal(
    <div className="fv-tool fixed inset-0 z-50 flex items-center justify-center" style={{ padding: phone ? 0 : 24 }}>
      <div className="absolute inset-0" style={{ background: 'rgba(0,0,0,0.5)' }} onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label="Add photos" data-testid="photo-picker"
        className={`relative flex flex-col overflow-hidden ${phone ? '' : 'rounded-xl shadow-xl'}`}
        style={{ width: '100%', maxWidth: phone ? undefined : 1080, height: phone ? '100%' : 'min(760px, 100%)', background: 'var(--surface)', border: phone ? 'none' : '1px solid var(--border)' }}>
        <div className="flex items-center gap-3 shrink-0" style={{ padding: phone ? '8px 8px 8px 16px' : '12px 12px 12px 24px', borderBottom: '1px solid var(--border)' }}>
          <h2 className="text-sm font-semibold flex-1" style={{ color: 'var(--text)', margin: 0 }}>Add photos</h2>
          {upload}
          <IconButton icon={X} label="Close" size={phone ? 44 : 36} onClick={onClose} />
        </div>
        {phone ? (
          <div className="flex-1 min-h-0 flex flex-col gap-3 px-4 pt-3">
            <button type="button" onClick={() => setChoosing(!choosing)} aria-expanded={choosing} className="flex items-center gap-3 rounded-lg text-left shrink-0"
              style={{ height: 52, padding: '0 14px', border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text)' }}>
              <span className="flex-1 min-w-0 text-sm font-semibold truncate">{gallery?.title || 'Choose a gallery'}</span>
              <ChevronsUpDown size={16} style={{ color: 'var(--text-secondary)' }} />
            </button>
            {choosing ? galleryList : grid}
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex">{galleryList}{grid}</div>
        )}
        <div className="flex items-center gap-2 shrink-0" style={{ padding: phone ? `12px 16px calc(12px + ${BOTTOM_INSET})` : '12px 20px', borderTop: '1px solid var(--border)' }}>
          {!phone && picked.slice(0, 8).map(p => (
            <span key={p.id} className="w-11 h-11 rounded-md overflow-hidden shrink-0" style={{ background: 'var(--surface-raised)' }}><Thumb r2Key={p.preview_r2_key} token={token} /></span>
          ))}
          {!phone && <p className="text-sm flex-1" style={{ color: 'var(--text-secondary)', margin: '0 0 0 4px' }}>{n > 8 ? `and ${n - 8} more` : n ? `${n} selected` : many ? 'Select photos to add. Hold Shift to select several in a row.' : 'Select a photo'}</p>}
          {!phone && <Button variant="secondary" onClick={onClose}>Cancel</Button>}
          <Button onClick={() => onAdd(picked)} disabled={!n} className={phone ? 'w-full py-3' : ''}><span data-testid="photo-picker-add">{addLabel}</span></Button>
        </div>
      </div>
      {pinFor && (
        <PinDialog mode="enter" title="Unlock with your PIN" description={`“${pinFor.title}” is locked.`} onClose={() => setPinFor(null)}
          onDone={() => { setGalleryId(pinFor.id); setChoosing(false) }} />
      )}
    </div>,
    document.body
  )
}
