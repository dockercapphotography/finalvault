import { useRef } from 'react'

// Left/right finger swipes, for lightboxes. Returns touch handlers to spread
// on the element that should react. Same thresholds as the client gallery
// lightbox (ClientGalleryView): at least 50px sideways and under 80px up or
// down, so a vertical scroll never counts as a swipe.
//
//   const swipe = useSwipe({ onLeft: next, onRight: prev })
//   <div {...swipe}>…</div>
export function useSwipe({ onLeft, onRight, enabled = true }) {
  const start = useRef(null)
  return {
    onTouchStart(e) {
      if (!enabled || e.touches.length !== 1) { start.current = null; return }
      start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
    },
    onTouchEnd(e) {
      const s = start.current
      start.current = null
      if (!s || !enabled) return
      const dx = e.changedTouches[0].clientX - s.x
      const dy = Math.abs(e.changedTouches[0].clientY - s.y)
      if (Math.abs(dx) > 50 && dy < 80) {
        if (dx < 0) onLeft?.()
        else onRight?.()
      }
    },
  }
}
