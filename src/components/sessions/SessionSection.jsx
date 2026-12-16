import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { useNewUi } from '../../hooks/useNewUi.js'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'

// One section of the Session page (Overview, Invoices, Contracts, …).
//
// Current layout: the card the page has always used (title left, action
// right). New UI (layout A, Dec 15 mockups "Session page: layout
// options"): every section has the same header, an icon, the title, a
// one-line summary and its main button; on phones each section folds to
// that one line and opens when tapped (the button moves inside).
//
//   id       anchor for the title card's jump links
//   icon     a lucide icon component (new UI only)
//   summary  one line under the title (new UI only)
//   badge    a short red count beside the title, e.g. "3 new" (new UI only)
//   testId   data-testid on the card
//   startOpen  phones: open by default (new UI only)
export default function SessionSection({ id, icon: Icon, title, summary, badge, action, children, testId, startOpen = false }) {
  const newUi = useNewUi()
  const phone = useMediaQuery('(max-width: 767px)')
  const [open, setOpen] = useState(startOpen)

  if (!newUi) {
    return (
      <div id={id} className="rounded-2xl overflow-hidden" style={{ border: '1px solid var(--border)', scrollMarginTop: 80 }} data-testid={testId}>
        <div className="flex items-center justify-between gap-2 px-5 py-3.5"
          style={{ background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
          <h2 className="text-sm font-semibold" style={{ color: 'var(--text)', margin: 0 }}>{title}</h2>
          {action}
        </div>
        <div style={{ background: 'var(--surface)' }}>{children}</div>
      </div>
    )
  }

  const heading = (
    <>
      {Icon && (
        <span className="flex items-center justify-center shrink-0 rounded-lg"
          style={{ width: 32, height: 32, background: 'rgba(99,102,241,0.1)', color: 'var(--accent)' }}>
          <Icon size={16} />
        </span>
      )}
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-2">
          <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text)', margin: 0 }}>{title}</h2>
          {badge && (
            <span className="text-[11px] font-bold rounded-full px-1.5" style={{ background: '#fee2e2', color: '#b91c1c' }}>{badge}</span>
          )}
        </span>
        {summary && <span className="block text-xs mt-0.5 truncate" style={{ color: 'var(--text-secondary)' }}>{summary}</span>}
      </span>
    </>
  )

  if (phone) {
    return (
      <section id={id} className="rounded-2xl overflow-hidden" style={{ border: '1px solid var(--border)', background: 'var(--surface)', scrollMarginTop: 70 }} data-testid={testId}>
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} data-testid={testId ? `${testId}-toggle` : undefined}
          className="w-full flex items-center gap-3 px-4 py-3 text-left"
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text)' }}>
          {heading}
          <ChevronDown size={16} style={{ color: 'var(--text-muted)', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s', flexShrink: 0 }} />
        </button>
        {open && (
          <div style={{ borderTop: '1px solid var(--border)' }}>
            {action && <div className="flex flex-wrap gap-2 justify-end px-4 pt-3">{action}</div>}
            {children}
          </div>
        )}
      </section>
    )
  }

  return (
    <section id={id} className="rounded-2xl overflow-hidden" style={{ border: '1px solid var(--border)', background: 'var(--surface)', scrollMarginTop: 80 }} data-testid={testId}>
      <div className="flex items-center gap-3 px-5 py-3.5" style={{ borderBottom: '1px solid var(--border)' }}>
        {heading}
        {action && <div className="flex flex-wrap items-center justify-end gap-2">{action}</div>}
      </div>
      <div>{children}</div>
    </section>
  )
}
