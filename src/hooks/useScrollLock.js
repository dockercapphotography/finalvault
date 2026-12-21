import { useEffect } from 'react'

// Locks background scroll while `active` is true.
//
// `overflow: hidden` on <body> alone is NOT sufficient on mobile Safari --
// iOS still allows touch-driven scrolling of the document underneath a
// fixed-position overlay even when body reports overflow: hidden. This
// hook additionally blocks touchmove at the document level unless the
// touch's target sits inside a genuinely scrollable ancestor (an element
// with overflow-y: auto/scroll AND actual overflow content), so a modal's
// own internal scrollable list/body still scrolls normally while
// everything behind it is truly locked. Centralized here so every
// consumer (BottomSheet, PickerModal, MovePickerModal, etc.) gets real
// scroll-lock automatically instead of each needing its own workaround.
//
// The page scrolls on <html>, not <body>: index.css gives html
// `overflow-x: hidden`, which makes html the element whose overflow
// controls the window's scrolling. So <html> has to be locked too, or a
// mouse wheel / trackpad keeps scrolling the page behind an overlay.
//
// Locks are COUNTED, not saved-and-restored per caller. Overlays nest (a
// page that locks while any modal is open, plus the modal's own lock; the
// shot list's larger view plus its comments sheet), and React does not undo
// effects in the reverse order it ran them: a parent's lock and a child's
// lock that start in the same render start child-first, and when a whole
// overlay closes the parent is undone first. With each caller restoring
// "whatever it saw before", the last one to finish could put back
// `overflow: hidden` after everything had closed, and the page stayed
// frozen (found Dec 14: open a pose from the Comments tab, close its sheet,
// close the pose). Now the first lock saves the page's own values and the
// last unlock puts them back, whatever the order.
let lockCount = 0
let saved = null

function lockPage() {
  if (lockCount++ > 0) return
  const root = document.documentElement
  saved = { body: document.body.style.overflow, root: root.style.overflow }
  document.body.style.overflow = 'hidden'
  root.style.overflow = 'hidden'
}

function unlockPage() {
  lockCount = Math.max(0, lockCount - 1)
  if (lockCount > 0 || !saved) return
  document.body.style.overflow = saved.body
  document.documentElement.style.overflow = saved.root
  saved = null
}

export function useScrollLock(active) {
  useEffect(() => {
    if (!active) return
    lockPage()

    function isWithinScrollable(target) {
      let el = target
      while (el && el !== document.body) {
        const style = window.getComputedStyle(el)
        if (
          (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          el.scrollHeight > el.clientHeight
        ) {
          return true
        }
        el = el.parentElement
      }
      return false
    }

    function blockTouch(e) {
      // Only block if it's actually a move (not a tap)
      if (e.cancelable === false) return
      if (isWithinScrollable(e.target)) return
      e.preventDefault()
    }

    document.addEventListener('touchmove', blockTouch, { passive: false })

    return () => {
      unlockPage()
      document.removeEventListener('touchmove', blockTouch)
    }
  }, [active])
}
