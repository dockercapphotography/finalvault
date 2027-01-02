import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Button from './Button.jsx'
import { useScrollLock } from '../../hooks/useScrollLock.js'

// "Are you sure?" in the middle of the screen, above everything else.
// onConfirm may return a promise: the buttons wait for it, then it closes.
export default function ConfirmDialog({ title, message, confirmLabel, busyLabel, onConfirm, onClose }) {
  const [busy, setBusy] = useState(false)
  const box = useRef(null)
  useScrollLock(true)

  useEffect(() => {
    const before = document.activeElement
    box.current?.querySelector('button')?.focus()
    return () => before?.focus?.()
  }, [])
  // First in line for the keys, so what is underneath doesn't react to them.
  useEffect(() => {
    const key = e => {
      if (e.key === 'Tab') {
        const buttons = [...box.current.querySelectorAll('button')], at = buttons.indexOf(document.activeElement)
        e.preventDefault()
        buttons[(at + 1) % buttons.length].focus()
      } else if (e.key === 'Escape' && !busy) onClose()
      if (e.key !== 'Enter' && e.key !== ' ') e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [busy, onClose])

  async function confirm() {
    setBusy(true)
    try { await onConfirm() } finally { onClose() }
  }
  return createPortal(
    <div className="fixed inset-0 flex items-center justify-center p-4" style={{ zIndex: 100, background: 'rgba(0,0,0,0.45)' }} onClick={e => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div ref={box} role="alertdialog" aria-modal="true" aria-label={title} data-testid="confirm-dialog" className="w-full rounded-2xl p-5 shadow-xl" style={{ maxWidth: 380, background: 'var(--surface)', color: 'var(--text)' }}>
        <h2 className="text-base font-semibold" style={{ margin: 0 }}>{title}</h2>
        {message && <p className="text-sm" style={{ margin: '6px 0 0', lineHeight: 1.5, color: 'var(--text-secondary)' }}>{message}</p>}
        <div className="flex gap-2 mt-5">
          <Button variant="secondary" className="flex-1 justify-center" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button variant="danger" className="flex-1 justify-center" disabled={busy} onClick={confirm}><span data-testid="confirm-yes">{busy ? busyLabel || confirmLabel : confirmLabel}</span></Button>
        </div>
      </div>
    </div>, document.body)
}
