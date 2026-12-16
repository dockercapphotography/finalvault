import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useScrollLock } from '../../hooks/useScrollLock.js'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import BottomSheet from '../layout/BottomSheet.jsx'

// SlidePanel (v1.7.0 New UI): the shot list's settings and Send dialog.
//
// Desktop: a panel that slides in from the right over a dimmed page, and
// slides back out when closed. Phones: the app's slide-up BottomSheet, with
// the title at the top and Cancel / Save kept in view at the bottom.
//
// closeRef.current() closes it with the animation, then calls onClose.
// footerNote: a short line beside the buttons (desktop, on the left) or
// above them (phones), e.g. "Sending to 2 recipients".
export default function SlidePanel({ title, onClose, footer, footerNote, children, closeRef, testId }) {
  const phone = useMediaQuery('(max-width: 767px)')
  const [visible, setVisible] = useState(false)
  const sheetRef = useRef(null)
  const closing = useRef(false)

  useScrollLock(!phone)
  useEffect(() => {
    if (phone) return
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true)))
    return () => cancelAnimationFrame(frame)
  }, [phone])

  function requestClose() {
    if (closing.current) return
    closing.current = true
    if (phone) { sheetRef.current ? sheetRef.current.close() : onClose(); return }
    setVisible(false)
    setTimeout(onClose, 250)
  }
  useEffect(() => {
    if (closeRef) closeRef.current = requestClose
    function onKey(e) { if (e.key === 'Escape') requestClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })

  const header = (
    <div className="flex items-center px-5 py-4 shrink-0" style={{ borderBottom: '1px solid var(--border)' }}>
      <h2 className="flex-1 text-base font-semibold" style={{ color: 'var(--text)', margin: 0 }}>{title}</h2>
      <button type="button" onClick={requestClose} aria-label="Close" className="flex items-center justify-center rounded-lg"
        style={{ width: 34, height: 34, background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}><X size={18} /></button>
    </div>
  )

  if (phone) {
    return (
      <BottomSheet ref={sheetRef} open onClose={onClose} maxHeight="92vh">
        <div role="dialog" aria-label={title} data-testid={testId}>
          <div className="flex items-center px-5 pb-3" style={{ borderBottom: '1px solid var(--border)' }}>
            <h2 className="flex-1 text-base font-semibold" style={{ color: 'var(--text)', margin: 0 }}>{title}</h2>
          </div>
          <div className="px-4 py-4">{children}</div>
          <div className="px-4 pt-3" style={{ position: 'sticky', bottom: 0, background: 'var(--surface)', borderTop: '1px solid var(--border)', paddingBottom: 'calc(12px + env(safe-area-inset-bottom))' }}>
            {footerNote && <p className="text-xs text-center" style={{ color: 'var(--text-muted)', margin: '0 0 10px' }} data-testid={testId ? `${testId}-note` : undefined}>{footerNote}</p>}
            <div className="flex gap-2 [&>*]:flex-1">{footer}</div>
          </div>
        </div>
      </BottomSheet>
    )
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end"
      style={{ background: visible ? 'rgba(17,24,39,0.35)' : 'rgba(17,24,39,0)', transition: 'background 0.25s ease' }}
      onMouseDown={e => { if (e.target === e.currentTarget) requestClose() }}>
      <aside role="dialog" aria-label={title} data-testid={testId} className="flex flex-col w-[500px] max-w-full h-full shadow-xl"
        style={{ background: 'var(--surface)', borderLeft: '1px solid var(--border)', transform: visible ? 'translateX(0)' : 'translateX(100%)', transition: 'transform 0.25s cubic-bezier(0.32, 0.72, 0, 1)' }}>
        {header}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4" style={{ overscrollBehavior: 'contain' }}>{children}</div>
        <div className="flex items-center gap-2 px-5 py-3.5 shrink-0" style={{ borderTop: '1px solid var(--border)' }}>
          {footerNote && <p className="text-xs" style={{ color: 'var(--text-muted)', margin: 0 }} data-testid={testId ? `${testId}-note` : undefined}>{footerNote}</p>}
          <div className="flex gap-2 ml-auto">{footer}</div>
        </div>
      </aside>
    </div>,
    document.body,
  )
}
