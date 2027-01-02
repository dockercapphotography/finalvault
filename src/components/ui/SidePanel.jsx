import { useEffect, useState } from 'react'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import { useScrollLock } from '../../hooks/useScrollLock.js'
import BottomSheet from '../layout/BottomSheet.jsx'

// Details of one thing in a list: a panel from the right, and on phones a sheet
// from the bottom. The same as the favorites on a gallery's Activity page.
// children(close): the content, with close to slide it away again.
const SLIDE = 'cubic-bezier(0.32,0.72,0,1)'

export default function SidePanel({ label, width = 480, onClose, children, testId }) {
  const phone = useMediaQuery('(max-width: 767px)')
  const [visible, setVisible] = useState(false)
  useScrollLock(true)
  const close = () => { setVisible(false); setTimeout(onClose, 280) }
  useEffect(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true)))
    const key = e => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (phone) return <BottomSheet open onClose={onClose} maxHeight="92vh"><div data-testid={testId} className="flex flex-col min-h-0">{children(close)}</div></BottomSheet>
  return (
    <>
      <div className="fixed inset-0 z-40" onClick={close} style={{ background: 'rgba(0,0,0,0.15)', opacity: visible ? 1 : 0, transition: `opacity 0.28s ${SLIDE}` }} />
      <div role="dialog" aria-label={label} data-testid={testId} className="fixed top-0 right-0 bottom-0 z-50 flex flex-col"
        style={{ width, maxWidth: '100vw', background: 'var(--surface)', color: 'var(--text)', borderLeft: '1px solid var(--border)', transform: visible ? 'none' : 'translateX(100%)', transition: `transform 0.28s ${SLIDE}`, boxShadow: '-8px 0 32px rgba(0,0,0,0.08)' }}>
        {children(close)}
      </div>
    </>
  )
}
