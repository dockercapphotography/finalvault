/**
 * PortalMenu — a self-contained context menu.
 *
 * Desktop: renders as a portal-positioned dropdown, unchanged from before --
 * auto-flips left/up when near viewport edges, closes on outside click,
 * Escape, and scroll.
 *
 * Mobile (< 768px): renders as a BottomSheet instead of a dropdown, since a
 * fixed-width dropdown can still run out of room to flip on a narrow
 * viewport. Items with a `children` submenu (e.g. "Move to Set", "Download"
 * -> Web Size/Original) don't expand inline -- tapping one closes the sheet
 * and opens a PickerModal (same reliable centered-modal pattern already
 * used for MovePickerModal's folder picker) with that item's children as
 * a flat option list.
 *
 * testId on an item and triggerTestId on the menu set data-testid on the
 * item's button (every layout) and on the trigger.
 *
 * mobileList: on phones show the items as a list (icon, label, a check
 * on the item with `selected: true`) instead of the tile grid -- for
 * pick-one menus such as a status, where the tiles have no icons.
 *
 * key: on an item when two items can have the same label.
 *
 * width: of the menu on a computer. heading: shown above the items there.
 *
 * Usage (unchanged):
 *   <PortalMenu trigger={<button>•••</button>} items={[
 *     { label: 'Download', icon: <Download size={13} />, onClick: () => {} },
 *     { label: 'Delete', icon: <Trash2 size={13} />, onClick: () => {}, danger: true },
 *     { type: 'divider' },
 *     { label: 'Move to Set', icon: <FolderInput size={13} />, children: [
 *       { label: 'Set A', onClick: () => {} },
 *     ]},
 *   ]} />
 */

import { useState, useRef, useEffect, useLayoutEffect, useCallback, cloneElement } from 'react'
import { createPortal } from 'react-dom'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import BottomSheet from '../layout/BottomSheet.jsx'
import PickerModal from './PickerModal.jsx'
import { Check } from 'lucide-react'

const MENU_WIDTH = 168
const ITEM_HEIGHT = 38
const DIVIDER_HEIGHT = 9
const PADDING = 8

function calcPosition(triggerRect, itemCount, dividers = 0, width = MENU_WIDTH, extra = 0) {
  const menuHeight = itemCount * ITEM_HEIGHT + dividers * DIVIDER_HEIGHT + 8 + extra
  const spaceBelow = window.innerHeight - triggerRect.bottom - PADDING
  const spaceRight = window.innerWidth - triggerRect.left - PADDING

  const left = spaceRight >= width
    ? triggerRect.left
    : Math.max(PADDING, triggerRect.right - width)

  const top = spaceBelow >= menuHeight
    ? triggerRect.bottom + 4
    : Math.max(PADDING, triggerRect.top - menuHeight - 4)

  return { top, left }
}

export default function PortalMenu({ trigger, items, triggerClassName, triggerStyle, triggerLabel, triggerTestId, mobileList = false, width = MENU_WIDTH, heading }) {
  const isDesktop = useMediaQuery('(min-width: 768px)')
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({ top: 0, left: 0 })
  const [submenuLeft, setSubmenuLeft] = useState(false)
  const [activeSubmenu, setActiveSubmenu] = useState(null)
  const [mobileSubmenuItem, setMobileSubmenuItem] = useState(null)
  const [confirmingItem, setConfirmingItem] = useState(null)
  // Resolved { title, message, confirmLabel, cancelLabel, onConfirm }
  // once an async confirm() function has finished loading -- null while
  // still loading (confirmingItem is truthy but this isn't yet).
  const [confirmData, setConfirmData] = useState(null)
  const [confirmLoading, setConfirmLoading] = useState(false)
  const confirmRequestRef = useRef(0)
  const triggerRef = useRef(null)
  const menuRef = useRef(null)

  const close = useCallback(() => {
    setOpen(false)
    setActiveSubmenu(null)
    setConfirmingItem(null)
    setConfirmData(null)
    setConfirmLoading(false)
    confirmRequestRef.current++
  }, [])

  useEffect(() => {
    if (!open || !isDesktop) return
    const onDown = (e) => {
      if (!menuRef.current?.contains(e.target) && !triggerRef.current?.contains(e.target)) close()
    }
    const onKey = (e) => { if (e.key === 'Escape') close() }
    const onScroll = (e) => { if (!menuRef.current?.contains(e.target)) close() }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open, isDesktop, close])

  // Keep the open menu inside the window. calcPosition places it from an
  // estimate of its size, but the "Are you sure?" step is wider (240px)
  // and taller than the menu, and a long label can wrap -- next to the
  // right or bottom edge (e.g. Delete favorites list in the favorites
  // panel) it ran off the page. After each change, measure the real box
  // and nudge it back in. Written to the element directly so it never
  // fights the position state; pos stays the starting point each time.
  useLayoutEffect(() => {
    const el = menuRef.current
    if (!open || !isDesktop || !el) return
    el.style.left = `${pos.left}px`
    el.style.top = `${pos.top}px`
    const rect = el.getBoundingClientRect()
    const maxLeft = window.innerWidth - PADDING - rect.width
    const maxTop = window.innerHeight - PADDING - rect.height
    if (rect.left > maxLeft) el.style.left = `${Math.max(PADDING, maxLeft)}px`
    if (rect.top > maxTop) el.style.top = `${Math.max(PADDING, maxTop)}px`
  }, [open, isDesktop, pos, confirmingItem, confirmData, confirmLoading, activeSubmenu])

  function handleTriggerClick(e) {
    e.stopPropagation()
    e.preventDefault()
    if (open) { close(); return }
    if (!isDesktop) { setOpen(true); return }
    const rect = triggerRef.current.getBoundingClientRect()
    const itemCount = items.filter(i => i.type !== 'divider').length
    const dividers = items.filter(i => i.type === 'divider').length
    const menuLeft = calcPosition(rect, itemCount, dividers, width, heading ? 54 : 0).left
    // Determine if submenus should open left (not enough space on right)
    setSubmenuLeft(menuLeft + width * 2 > window.innerWidth - PADDING)
    setPos(calcPosition(rect, itemCount, dividers, width, heading ? 54 : 0))
    setOpen(true)
  }

  function handleItemClick(e, item) {
    e.stopPropagation()
    if (item.children) {
      setActiveSubmenu(activeSubmenu === item.label ? null : item.label)
      return
    }
    if (item.confirm) {
      setConfirmingItem(item)
      if (typeof item.confirm === "function") {
        const requestId = ++confirmRequestRef.current
        setConfirmLoading(true)
        setConfirmData(null)
        Promise.resolve(item.confirm())
          .then(resolved => {
            if (confirmRequestRef.current !== requestId) return // stale/cancelled
            setConfirmData(resolved)
            setConfirmLoading(false)
          })
          .catch(err => {
            if (confirmRequestRef.current !== requestId) return
            console.error("PortalMenu: confirm() failed", err)
            setConfirmLoading(false)
            setConfirmingItem(null)
          })
      } else {
        setConfirmData(item.confirm)
      }
      return
    }
    item.onClick?.()
    close()
  }

  function handleMobileItemClick(item) {
    if (item.children) {
      // Close the sheet, then open the flat-list picker modal for this
      // item's children -- matches the existing MovePickerModal pattern
      // (a reliable centered modal) rather than a cramped inline flyout.
      setOpen(false)
      setMobileSubmenuItem(item)
      return
    }
    if (item.confirm) {
      // Swap this same open sheet's content to a confirm view, rather
      // than closing and showing a separate confirm UI elsewhere.
      setConfirmingItem(item)
      if (typeof item.confirm === 'function') {
        const requestId = ++confirmRequestRef.current
        setConfirmLoading(true)
        setConfirmData(null)
        Promise.resolve(item.confirm())
          .then(resolved => {
            if (confirmRequestRef.current !== requestId) return // stale/cancelled
            setConfirmData(resolved)
            setConfirmLoading(false)
          })
          .catch(err => {
            if (confirmRequestRef.current !== requestId) return
            console.error('PortalMenu: confirm() failed', err)
            setConfirmLoading(false)
            setConfirmingItem(null) // fall back to the item list
          })
      } else {
        setConfirmData(item.confirm)
      }
      return
    }
    item.onClick?.()
    close()
  }

  function handleCancelConfirm() {
    confirmRequestRef.current++ // invalidate any in-flight confirm() call
    setConfirmingItem(null)
    setConfirmData(null)
    setConfirmLoading(false)
  }

  function handleConfirm() {
    const data = confirmData
    close()
    data?.onConfirm?.()
  }

  const trigger_ = (
    <div
      ref={triggerRef}
      className={triggerClassName}
      style={triggerStyle}
      onClick={handleTriggerClick}
      role="button"
      tabIndex={0}
      aria-label={triggerLabel}
      data-testid={triggerTestId}
      aria-haspopup="menu"
      aria-expanded={open}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleTriggerClick(e) } }}
    >
      {trigger}
    </div>
  )

  if (!isDesktop) {
    const gridItems = items.filter(item => item.type !== 'divider')
    return (
      <>
        {trigger_}
        <BottomSheet open={open} onClose={close}>
          {confirmingItem && confirmLoading ? (
            <div className="flex items-center justify-center" style={{ padding: '32px 16px' }}>
              <div className="w-5 h-5 border-2 border-t-transparent rounded-full animate-spin" style={{ borderColor: 'var(--text-muted)', borderTopColor: 'transparent' }} />
            </div>
          ) : confirmingItem && confirmData ? (
            <div style={{ padding: '4px 16px 16px' }}>
              <p className="text-sm font-medium mb-1" style={{ color: confirmingItem.danger ? 'var(--danger)' : 'var(--text)' }}>
                {confirmData.title}
              </p>
              {confirmData.message && (
                <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>{confirmData.message}</p>
              )}
              <div className="flex gap-2">
                <button
                  onClick={handleConfirm}
                  className="flex-1 py-2.5 rounded-xl text-sm font-medium"
                  style={{
                    background: confirmingItem.danger ? 'var(--fill-danger, var(--danger))' : 'var(--fill-pop, var(--text))',
                    color: '#fff', border: 'none', cursor: 'pointer',
                  }}>
                  {confirmData.confirmLabel || 'Confirm'}
                </button>
                <button
                  onClick={handleCancelConfirm}
                  className="flex-1 py-2.5 rounded-xl text-sm"
                  style={{ background: 'var(--surface-raised)', color: 'var(--text-muted)', border: '1px solid var(--border)', cursor: 'pointer' }}>
                  {confirmData.cancelLabel || 'Cancel'}
                </button>
              </div>
            </div>
          ) : mobileList ? (
            <div role="menu" style={{ padding: '0 12px 16px' }}>
              {heading && <div style={{ padding: '0 12px 8px' }}>{heading}</div>}
              {gridItems.map(item => (
                <button
                  key={item.key || item.label}
                  role="menuitemradio"
                  aria-checked={!!item.selected}
                  onClick={() => handleMobileItemClick(item)}
                  data-testid={item.testId}
                  className="w-full flex items-center gap-3 px-3 rounded-xl text-left"
                  style={{
                    height: 48,
                    background: item.selected ? 'var(--bg-subtle)' : 'transparent',
                    border: 'none', cursor: 'pointer',
                    color: item.danger ? 'var(--danger)' : 'var(--text)',
                  }}
                >
                  {item.icon && <span className="flex items-center justify-center" style={{ width: 18 }}>{item.icon}</span>}
                  <span className="flex-1 text-[15px]" style={{ fontWeight: item.selected ? 600 : 500 }}>{item.label}</span>
                  {item.selected && <Check size={18} style={{ color: 'var(--accent-ink, var(--accent))' }} />}
                </button>
              ))}
            </div>
          ) : gridItems.length === 1 ? (
            <div style={{ padding: '4px 16px 16px' }}>
              <button
                onClick={() => handleMobileItemClick(gridItems[0])}
                data-testid={gridItems[0].testId}
                className="w-full flex items-center gap-3 py-3.5 px-4 rounded-xl"
                style={{
                  background: gridItems[0].danger ? 'var(--danger-subtle)' : 'var(--bg-subtle)',
                  border: '1px solid var(--border)', cursor: 'pointer',
                }}
              >
                {gridItems[0].icon && cloneElement(gridItems[0].icon, { size: 18, style: { color: gridItems[0].danger ? 'var(--danger)' : 'var(--text)' } })}
                <span className="text-sm font-medium" style={{ color: gridItems[0].danger ? 'var(--danger)' : 'var(--text)' }}>{gridItems[0].label}</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-3" style={{ padding: '4px 16px 16px' }}>
              {gridItems.map(item => (
                <button
                  key={item.label}
                  onClick={() => handleMobileItemClick(item)}
                  data-testid={item.testId}
                  className="flex flex-col items-center gap-2 py-4 rounded-xl"
                  style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border)', cursor: 'pointer' }}
                >
                  {item.icon && cloneElement(item.icon, { size: 22, style: { color: item.danger ? 'var(--danger)' : 'var(--text)' } })}
                  <span className="text-xs font-medium text-center" style={{ color: item.danger ? 'var(--danger)' : 'var(--text-muted)' }}>{item.label}</span>
                </button>
              ))}
            </div>
          )}
        </BottomSheet>
        <PickerModal
          open={!!mobileSubmenuItem}
          onClose={() => setMobileSubmenuItem(null)}
          title={mobileSubmenuItem?.label}
          options={mobileSubmenuItem?.children ?? []}
        />
      </>
    )
  }

  return (
    <>
      {trigger_}

      {open && createPortal(
        <div
          ref={menuRef}
          style={{
            position: 'fixed',
            top: pos.top,
            left: pos.left,
            width: confirmingItem ? Math.max(240, width) : width,
            zIndex: 9999,
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: 12,
            boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
            // A long list scrolls. A submenu opens beside the menu, so it can't.
            ...(items.some(i => i.children) ? { overflow: 'visible' } : { overflowY: 'auto', maxHeight: `calc(100vh - ${PADDING * 2}px)` }),
          }}
          onClick={e => e.stopPropagation()}
        >
          {heading && !confirmingItem && <div style={{ padding: '10px 12px 4px' }}>{heading}</div>}
          {confirmingItem ? (
            confirmLoading ? (
              <div className="flex items-center justify-center" style={{ padding: '20px 14px' }}>
                <div className="w-4 h-4 border-2 border-t-transparent rounded-full animate-spin" style={{ borderColor: 'var(--text-muted)', borderTopColor: 'transparent' }} />
              </div>
            ) : confirmData ? (
              <div style={{ padding: '12px 14px' }}>
                <p className="text-sm font-medium mb-1" style={{ color: confirmingItem.danger ? 'var(--danger)' : 'var(--text)', overflowWrap: 'anywhere' }}>
                  {confirmData.title}
                </p>
                {confirmData.message && (
                  <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>{confirmData.message}</p>
                )}
                <div className="flex gap-2">
                  <button
                    onClick={handleConfirm}
                    className="flex-1 py-2 rounded-lg text-xs font-medium"
                    style={{ background: confirmingItem.danger ? 'var(--fill-danger, var(--danger))' : 'var(--fill-pop, var(--text))', color: '#fff', border: 'none', cursor: 'pointer' }}>
                    {confirmData.confirmLabel || 'Confirm'}
                  </button>
                  <button
                    onClick={handleCancelConfirm}
                    className="flex-1 py-2 rounded-lg text-xs"
                    style={{ background: 'var(--surface-raised)', color: 'var(--text-muted)', border: '1px solid var(--border)', cursor: 'pointer' }}>
                    {confirmData.cancelLabel || 'Cancel'}
                  </button>
                </div>
              </div>
            ) : null
          ) : items.map((item, i) => {
            if (item.type === 'divider') {
              return <div key={i} style={{ borderTop: '1px solid var(--border)', margin: '2px 0' }} />
            }

            const isActive = activeSubmenu === item.label
            const isFirst = i === 0
            const isLast = i === items.length - 1

            return (
              <div key={item.key || item.label} className="relative">
                <button
                  onClick={e => handleItemClick(e, item)}
                  data-testid={item.testId}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm text-left"
                  style={{
                    color: item.danger ? 'var(--danger)' : 'var(--text)',
                    background: isActive ? 'var(--surface-raised)' : 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    borderRadius: isFirst ? '10px 10px 0 0' : isLast ? '0 0 10px 10px' : 0,
                  }}
                  onMouseEnter={e => e.currentTarget.style.background = item.danger ? 'var(--danger-subtle)' : 'var(--surface-raised)'}
                  onMouseLeave={e => e.currentTarget.style.background = isActive ? 'var(--surface-raised)' : 'transparent'}
                >
                  {item.icon && (
                    <span style={{ color: item.danger ? 'var(--danger)' : 'var(--text-muted)', display: 'flex' }}>
                      {item.icon}
                    </span>
                  )}
                  <span className="flex-1" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{item.label}</span>
                </button>

                {/* Submenu — opens right by default, left when near right edge */}
                {item.children && isActive && (
                  <div
                    style={{
                      position: 'absolute',
                      top: 0,
                      ...(submenuLeft
                        ? { right: '100%', marginRight: 4 }
                        : { left: '100%', marginLeft: 4 }),
                      width,
                      background: 'var(--surface)',
                      border: '1px solid var(--border)',
                      borderRadius: 12,
                      boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
                      zIndex: 10000,
                      overflow: 'hidden',
                    }}
                    onClick={e => e.stopPropagation()}
                  >
                    {item.children.map((child) => (
                      <button
                        key={child.label}
                        onClick={e => { e.stopPropagation(); child.onClick?.(); close() }}
                        className="w-full flex items-center px-3 py-2.5 text-sm text-left truncate"
                        style={{
                          color: 'var(--text)',
                          background: 'transparent',
                          border: 'none',
                          cursor: 'pointer',
                        }}
                        onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-raised)'}
                        onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                      >
                        {child.icon && (
                          <span style={{ marginRight: 8, display: 'flex', color: 'var(--text-muted)' }}>
                            {child.icon}
                          </span>
                        )}
                        {child.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>,
        document.body
      )}
    </>
  )
}
