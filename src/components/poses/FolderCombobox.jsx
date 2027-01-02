import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Folder, FolderPlus } from 'lucide-react'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import PickerSheet from '../ui/PickerSheet.jsx'

// v1.7.1: the folder field. It is built like the Tags field: the folders
// already chosen sit inside the box as chips, and you type after them. Click
// in and your other folders are listed under the box; typing narrows them;
// a name that doesn't exist gets a "Create folder" row. The list floats over
// the page, so the dialog or panel around it never changes size.
//
// On a phone the field opens the slide-up sheet every other picker uses
// (PickerSheet), so the keyboard can't cover the list.
//
//   folders      every folder (so a typed name that already exists is noticed)
//   selected     folders to show as chips inside the box (already chosen)
//   excludeIds   folders left out of the list without showing as chips
//   onRemove     (id) => void, the x on a chip; leave out for no x
//   onPick       async (folder) => void, called with a chosen or new folder
//   onCreate     async (name) => the new folder; leave out to switch creating off
//   maxChips     show only this many chips, the rest behind "+N more"
//   alwaysOpen   list shown in the page, not floating (a dialog made for it)

// The choosing logic shared by the box (computer) and the sheet (phone).
function useFolderChoice({ folders, selected = [], excludeIds = [], onPick, onCreate }) {
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const selectedIds = [...selected.map(f => f.id), ...excludeIds]
  const q = query.trim()
  const lower = q.toLowerCase()
  const available = folders.filter(f => !selectedIds.includes(f.id))
  const shown = lower ? available.filter(f => f.name.toLowerCase().includes(lower)) : available
  const exact = lower ? folders.find(f => f.name.toLowerCase() === lower) : null
  const alreadyIn = exact && selectedIds.includes(exact.id) ? exact : null
  const canCreate = !!onCreate && !!q && !exact
  const rows = canCreate ? [...shown, { create: true }] : shown

  async function choose(row) {
    if (!row || busy) return
    setBusy(true); setError('')
    try {
      const folder = row.create ? await onCreate(q) : row
      await onPick(folder)
      setQuery('')
    } catch (err) {
      setError(err?.message || 'That didn’t work. Try again.')
    } finally { setBusy(false) }
  }
  // Enter with nothing highlighted: a name that is already a folder picks it,
  // a single match picks that, otherwise what was typed becomes a new folder.
  function enter() {
    if (exact && !alreadyIn) return choose(exact)
    if (shown.length === 1) return choose(shown[0])
    if (canCreate) return choose({ create: true })
  }
  const emptyText = alreadyIn ? `Already in “${alreadyIn.name}”.`
    : q ? `No folder matches “${q}”.`
    : folders.length === 0 ? 'No folders yet. Type a name to make one.' : 'No other folders.'
  return { query, setQuery, setError, q, shown, rows, canCreate, alreadyIn, busy, error, choose, enter, emptyText }
}

// Phone: the slide-up sheet. closeOnPick shuts it after one choice (bulk
// add); otherwise it stays open so several folders can be added in a row.
export function FolderPickerSheet({ title, folders, selected = [], excludeIds, onPick, onCreate, onRemove, onClose, closeOnPick = false }) {
  const c = useFolderChoice({
    folders, selected, excludeIds, onCreate,
    onPick: async folder => { await onPick(folder); if (closeOnPick) onClose() },
  })
  const sheetRows = [
    ...c.shown.map(f => ({ key: f.id, label: f.name, icon: Folder, onClick: () => c.choose(f) })),
    ...(c.canCreate ? [{ key: '__create', label: `Create folder “${c.q}”`, icon: FolderPlus, accent: true, onClick: () => c.choose({ create: true }) }] : []),
  ]
  return (
    <PickerSheet title={title || 'Add to a folder'} query={c.query} onQuery={q => { c.setQuery(q); c.setError('') }} onEnter={c.enter}
      searchPlaceholder={onCreate ? 'Search, or type a new folder name…' : 'Search folders…'}
      rows={sheetRows} emptyText={c.emptyText} error={c.error} busy={c.busy} onClose={onClose}
      chips={selected.map(f => ({ key: f.id, label: f.name, icon: Folder, variant: 'folder', onRemove: onRemove ? () => onRemove(f.id) : undefined }))} />
  )
}

export default function FolderCombobox({
  folders, selected = [], excludeIds = [], onRemove, onPick, onCreate,
  placeholder = 'Add to a folder, or type a new one…', disabled = false,
  alwaysOpen = false, autoFocus = false, maxChips = 6, maxHeight = 220, hint = true,
}) {
  const c = useFolderChoice({ folders, selected, excludeIds, onPick, onCreate })
  const { query, setQuery, setError, q, shown, rows, canCreate, alreadyIn, busy, error } = c
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [showAll, setShowAll] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [pos, setPos] = useState(null)
  const isPhone = useMediaQuery('(max-width: 767px)')
  const fieldRef = useRef(null)
  const inputRef = useRef(null)
  const listRef = useRef(null)
  useEffect(() => { if (autoFocus) inputRef.current?.focus() }, [autoFocus])
  const phoneSheet = isPhone && !alwaysOpen
  const listVisible = alwaysOpen || open

  function place() {
    if (alwaysOpen || !fieldRef.current) return
    const rect = fieldRef.current.getBoundingClientRect()
    const below = window.innerHeight - rect.bottom
    const up = below < 200 && rect.top > below
    setPos({
      left: rect.left, width: rect.width,
      maxH: Math.max(120, Math.min(maxHeight, (up ? rect.top : below) - 16)),
      ...(up ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
    })
  }
  function openList() { place(); setOpen(true) }

  useEffect(() => {
    if (!open || alwaysOpen) return
    const outside = e => {
      const path = e.composedPath ? e.composedPath() : [e.target]
      if (path.includes(fieldRef.current) || path.includes(listRef.current)) return
      setOpen(false)
    }
    const move = () => place()
    document.addEventListener('mousedown', outside)
    window.addEventListener('scroll', move, true)
    window.addEventListener('resize', move)
    return () => {
      document.removeEventListener('mousedown', outside)
      window.removeEventListener('scroll', move, true)
      window.removeEventListener('resize', move)
    }
  // place only reads refs and window size
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, alwaysOpen])

  async function choose(row) {
    await c.choose(row)
    setActive(-1)
    inputRef.current?.focus()
  }

  function handleKeyDown(e) {
    if (e.key === 'Escape') { if (!alwaysOpen && open) { e.stopPropagation(); setOpen(false) } return }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); openList()
      setActive(i => Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))))
      return
    }
    if (e.key !== 'Enter') return
    e.preventDefault()
    if (active >= 0 && rows[active]) return choose(rows[active])
    c.enter()
  }

  const visibleChips = showAll ? selected : selected.slice(0, maxChips)
  const rowStyle = active2 => ({
    width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px',
    background: active2 ? 'var(--surface-raised)' : 'transparent', border: 'none', cursor: 'pointer',
    textAlign: 'left', fontSize: 13, color: 'var(--text)',
  })

  const list = (
    <div ref={listRef} role="listbox" data-testid="folder-combobox-list"
      style={{
        background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, overflowY: 'auto',
        ...(alwaysOpen
          ? { marginTop: 4, maxHeight }
          : { position: 'fixed', zIndex: 9999, boxShadow: '0 8px 32px rgba(0,0,0,0.18)', ...pos, maxHeight: pos?.maxH }),
      }}>
      {shown.map((f, i) => (
        <button key={f.id} type="button" role="option" aria-selected={i === active} disabled={busy}
          onMouseDown={e => e.preventDefault()} onClick={() => choose(f)} onMouseEnter={() => setActive(i)}
          style={rowStyle(i === active)}>
          <Folder size={12} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          <span className="truncate">{f.name}</span>
        </button>
      ))}
      {rows.length === 0 && (
        <p style={{ padding: '10px 12px', fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>{c.emptyText}</p>
      )}
      {canCreate && (
        <button type="button" disabled={busy} data-testid="folder-combobox-create"
          onMouseDown={e => e.preventDefault()} onClick={() => choose({ create: true })} onMouseEnter={() => setActive(shown.length)}
          style={{ ...rowStyle(active === shown.length), color: 'var(--ink-accent, #6366f1)', borderTop: shown.length > 0 ? '1px solid var(--border)' : 'none' }}>
          <FolderPlus size={12} style={{ flexShrink: 0 }} />
          <span className="truncate">Create folder “{q}”</span>
        </button>
      )}
    </div>
  )

  return (
    <div data-testid="folder-combobox">
      <div ref={fieldRef} onClick={() => (phoneSheet ? (!disabled && setSheetOpen(true)) : inputRef.current?.focus())}
        style={{
          display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center',
          border: '1px solid var(--border)', borderRadius: 8, padding: '6px 10px',
          background: 'var(--bg-subtle)', minHeight: 38, cursor: 'text', opacity: disabled ? 0.6 : 1,
        }}>
        {visibleChips.map(f => (
          <span key={f.id} data-testid="folder-chip" style={{
            display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, padding: '2px 4px 2px 8px',
            minHeight: isPhone ? 28 : undefined,
            borderRadius: 6, background: 'rgba(var(--tint, 99,102,241),0.08)', border: '1px solid var(--line-indigo, #c7d2fe)', color: 'var(--ink-indigo, #3730a3)',
          }}>
            <Folder size={11} style={{ flexShrink: 0 }} />
            {f.name}
            {onRemove && (
              <button type="button" disabled={disabled} aria-label={`Remove from ${f.name}`}
                onClick={e => { e.stopPropagation(); onRemove(f.id) }}
                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: isPhone ? 8 : 2, margin: isPhone ? '-6px -4px -6px 0' : 0, display: 'flex', alignItems: 'center', color: 'inherit', opacity: 0.7 }}>
                <X size={11} />
              </button>
            )}
          </span>
        ))}
        {selected.length > maxChips && (
          <button type="button" data-testid="folder-chips-toggle" onClick={e => { e.stopPropagation(); setShowAll(v => !v) }}
            style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 12, color: 'var(--ink-accent, #6366f1)', padding: '2px 4px' }}>
            {showAll ? 'Show fewer' : `+${selected.length - maxChips} more`}
          </button>
        )}
        {phoneSheet ? (
          <span data-testid="folder-combobox-input" role="button" tabIndex={0}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!disabled) setSheetOpen(true) } }}
            style={{ flex: 1, minWidth: 80, fontSize: 16, color: 'var(--text-muted)' }}>
            {selected.length === 0 ? (onCreate ? placeholder : 'Search folders…') : 'Add another…'}
          </span>
        ) : (
          <input ref={inputRef} type="text" value={query} disabled={disabled || busy}
            onChange={e => { setQuery(e.target.value); setActive(-1); setError(''); openList() }}
            onFocus={openList} onKeyDown={handleKeyDown}
            placeholder={selected.length === 0 ? (onCreate ? placeholder : 'Search folders…') : ''}
            aria-label="Find or create a folder" data-testid="folder-combobox-input" autoComplete="off"
            style={{ border: 'none', background: 'transparent', outline: 'none', fontSize: 13, color: 'var(--text)', minWidth: 80, flex: 1 }} />
        )}
      </div>

      {!phoneSheet && listVisible && (alwaysOpen ? list : pos && createPortal(list, document.body))}
      {phoneSheet && sheetOpen && (
        <FolderPickerSheet folders={folders} selected={selected} excludeIds={excludeIds} onPick={onPick} onCreate={onCreate}
          onRemove={onRemove} onClose={() => setSheetOpen(false)} />
      )}

      {!phoneSheet && error && <p role="alert" style={{ fontSize: 12, color: 'var(--danger)', margin: '4px 0 0' }}>{error}</p>}
      {hint && !alwaysOpen && !phoneSheet && (
        <p style={{ fontSize: 11, color: 'var(--text-muted)', margin: '4px 0 0' }}>
          Type to search or create · Enter to add{selected.length > 0 && onRemove ? ' · × to remove' : ''}
        </p>
      )}
    </div>
  )
}
