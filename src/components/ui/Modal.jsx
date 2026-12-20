import { useEffect } from 'react'
import { X } from 'lucide-react'
import { useScrollLock } from '../../hooks/useScrollLock.js'

// closable={false}: no close button while something can't be interrupted
// (the caller's onClose should ignore Escape and the backdrop then too).
export default function Modal({ title, onClose, children, size = 'md', closable = true }) {
  useEffect(() => {
    const handleKey = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [onClose])
  // The page behind stays put while the dialog is open (also on iPhone);
  // the dialog's own body still scrolls. Same as BottomSheet / PickerModal.
  useScrollLock(true)

  const sizes = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div
        className={`relative w-full ${sizes[size]} max-h-[90vh] flex flex-col rounded-xl shadow-xl`}
        style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
      >
        <div className="flex items-center justify-between gap-3 px-6 py-4 shrink-0" style={{ borderBottom: '1px solid var(--border)' }}>
          <h2 className="font-semibold text-sm truncate min-w-0" style={{ color: 'var(--text)' }}>{title}</h2>
          {closable && <button
            onClick={onClose}
            className="p-1.5 rounded-lg transition-colors shrink-0"
            style={{ color: 'var(--text-muted)' }}
            onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-raised)'}
            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
          >
            <X size={16} />
          </button>}
        </div>
        <div className="overflow-y-auto flex-1 px-6 py-5">{children}</div>
      </div>
    </div>
  )
}
