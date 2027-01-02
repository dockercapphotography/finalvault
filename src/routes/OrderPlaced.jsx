import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Check, Copy, Download, X } from 'lucide-react'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { getOrder, getOrderPage, methodLabel, orderTitle, price, setOrderMethod } from '../utils/orderApi.js'
import { saveBlob } from '../components/orders/sign.js'
import { payLink } from '../utils/payLinks.js'
import { ACCENT, BAD, BigButton, EDGE, LINE, Notice, Screen, Top, textButton } from '../components/orders/publicStyle.jsx'

// The customer's own page after ordering: a big order number to show, and the
// button to pay. It turns to "Paid" by itself once the photographer says so.

const POLL_MS = 8000
const paidLabel = o => (o.paid_with?.length === 1 && o.paid_with[0] ? `Paid with ${o.paid_with[0] === 'cash' ? 'cash' : methodLabel(o.paid_with[0])}` : 'Paid')

// Also shown after the form for picked photos (PickedPhotos.jsx), which gives
// the order's token, the order page with its photo (cover), the picked photos
// (top) and a button of its own (extra).
export default function OrderPlaced({ token: given, cover, top, extra }) {
  const params = useParams(), token = given || params.token
  const navigate = useNavigate()
  const [order, setOrder] = useState(undefined) // null = not found, false = could not load
  const [making, setMaking] = useState(false)
  const [receiptError, setReceiptError] = useState(false)
  const [copied, setCopied] = useState(false)
  const [others, setOthers] = useState(false) // the other ways to pay
  const [photo, setPhoto] = useState(cover)
  useDocumentTitle(order ? orderTitle(order.number) : 'Your order')

  const slug = useRef(null)
  const refresh = useCallback(async () => {
    try {
      const o = await getOrder(token)
      // The photo at the top is the order page's. Both come at once, so the top doesn't change size.
      if (o && !cover && slug.current !== o.slug) {
        slug.current = o.slug
        setPhoto(await getOrderPage(o.slug).catch(() => null))
      }
      setOrder(o)
    } catch { setOrder(o => o || false) }
  }, [token, cover])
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
      <Top page={{ ...photo, studio: order.studio, logo_key: order.logo_key }} size={44} testId="order-number" title={tipOnly ? `${price(order.total)} tip` : orderTitle(order.number)}
        sub={cancelled ? `This ${tipOnly ? 'tip' : 'order'} was cancelled` : firstName ? `Thanks, ${firstName}!` : 'Thank you!'}
        badge={(paid || cancelled) && <span className="flex items-center gap-1.5 shrink-0 rounded-full" style={{ height: 36, padding: '0 14px 0 11px', background: paid ? '#15803d' : '#4b5563', fontSize: 16, fontWeight: 600 }} data-testid="order-state">{paid ? <Check size={19} strokeWidth={2.5} /> : <X size={18} />}{paid ? 'Paid' : 'Cancelled'}</span>} />
      <main className="flex-1 flex flex-col gap-4" style={{ padding: '20px 20px 28px' }}>
        {top}
        {/* The order and what is owed read as one bill. */}
        <section aria-label={tipOnly ? 'Your tip' : 'Your order'} data-testid="order-bill" style={{ padding: '14px 16px', border: `1px solid ${LINE}`, borderRadius: 12 }}>
          {(order.items || []).map((l, i) => (
            <div key={i} className="flex justify-between gap-4" style={{ paddingTop: i ? 10 : 0, fontSize: 15, lineHeight: 1.4 }}>
              <span>{Number(l.qty) !== 1 && `${Number(l.qty)} × `}{l.title}{l.choice && `, ${l.choice}`}</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>{price(l.price * l.qty)}</span>
            </div>
          ))}
          <div className="flex items-baseline justify-between gap-4" style={{ marginTop: 12, paddingTop: 12, borderTop: `1px solid ${LINE}` }}>
            <span style={{ fontSize: 16, fontWeight: 600 }}>{paid ? paidLabel(order) : cancelled ? 'Cancelled' : 'To pay'}</span>
            <b style={{ fontSize: 26, lineHeight: 1.1, fontWeight: 700, textDecoration: cancelled ? 'line-through' : 'none' }}>{price(waiting ? order.balance : order.total)}</b>
          </div>
        </section>
        {waiting && <>
          {order.method === 'cash' ? <p style={{ margin: 0, fontSize: 16, lineHeight: 1.5 }}>Show this screen and pay your photographer {price(order.balance)} in cash.</p>
            : pay?.href ? <>
              {!pay.filled && <p style={{ margin: 0, fontSize: 16, lineHeight: 1.5 }}>Enter {price(order.balance)} and add “{orderTitle(order.number)}” to the note.</p>}
              <BigButton href={pay.href} data-testid="pay-now">Pay with {methodLabel(order.method)}</BigButton>
            </> : pay && <div className="flex items-center gap-3" style={{ padding: '10px 10px 10px 16px', border: `1px solid ${EDGE}`, borderRadius: 12 }}>
              <span className="flex-1 min-w-0" style={{ fontSize: 16, overflowWrap: 'anywhere' }}>{methodLabel(order.method)}: <b>{pay.text}</b></span>
              <button type="button" onClick={() => navigator.clipboard?.writeText(pay.text).then(() => setCopied(true), () => {})} className="flex items-center gap-1.5" style={{ minHeight: 44, padding: '0 12px', background: ACCENT, color: '#fff', border: 'none', borderRadius: 8, fontFamily: 'inherit', fontSize: 15, fontWeight: 600 }}><Copy size={15} />{copied ? 'Copied' : 'Copy'}</button>
            </div>}
          {order.methods.length > 1 && (
            <div>
              <button type="button" aria-expanded={others} onClick={() => setOthers(!others)} className="block w-full" style={textButton} data-testid="pay-other">Pay another way</button>
              {others && <div className="grid grid-cols-2 gap-2.5 mt-2">{order.methods.filter(m => m.id !== order.method).map(m => <BigButton key={m.id} plain onClick={() => { setOthers(false); choose(m.id) }}>{methodLabel(m.id)}</BigButton>)}</div>}
            </div>
          )}
          {order.method !== 'cash' && <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5 }}>Already paid? Show this screen to your photographer.</p>}
        </>}
        {cancelled && <p style={{ margin: 0, fontSize: 16, lineHeight: 1.5 }}>If that’s not right, ask your photographer.</p>}
        {paid && <>
          <BigButton onClick={download} disabled={making} data-testid="download-receipt"><Download size={20} style={{ marginRight: 10 }} />{making ? 'Making your receipt…' : 'Download receipt'}</BigButton>
          {receiptError && <p role="alert" style={{ margin: 0, fontSize: 15, fontWeight: 600, color: BAD }}>The receipt couldn’t be made. Check your connection and try again.</p>}
        </>}
        {extra}
        <BigButton plain onClick={() => navigate(`/order/${order.slug}`)} data-testid="order-more">{tipOnly ? 'Want to order something?' : 'Want to order more?'}</BigButton>
      </main>
    </Screen>
  )
}
