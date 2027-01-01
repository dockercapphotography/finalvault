import { useEffect, useState } from 'react'
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, Image, Plus } from 'lucide-react'
import Button from '../ui/Button.jsx'
import Modal from '../ui/Modal.jsx'
import Toggle from '../ui/Toggle.jsx'
import EditItem from './EditItem.jsx'
import { SIGN_MAX } from './sign.js'
import { createInvoiceCatalogItem, getInvoiceCatalogItems, parseMoneyInput } from '../../utils/invoiceApi.js'
import { addOrderItem, orderImage, price, sortOrderItems, updateOrderItem } from '../../utils/orderApi.js'
import { BOTTOM_INSET } from '../../utils/bottomInset.js'

// Order page setup, Items: what customers can order. Name and price are the
// invoice item's own; photo, short text and choices belong to the order page.

const label = { color: 'var(--text)' }
const muted = { color: 'var(--text-secondary)' }
const fieldStyle = { height: 38, boxSizing: 'border-box', padding: '0 12px', borderRadius: 8, fontSize: 14, background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border-strong)' }

function AddItem({ used, onAdd, onClose }) {
  const [catalog, setCatalog] = useState(null)
  const [query, setQuery] = useState('')
  const [fresh, setFresh] = useState({ name: '', price: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [asked, setAsked] = useState(false)
  if (!asked) {
    setAsked(true)
    getInvoiceCatalogItems().then(list => setCatalog(list.filter(i => i.active && !used.has(i.id)))).catch(() => setError("Your invoice items couldn't be loaded."))
  }
  const amount = parseMoneyInput(fresh.price)

  async function add(getItem) {
    setBusy(true)
    setError('')
    try { await onAdd(await getItem()) } catch { setError("That couldn't be added. Check your connection and try again."); setBusy(false) }
  }
  const shown = (catalog || []).filter(i => i.name.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <Modal title="Add an item" onClose={onClose}>
      <div className="space-y-5">
        <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); if (fresh.name.trim() && amount > 0) add(() => createInvoiceCatalogItem({ name: fresh.name, description: '', defaultUnitPrice: amount, unitLabel: '', taxableDefault: false })) }}>
          <label className="flex-1 text-sm font-medium" style={{ ...label, minWidth: 160 }}>New item<input value={fresh.name} maxLength={80} placeholder="Three edits" onChange={e => setFresh(f => ({ ...f, name: e.target.value }))} className="block w-full mt-1.5" style={fieldStyle} /></label>
          <label className="text-sm font-medium" style={label}>Price<input value={fresh.price} inputMode="decimal" placeholder="15" onChange={e => setFresh(f => ({ ...f, price: e.target.value }))} className="block mt-1.5" style={{ ...fieldStyle, width: 90 }} /></label>
          <Button type="submit" disabled={busy || !fresh.name.trim() || !(amount > 0)}><Plus size={15} />Add</Button>
        </form>
        <div>
          <h3 className="text-sm font-medium" style={{ ...label, margin: '0 0 8px' }}>Or use one of your invoice items</h3>
          {catalog?.length > 6 && <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search" aria-label="Search invoice items" className="w-full mb-2" style={fieldStyle} />}
          {error && <p role="alert" className="text-sm" style={{ color: 'var(--danger)' }}>{error}</p>}
          <ul className="overflow-y-auto" style={{ margin: 0, padding: 0, listStyle: 'none', maxHeight: 300 }}>
            {shown.map(i => (
              <li key={i.id} className="flex items-center gap-3 py-2" style={{ borderTop: '1px solid var(--border)' }}>
                <span className="flex-1 min-w-0 text-sm truncate" style={label}>{i.name}</span>
                <span className="text-sm" style={muted}>{price(i.default_unit_price)}</span>
                <Button size="sm" variant="secondary" disabled={busy || !(Number(i.default_unit_price) > 0)} onClick={() => add(() => i)}>Add<span className="sr-only"> {i.name}</span></Button>
              </li>
            ))}
          </ul>
          {catalog && !shown.length && <p className="text-sm" style={{ ...muted, margin: 0 }}>{query ? 'No invoice items match.' : 'All your invoice items are already here.'}</p>}
        </div>
      </div>
    </Modal>
  )
}

function Row({ row, phone, onEdit, onVisible }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: row.id })
  const details = [row.blurb, row.choices.map(c => (c.sold_out ? `${c.name} (sold out)` : c.name)).join(', ')].filter(Boolean).join('. ')
  return (
    <li ref={setNodeRef} className="flex items-center gap-1" data-testid="order-setup-item"
      style={{ transform: CSS.Transform.toString(transform), transition, position: 'relative', zIndex: isDragging ? 1 : 0, padding: phone ? '12px 16px 12px 6px' : '8px 20px 8px 6px', background: 'var(--surface)', borderBottom: '1px solid var(--border)', boxShadow: isDragging ? '0 4px 14px rgba(0,0,0,0.18)' : 'none' }}>
      <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`Move ${row.item.name}`} className="flex items-center justify-center shrink-0" style={{ width: phone ? 32 : 24, height: 44, padding: 0, background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'grab', touchAction: 'none' }}><GripVertical size={16} /></button>
      <button type="button" onClick={onEdit} className="flex-1 min-w-0 flex items-center gap-3 text-left" data-testid="order-item-edit" style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', opacity: row.visible && row.item.active ? 1 : 0.55 }}>
        <span className="flex items-center justify-center shrink-0 rounded-lg overflow-hidden" style={{ width: phone ? 52 : 42, height: phone ? 52 : 42, background: 'var(--surface-raised)', color: 'var(--text-muted)' }}>{row.photos[0] ? <img src={orderImage(row.photos[0].key)} alt="" className="w-full h-full object-cover" /> : <Image size={18} />}</span>
        <span className="flex-1 min-w-0"><span className="block font-medium truncate" style={{ ...label, fontSize: phone ? 16 : 14 }}>{row.item.name}</span>
          <span className="block text-xs truncate" style={muted}>{!row.item.active ? 'Archived in your invoice items' : row.sold_out ? 'Sold out' : details}</span></span>
        <span className="font-semibold shrink-0" style={{ ...label, fontSize: phone ? 16 : 14 }}>{price(row.item.default_unit_price)}</span>
      </button>
      <span className="shrink-0 ml-3"><Toggle checked={row.visible} onChange={onVisible} label={<span className="sr-only">Show {row.item.name}</span>} /></span>
    </li>
  )
}

export default function OrderItems({ rows, setRows, reload, userId, editing, onEdit, onDraft, onOldPhotos, onError, phone }) {
  const [adding, setAdding] = useState(false)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))
  // Gone when the page is left with an item open.
  useEffect(() => () => onEdit(null), [onEdit])

  // Shows the change at once, and puts it back when it can't be saved.
  async function change(next, run) {
    const before = rows
    setRows(next)
    try { await run() } catch { setRows(before); onError("That couldn't be saved. Check your connection and try again.") }
  }
  function onDragEnd({ active, over }) {
    if (!over || active.id === over.id) return
    const next = arrayMove(rows, rows.findIndex(r => r.id === active.id), rows.findIndex(r => r.id === over.id))
    change(next, () => sortOrderItems(next.map(r => r.id)))
  }
  const signs = rows.filter(r => r.visible && r.on_sign && r.item.active).length
  const editRow = rows.find(r => r.id === editing)
  const modal = adding && <AddItem used={new Set(rows.map(r => r.catalog_item_id))} onClose={() => setAdding(false)}
    onAdd={async item => { const { id } = await addOrderItem({ catalog_item_id: item.id, sort_order: Math.max(-1, ...rows.map(r => r.sort_order)) + 1, blurb: item.description && item.description.length <= 60 ? item.description : null }); await reload(); setAdding(false); onEdit(id) }} />

  if (editRow) {
    return <EditItem key={editRow.id} row={editRow} rows={rows} userId={userId} onDraft={onDraft} onClose={() => onEdit(null)} onOldPhotos={onOldPhotos} onError={onError}
      onSaved={row => setRows(list => list.map(r => (r.id === row.id ? { ...r, ...row } : r)))} onRemoved={async () => { await reload(); onEdit(null) }} />
  }
  return (
    <>
      {!phone && (
        <div className="flex items-center justify-between gap-3 px-5 py-3" style={{ borderBottom: '1px solid var(--border)' }}>
          <h2 className="text-sm font-semibold" style={{ ...label, margin: 0 }}>What customers can order</h2>
          <Button size="sm" variant="secondary" onClick={() => setAdding(true)}><Plus size={14} />Add item</Button>
        </div>
      )}
      {!rows.length && <p className="text-sm text-center px-5 py-12" style={{ ...muted, margin: 0 }}>Nothing here yet. Add your first item.</p>}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={rows.map(r => r.id)} strategy={verticalListSortingStrategy}>
          <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
            {rows.map(r => <Row key={r.id} row={r} phone={phone} onEdit={() => onEdit(r.id)} onVisible={visible => change(rows.map(x => (x.id === r.id ? { ...x, visible } : x)), () => updateOrderItem(r.id, { visible }))} />)}
          </ul>
        </SortableContext>
      </DndContext>
      {rows.length > 0 && <p className="text-xs px-5 py-3" style={{ ...muted, margin: 0 }}>{phone ? 'Tap' : 'Click'} an item to change its price, photos or choices.{signs > SIGN_MAX && ` The sign has room for ${SIGN_MAX} items, so it shows the first ${SIGN_MAX}. The order page shows them all.`}</p>}
      {phone && <div className="sticky bottom-0 mt-auto px-4 pt-3" style={{ paddingBottom: `calc(16px + ${BOTTOM_INSET})`, background: 'var(--surface)', borderTop: '1px solid var(--border)' }}><Button size="lg" className="w-full" onClick={() => setAdding(true)}><Plus size={16} />Add item</Button></div>}
      {modal}
    </>
  )
}
