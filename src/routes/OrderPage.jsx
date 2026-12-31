import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Minus, Plus } from 'lucide-react'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { getOrderPage, methodLabel, orderImage, placeOrder, price } from '../utils/orderApi.js'
import { payLink } from '../utils/payLinks.js'
import { framingStyle } from '../components/orders/framing.js'
import PhotoStack from '../components/orders/PhotoStack.jsx'
import { BigButton, BLUE, HEAVY, LINE, MUTED, Notice, Screen, StudioLogo } from '../components/orders/publicStyle.jsx'

// What a customer sees after scanning the code: pick items, then name, email
// and how to pay. No sign-in. The cart lives in this tab only.

const ERRORS = {
  closed: "Orders are closed right now. Ask your photographer.",
  busy: 'Too many orders at once. Wait a minute and try again.',
  name: 'Enter your name.',
  email: 'Check your email address.',
  method: "That way to pay isn't available any more. Choose another.",
}
const OFFLINE = "That didn't go through. Check your connection and try again. You won't be charged twice."

const load = slug => { try { return JSON.parse(sessionStorage.getItem(`fv-order-${slug}`)) || {} } catch { return {} } }
const store = (slug, data) => { try { sessionStorage.setItem(`fv-order-${slug}`, JSON.stringify(data)) } catch { /* private tab */ } }

const NO_TIP = { text: '', other: false }
const lineKey = (id, choice) => `${id}|${choice || ''}`
const isColor = name => { try { return CSS.supports('color', name.toLowerCase().replace(/\s+/g, '')) } catch { return false } }

// Only what can still be ordered.
function clean(cart, items) {
  const out = {}
  for (const [key, qty] of Object.entries(cart || {})) {
    const [id, choice] = [key.slice(0, 36), key.slice(37)]
    const item = items.find(i => i.id === id)
    if (!item || item.sold_out || !(qty > 0)) continue
    if (item.choices.length ? item.choices.some(c => c.name === choice && !c.sold_out) : !choice) out[key] = Math.min(qty, 50)
  }
  return out
}

function Round({ icon: Icon, label, dark, ...rest }) {
  return (
    <button type="button" aria-label={label} className="flex items-center justify-center shrink-0 rounded-full" {...rest}
      style={{ width: 44, height: 44, padding: 0, cursor: rest.disabled ? 'default' : 'pointer', background: dark ? '#000' : '#fff', color: dark ? '#fff' : rest.disabled ? '#9aa3ad' : '#000', border: dark ? 'none' : '1px solid #b9c2cd' }}><Icon size={18} /></button>
  )
}

function Item({ item, cart, setQty, deal }) {
  const open = item.choices.filter(c => !c.sold_out)
  const [picked, setPicked] = useState(null)
  const choice = item.choices.length ? (picked && open.some(c => c.name === picked) ? picked : open.find(c => cart[lineKey(item.id, c.name)])?.name || open[0]?.name) : ''
  const soldOut = item.sold_out || (item.choices.length > 0 && !open.length)
  const key = lineKey(item.id, choice), qty = cart[key] || 0
  const what = choice ? `${item.name}, ${choice}` : item.name
  return (
    <li style={{ padding: '14px 0', borderBottom: `1px solid ${LINE}` }} data-testid="order-item">
      <div className="flex items-center gap-3.5" style={{ opacity: soldOut ? 0.55 : 1 }}>
        {item.photos.length > 0 && <PhotoStack keys={item.photos} name={item.name} choices={item.choices} choice={choice} />}
        <div className="flex-1 min-w-0">
          <h2 style={{ margin: 0, fontSize: 18, lineHeight: 1.2, fontWeight: 700 }}>{item.name}</h2>
          {item.blurb && <p style={{ margin: '2px 0 0', fontSize: 14, lineHeight: 1.35, color: MUTED }}>{item.blurb}</p>}
          <p style={{ margin: '3px 0 0', fontSize: 18, fontWeight: 700 }}>{price(item.price)}</p>
        </div>
        {soldOut ? <span style={{ fontSize: 15, fontWeight: 700 }}>Sold out</span> : (
          <div className="flex items-center">
            <Round icon={Minus} label={`Fewer ${what}`} disabled={!qty} onClick={() => setQty(key, qty - 1)} />
            <b aria-live="polite" aria-label={`${qty} ${what}`} className="text-center" style={{ width: 34, fontSize: 18, fontVariantNumeric: 'tabular-nums' }}>{qty}</b>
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
                style={{ height: 44, boxSizing: 'border-box', padding: `0 12px 0 ${color ? 10 : 12}px`, whiteSpace: 'nowrap', fontFamily: 'inherit', fontSize: 15, fontWeight: on ? 700 : 500, color: '#000', background: '#fff', border: `1px solid ${on ? '#000' : '#b9c2cd'}`, boxShadow: on ? 'inset 0 0 0 2px #000' : 'none', opacity: c.sold_out ? 0.55 : 1, cursor: c.sold_out ? 'default' : 'pointer' }}>
                {color && <span aria-hidden="true" style={{ width: 18, height: 18, borderRadius: '50%', background: c.name.toLowerCase().replace(/\s+/g, ''), border: '1px solid rgba(0,0,0,0.25)' }} />}
                <span style={{ textDecoration: c.sold_out ? 'line-through' : 'none' }}>{c.name}{n > 0 && !c.sold_out && ` × ${n}`}</span>
              </button>
            )
          })}
        </div>
      )}
      {deal && (
        <div className="flex items-center gap-3 mt-3" style={{ padding: '8px 8px 8px 14px', borderRadius: 8, background: '#e3ecff', fontSize: 15, lineHeight: 1.35 }} data-testid="order-deal">
          <span className="flex-1">{deal.item.name} costs <b>{price(deal.item.price)}</b>, not {price(deal.now)}.</span>
          <button type="button" onClick={deal.take} style={{ minHeight: 44, padding: '0 16px', borderRadius: 8, border: 'none', background: BLUE, color: '#fff', fontFamily: 'inherit', fontSize: 15, fontWeight: 700, cursor: 'pointer' }}>Switch</button>
        </div>
      )}
    </li>
  )
}

// Up to $1,000, in cents at most; anything else counts as no tip.
const tipValue = text => { const n = Math.round(Number(String(text).replace(/[$,\s]/g, '')) * 100) / 100; return n > 0 && n <= 1000 ? n : 0 }

// Opens above the bar with the total, not behind it.
const showField = el => { if (el && !el.value) { el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'center' }) } }

// Nothing is chosen beforehand. Tapping the chosen amount takes it off again.
function Tips({ tips, tip, setTip, title }) {
  const box = on => ({ minHeight: 50, padding: '0 6px', borderRadius: 8, fontFamily: 'inherit', fontSize: 17, fontWeight: 700, cursor: 'pointer', background: on ? '#000' : '#fff', color: on ? '#fff' : '#000', border: on ? '2px solid #000' : '1px solid #8b95a1' })
  const other = tip.other
  return (
    <section aria-label="Tip" data-testid="tips">
      <h2 style={{ margin: 0, fontSize: 18, lineHeight: 1.2, fontWeight: 700 }}>{title}</h2>
      {tips.text && <p style={{ margin: '3px 0 0', fontSize: 14, lineHeight: 1.35, color: MUTED }}>{tips.text}</p>}
      <div className="grid grid-cols-4 gap-2 mt-3">
        {tips.amounts.map((a, i) => { const on = !other && tip.text === String(a); return <button key={i} type="button" aria-pressed={on} onClick={() => setTip({ text: on ? '' : String(a), other: false })} style={box(on)}>{price(a)}</button> })}
        <button type="button" aria-pressed={!!other} onClick={() => setTip({ text: '', other: !other })} style={box(other)}>Other</button>
      </div>
      {other && <label style={{ display: 'block', marginTop: 14, fontSize: 16, fontWeight: 700 }}>Your amount
        <input value={tip.text} inputMode="decimal" ref={showField} maxLength={8} placeholder="$" onChange={e => setTip({ text: e.target.value, other: true })} style={field(tip.text.trim() && !tipValue(tip.text))} data-testid="tip-other" />
        {tip.text.trim() && !tipValue(tip.text) && <span role="alert" style={{ display: 'block', marginTop: 5, fontSize: 14, color: '#b91c1c' }}>Enter an amount up to $1,000.</span>}</label>}
    </section>
  )
}

const field = bad => ({ display: 'block', width: '100%', boxSizing: 'border-box', height: 50, marginTop: 6, padding: '0 14px', border: `1px solid ${bad ? '#b91c1c' : '#8b95a1'}`, borderRadius: 8, background: '#fff', color: '#000', fontFamily: 'inherit', fontSize: 17, fontWeight: 400 })

export default function OrderPage() {
  const { slug } = useParams()
  const navigate = useNavigate()
  const [search] = useSearchParams()
  const [page, setPage] = useState(undefined) // null = no such page, false = could not load
  const [cart, setCart] = useState({})
  const [tip, setTipState] = useState(NO_TIP)
  const [who, setWho] = useState({ name: '', email: '' })
  const [method, setMethod] = useState(null)
  const [error, setError] = useState(null) // { field?, text }
  const [sending, setSending] = useState(false)
  const key = useRef(null)
  useDocumentTitle(page?.studio ? `Order from ${page.studio}` : 'Order')

  const fetchPage = useCallback(async first => {
    try {
      const p = await getOrderPage(slug)
      const saved = first ? load(slug) : null
      setPage(p)
      if (!p) return
      setCart(c => clean(saved ? saved.cart : c, p.items))
      setTipState(t => (p.tips ? (saved ? saved.tip || NO_TIP : t) : NO_TIP))
      if (saved) { setWho({ name: saved.name || '', email: saved.email || '' }); key.current = saved.key }
      setMethod(m => (p.methods.some(x => x.id === (saved?.method || m)) ? saved?.method || m : p.methods[0]?.id || null))
    } catch {
      setPage(p => p || false)
    }
  }, [slug])
  useEffect(() => { fetchPage(true) }, [fetchPage])

  // A new cart is a new order; the same cart sent twice is one order.
  useEffect(() => { if (page) store(slug, { cart, tip, ...who, method, key: key.current }) }, [page, slug, cart, tip, who, method])
  const setTip = next => { key.current = null; setTipState(next) }
  const setPerson = patch => { setError(null); setWho(w => ({ ...w, ...patch })) }
  const setQty = (k, qty) => {
    key.current = null
    setCart(c => { const next = { ...c, [k]: qty }; if (qty <= 0) delete next[k]; return next })
  }

  const lines = useMemo(() => (page ? page.items : []).flatMap(item => (item.choices.length ? item.choices.map(c => c.name) : [''])
    .map(choice => ({ item, choice, qty: cart[lineKey(item.id, choice)] || 0 })).filter(l => l.qty)), [page, cart])
  const tipAmount = page?.tips ? tipValue(tip.text) : 0
  const total = (lines.reduce((n, l) => n + Math.round(l.item.price * 100) * l.qty, 0) + Math.round(tipAmount * 100)) / 100
  // Tips are asked for once, on the second step. Someone who only wants to tip
  // gets there with a link that shows while the cart is empty.
  const step = search.get('step')
  const tipOnly = !!page?.tips && !lines.length && (step === 'tip' || !page.items.length) // needs no name or email

  // Enough single items to make a cheaper bundle?
  function dealFor(item) {
    if (item.choices.length) return null
    const qty = cart[lineKey(item.id)] || 0
    const best = page.items.filter(d => d.deal_item_id === item.id && !d.sold_out && !d.choices.length && d.deal_qty && qty >= d.deal_qty && d.price < item.price * d.deal_qty)
      .sort((a, b) => b.deal_qty - a.deal_qty)[0]
    return best && {
      item: best, now: item.price * best.deal_qty,
      take: () => {
        key.current = null
        setCart(c => { const next = { ...c, [lineKey(best.id)]: (c[lineKey(best.id)] || 0) + 1, [lineKey(item.id)]: qty - best.deal_qty }; if (!next[lineKey(item.id)]) delete next[lineKey(item.id)]; return next })
      },
    }
  }

  async function submit(e) {
    e.preventDefault()
    if (sending) return
    if (!tipOnly && !who.name.trim()) return setError({ field: 'name', text: ERRORS.name })
    if (!tipOnly && !/^\S+@\S+\.\S+$/.test(who.email.trim())) return setError({ field: 'email', text: ERRORS.email })
    setError(null)
    setSending(true)
    key.current ||= crypto.randomUUID()
    store(slug, { cart, tip, ...who, method, key: key.current })
    try {
      const res = await placeOrder({ slug, key: key.current, ...who, ...(tipOnly && { email: null }), method, total, tip: tipAmount, items: lines.map(l => ({ id: l.item.id, qty: l.qty, ...(l.choice && { choice: l.choice }) })) })
      if (res.token) {
        store(slug, { ...who, method })
        return navigate(`/order/${slug}/${res.token}`, { replace: true })
      }
      if (['changed', 'empty', 'closed', 'method'].includes(res.error)) await fetchPage(false)
      if (['changed', 'empty'].includes(res.error)) {
        key.current = null
        setError({ text: 'Something on this page just changed. Check your order and try again.' })
        navigate(`/order/${slug}`, { replace: true })
      } else setError({ field: res.error, text: ERRORS[res.error] || OFFLINE })
    } catch {
      setError({ text: OFFLINE })
    }
    setSending(false)
    return undefined
  }

  if (page === undefined) return <Screen />
  if (page === false) return <Notice title="This page couldn’t be loaded"><p style={{ margin: '0 0 20px' }}>Check your connection and try again.</p><BigButton onClick={() => { setPage(undefined); fetchPage(true) }}>Try again</BigButton></Notice>
  if (page === null) return <Notice title="This page can’t be found">Check with your photographer.</Notice>
  if (!page.open || !(page.items.length || page.tips)) return <Notice title={`${page.studio || 'This studio'} isn’t taking orders right now`}>Ask your photographer if you’d like to order something.</Notice>

  const totalRow = <div className="flex items-baseline justify-between" style={{ marginBottom: 10 }}><span style={{ fontSize: 18, fontWeight: 600 }}>Total</span><b data-testid="order-total" style={{ fontSize: 36, lineHeight: 1.1, ...HEAVY }}>{price(total)}</b></div>
  const footer = { position: 'sticky', bottom: 0, background: '#fff', borderTop: `1px solid ${LINE}`, padding: '14px 20px calc(18px + env(safe-area-inset-bottom))' }
  const alert = error && <p role="alert" style={{ margin: '0 0 10px', fontSize: 15, lineHeight: 1.4, fontWeight: 600, color: '#b91c1c' }}>{error.text}</p>

  if (tipOnly || (step === 'pay' && lines.length)) {
    return (
      <Screen key="details">
        <header className="flex items-center gap-1.5 px-2.5 shrink-0" style={{ height: 58, borderBottom: `1px solid ${LINE}` }}>
          {page.items.length > 0 && <button type="button" aria-label="Back to the items" onClick={() => { setError(null); if (tipOnly) setTip(NO_TIP); navigate(`/order/${slug}`, { replace: true }) }} className="flex items-center justify-center" style={{ width: 44, height: 44, background: 'none', border: 'none', color: '#000', cursor: 'pointer' }}><ArrowLeft size={22} /></button>}
          <h1 style={{ margin: page.items.length ? 0 : '0 10px', fontSize: 19, fontWeight: 700 }}>{tipOnly ? 'Leave a tip' : 'Your details'}</h1>
        </header>
        <form onSubmit={submit} noValidate className="flex-1 flex flex-col">
          <div className="flex-1 flex flex-col gap-5 p-5">
            {tipOnly && <Tips tips={page.tips} tip={tip} setTip={setTip} title="Choose an amount" />}
            <label style={{ fontSize: 16, fontWeight: 700 }}>{tipOnly ? 'Name (optional)' : 'Name'}<input name="name" autoComplete="name" value={who.name} maxLength={100} aria-invalid={error?.field === 'name'} onChange={e => setPerson({ name: e.target.value })} style={field(error?.field === 'name')} /></label>
            {!tipOnly && <label style={{ fontSize: 16, fontWeight: 700 }}>Email<input name="email" type="email" inputMode="email" autoComplete="email" value={who.email} maxLength={200} aria-invalid={error?.field === 'email'} onChange={e => setPerson({ email: e.target.value })} style={field(error?.field === 'email')} />
              <span style={{ display: 'block', marginTop: 5, fontSize: 14, fontWeight: 400, color: MUTED }}>So your photographer can send your photos</span></label>}
            {page.tips && !tipOnly && <Tips tips={page.tips} tip={tip} setTip={setTip} title="Add a tip?" />}
            <fieldset style={{ margin: 0, padding: 0, border: 'none' }}>
              <legend style={{ padding: 0, marginBottom: 10, fontSize: 16, fontWeight: 700 }}>How do you want to pay?</legend>
              <div className="flex flex-col gap-2.5">
                {page.methods.map(m => (
                  <label key={m.id} className="flex items-center gap-3.5" style={{ minHeight: 60, padding: '8px 16px', boxSizing: 'border-box', borderRadius: 8, border: method === m.id ? '2px solid #000' : '1px solid #b9c2cd', cursor: 'pointer' }}>
                    <input type="radio" name="method" checked={method === m.id} onChange={() => setMethod(m.id)} style={{ width: 20, height: 20, margin: 0, accentColor: '#000' }} />
                    <span><b style={{ display: 'block', fontSize: 17 }}>{methodLabel(m.id)}</b>
                      <span style={{ fontSize: 14, color: MUTED }}>{m.id === 'cash' ? 'Pay your photographer' : payLink(m.id, m.value, total || 1).filled ? 'Opens with the total filled in' : `You enter ${total ? price(total) : 'the amount'} yourself`}</span></span>
                  </label>
                ))}
              </div>
            </fieldset>
            {!tipOnly && <div style={{ borderTop: `1px solid ${LINE}`, paddingTop: 12 }}>
              {lines.map(l => <div key={lineKey(l.item.id, l.choice)} className="flex justify-between gap-4" style={{ fontSize: 16, lineHeight: '26px' }}><span>{l.qty > 1 && `${l.qty} × `}{l.item.name}{l.choice && `, ${l.choice}`}</span><span>{price(l.item.price * l.qty)}</span></div>)}
              {tipAmount > 0 && <div data-testid="tip-line" className="flex justify-between gap-4" style={{ fontSize: 16, lineHeight: '26px' }}><span>Tip</span><span>{price(tipAmount)}</span></div>}
            </div>}
          </div>
          <div style={footer}>
            {alert}<BigButton type="submit" disabled={sending || !method || !total} data-testid="place-order">{sending ? 'Sending…' : tipOnly ? (total ? `Leave tip, ${price(total)}` : 'Leave tip') : `Place order, ${price(total)}`}</BigButton>
          </div>
        </form>
      </Screen>
    )
  }

  return (
    <Screen key="items">
      <header className="relative flex flex-col justify-between shrink-0 overflow-hidden" style={{ minHeight: page.cover_key ? 170 : 0, gap: 22, padding: '18px 20px 16px', background: '#000', color: '#fff' }}>
        {page.cover_key && <>
          <img src={orderImage(page.cover_key)} alt="" className="absolute inset-0 w-full h-full" style={framingStyle({ x: page.cover_x, y: page.cover_y, zoom: page.cover_zoom })} />
          <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(0,0,0,0.35), rgba(0,0,0,0.05) 45%, rgba(0,0,0,0.75))' }} />
        </>}
        <div className="relative"><StudioLogo page={page} /></div>
        <h1 className="relative" style={{ margin: 0, fontSize: 34, lineHeight: 1.05, ...HEAVY }}>{page.headline}</h1>
      </header>
      <main className="flex-1 px-5">
        <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>{page.items.map(item => <Item key={item.id} item={item} cart={cart} setQty={setQty} deal={dealFor(item)} />)}</ul>
      </main>
      <div style={footer}>{alert}{tipAmount > 0 && lines.length > 0 && <p style={{ margin: 0, fontSize: 14, color: MUTED }}>Includes a {price(tipAmount)} tip</p>}{page.tips && !lines.length
        ? <button type="button" onClick={() => { setError(null); navigate(`/order/${slug}?step=tip`) }} data-testid="tip-link" style={{ display: 'block', width: '100%', minHeight: 44, marginBottom: 6, padding: 0, background: 'none', border: 'none', color: '#000', fontFamily: 'inherit', fontSize: 16, fontWeight: 600, textDecoration: 'underline', textUnderlineOffset: 3, cursor: 'pointer' }}>Just want to leave a tip?</button>
        : totalRow}<BigButton disabled={!lines.length} onClick={() => { setError(null); navigate(`/order/${slug}?step=pay`) }} data-testid="order-next">Next</BigButton></div>
    </Screen>
  )
}
