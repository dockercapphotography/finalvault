import { useState } from 'react'
import { createPortal } from 'react-dom'
import BottomSheet from '../layout/BottomSheet.jsx'
import { BOTTOM_INSET } from '../../utils/bottomInset.js'

// Selecting on a phone. While something is selected, the app's own top and
// bottom bars make room for these two: how many, All and Done at the top, and
// what can be done with them where the menu was. So there is only ever one bar.
//
//   actions  [{ key, label, icon, danger, onClick, menu: [{ key, label, icon, onClick }] }]
//            one with a menu opens it as a sheet

export function ActionSheet({ title, items, onClose }) {
  return (
    <BottomSheet open onClose={onClose} zIndex={90} maxHeight="80vh">
      <div style={{ padding: '0 8px 12px' }} data-testid="action-sheet">
        {title && <p className="text-base font-semibold" style={{ margin: 0, padding: '4px 12px 8px', color: 'var(--text)' }}>{title}</p>}
        {items.map(i => (
          <button key={i.key} type="button" data-testid={`sheet-${i.key}`} onClick={() => { onClose(); i.onClick() }} className="w-full flex items-center gap-4 px-3 text-base text-left rounded-lg"
            style={{ minHeight: 52, background: 'none', border: 'none', color: i.danger ? 'var(--danger)' : 'var(--text)', cursor: 'pointer' }}>
            {i.icon && <i.icon size={20} className="shrink-0" />}<span className="min-w-0 truncate">{i.label}</span>
          </button>
        ))}
      </div>
    </BottomSheet>
  )
}

const plain = { background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit' }

export default function SelectionBar({ count, total, onAll, onDone, actions }) {
  const [menu, setMenu] = useState(null)
  return createPortal(
    <>
      <div className="fixed top-0 left-0 right-0 z-40 flex items-center h-12" style={{ background: 'var(--surface)', borderBottom: '1px solid var(--border)', color: 'var(--text)' }} data-testid="selection-top">
        <span className="flex-1 min-w-0">{count < total && <button type="button" onClick={onAll} className="h-12 px-4 text-base font-medium" style={{ ...plain, color: 'var(--accent-ink, var(--accent))' }}>All</button>}</span>
        <b className="text-base font-semibold" aria-live="polite">{count ? `${count} selected` : 'Select photos'}</b>
        <span className="flex-1 min-w-0 text-right"><button type="button" onClick={onDone} className="h-12 px-4 text-base font-semibold" style={{ ...plain, color: 'var(--accent-ink, var(--accent))' }}>Done</button></span>
      </div>
      <div role="toolbar" aria-label="Selected photos" data-testid="selection-bar" className="fixed bottom-0 left-0 right-0 z-40 flex"
        style={{ background: 'var(--surface)', borderTop: '1px solid var(--border)', height: `calc(60px + ${BOTTOM_INSET})`, paddingBottom: BOTTOM_INSET }}>
        {actions.map(a => (
          <button key={a.key} type="button" data-testid={`select-${a.key}`} disabled={!count} onClick={() => (a.menu ? setMenu(a) : a.onClick())} className="flex-1 min-w-0 h-full flex flex-col items-center justify-center font-medium"
            style={{ ...plain, gap: 4, padding: 0, fontSize: 12, color: a.danger ? 'var(--danger)' : 'var(--text)', opacity: count ? 1 : 0.4 }}>
            <a.icon size={20} /><span className="max-w-full truncate">{a.label}</span>
          </button>
        ))}
      </div>
      {menu && <ActionSheet title={menu.title || menu.label} items={menu.menu} onClose={() => setMenu(null)} />}
    </>, document.body)
}
