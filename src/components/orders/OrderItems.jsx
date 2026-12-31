import { useState } from 'react'
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, Image, Plus, X } from 'lucide-react'
import Button from '../ui/Button.jsx'
import Modal from '../ui/Modal.jsx'
import SlidePanel from '../ui/SlidePanel.jsx'
import Toggle from '../ui/Toggle.jsx'
import ItemPhotos from './ItemPhotos.jsx'
import { SIGN_MAX } from './sign.js'
import { createInvoiceCatalogItem, getInvoiceCatalogItems, parseMoneyInput, updateInvoiceCatalogItem } from '../../utils/invoiceApi.js'
import { deleteFiles } from '../../utils/fileCleanup.js'
import { addOrderItem, orderImage, photoKeys, price, removeOrderItem, saveItemPhotos, sortOrderItems, updateOrderItem } from '../../utils/orderApi.js'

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

function EditItem({ row, rows, userId, onSaved, onClose }) {
  const [f, setF] = useState(() => {
    const photos = row.photos.map(p => ({ ...p, id: crypto.randomUUID() }))
    return {
      name: row.item.name, price: String(Number(row.item.default_unit_price)), blurb: row.blurb || '', photos,
      // photoId: the photo that comes to the front when a customer picks this choice.
      choices: row.choices.map(c => ({ ...c, key: crypto.randomUUID(), photoId: photos.find(p => p.key === c.photo)?.id })),
      sold_out: row.sold_out, on_sign: row.on_sign, deal_item_id: row.deal_item_id || '', deal_qty: row.deal_qty || 3,
    }
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = patch => setF(x => ({ ...x, ...patch }))
  const amount = parseMoneyInput(f.price)
  const others = rows.filter(r => r.id !== row.id && !r.choices.length)
  const single = others.find(r => r.id === f.deal_item_id)

  async function save() {
    const names = f.choices.map(c => c.name.trim()).filter(Boolean)
    if (!f.name.trim() || !(amount > 0)) return setError('Enter a name and a price.')
    if (new Set(names.map(n => n.toLowerCase())).size !== names.length) return setError('Two choices have the same name.')
    setSaving(true)
    setError('')
    let uploaded = []
    try {
      const saved = await saveItemPhotos(userId, f.photos)
      uploaded = saved.uploaded
      const c = row.item
      if (f.name.trim() !== c.name || amount !== Number(c.default_unit_price)) {
        await updateInvoiceCatalogItem(c.id, { name: f.name, description: c.description || '', defaultUnitPrice: amount, unitLabel: c.unit_label || '', taxableDefault: c.taxable_default })
      }
      await updateOrderItem(row.id, {
        blurb: f.blurb.trim() || null, photos: saved.photos, sold_out: f.sold_out, on_sign: f.on_sign,
        choices: f.choices.filter(x => x.name.trim()).map(x => {
          const photo = saved.photos[f.photos.findIndex(p => p.id === x.photoId)]?.key
          return { name: x.name.trim(), sold_out: !!x.sold_out, ...(photo && { photo }) }
        }),
        deal_item_id: f.deal_item_id || null, deal_qty: f.deal_item_id ? Number(f.deal_qty) || 2 : null,
      })
      uploaded = []
      const kept = photoKeys(saved.photos)
      await onSaved(photoKeys(row.photos).filter(k => !kept.includes(k)))
    } catch (err) {
      deleteFiles(uploaded)
      setError(/photo/.test(err.message) ? err.message : "Your changes couldn't be saved. Check your connection and try again.")
      setSaving(false)
    }
    return undefined
  }
  async function remove() {
    setSaving(true)
    try { await removeOrderItem(row.id); await onSaved(photoKeys(row.photos)) } catch { setError("That couldn't be removed. Try again."); setSaving(false) }
  }

  return (
    <SlidePanel title={row.item.name} onClose={onClose} testId="order-item-panel"
      footer={<><Button variant="ghost" disabled={saving} onClick={remove}>Take off the page</Button><Button disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</Button></>}>
      <div className="space-y-6">
        <div className="grid gap-3" style={{ gridTemplateColumns: 'minmax(0, 1fr) 110px' }}>
          <label className="text-sm font-medium" style={label}>Name<input value={f.name} maxLength={80} onChange={e => set({ name: e.target.value })} className="block w-full mt-1.5" style={fieldStyle} /></label>
          <label className="text-sm font-medium" style={label}>Price<input value={f.price} inputMode="decimal" onChange={e => set({ price: e.target.value })} className="block w-full mt-1.5" style={fieldStyle} /></label>
          <p className="text-xs" style={{ ...muted, margin: 0, gridColumn: '1 / -1' }}>Also changes the item in Account, Invoicing. Invoices already made stay as they are.</p>
        </div>
        <label className="block text-sm font-medium" style={label}>Short text<input value={f.blurb} maxLength={120} placeholder="Any three photos" onChange={e => set({ blurb: e.target.value })} className="block w-full mt-1.5" style={fieldStyle} /></label>
        <div><h3 className="text-sm font-medium" style={{ ...label, margin: '0 0 8px' }}>Photos</h3>
          <ItemPhotos photos={f.photos} onChange={make => setF(x => ({ ...x, photos: make(x.photos) }))}
            choices={f.choices.filter(c => c.name.trim())} onChoices={make => setF(x => ({ ...x, choices: make(x.choices) }))} />
        </div>
        <div>
          <h3 className="text-sm font-medium" style={{ ...label, margin: '0 0 4px' }}>Choices</h3>
          <p className="text-xs" style={{ ...muted, margin: '0 0 10px' }}>Such as colors or sizes. The customer has to pick one.</p>
          <div className="space-y-2">
            {f.choices.map((c, i) => (
              <div key={c.key} className="flex items-center gap-3">
                <input aria-label={`Choice ${i + 1}`} value={c.name} maxLength={40} autoFocus={!c.name} onChange={e => set({ choices: f.choices.map(x => (x.key === c.key ? { ...x, name: e.target.value } : x)) })} className="flex-1 min-w-0" style={fieldStyle} />
                <label className="flex items-center gap-1.5 text-sm" style={{ ...label, cursor: 'pointer' }}><input type="checkbox" checked={!!c.sold_out} onChange={e => set({ choices: f.choices.map(x => (x.key === c.key ? { ...x, sold_out: e.target.checked } : x)) })} style={{ accentColor: 'var(--accent)' }} />Sold out</label>
                <button type="button" aria-label={`Remove ${c.name || `choice ${i + 1}`}`} onClick={() => set({ choices: f.choices.filter(x => x.key !== c.key) })} className="flex items-center justify-center" style={{ width: 32, height: 36, background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}><X size={16} /></button>
              </div>
            ))}
            {f.choices.length < 20 && <Button variant="secondary" onClick={() => set({ choices: [...f.choices, { key: crypto.randomUUID(), name: '', sold_out: false }] })}><Plus size={15} />Add choice</Button>}
          </div>
        </div>
        {others.length > 0 && !f.choices.length && (
          <div>
            <h3 className="text-sm font-medium" style={{ ...label, margin: '0 0 4px' }}>Bundle</h3>
            <p className="text-xs" style={{ ...muted, margin: '0 0 10px' }}>When someone orders enough single items, the page offers this instead.</p>
            <div className="flex items-center gap-2">
              {f.deal_item_id && <><input aria-label="How many" type="number" min={2} max={50} value={f.deal_qty} onChange={e => set({ deal_qty: e.target.value })} style={{ ...fieldStyle, width: 70 }} /><span className="text-sm" style={label}>of</span></>}
              <select aria-label="Single item" value={f.deal_item_id} onChange={e => set({ deal_item_id: e.target.value })} className="flex-1 min-w-0" style={fieldStyle}>
                <option value="">Not a bundle</option>{others.map(r => <option key={r.id} value={r.id}>{r.item.name}</option>)}
              </select>
            </div>
            {single && amount > 0 && <p className="text-xs" style={{ ...muted, margin: '8px 0 0' }}>{amount < Number(single.item.default_unit_price) * f.deal_qty ? `${price(amount)} instead of ${price(Number(single.item.default_unit_price) * f.deal_qty)}.` : `That's not cheaper than ${price(Number(single.item.default_unit_price) * f.deal_qty)}, so it won't be offered.`}</p>}
          </div>
        )}
        <div className="space-y-4">
          <Toggle checked={f.sold_out} onChange={sold_out => set({ sold_out })} label="Sold out" description="Stays on the page, but can't be ordered" />
          <Toggle checked={f.on_sign} onChange={on_sign => set({ on_sign })} label="Show on the sign" />
        </div>
        {error && <p role="alert" className="text-sm" style={{ margin: 0, color: 'var(--danger)' }}>{error}</p>}
      </div>
    </SlidePanel>
  )
}

function Row({ row, onEdit, onVisible }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: row.id })
  const details = [row.blurb, row.choices.map(c => (c.sold_out ? `${c.name} (sold out)` : c.name)).join(', ')].filter(Boolean).join('. ')
  return (
    <li ref={setNodeRef} className="flex items-center gap-3 rounded-xl px-3 py-3" data-testid="order-setup-item"
      style={{ transform: CSS.Transform.toString(transform), transition, position: 'relative', zIndex: isDragging ? 1 : 0, background: 'var(--surface)', border: '1px solid var(--border)' }}>
      <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`Move ${row.item.name}`} className="flex items-center justify-center shrink-0" style={{ width: 28, height: 44, padding: 0, background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'grab', touchAction: 'none' }}><GripVertical size={16} /></button>
      <button type="button" onClick={onEdit} className="flex-1 min-w-0 flex items-center gap-3 text-left" style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', opacity: row.visible && row.item.active ? 1 : 0.55 }}>
        <span className="flex items-center justify-center shrink-0 rounded-lg overflow-hidden" style={{ width: 52, height: 52, background: 'var(--surface-raised)', color: 'var(--text-muted)' }}>{row.photos[0] ? <img src={orderImage(row.photos[0].key)} alt="" className="w-full h-full object-cover" /> : <Image size={18} />}</span>
        <span className="flex-1 min-w-0"><span className="block font-medium truncate" style={{ ...label, fontSize: 15 }}>{row.item.name}</span>
          <span className="block text-xs truncate" style={muted}>{!row.item.active ? 'Archived in your invoice items' : row.sold_out ? 'Sold out' : details}</span></span>
        <span className="font-semibold shrink-0" style={{ ...label, fontSize: 16 }}>{price(row.item.default_unit_price)}</span>
      </button>
      <span className="shrink-0"><Toggle checked={row.visible} onChange={onVisible} label={<span className="sr-only">Show {row.item.name}</span>} /></span>
    </li>
  )
}

export default function OrderItems({ rows, setRows, reload, userId, onOldPhotos, onError }) {
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(null)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))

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
  return (
    <div style={{ maxWidth: 760 }}>
      <div className="flex items-center gap-4 mb-4">
        <p className="flex-1 text-sm" style={{ ...muted, margin: 0 }}>What customers can order. Tap an item to add a photo or choices.</p>
        <Button onClick={() => setAdding(true)}><Plus size={15} />Add item</Button>
      </div>
      {!rows.length && <p className="text-sm text-center rounded-xl py-12" style={{ ...muted, border: '1px dashed var(--border-strong)' }}>Nothing here yet. Add your first item.</p>}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={rows.map(r => r.id)} strategy={verticalListSortingStrategy}>
          <ul className="flex flex-col gap-2.5" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
            {rows.map(r => <Row key={r.id} row={r} onEdit={() => setEditing(r.id)} onVisible={visible => change(rows.map(x => (x.id === r.id ? { ...x, visible } : x)), () => updateOrderItem(r.id, { visible }))} />)}
          </ul>
        </SortableContext>
      </DndContext>
      {signs > SIGN_MAX && <p className="text-xs mt-3" style={muted}>The sign has room for {SIGN_MAX} items, so it shows the first {SIGN_MAX}. The order page shows them all.</p>}
      {adding && <AddItem used={new Set(rows.map(r => r.catalog_item_id))} onClose={() => setAdding(false)}
        onAdd={async item => { const { id } = await addOrderItem({ catalog_item_id: item.id, sort_order: rows.length, blurb: item.description && item.description.length <= 60 ? item.description : null }); await reload(); setAdding(false); setEditing(id) }} />}
      {editRow && <EditItem key={editRow.id} row={editRow} rows={rows} userId={userId} onClose={() => setEditing(null)} onSaved={async old => { await reload(); setEditing(null); if (old.length) onOldPhotos(old) }} />}
    </div>
  )
}
