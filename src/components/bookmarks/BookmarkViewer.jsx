import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Bookmark, ChevronLeft, ChevronRight, Download, Images, X } from 'lucide-react'
import PortalMenu from '../ui/PortalMenu.jsx'
import { ActionSheet } from '../ui/SelectionBar.jsx'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import { useScrollLock } from '../../hooks/useScrollLock.js'
import { useSwipe } from '../../hooks/useSwipe.js'
import { BOTTOM_INSET } from '../../utils/bottomInset.js'

// One bookmarked photo, large. Arrow keys or a swipe go to the next.
export default function BookmarkViewer({ photos, index, src, onIndex, onClose, onRemove, onDownload, onOpenGallery }) {
  const phone = useMediaQuery('(max-width: 767px)')
  const [sheet, setSheet] = useState(false)
  const box = useRef(null)
  const photo = photos[index], many = photos.length > 1
  const go = step => onIndex((index + step + photos.length) % photos.length)
  const swipe = useSwipe({ onLeft: () => go(1), onRight: () => go(-1), enabled: many })
  useScrollLock(true)
  useEffect(() => {
    const before = document.activeElement
    box.current?.focus()
    return () => before?.focus?.()
  }, [])
  // On the page, not the viewer: a closed menu leaves the focus outside it.
  useEffect(() => {
    const key = e => {
      if (e.key === 'ArrowLeft' && many) go(-1)
      else if (e.key === 'ArrowRight' && many) go(1)
      else if (e.key === 'Escape' && !box.current?.querySelector('[aria-expanded="true"]')) onClose()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  })

  const look = { background: 'rgba(255,255,255,0.12)', color: '#fff', border: 'none', cursor: 'pointer' }
  const round = 'shrink-0 flex items-center justify-center rounded-full w-10 h-10'
  const sizes = [
    { key: 'web', label: 'Web size', icon: Download, onClick: () => onDownload(photo, false) },
    { key: 'original', label: 'Original', icon: Download, onClick: () => onDownload(photo, true) },
  ]
  return createPortal(
    <div ref={box} role="dialog" aria-modal="true" aria-label={photo.file_name} tabIndex={-1} data-testid="bookmark-viewer"
      className="fixed inset-0 z-50 flex flex-col outline-none" style={{ background: '#0b0d12', color: '#fff' }}>
      <div className="flex items-center gap-2 px-3 md:px-5 shrink-0" style={{ height: 60 }}>
        <span className="flex-1 min-w-0">
          <b className="block text-sm font-semibold truncate">{photo.gallery_title || photo.file_name}</b>
          <span className="block text-[13px] truncate" style={{ color: 'rgba(255,255,255,0.7)' }}>{photo.gallery_title ? `${photo.file_name}${many ? `, ${index + 1} of ${photos.length}` : ''}` : ''}</span>
        </span>
        <button type="button" onClick={() => onOpenGallery(photo)} aria-label="Open the gallery" className={phone ? round : 'shrink-0 h-10 px-4 rounded-full flex items-center gap-2 text-sm font-medium'} style={look}><Images size={17} />{!phone && 'Open gallery'}</button>
        {phone ? <button type="button" aria-label="Download" onClick={() => setSheet(true)} className={round} style={look}><Download size={17} /></button>
          : <PortalMenu trigger={<Download size={17} />} triggerLabel="Download" triggerClassName={round} triggerStyle={look} items={sizes.map(s => ({ ...s, icon: <Download size={14} /> }))} />}
        <button type="button" onClick={() => onRemove(photo)} aria-label="Remove from Bookmarked" title="Remove from Bookmarked" className={round} style={look}><Bookmark size={17} fill="currentColor" /></button>
        <button type="button" onClick={onClose} aria-label="Close" className={round} style={look}><X size={18} /></button>
      </div>
      <div className="relative flex-1 min-h-0 flex items-center justify-center md:px-20 md:pb-6" style={{ paddingBottom: phone ? BOTTOM_INSET : undefined }} onClick={onClose} {...swipe}>
        <img key={photo.id} src={src(photo)} alt={photo.file_name} draggable={false} onClick={e => e.stopPropagation()} className="max-w-full max-h-full object-contain" style={{ userSelect: 'none' }} />
        {many && !phone && <>
          <button type="button" aria-label="Previous photo" onClick={e => { e.stopPropagation(); go(-1) }} className={`${round} absolute left-5`} style={look}><ChevronLeft size={20} /></button>
          <button type="button" aria-label="Next photo" onClick={e => { e.stopPropagation(); go(1) }} className={`${round} absolute right-5`} style={look}><ChevronRight size={20} /></button>
        </>}
      </div>
      {sheet && <ActionSheet title="Download" items={sizes} onClose={() => setSheet(false)} />}
    </div>, document.body)
}
