import { useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import PhotoStack from './PhotoStack.jsx'
import { ACCENT, EDGE, LINE, MUTED, TEXT, TINT, Top, chosen } from './publicStyle.jsx'
import { lineKey } from './cart.js'
import { price } from '../../utils/orderApi.js'
import { BOTTOM_INSET } from '../../utils/bottomInset.js'

// The first screen of the order page: the photo at the top and the items.
// Customers get it on their phone (OrderPage.jsx), and the photographer as a
// preview while setting it up (OrderPreview.jsx).
//
//   page      : what get_order_page returns
//   cart      : { lineKey: how many }, changed with onCart(cart => cart)
//   marked    : preview only, the item that is being changed
//   top       : something above the items
//   children  : the bar at the bottom

const isColor = name => { try { return CSS.supports('color', name.toLowerCase().replace(/\s+/g, '')) } catch { return false } }

function Round({ icon: Icon, label, dark, ...rest }) {
  return (
    <button type="button" aria-label={label} className="flex items-center justify-center shrink-0 rounded-full" {...rest}
      style={{ width: 44, height: 44, padding: 0, cursor: rest.disabled ? 'default' : 'pointer', background: dark ? ACCENT : '#fff', color: dark ? '#fff' : rest.disabled ? '#9ca3af' : TEXT, border: dark ? 'none' : `1px solid ${EDGE}` }}><Icon size={18} /></button>
  )
}

export function Item({ item, cart, setQty, deal, marked }) {
  const open = item.choices.filter(c => !c.sold_out)
  const [picked, setPicked] = useState(null)
  const choice = item.choices.length ? (picked && open.some(c => c.name === picked) ? picked : open.find(c => cart[lineKey(item.id, c.name)])?.name || open[0]?.name) : ''
  const soldOut = item.sold_out || (item.choices.length > 0 && !open.length)
  const key = lineKey(item.id, choice), qty = cart[key] || 0
  const what = choice ? `${item.name}, ${choice}` : item.name
  return (
    <li data-marked={marked || undefined} style={{ padding: '14px 0', borderBottom: `1px solid ${LINE}`, ...(marked && { boxShadow: '0 0 0 8px #fff, 0 0 0 11px #6366f1', borderRadius: 2, position: 'relative', zIndex: 1, background: '#fff' }) }} data-testid="order-item">
      <div className="flex items-center gap-3.5" style={{ opacity: soldOut ? 0.55 : 1 }}>
        {item.photos.length > 0 && <PhotoStack keys={item.photos} name={item.name} choices={item.choices} choice={choice} />}
        <div className="flex-1 min-w-0">
          <h2 style={{ margin: 0, fontSize: 16, lineHeight: 1.3, fontWeight: 600 }}>{item.name}</h2>
          {item.blurb && <p style={{ margin: '2px 0 0', fontSize: 14, lineHeight: 1.35, color: MUTED }}>{item.blurb}</p>}
          <p style={{ margin: '3px 0 0', fontSize: 16, fontWeight: 600 }}>{price(item.price)}</p>
        </div>
        {soldOut ? <span style={{ fontSize: 15, fontWeight: 600 }}>Sold out</span> : (
          <div className="flex items-center">
            <Round icon={Minus} label={`Fewer ${what}`} disabled={!qty} onClick={() => setQty(key, qty - 1)} />
            <b aria-live="polite" aria-label={`${qty} ${what}`} className="text-center" style={{ width: 34, fontSize: 17, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{qty}</b>
            <Round dark icon={Plus} label={`More ${what}`} disabled={qty >= 50} onClick={() => setQty(key, qty + 1)} />
          </div>
        )}
      </div>
      {/* One line; with many choices it scrolls sideways. */}
      {item.choices.length > 0 && !soldOut && (
        <div className="flex gap-2" role="group" aria-label={`${item.name} choices`} style={{ overflowX: 'auto', scrollbarWidth: 'none', margin: '12px -20px 0', padding: '0 20px' }}>
          {item.choices.map(c => {
            const n = cart[lineKey(item.id, c.name)] || 0, on = c.name === choice, color = isColor(c.name)
            return (
              <button key={c.name} type="button" disabled={c.sold_out} aria-pressed={on} aria-label={`${c.name}${c.sold_out ? ', sold out' : n ? `, ${n} in your order` : ''}`} onClick={() => setPicked(c.name)} className="flex items-center gap-1.5 rounded-full shrink-0"
                style={{ height: 44, boxSizing: 'border-box', padding: `0 12px 0 ${color ? 10 : 12}px`, whiteSpace: 'nowrap', fontFamily: 'inherit', fontSize: 15, fontWeight: on ? 600 : 500, color: TEXT, ...chosen(on), opacity: c.sold_out ? 0.55 : 1, cursor: c.sold_out ? 'default' : 'pointer' }}>
                {color && <span aria-hidden="true" style={{ width: 18, height: 18, borderRadius: '50%', background: c.name.toLowerCase().replace(/\s+/g, ''), border: '1px solid rgba(0,0,0,0.25)' }} />}
                <span style={{ textDecoration: c.sold_out ? 'line-through' : 'none' }}>{c.name}{n > 0 && !c.sold_out && ` × ${n}`}</span>
              </button>
            )
          })}
        </div>
      )}
      {deal && (
        <div className="flex items-center gap-3 mt-3" style={{ padding: '8px 8px 8px 14px', borderRadius: 12, background: TINT, fontSize: 15, lineHeight: 1.35 }} data-testid="order-deal">
          <span className="flex-1">{deal.item.name} costs <b>{price(deal.item.price)}</b>, not {price(deal.now)}.</span>
          <button type="button" onClick={deal.take} style={{ minHeight: 44, padding: '0 16px', borderRadius: 10, border: 'none', background: ACCENT, color: '#fff', fontFamily: 'inherit', fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>Switch</button>
        </div>
      )}
    </li>
  )
}

export default function OrderMenu({ page, cart, onCart, marked, top, children }) {
  const setQty = (k, qty) => onCart(c => { const next = { ...c, [k]: qty }; if (qty <= 0) delete next[k]; return next })

  // Enough single items to make a cheaper bundle?
  function dealFor(item) {
    if (item.choices.length) return null
    const qty = cart[lineKey(item.id)] || 0
    const best = page.items.filter(d => d.deal_item_id === item.id && !d.sold_out && !d.choices.length && d.deal_qty && qty >= d.deal_qty && d.price < item.price * d.deal_qty)
      .sort((a, b) => b.deal_qty - a.deal_qty)[0]
    return best && {
      item: best, now: item.price * best.deal_qty,
      take: () => {
        onCart(c => { const next = { ...c, [lineKey(best.id)]: (c[lineKey(best.id)] || 0) + 1, [lineKey(item.id)]: qty - best.deal_qty }; if (!next[lineKey(item.id)]) delete next[lineKey(item.id)]; return next })
      },
    }
  }

  return (
    <>
      <Top page={page} title={page.headline} />
      {top}
      <main className="flex-1 px-5">
        <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>{page.items.map(item => <Item key={item.id} item={item} cart={cart} setQty={setQty} deal={dealFor(item)} marked={item.id === marked} />)}</ul>
      </main>
      <div style={{ position: 'sticky', bottom: 0, zIndex: 2, background: '#fff', borderTop: `1px solid ${LINE}`, padding: `14px 20px calc(18px + ${BOTTOM_INSET})` }}>{children}</div>
    </>
  )
}
