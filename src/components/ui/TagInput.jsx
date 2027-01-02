import { useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import PickerSheet from './PickerSheet.jsx'
import { X, Tag, Plus, Check } from 'lucide-react'
import { similarExisting } from '../../utils/poseTagTidy.js'

// floating: the suggestion list floats over the page (opening upward when
// there is no room below) instead of sitting inside the box around the field.
// Use it where the field is inside a dialog or panel that scrolls, so the
// list can't run off the bottom of it. On a phone a floating field opens the
// slide-up sheet every other picker uses instead (TagPickerSheet below).
function TagPickerSheet({ value, onChange, allTags, onClose, suggestSimilar }) {
  const [query, setQuery] = useState('')
  const [similar, setSimilar] = useState(null) // { tag, options }
  const normalized = query.trim().toLowerCase()
  const suggestions = allTags.filter(t => t.toLowerCase().includes(normalized) && !value.includes(t)).slice(0, 60)
  const showCreate = normalized && !allTags.some(t => t.toLowerCase() === normalized) && !value.includes(normalized)
  function add(tag) {
    const clean = tag.trim().toLowerCase()
    if (!clean || value.includes(clean)) return
    onChange([...value, clean])
    setQuery('')
    setSimilar(null)
  }
  // A new tag that looks like one you already have: ask first.
  function addChecked(tag) {
    const clean = tag.trim().toLowerCase()
    if (!clean || value.includes(clean)) return
    if (suggestSimilar && !allTags.some(t => t.toLowerCase() === clean)) {
      const options = similarExisting(clean, allTags.filter(t => !value.includes(t)))
      if (options.length) { setSimilar({ tag: clean, options }); return }
    }
    add(clean)
  }
  const rows = similar ? [
    ...similar.options.map(o => ({ key: `use-${o}`, label: `Use "${o}" instead`, icon: Check, accent: true, onClick: () => add(o) })),
    { key: '__keep', label: `Keep "${similar.tag}" as a new tag`, icon: Plus, onClick: () => add(similar.tag) },
  ] : [
    ...suggestions.map(t => ({ key: t, label: t, icon: Tag, onClick: () => add(t) })),
    ...(showCreate ? [{ key: '__create', label: `Create "${normalized}"`, icon: Plus, accent: true, onClick: () => addChecked(normalized) }] : []),
  ]
  return (
    <PickerSheet title={similar ? `"${similar.tag}" looks like a tag you have` : 'Add tags'} query={query}
      onQuery={q => { setQuery(q); setSimilar(null) }} onEnter={() => addChecked(query)}
      searchPlaceholder="Search, or type a new tag…" rows={rows}
      emptyText={normalized ? 'Nothing matches.' : 'No other tags.'} onClose={onClose}
      chips={value.map(t => ({ key: t, label: t, icon: Tag, variant: 'tag', onRemove: () => onChange(value.filter(x => x !== t)) }))} />
  )
}

export default function TagInput({ value = [], onChange, allTags = [], placeholder = 'Add tag...', tagColors = {}, floating = false, suggestSimilar = false }) {
  const [input, setInput] = useState('')
  const [similar, setSimilar] = useState(null) // { tag, options }: a new tag that looks like one you have
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const inputRef = useRef(null)
  const containerRef = useRef(null)
  const listRef = useRef(null)
  const [pos, setPos] = useState(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  // With `floating` (the pose screens) the text is 16px on phones, the same
  // as the folder field beside it, which also stops iPhone zooming in.
  const isPhone = useMediaQuery('(max-width: 767px)')
  const phoneSheet = floating && isPhone

  function place() {
    if (!floating || !containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    const below = window.innerHeight - rect.bottom
    const up = below < 200 && rect.top > below
    setPos({
      left: rect.left, width: rect.width,
      maxH: Math.max(120, Math.min(220, (up ? rect.top : below) - 16)),
      ...(up ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
    })
  }

  const normalized = input.trim().toLowerCase()
  const suggestions = allTags
    .filter(t => t.toLowerCase().includes(normalized) && !value.includes(t))
    .slice(0, 6)
  const showCreate = normalized && !allTags.some(t => t.toLowerCase() === normalized) && !value.includes(normalized)
  const dropdownItems = showCreate ? [...suggestions, { create: true, label: normalized }] : suggestions

  // suggestSimilar (the pose screens): a tag that isn't on your list yet but
  // looks like one that is gets a "use this one?" question before it is added.
  function tryAddTag(tag) {
    const clean = tag.trim().toLowerCase()
    if (!clean || value.includes(clean)) return
    if (suggestSimilar && !allTags.some(t => t.toLowerCase() === clean)) {
      const options = similarExisting(clean, allTags.filter(t => !value.includes(t)))
      if (options.length) { setSimilar({ tag: clean, options }); setOpen(false); return }
    }
    addTag(clean)
  }

  function addTag(tag) {
    const clean = tag.trim().toLowerCase()
    if (!clean || value.includes(clean)) return
    onChange([...value, clean])
    setSimilar(null)
    setInput('')
    setActiveIndex(-1)
    // Deliberately NOT closing the dropdown here -- matches
    // GallerySettings.jsx's own tag picker, which stays open after each
    // selection so multiple tags can be added in a row. Closing it (even
    // paired with a re-focus call) doesn't actually reopen it: the
    // dropdown's onMouseDown handlers already preventDefault, so the
    // input never truly loses focus during the click, and a .focus()
    // call on an already-focused element is a no-op in the browser --
    // no focus event fires, so open never flips back to true on its own.
    inputRef.current?.focus()
  }

  function removeTag(tag) {
    onChange(value.filter(t => t !== tag))
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      if (activeIndex >= 0 && dropdownItems[activeIndex]) {
        const item = dropdownItems[activeIndex]
        if (item.create) tryAddTag(item.label); else addTag(item)
      } else if (input.trim()) {
        tryAddTag(input.trim())
      }
    } else if (e.key === 'Backspace' && !input && value.length > 0) {
      removeTag(value[value.length - 1])
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIndex(i => Math.min(i + 1, dropdownItems.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIndex(i => Math.max(i - 1, -1))
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  useEffect(() => {
    function handleOutside(e) {
      // composedPath() captures the click's original DOM path at the
      // moment it was dispatched -- unlike contains(e.target), it's not
      // affected by the clicked element being removed from the DOM by a
      // re-render that the click itself triggered (e.g. a tag being
      // added and disappearing from the suggestion list).
      const path = e.composedPath ? e.composedPath() : [e.target]
      if (containerRef.current && !path.includes(containerRef.current) && !(listRef.current && path.includes(listRef.current))) setOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [])

  useEffect(() => {
    if (!floating || !open) return
    const move = () => place()
    window.addEventListener('scroll', move, true)
    window.addEventListener('resize', move)
    return () => {
      window.removeEventListener('scroll', move, true)
      window.removeEventListener('resize', move)
    }
  // place only reads the field's position
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [floating, open])

  const wrapList = node => (floating ? createPortal(node, document.body) : node)

  return (
    <div ref={containerRef} style={{ position: 'relative' }}>
      <div
        onClick={() => (phoneSheet ? setSheetOpen(true) : inputRef.current?.focus())}
        style={{
          display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center',
          border: '1px solid var(--border)', borderRadius: 8, padding: '6px 10px',
          background: 'var(--bg-subtle)', minHeight: 38, cursor: 'text',
        }}
      >
        {value.map(tag => {
          const color = tagColors[tag] || 'var(--ink-accent, #6366f1)'
          return (
            <span key={tag} style={{
              display: 'inline-flex', alignItems: 'center', gap: 3,
              background: `color-mix(in srgb, ${color} 13.3%, transparent)`, color: color,
              fontSize: 12, padding: '2px 8px', borderRadius: 20,
              border: `0.5px solid ${color}44`,
            }}>
              {tag}
              <button
                onClick={e => { e.stopPropagation(); removeTag(tag) }}
                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: phoneSheet ? 8 : 0, margin: phoneSheet ? -8 : 0,
                  display: 'flex', alignItems: 'center', color: 'inherit', opacity: 0.7 }}>
                <X size={10} />
              </button>
            </span>
          )
        })}
        {phoneSheet ? (
          <span role="button" tabIndex={0} data-testid="tag-input-open"
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSheetOpen(true) } }}
            style={{ flex: 1, minWidth: 80, fontSize: 16, color: 'var(--text-muted)' }}>
            {value.length === 0 ? placeholder : 'Add another…'}
          </span>
        ) : (
        <input
          ref={inputRef}
          value={input}
          onChange={e => { setInput(e.target.value); setSimilar(null); setOpen(true); setActiveIndex(-1); place() }}
          onFocus={() => { setOpen(true); place() }}
          onKeyDown={handleKeyDown}
          placeholder={value.length === 0 ? placeholder : ''}
          style={{
            border: 'none', background: 'transparent', outline: 'none',
            fontSize: floating && isPhone ? 16 : 13, color: 'var(--text)', minWidth: 80, flex: 1,
          }}
        />
        )}
      </div>

      {phoneSheet && sheetOpen && (
        <TagPickerSheet value={value} onChange={onChange} allTags={allTags} suggestSimilar={suggestSimilar} onClose={() => setSheetOpen(false)} />
      )}

      {!phoneSheet && open && dropdownItems.length > 0 && (!floating || pos) && wrapList(
        <div ref={listRef} style={floating ? {
          position: 'fixed', zIndex: 9999, ...pos, maxHeight: pos.maxH,
          background: 'var(--surface)', border: '1px solid var(--border)',
          borderRadius: 8, overflowY: 'auto', boxShadow: '0 8px 32px rgba(0,0,0,0.18)',
        } : {
          position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 50,
          background: 'var(--surface)', border: '1px solid var(--border)',
          borderRadius: 8, marginTop: 3, overflow: 'hidden',
          boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
          maxHeight: 220, overflowY: 'auto',
        }}>
          {dropdownItems.map((item, i) => {
            const isCreate = item?.create
            const label = isCreate ? item.label : item
            const dotColor = !isCreate && tagColors[item]
            return (
              <button
                key={isCreate ? '__create__' : item}
                onMouseDown={e => { e.preventDefault(); if (isCreate) tryAddTag(label); else addTag(label) }}
                style={{
                  width: '100%', display: 'flex', alignItems: 'center', gap: 8,
                  padding: '8px 12px', background: i === activeIndex ? 'var(--surface-raised)' : 'transparent',
                  border: 'none', borderBottom: i < dropdownItems.length - 1 ? '1px solid var(--border)' : 'none',
                  cursor: 'pointer', textAlign: 'left', fontSize: 13,
                  color: isCreate ? 'var(--ink-accent, #6366f1)' : 'var(--text)',
                }}>
                {isCreate
                  ? <><span style={{ fontSize: 15, lineHeight: 1 }}>+</span> Create "{label}"</>
                  : dotColor
                    ? <><span style={{ width: 8, height: 8, borderRadius: '50%', background: dotColor, display: 'inline-block', flexShrink: 0 }} /> {label}</>
                    : <><Tag size={11} style={{ color: 'var(--text-muted)', flexShrink: 0 }} /> {label}</>
                }
              </button>
            )
          })}
        </div>
      )}
      {!phoneSheet && similar && (
        <div data-testid="tag-similar" style={{
          marginTop: 6, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--line-indigo, #c7d2fe)',
          background: 'rgba(var(--tint, 99,102,241),0.08)', fontSize: 13, color: 'var(--text)',
        }}>
          <p style={{ margin: '0 0 6px' }}>“{similar.tag}” looks like {similar.options.length === 1 ? 'a tag you already have' : 'tags you already have'}. Use {similar.options.length === 1 ? 'that one' : 'one of them'} instead?</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {similar.options.map(o => (
              <button key={o} type="button" data-testid="tag-similar-use" onClick={() => { addTag(o); inputRef.current?.focus() }}
                style={{ minHeight: 34, padding: '4px 12px', borderRadius: 8, border: '1px solid #6366f1', background: '#6366f1', color: '#fff', fontSize: 13, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Check size={12} />Use “{o}”
              </button>
            ))}
            <button type="button" data-testid="tag-similar-keep" onClick={() => { addTag(similar.tag); inputRef.current?.focus() }}
              style={{ minHeight: 34, padding: '4px 12px', borderRadius: 8, border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text)', fontSize: 13, cursor: 'pointer' }}>
              Keep “{similar.tag}” as new
            </button>
          </div>
        </div>
      )}
      {!phoneSheet && !similar && (
        <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
          Type to search or create · Enter or comma to add · Backspace to remove
        </p>
      )}
    </div>
  )
}
