import { useRef } from 'react'
import { X } from 'lucide-react'
import BottomSheet from '../layout/BottomSheet.jsx'

// v1.7.1: the slide-up sheet for picking from a list on a phone: a search
// box, the rows, and a Done button. It is the same pattern MultiSelectPicker
// and ClientPicker use, shared by the folder and tag fields in the pose
// screens so every picker on a phone works the same way.
//
//   rows   [{ key, label, icon, accent, onClick }]
//   chips  what has been added so far, shown inside the sheet so it can be
//          seen and undone: [{ key, label, icon, variant: 'folder' | 'tag', onRemove }]
//   onEnter  called when Enter is pressed in the search box
export default function PickerSheet({
  title, query, onQuery, onEnter, searchPlaceholder = 'Search…',
  rows, chips = [], emptyText = 'Nothing to show.', error, busy = false, onClose,
}) {
  const sheetRef = useRef(null)
  const inputRef = useRef(null)
  return (
    <BottomSheet ref={sheetRef} open onClose={onClose} zIndex={90}>
      <div data-testid="picker-sheet" style={{ padding: '0 12px 12px' }}>
        {title && <p style={{ margin: '0 0 8px', fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>{title}</p>}
        {/* One field, like the one behind the sheet: what has been added sits
            inside it as chips, and the search box follows them. */}
        <div data-testid="picker-sheet-field" onClick={e => { if (e.target === e.currentTarget) inputRef.current?.focus() }}
          style={{
            display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', cursor: 'text',
            border: '1px solid var(--border)', borderRadius: 8, padding: '6px 10px', minHeight: 44,
            background: 'var(--bg-subtle)',
          }}>
          {chips.map(ch => (
            <span key={ch.key} data-testid="picker-sheet-chip" style={{
              display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 13, minHeight: 30, padding: '2px 4px 2px 10px',
              borderRadius: ch.variant === 'tag' ? 20 : 6, background: 'rgba(var(--tint, 99,102,241),0.08)',
              border: '1px solid var(--line-indigo, #c7d2fe)', color: 'var(--ink-indigo, #3730a3)',
            }}>
              {ch.icon && <ch.icon size={12} style={{ flexShrink: 0 }} />}
              {ch.label}
              {ch.onRemove && (
                <button type="button" disabled={busy} onClick={ch.onRemove} aria-label={`Remove ${ch.label}`}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 8, margin: '-4px 0', display: 'flex', alignItems: 'center', color: 'inherit', opacity: 0.7 }}>
                  <X size={12} />
                </button>
              )}
            </span>
          ))}
          <input ref={inputRef} type="text" value={query} onChange={e => onQuery(e.target.value)} autoComplete="off"
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); onEnter?.() } }}
            placeholder={chips.length > 0 ? 'Add another…' : searchPlaceholder} aria-label={searchPlaceholder} data-testid="picker-sheet-search"
            style={{ border: 'none', background: 'transparent', outline: 'none', fontSize: 16, color: 'var(--text)', minWidth: 120, flex: 1, padding: '6px 0' }} />
        </div>

        <div style={{ maxHeight: '50vh', overflowY: 'auto', marginTop: 8 }}>
          {rows.length === 0 && (
            <p style={{ padding: '10px 4px', fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>{emptyText}</p>
          )}
          {rows.map(r => (
            <button key={r.key} type="button" disabled={busy} onClick={r.onClick}
              style={{
                width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '13px 8px', textAlign: 'left',
                background: 'transparent', border: 'none', borderBottom: '1px solid var(--border)', cursor: 'pointer',
                fontSize: 14, color: r.accent ? 'var(--ink-accent, #6366f1)' : 'var(--text)',
              }}>
              {r.icon && <r.icon size={15} style={{ color: r.accent ? 'var(--ink-accent, #6366f1)' : 'var(--text-muted)', flexShrink: 0 }} />}
              <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</span>
            </button>
          ))}
        </div>

        {error && <p role="alert" style={{ fontSize: 12, color: 'var(--danger)', margin: '8px 0 0' }}>{error}</p>}
        <button type="button" onClick={() => sheetRef.current?.close()} data-testid="picker-sheet-done"
          style={{ width: '100%', marginTop: 10, padding: '12px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', fontSize: 14, fontWeight: 500, cursor: 'pointer' }}>
          Done
        </button>
      </div>
    </BottomSheet>
  )
}
