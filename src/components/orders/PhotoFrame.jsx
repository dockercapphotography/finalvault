import { useCallback, useEffect, useRef, useState } from 'react'
import { RangeRow } from '../tools/controls.jsx'
import { clampFraming, MAX_ZOOM, moveFraming, photoRect, zoomFraming } from './framing.js'

// Move and zoom a photo inside its frame, with the same controls as a photo in
// a collage: drag, pinch, the slider, or the arrow and plus/minus keys.
//
//   value : { x, y, zoom } (see framing.js)
//   whole : may be zoomed out until the whole photo fits
export default function PhotoFrame({ src, value, onChange, whole = false, label, shape, testId }) {
  const box = useRef(null)
  const [size, setSize] = useState(null) // the frame, on screen
  const [photo, setPhoto] = useState(null) // { src, w, h }
  const pointers = useRef(new Map())
  const ready = size && photo?.src === src
  const sizes = ready ? { W: size.W, H: size.H, w: photo.w, h: photo.h, whole } : null
  const live = useRef({})
  useEffect(() => { live.current = { value, sizes, onChange } })

  // Several moves can arrive before the next render, so keep the newest here.
  const change = useCallback(make => {
    const l = live.current
    if (!l.sizes) return
    l.value = clampFraming(make(l.value, l.sizes), l.sizes)
    l.onChange(l.value)
  }, [])

  useEffect(() => {
    const el = box.current
    const watch = new ResizeObserver(() => setSize({ W: el.clientWidth, H: el.clientHeight }))
    watch.observe(el)
    const at = e => { const b = el.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top] }
    // A trackpad pinch arrives as a wheel with Ctrl held. A plain wheel keeps
    // scrolling the page. React's own listener can't stop the browser's zoom.
    function onWheel(e) {
      if (!e.ctrlKey) return
      e.preventDefault()
      const by = Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.01)
      change((v, s) => zoomFraming(v, s, v.zoom * by, ...at(e)))
    }
    // Safari on a Mac sends its own events for that pinch.
    let scale = 1
    function onGesture(e) {
      e.preventDefault()
      if (pointers.current.size) return
      const by = e.scale / scale
      if (e.type === 'gesturechange') change((v, s) => zoomFraming(v, s, v.zoom * by, ...at(e)))
      scale = e.scale
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('gesturestart', onGesture)
    el.addEventListener('gesturechange', onGesture)
    return () => {
      watch.disconnect()
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('gesturestart', onGesture)
      el.removeEventListener('gesturechange', onGesture)
    }
  }, [change])

  const middle = () => {
    const all = [...pointers.current.values()]
    return { x: all.reduce((n, p) => n + p.x, 0) / all.length, y: all.reduce((n, p) => n + p.y, 0) / all.length, spread: all.length > 1 ? Math.hypot(all[0].x - all[1].x, all[0].y - all[1].y) : 0 }
  }
  function onDown(e) {
    if (e.button || pointers.current.size > 1) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function onMove(e) {
    if (!pointers.current.has(e.pointerId)) return
    const from = middle()
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const to = middle(), b = box.current.getBoundingClientRect()
    change((v, s) => {
      const moved = moveFraming(v, s, to.x - from.x, to.y - from.y)
      return from.spread > 0 ? zoomFraming(moved, s, (moved.zoom * to.spread) / from.spread, to.x - b.left, to.y - b.top) : moved
    })
  }
  const onUp = e => pointers.current.delete(e.pointerId)
  function onKey(e) {
    const step = e.shiftKey ? 20 : 4
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
    if (move) change((v, s) => moveFraming(v, s, ...move))
    else if (['+', '=', '-'].includes(e.key)) change((v, s) => zoomFraming(v, s, v.zoom * (e.key === '-' ? 1 / 1.05 : 1.05)))
    else return
    e.preventDefault()
  }

  const r = ready && photoRect(value, sizes)
  const low = r ? r.low : 1
  return (
    <div className="flex flex-col gap-2">
      <div ref={box} role="group" tabIndex={0} aria-label={`${label}. Drag to move it, or use the arrow keys. Plus and minus zoom.`} data-testid={testId}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onKeyDown={onKey}
        className="relative overflow-hidden rounded-lg select-none" style={{ ...shape, touchAction: 'none', cursor: 'grab', background: '#fff', boxShadow: '0 0 0 1px var(--border)' }}>
        <img key={src} src={src} alt="" draggable={false} onLoad={e => setPhoto({ src, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          style={{ position: 'absolute', maxWidth: 'none', pointerEvents: 'none', visibility: r ? 'visible' : 'hidden', ...(r && { left: r.left, top: r.top, width: r.w, height: r.h }) }} />
      </div>
      <div style={{ maxWidth: 390 }}>
        <RangeRow label="Zoom" id={`${testId}-zoom`} min={0} max={1000} value={(1000 * Math.log(Math.max(1, value.zoom / low))) / Math.log(MAX_ZOOM / low)}
          format={() => `${Math.round(value.zoom * 100)}%`} onChange={v => change((f, s) => zoomFraming(f, s, low * (MAX_ZOOM / low) ** (v / 1000)))} />
      </div>
    </div>
  )
}
