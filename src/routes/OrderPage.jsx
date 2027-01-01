import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { getOrderPage, methodLabel, placeOrder, price } from '../utils/orderApi.js'
import { payLink } from '../utils/payLinks.js'
import { BOTTOM_INSET } from '../utils/bottomInset.js'
import OrderMenu from '../components/orders/OrderMenu.jsx'
import { lineKey } from '../components/orders/cart.js'
import { codesOpen, findPicks } from '../utils/boothApi.js'
import { BigButton, HEAVY, LINE, MUTED, Notice, Screen } from '../components/orders/publicStyle.jsx'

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

// Typing the code from the booth's screen, in place of scanning it. Four boxes
// over one real field, so pasting and screen readers work as usual. The last
// character sends it.
const CODE = 4
function CodeBox({ slug }) {
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  const [focus, setFocus] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null) // { text, again }
  const input = useRef(null)
  async function send(value) {
    if (busy) return undefined
    setBusy(true)
    setError(null)
    try {
      const res = await findPicks(slug, value)
      if (res.token) return navigate(`/picks/${res.token}`)
      setCode('')
      setError({ text: res.error === 'busy' ? 'Too many tries. Wait a few minutes, or scan the code.' : 'That code didn’t work. Please try again.' })
      input.current?.focus()
    } catch { setError({ text: 'No connection.', again: true }) } // the code may be right, so it stays
    setBusy(false)
    return undefined
  }
  const type = text => {
    if (busy) return
    const next = text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE)
    setCode(next)
    setError(null)
    if (next.length === CODE && next !== code) send(next)
  }
  return (
    <div data-testid="code-box" style={{ padding: '13px 20px', borderBottom: `1px solid ${LINE}` }}>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor="booth-code" style={{ fontSize: 16, lineHeight: 1.25, fontWeight: 700 }}>Picked photos?<span style={{ display: 'block', fontSize: 14, fontWeight: 400, color: MUTED }}>{busy ? 'Checking…' : 'Enter your code'}</span></label>
        <div className="relative flex gap-1.5 shrink-0">
          {Array.from({ length: CODE }, (_, i) => {
            const here = focus && !busy && i === Math.min(code.length, CODE - 1)
            return <span key={i} aria-hidden="true" className="flex items-center justify-center" style={{ width: 'min(44px, 11.5vw)', height: 48, boxSizing: 'border-box', borderRadius: 8, fontSize: 23, fontWeight: 800, background: '#fff', border: here ? '2px solid #000' : `1px solid ${error && !error.again ? '#b91c1c' : '#8b95a1'}`, opacity: busy ? 0.5 : 1 }}>{code[i]}</span>
          })}
          <input id="booth-code" ref={input} value={code} autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="go" aria-invalid={!!error} aria-describedby={error ? 'booth-code-error' : undefined} data-testid="code-input"
            onChange={e => type(e.target.value)} onFocus={e => { setFocus(true); e.target.setSelectionRange(CODE, CODE) }} onBlur={() => setFocus(false)} onKeyDown={e => { if (e.key === 'Enter' && code.length === CODE) send(code) }}
            className="absolute inset-0 w-full h-full" style={{ padding: 0, border: 'none', outline: 'none', background: 'transparent', color: 'transparent', caretColor: 'transparent', fontSize: 16, cursor: 'text' }} />
        </div>
      </div>
      {error && <p id="booth-code-error" role="alert" style={{ margin: '9px 0 0', fontSize: 15, lineHeight: 1.35, fontWeight: 600, color: '#b91c1c' }}>{error.text}{error.again && <button type="button" onClick={() => send(code)} style={{ minHeight: 44, margin: '-12px 0 -12px 8px', padding: '0 4px', background: 'none', border: 'none', color: '#000', fontFamily: 'inherit', fontSize: 15, fontWeight: 700, textDecoration: 'underline', cursor: 'pointer' }}>Try again</button>}</p>}
    </div>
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
  const [codes, setCodes] = useState(false) // someone picked photos at the booth today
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
  useEffect(() => { codesOpen(slug).then(setCodes, () => {}) }, [slug])

  // A new cart is a new order; the same cart sent twice is one order.
  useEffect(() => { if (page) store(slug, { cart, tip, ...who, method, key: key.current }) }, [page, slug, cart, tip, who, method])
  const setTip = next => { key.current = null; setTipState(next) }
  const setPerson = patch => { setError(null); setWho(w => ({ ...w, ...patch })) }
  const changeCart = make => { key.current = null; setCart(make) }

  const lines = useMemo(() => (page ? page.items : []).flatMap(item => (item.choices.length ? item.choices.map(c => c.name) : [''])
    .map(choice => ({ item, choice, qty: cart[lineKey(item.id, choice)] || 0 })).filter(l => l.qty)), [page, cart])
  const tipAmount = page?.tips ? tipValue(tip.text) : 0
  const total = (lines.reduce((n, l) => n + Math.round(l.item.price * 100) * l.qty, 0) + Math.round(tipAmount * 100)) / 100
  // Tips are asked for once, on the second step. Someone who only wants to tip
  // gets there with a link that shows while the cart is empty.
  const step = search.get('step')
  const tipOnly = !!page?.tips && !lines.length && (step === 'tip' || !page.items.length) // needs no name or email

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
  if (!page.open || !(page.items.length || page.tips)) return <Notice title={`${page.studio || 'This studio'} isn’t taking orders right now`}>Ask your photographer if you’d like to order something.{codes && <div style={{ margin: '24px -20px 0' }}><CodeBox slug={slug} /></div>}</Notice>

  const totalRow = <div className="flex items-baseline justify-between" style={{ marginBottom: 10 }}><span style={{ fontSize: 18, fontWeight: 600 }}>Total</span><b data-testid="order-total" style={{ fontSize: 36, lineHeight: 1.1, ...HEAVY }}>{price(total)}</b></div>
  const footer = { position: 'sticky', bottom: 0, background: '#fff', borderTop: `1px solid ${LINE}`, padding: `14px 20px calc(18px + ${BOTTOM_INSET})` }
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
      <OrderMenu page={page} cart={cart} onCart={changeCart} top={codes && <CodeBox slug={slug} />}>
        {alert}{tipAmount > 0 && lines.length > 0 && <p style={{ margin: 0, fontSize: 14, color: MUTED }}>Includes a {price(tipAmount)} tip</p>}{page.tips && !lines.length
        ? <button type="button" onClick={() => { setError(null); navigate(`/order/${slug}?step=tip`) }} data-testid="tip-link" style={{ display: 'block', width: '100%', minHeight: 44, marginBottom: 6, padding: 0, background: 'none', border: 'none', color: '#000', fontFamily: 'inherit', fontSize: 16, fontWeight: 600, textDecoration: 'underline', textUnderlineOffset: 3, cursor: 'pointer' }}>Just want to leave a tip?</button>
        : totalRow}<BigButton disabled={!lines.length} onClick={() => { setError(null); navigate(`/order/${slug}?step=pay`) }} data-testid="order-next">Next</BigButton>
      </OrderMenu>
    </Screen>
  )
}
