import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Plus, X } from 'lucide-react'
import Button from '../ui/Button.jsx'
import Toggle from '../ui/Toggle.jsx'
import { fieldStyle, IconButton, PanelSection } from '../tools/controls.jsx'
import ItemPhotos from './ItemPhotos.jsx'
import SavedField from './SavedField.jsx'
import { parseMoneyInput, updateInvoiceCatalogItem } from '../../utils/invoiceApi.js'
import { deleteFiles } from '../../utils/fileCleanup.js'
import { photoKeys, price, removeOrderItem, saveItemPhotos, updateOrderItem } from '../../utils/orderApi.js'

// Order page setup, one item. Everything saves by itself: text when you leave
// the field, photos once they rest, the rest right away.
//
//   onDraft(row) : the item as it looks now, for the preview; null when done
//   onSaved(row) : what is saved now

const text = { color: 'var(--text)' }
const muted = { margin: 0, color: 'var(--text-secondary)' }
const label = 'flex flex-col gap-1.5 text-sm'
const REST = 1000

export default function EditItem({ row, rows, userId, onDraft, onSaved, onRemoved, onOldPhotos, onError, onClose }) {
  const [f, setF] = useState(() => {
    const photos = row.photos.map(p => ({ ...p, id: crypto.randomUUID() }))
    return {
      name: row.item.name, price: Number(row.item.default_unit_price), blurb: row.blurb || '', photos,
      // photoId: the photo that comes to the front when a customer picks this choice.
      choices: row.choices.map(c => ({ ...c, key: crypto.randomUUID(), photoId: photos.find(p => p.key === c.photo)?.id })),
      sold_out: row.sold_out, on_sign: row.on_sign, deal_item_id: row.deal_item_id || '', deal_qty: row.deal_qty || 3,
    }
  })
  const [typing, setTyping] = useState({})
  const [state, setState] = useState('') // '', saving, saved, error
  const live = useRef({ f, row, chain: Promise.resolve(), timer: null, closed: false }).current
  useEffect(() => { live.f = f })

  const names = f.choices.map(c => c.name.trim().toLowerCase()).filter(Boolean)
  const twice = new Set(names).size !== names.length
  const others = rows.filter(r => r.id !== row.id && !r.choices.length)
  const single = others.find(r => r.id === f.deal_item_id)

  // The row as the database has it, apart from photos that aren't uploaded yet.
  const rowOf = (x, photos) => ({
    id: row.id, blurb: x.blurb.trim() || null, sold_out: x.sold_out, on_sign: x.on_sign, photos,
    choices: x.choices.filter(c => c.name.trim()).map(c => {
      const photo = photos.find(p => p.id === c.photoId)?.key
      return { name: c.name.trim(), sold_out: !!c.sold_out, ...(photo && { photo }) }
    }),
    deal_item_id: x.deal_item_id || null, deal_qty: x.deal_item_id ? Number(x.deal_qty) || 2 : null,
  })
  useEffect(() => {
    const now = { ...f, ...typing }
    onDraft({ ...rowOf(now, f.photos.filter(p => p.key)), item: { ...live.row.item, name: now.name.trim() || f.name, default_unit_price: now.price } })
  }, [f, typing]) // eslint-disable-line react-hooks/exhaustive-deps

  async function write() {
    const x = live.f, before = live.row
    const all = x.choices.map(c => c.name.trim().toLowerCase()).filter(Boolean)
    if (new Set(all).size !== all.length) return
    setState('saving')
    let uploaded = []
    try {
      const saved = await saveItemPhotos(userId, x.photos)
      uploaded = saved.uploaded
      const stored = saved.photos.map((p, i) => ({ ...p, id: x.photos[i].id }))
      const c = before.item
      let item = c
      if (x.name !== c.name || x.price !== Number(c.default_unit_price)) {
        await updateInvoiceCatalogItem(c.id, { name: x.name, description: c.description || '', defaultUnitPrice: x.price, unitLabel: c.unit_label || '', taxableDefault: c.taxable_default })
        item = { ...c, name: x.name, default_unit_price: x.price }
        live.row = { ...before, item }
      }
      const { id, ...fields } = rowOf(x, stored)
      fields.photos = saved.photos
      if (JSON.stringify(fields) !== live.sent) await updateOrderItem(id, fields)
      live.sent = JSON.stringify(fields)
      uploaded = []
      live.row = { ...before, ...fields, item }
      onSaved(live.row)
      // Uploaded now, unless it was moved again meanwhile.
      setF(now => ({ ...now, photos: now.photos.map(p => {
        const i = x.photos.findIndex(o => o.id === p.id), was = x.photos[i]
        return was ? { ...p, key: stored[i].key, src: stored[i].src, source: undefined, changed: p.x !== was.x || p.y !== was.y || p.zoom !== was.zoom } : p
      }) }))
      const kept = photoKeys(saved.photos), old = photoKeys(before.photos).filter(k => !kept.includes(k))
      if (old.length) onOldPhotos(old)
      setState('saved')
    } catch (err) {
      deleteFiles(uploaded)
      setState('error')
      onError(/photo/i.test(err.message) ? err.message : "Your last change couldn't be saved. Check your connection and try again.")
    }
  }
  // One save at a time, each with the newest values.
  const save = () => { clearTimeout(live.timer); live.timer = null; live.chain = live.chain.then(write) }
  const soon = () => { clearTimeout(live.timer); live.timer = setTimeout(save, REST) }
  const change = patch => setF(x => { const next = { ...x, ...patch }; live.f = next; return next })
  const set = patch => { change(patch); setTimeout(save) }
  useEffect(() => { live.save = save })
  useEffect(() => () => { if (live.timer) live.save(); onDraft(null) }, [live, onDraft])

  const setChoices = choices => set({ choices })
  const typed = patch => setTyping(patch || {})
  return (
    <div data-testid="order-item-panel">
      <div className="flex items-center gap-1" style={{ padding: '8px 20px 8px 8px', borderBottom: '1px solid var(--border)' }}>
        <IconButton icon={ArrowLeft} label="Back to all items" onClick={onClose} />
        <h2 className="text-sm font-semibold flex-1 truncate" style={{ ...text, margin: 0 }}>{f.name}</h2>
        {state === 'error' ? <Button size="sm" variant="secondary" onClick={save}>Try again</Button>
          : <span role="status" className="text-xs" style={{ color: 'var(--text-secondary)' }} data-testid="item-save-state">{{ saving: 'Saving…', saved: 'Saved' }[state]}</span>}
      </div>
      <PanelSection>
        <div className="grid gap-3" style={{ gridTemplateColumns: 'minmax(0, 1fr) 90px' }}>
          <label className={label} style={text}>Name<SavedField value={f.name} maxLength={80} onSave={name => set({ name })} onTyping={v => typed(v === null ? null : { name: v })} /></label>
          <label className={label} style={text}>Price<SavedField value={Number.isInteger(f.price) ? String(f.price) : f.price.toFixed(2)} inputMode="decimal" maxLength={10} check={v => { const n = parseMoneyInput(v); return n > 0 ? n : null }} onSave={n => set({ price: n })} onTyping={v => { const n = parseMoneyInput(v || ''); typed(n > 0 ? { price: n } : null) }} /></label>
        </div>
        <p className="text-xs" style={muted}>Also changes the item in Account, Invoicing. Invoices already made stay as they are.</p>
        <label className={label} style={text}>Short text<input value={f.blurb} maxLength={120} placeholder="Any three photos" onChange={e => change({ blurb: e.target.value })} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} style={fieldStyle} /></label>
      </PanelSection>
      <PanelSection title="Photos">
        <ItemPhotos photos={f.photos} choices={f.choices.filter(c => c.name.trim())}
          onChange={make => { change({ photos: make(live.f.photos) }); soon() }} onChoices={make => setChoices(make(live.f.choices))} />
      </PanelSection>
      <PanelSection title="Choices" action={f.choices.length < 20 && <Button size="sm" variant="secondary" onClick={() => change({ choices: [...f.choices, { key: crypto.randomUUID(), name: '', sold_out: false }] })}><Plus size={14} />Add choice</Button>}>
        <p className="text-xs" style={muted}>Such as colors or sizes. The customer has to pick one.</p>
        {f.choices.map((c, i) => (
          <div key={c.key} className="flex items-center gap-2.5">
            <input aria-label={`Choice ${i + 1}`} value={c.name} maxLength={40} autoFocus={!c.name} onChange={e => change({ choices: f.choices.map(x => (x.key === c.key ? { ...x, name: e.target.value } : x)) })} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} className="flex-1 min-w-0" style={fieldStyle} />
            <label className="flex items-center gap-1.5 text-sm" style={{ ...text, cursor: 'pointer' }}><input type="checkbox" checked={!!c.sold_out} onChange={e => setChoices(f.choices.map(x => (x.key === c.key ? { ...x, sold_out: e.target.checked } : x)))} style={{ accentColor: 'var(--accent)' }} />Sold out</label>
            <IconButton icon={X} size={28} iconSize={15} label={`Remove ${c.name || `choice ${i + 1}`}`} onClick={() => setChoices(f.choices.filter(x => x.key !== c.key))} />
          </div>
        ))}
        {twice && <p role="alert" className="text-sm" style={{ margin: 0, color: 'var(--danger)' }}>Two choices have the same name. Change one to save.</p>}
      </PanelSection>
      {others.length > 0 && !f.choices.length && (
        <PanelSection title="Bundle">
          <p className="text-xs" style={muted}>When someone orders enough single items, the page offers this instead.</p>
          <div className="flex items-center gap-2">
            {f.deal_item_id && <><input aria-label="How many" type="number" min={2} max={50} value={f.deal_qty} onChange={e => change({ deal_qty: e.target.value })} onBlur={() => set({ deal_qty: Math.min(50, Math.max(2, Math.round(Number(f.deal_qty)) || 2)) })} style={{ ...fieldStyle, width: 64 }} /><span className="text-sm" style={text}>of</span></>}
            <select aria-label="Single item" value={f.deal_item_id} onChange={e => set({ deal_item_id: e.target.value })} className="flex-1 min-w-0" style={fieldStyle}>
              <option value="">Not a bundle</option>{others.map(r => <option key={r.id} value={r.id}>{r.item.name}</option>)}
            </select>
          </div>
          {single && <p className="text-xs" style={muted}>{f.price < Number(single.item.default_unit_price) * f.deal_qty ? `${price(f.price)} instead of ${price(Number(single.item.default_unit_price) * f.deal_qty)}.` : `That's not cheaper than ${price(Number(single.item.default_unit_price) * f.deal_qty)}, so it won't be offered.`}</p>}
        </PanelSection>
      )}
      <PanelSection last>
        <Toggle checked={f.sold_out} onChange={sold_out => set({ sold_out })} label="Sold out" description="Stays on the page, but can't be ordered" />
        <Toggle checked={f.on_sign} onChange={on_sign => set({ on_sign })} label="Show on the sign" />
        <div><Button size="sm" variant="secondary" disabled={state === 'removing'} onClick={async () => {
          clearTimeout(live.timer)
          live.timer = null
          setState('removing')
          await live.chain
          try { const keys = photoKeys(live.row.photos); await removeOrderItem(row.id); if (keys.length) onOldPhotos(keys); await onRemoved() } catch { setState(''); onError("That couldn't be removed. Check your connection and try again.") }
        }}>Take off the page</Button></div>
      </PanelSection>
    </div>
  )
}
