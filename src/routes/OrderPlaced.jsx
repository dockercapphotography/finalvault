import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Check, Copy, Download } from 'lucide-react'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { getOrder, methodLabel, orderTitle, price, setOrderMethod } from '../utils/orderApi.js'
import { saveBlob } from '../components/orders/sign.js'
import { payLink } from '../utils/payLinks.js'
import { BigButton, BLUE, HEAVY, LINE, Notice, Screen, StudioLogo } from '../components/orders/publicStyle.jsx'

// The customer's own page after ordering: a big order number to show, and the
// button to pay. It turns to "Paid" by itself once the photographer says so.

const POLL_MS = 8000
const paidLabel = o => (o.paid_with?.length === 1 && o.paid_with[0] ? `Paid with ${o.paid_with[0] === 'cash' ? 'cash' : methodLabel(o.paid_with[0])}` : 'Paid')

// Also shown after the form for picked photos (PickedPhotos.jsx), which gives
// the order's token, the photos (top) and a button of its own (extra).
export default function OrderPlaced({ token: given, top, extra }) {
  const params = useParams(), token = given || params.token
  const navigate = useNavigate()
  const [order, setOrder] = useState(undefined) // null = not found, false = could not load
  const [making, setMaking] = useState(false)
  const [receiptError, setReceiptError] = useState(false)
  const [copied, setCopied] = useState(false)
  useDocumentTitle(order ? orderTitle(order.number) : 'Your order')

  const refresh = useCallback(() => getOrder(token).then(setOrder).catch(() => setOrder(o => o || false)), [token])
  useEffect(() => { refresh() }, [refresh])
  const waiting = order?.state === 'waiting'
  useEffect(() => {
    if (!waiting) return undefined
    const look = () => { if (!document.hidden) refresh() }
    const timer = setInterval(look, POLL_MS)
    document.addEventListener('visibilitychange', look)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', look) }
  }, [waiting, refresh])

  if (order === undefined) return <Screen />
  if (order === false) return <Notice title="Your order couldn’t be loaded"><p style={{ margin: '0 0 20px' }}>It was saved. Check your connection and try again.</p><BigButton onClick={refresh}>Try again</BigButton></Notice>
  if (order === null) return <Notice title="This order can’t be found">Check with your photographer.</Notice>

  function choose(method) {
    setOrder(o => ({ ...o, method }))
    setOrderMethod(token, method).then(refresh, refresh)
  }
  async function download() {
    setMaking(true)
    setReceiptError(false)
    try {
      const { buildOrderReceiptPdf, receiptFilename } = await import('../utils/orderReceiptPdf.js')
      saveBlob(await buildOrderReceiptPdf(order), receiptFilename(order))
    } catch { setReceiptError(true) }
    setMaking(false)
  }
  const current = order.methods.find(m => m.id === order.method)
  const pay = current && payLink(current.id, current.value, Number(order.balance), [orderTitle(order.number), order.name].filter(Boolean).join(', '))
  const tipOnly = order.number == null
  const firstName = order.name.split(' ')[0]
  const paid = order.state === 'paid', cancelled = order.state === 'cancelled'

  return (
    <Screen>
      <header style={{ padding: '26px 24px 28px', background: paid ? '#0f6b3a' : cancelled ? '#374151' : BLUE, color: '#fff' }}>
        <StudioLogo page={order} />
        <h1 style={{ margin: '26px 0 0', font: 'inherit' }}>
          <span style={{ display: 'block', fontSize: 21, fontWeight: 600 }}>{tipOnly ? [cancelled ? 'This tip was cancelled' : 'Thank you', !cancelled && firstName].filter(Boolean).join(', ') : cancelled ? 'This order was cancelled' : `Thanks, ${firstName}. You’re order`}</span>
          <span data-testid="order-number" style={{ display: 'block', fontSize: tipOnly ? 72 : 'clamp(88px, 28vw, 116px)', lineHeight: tipOnly ? 1.1 : 0.98, ...HEAVY, letterSpacing: '-0.05em' }}>{tipOnly ? `${price(order.total)} tip` : order.number}</span>
        </h1>
      </header>
      <main className="flex-1 flex flex-col gap-4" style={{ padding: '22px 24px 28px' }}>
        {top}
        {/* The order and what is owed read as one bill. */}
        <section aria-label="Your order" data-testid="order-bill">
          <h2 style={{ margin: '0 0 6px', fontSize: 20, fontWeight: 700 }}>{tipOnly ? 'Your tip' : 'Your order'}</h2>
          {(order.items || []).map((l, i) => (
            <div key={i} className="flex justify-between gap-4" style={{ padding: '9px 0', borderTop: i ? `1px solid ${LINE}` : 'none', fontSize: 17, lineHeight: 1.35 }}>
              <span>{Number(l.qty) !== 1 && `${Number(l.qty)} × `}{l.title}{l.choice && `, ${l.choice}`}</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>{price(l.price * l.qty)}</span>
            </div>
          ))}
          <div className="flex items-baseline justify-between gap-4" style={{ marginTop: 4, paddingTop: 14, borderTop: '3px solid #000' }}>
            <span className="flex items-center gap-2" style={{ fontSize: 20, fontWeight: 700 }}>{paid && <Check size={22} color="#0f6b3a" />}{paid ? paidLabel(order) : cancelled ? 'Cancelled' : 'To pay'}</span>
            <b style={{ fontSize: 40, lineHeight: 1, ...HEAVY, textDecoration: cancelled ? 'line-through' : 'none' }}>{price(waiting ? order.balance : order.total)}</b>
          </div>
        </section>
        {waiting && <>
          {order.method === 'cash' ? <p style={{ margin: 0, fontSize: 18, lineHeight: 1.45 }}>Show this screen and pay your photographer {price(order.balance)} in cash.</p>
            : pay?.href ? <>
              <BigButton href={pay.href} data-testid="pay-now">Pay with {methodLabel(order.method)}</BigButton>
              {!pay.filled && <p style={{ margin: 0, fontSize: 16, lineHeight: 1.45 }}>Enter {price(order.balance)} and add “{orderTitle(order.number)}” to the note.</p>}
            </> : pay && <div className="flex items-center gap-3" style={{ padding: '10px 10px 10px 16px', border: '2px solid #000', borderRadius: 8 }}>
              <span className="flex-1 min-w-0" style={{ fontSize: 16, overflowWrap: 'anywhere' }}>{methodLabel(order.method)}: <b>{pay.text}</b></span>
              <button type="button" onClick={() => navigator.clipboard?.writeText(pay.text).then(() => setCopied(true), () => {})} className="flex items-center gap-1.5" style={{ minHeight: 44, padding: '0 12px', background: '#000', color: '#fff', border: 'none', borderRadius: 6, fontFamily: 'inherit', fontSize: 15, fontWeight: 700 }}><Copy size={15} />{copied ? 'Copied' : 'Copy'}</button>
            </div>}
          {order.methods.length > 1 && (
            <div>
              <p style={{ margin: '4px 0 8px', fontSize: 15 }}>Pay another way</p>
              <div className="grid grid-cols-2 gap-2.5">{order.methods.filter(m => m.id !== order.method).map(m => <BigButton key={m.id} plain onClick={() => choose(m.id)}>{methodLabel(m.id)}</BigButton>)}</div>
            </div>
          )}
          {order.method !== 'cash' && <p style={{ margin: 0, fontSize: 16, lineHeight: 1.45 }}>Already paid? Show this screen to your photographer.</p>}
        </>}
        {cancelled && <p style={{ margin: 0, fontSize: 18, lineHeight: 1.45 }}>If that’s not right, ask your photographer.</p>}
        {paid && <>
          <BigButton onClick={download} disabled={making} data-testid="download-receipt"><Download size={20} style={{ marginRight: 10 }} />{making ? 'Making your receipt…' : 'Download receipt'}</BigButton>
          {receiptError && <p role="alert" style={{ margin: 0, fontSize: 15, fontWeight: 600, color: '#b91c1c' }}>The receipt couldn’t be made. Check your connection and try again.</p>}
        </>}
        {extra}
        <BigButton plain onClick={() => navigate(`/order/${order.slug}`)} data-testid="order-more">{tipOnly ? 'Want to order something?' : 'Want to order more?'}</BigButton>
      </main>
    </Screen>
  )
}
