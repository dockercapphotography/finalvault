import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useScrollLock } from '../../hooks/useScrollLock.js'

/**
 * BottomSheet — shared mobile bottom sheet component.
 *
 * Props:
 *   open        {boolean}   — controls visibility
 *   onClose     {function}  — called when user dismisses
 *   maxHeight   {string}    — CSS max-height (default '85vh')
 *   zIndex      {number}    — backdrop z-index; the sheet sits 10 above it
 *                             (default 40). Raise it to open over another
 *                             overlay, e.g. a lightbox.
 *   sheetStyle  {object}    — extra styles for the sheet panel, e.g. a public
 *                             page's own colors (CSS variables included)
 *   children    {node}      — sheet content
 *
 * A ref gets { close() }: slides the sheet down, then calls onClose -- for
 * buttons inside the sheet (Cancel, Save) that should close it the same
 * way as a backdrop tap.
 *
 * Usage:
 *   <BottomSheet open={open} onClose={() => setOpen(false)}>
 *     <div>...content...</div>
 *   </BottomSheet>
 *
 * The sheet handles:
 *   - Slide-up/slide-down animation
 *   - Swipe-down-to-close from the drag handle
 *   - Scroll lock on the body (overflow: hidden)
 *   - overscrollBehavior: contain on the content area
 *   - Blocking touchmove on non-scrollable areas (prevents background scroll)
 *   - Backdrop click to close
 */
const BottomSheet = forwardRef(function BottomSheet({ open, onClose, maxHeight = '85vh', zIndex = 40, sheetStyle, children }, ref) {
  const [visible, setVisible] = useState(false)
  const sheetRef = useRef(null)
  const touchStartY = useRef(null)
  const dragY = useRef(0)

  useScrollLock(open)

  useEffect(() => {
    if (open) requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true)))
    else setVisible(false)
  }, [open])

  // Background touchmove-blocking now lives centrally in useScrollLock
  // (called above) -- it used to be duplicated here as a scoped effect,
  // but that only blocked scroll-chaining from inside the sheet, not
  // touches starting on the backdrop/background itself, which is the
  // actual gap that let content behind the sheet still scroll on mobile.

  function handleClose() {
    setVisible(false)
    setTimeout(onClose, 300)
  }

  useImperativeHandle(ref, () => ({ close: handleClose }))

  if (!open) return null

  return createPortal(
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40"
        style={{
          zIndex,
          background: visible ? 'rgba(0,0,0,0.4)' : 'rgba(0,0,0,0)',
          transition: 'background 0.3s ease',
        }}
        onClick={handleClose}
      />

      {/* Sheet */}
      <div
        ref={sheetRef}
        data-testid="bottom-sheet"
        className="fixed left-0 right-0 bottom-0 z-50 flex flex-col rounded-t-2xl"
        onClick={e => e.stopPropagation()}
        style={{
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderBottom: 'none',
          maxHeight,
          transform: visible ? 'translateY(0)' : 'translateY(100%)',
          transition: 'transform 0.3s cubic-bezier(0.32, 0.72, 0, 1)',
          zIndex: zIndex + 10,
          ...sheetStyle,
        }}
      >
        {/* Drag handle — swipe-to-close target */}
        <div
          style={{ flexShrink: 0, touchAction: 'none', paddingTop: 4, paddingBottom: 12 }}
          onTouchStart={e => {
            touchStartY.current = e.touches[0].clientY
            dragY.current = 0
            if (sheetRef.current) sheetRef.current.style.transition = 'none'
          }}
          onTouchMove={e => {
            const dy = Math.max(0, e.touches[0].clientY - (touchStartY.current ?? e.touches[0].clientY))
            dragY.current = dy
            if (sheetRef.current) sheetRef.current.style.transform = `translateY(${dy}px)`
          }}
          onTouchEnd={() => {
            if (sheetRef.current) sheetRef.current.style.transition = 'transform 0.3s cubic-bezier(0.32, 0.72, 0, 1)'
            if (dragY.current > 80) {
              if (sheetRef.current) sheetRef.current.style.transform = 'translateY(100%)'
              setTimeout(onClose, 300)
            } else {
              if (sheetRef.current) sheetRef.current.style.transform = 'translateY(0)'
            }
            touchStartY.current = null
            dragY.current = 0
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 10 }}>
            <div style={{ width: 36, height: 4, borderRadius: 2, background: 'var(--border-strong)' }} />
          </div>
        </div>

        {/* Scrollable content area */}
        <div style={{ overflowY: 'auto', flex: 1, overscrollBehavior: 'contain' }} onTouchStart={e => e.stopPropagation()}>
          {children}
        </div>
      </div>
    </>,
    document.body
  )
})

export default BottomSheet
