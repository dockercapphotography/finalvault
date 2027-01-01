import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { orderImage } from '../../utils/orderApi.js'
import { BOTTOM_INSET } from '../../utils/bottomInset.js'

// An item's photos on the order page: one photo, or a small stack of prints.
// Tapping it shows them large, side by side to swipe through.

const SPOTS = [ // front first
  { rotate: 0, x: 0, y: 0 },
  { rotate: 8, x: 4, y: -3 },
  { rotate: -7, x: -4, y: -3 },
]

function Viewer({ keys, name, choices, onClose }) {
  const strip = useRef(null), close = useRef(null)
  const [at, setAt] = useState(0)
  useEffect(() => {
    const before = document.activeElement
    close.current.focus()
    return () => before?.focus?.()
  }, [])
  // One photo can stand for several choices.
  const shows = choices.filter(c => c.photo === keys[at]).map(c => c.name).join(', ')
  const go = i => strip.current.scrollTo({ left: i * strip.current.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  function onKeyDown(e) {
    if (e.key === 'Escape') onClose()
    if (e.key === 'ArrowRight') { e.preventDefault(); go(Math.min(keys.length - 1, at + 1)) }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(Math.max(0, at - 1)) }
  }
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`${name} photos`} onKeyDown={onKeyDown} className="fixed inset-0 flex flex-col" data-testid="photo-viewer"
      style={{ zIndex: 60, background: '#000', color: '#fff', fontFamily: 'Archivo, Arial, sans-serif' }}>
      <div className="flex items-center gap-3 shrink-0" style={{ padding: 'calc(8px + env(safe-area-inset-top)) 8px 8px 20px' }}>
        <b className="flex-1 min-w-0 truncate" style={{ fontSize: 18 }}>{shows ? `${name}, ${shows}` : name}</b>
        <button ref={close} type="button" aria-label="Close" onClick={onClose} className="flex items-center justify-center" style={{ width: 48, height: 48, background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><X size={24} /></button>
      </div>
      <div ref={strip} onScroll={e => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))} className="flex-1 min-h-0 flex" style={{ overflowX: 'auto', overflowY: 'hidden', scrollSnapType: 'x mandatory', scrollbarWidth: 'none' }}>
        {keys.map((key, i) => (
          <div key={key} className="shrink-0 w-full h-full flex items-center justify-center" style={{ scrollSnapAlign: 'center', scrollSnapStop: 'always' }} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
            <img src={orderImage(key)} alt={`${name}, photo ${i + 1}`} style={{ width: 'min(100%, 640px)', maxHeight: '100%', aspectRatio: '1', objectFit: 'contain' }} />
          </div>
        ))}
      </div>
      <div className="flex items-center justify-center shrink-0" style={{ height: `calc(64px + ${BOTTOM_INSET})`, paddingBottom: BOTTOM_INSET }}>
        {keys.length > 1 && keys.map((key, i) => (
          <button key={key} type="button" aria-label={`Photo ${i + 1} of ${keys.length}`} aria-current={i === at} onClick={() => go(i)} className="flex items-center justify-center" style={{ width: 32, height: 44, padding: 0, background: 'none', border: 'none', cursor: 'pointer' }}>
            <span style={{ width: 10, height: 10, borderRadius: '50%', background: i === at ? '#fff' : 'rgba(255,255,255,0.35)' }} />
          </button>
        ))}
      </div>
    </div>, document.body)
}

const print = { position: 'absolute', left: 4, top: 6, width: 64, height: 64, boxSizing: 'border-box', overflow: 'hidden', background: '#fff', border: '3px solid #fff', borderRadius: 3, boxShadow: '0 0 0 1px rgba(0,0,0,0.12), 0 2px 5px rgba(0,0,0,0.28)' }
const fill = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }

// The photo of the choice that is picked, if it has one, comes to the front.
// The pile itself never moves: the new photo fades in over the one before it.
export default function PhotoStack({ keys: all, name, choices, choice }) {
  const linked = choices.find(c => c.name === choice)?.photo
  const front = all.includes(linked) ? linked : all[0]
  const keys = [front, ...all.filter(k => k !== front)]
  const [seen, setSeen] = useState({ now: front, before: null })
  if (seen.now !== front) setSeen({ now: front, before: seen.now })
  const [open, setOpen] = useState(false)
  const stack = keys.length > 1
  // Every photo that may come to the front is loaded beforehand.
  const fronts = all.filter(k => k === all[0] || k === front || choices.some(c => c.photo === k))
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={stack ? `See ${keys.length} photos of ${name}` : `See the photo of ${name}`} className="relative shrink-0" data-testid="photo-stack"
        style={{ width: 72, height: 72, padding: 0, background: 'none', border: 'none', cursor: 'pointer' }}>
        {stack ? <>
          <style>{'@keyframes fv-photo-in { from { opacity: 0 } } @media (prefers-reduced-motion: no-preference) { .fv-photo-in { animation: fv-photo-in 0.35s ease-out } }'}</style>
          {SPOTS.slice(1, all.length).reverse().map((spot, i, spots) => (
            <span key={spot.rotate} style={{ ...print, transform: `translate(${spot.x}px, ${spot.y}px) rotate(${spot.rotate}deg)` }}><img src={orderImage(all[spots.length - i])} alt="" style={fill} /></span>
          ))}
          <span style={print} data-testid="photo-front">
            {fronts.map(key => (
              <img key={key} src={orderImage(key)} alt="" decoding="sync" className={key === front && seen.before ? 'fv-photo-in' : undefined}
                style={{ ...fill, zIndex: key === front ? 2 : key === seen.before ? 1 : 0, opacity: key === front || key === seen.before ? 1 : 0 }} />
            ))}
          </span>
        </> : <img src={orderImage(keys[0])} alt="" className="block w-full h-full" style={{ borderRadius: 6, objectFit: 'cover', background: '#e6ebf1' }} />}
      </button>
      {open && <Viewer keys={keys} name={name} choices={choices} onClose={() => setOpen(false)} />}
    </>
  )
}
