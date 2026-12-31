import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CalendarDays, ChartNoAxesColumn, Check, ChevronDown, Settings2, ShoppingBag } from 'lucide-react'
import { supabase } from '../../supabaseClient.js'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import Button from '../ui/Button.jsx'
import PortalMenu from '../ui/PortalMenu.jsx'
import Toggle from '../ui/Toggle.jsx'
import { findOrderPage, getOrderEvents, getOrders, methodLabel, orderTitle, price, updateOrderPage } from '../../utils/orderApi.js'
import EventTotals from './EventTotals.jsx'
import { MarkPaidButton, useMarkPaid } from './useMarkPaid.jsx'

// Financials -> Orders: the invoices that came in through the order page, for
// use at a booth. Big numbers, one tap to mark paid, new ones show up by
// themselves.

const POLL_MS = 20000

function ago(when, now) {
  const min = Math.floor((now - new Date(when)) / 60000)
  if (min < 1) return 'Just now'
  if (min < 60) return `${min} min ago`
  const d = new Date(when)
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return d.toDateString() === new Date(now).toDateString() ? time : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`
}

function OrderRow({ order, now, phone, busy, first, onOpen, onPay }) {
  const waiting = order.state === 'waiting'
  const muted = { color: 'var(--text-muted)' }
  const number = <span className="font-semibold shrink-0" style={{ width: phone ? 56 : 72, fontSize: order.number == null ? 20 : waiting ? (phone ? 36 : 30) : 20, lineHeight: 1.1, color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>{order.number ?? 'Tip'}</span>
  const name = order.name || 'Booth Tip', items = order.number == null ? 'Tip only' : order.items, testId = `pay-${order.number ?? 'tip'}`
  const open = { background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--text)' }
  if (phone && waiting) {
    return (
      <li className="rounded-2xl p-3.5" style={{ border: '1px solid var(--border-strong)', background: 'var(--surface)' }} data-testid="order-waiting">
        <button type="button" onClick={onOpen} className="w-full flex items-center text-left" style={open}>
          {number}
          <span className="flex-1 min-w-0">
            <span className="block font-semibold truncate" style={{ fontSize: 16 }}>{name}</span>
            <span className="block text-sm">{items}</span>
            <span className="block text-xs mt-0.5" style={muted}>{ago(order.placedAt, now)}</span>
          </span>
          <span className="self-start pl-2 font-semibold" style={{ fontSize: 21 }}>{price(order.balance)}</span>
        </button>
        <div className="mt-3"><MarkPaidButton big long method={order.method} disabled={busy} onPay={onPay} testId={testId} /></div>
      </li>
    )
  }
  return (
    <li className="flex items-center gap-3 px-4" style={{ minHeight: waiting ? 68 : 56, borderTop: first ? 'none' : '1px solid var(--border)', background: 'var(--surface)' }} data-testid={`order-${order.state}`}>
      <button type="button" onClick={onOpen} className="flex-1 min-w-0 flex items-center text-left py-2" style={{ ...open, opacity: order.state === 'cancelled' ? 0.6 : 1 }}>
        {number}
        <span className={phone ? 'flex-1 min-w-0' : 'min-w-0 pr-4'} style={phone ? undefined : { width: '30%' }}>
          <span className="block font-medium truncate" style={{ fontSize: 15 }}>{name}</span>
          <span className="block text-xs truncate" style={muted}>{phone ? items : ago(order.placedAt, now)}</span>
        </span>
        {!phone && <span className="flex-1 min-w-0 text-sm pr-4">{items}</span>}
        {!phone && <span className="text-sm shrink-0" style={{ width: 90 }}>{methodLabel(order.method)}</span>}
        <span className="shrink-0 text-right" style={{ width: 72 }}>
          <span className="block font-semibold" style={{ fontSize: 16, textDecoration: order.state === 'cancelled' ? 'line-through' : 'none' }}>{price(waiting ? order.balance : order.total)}</span>
          {phone && order.state === 'paid' && <span className="block text-xs" style={{ color: 'var(--success)' }}>{methodLabel(order.method)}</span>}
        </span>
      </button>
      {!phone && (
        <span className="flex justify-end shrink-0" style={{ width: 150 }}>
          {waiting ? <MarkPaidButton method={order.method} disabled={busy} onPay={onPay} testId={testId} />
            : order.state === 'paid' ? <span className="inline-flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--success)' }}><Check size={16} />Paid</span>
              : <span className="text-sm" style={muted}>Cancelled</span>}
        </span>
      )}
    </li>
  )
}

export default function OrdersView({ userId }) {
  const navigate = useNavigate()
  const phone = useMediaQuery('(max-width: 767px)')
  const [page, setPage] = useState(undefined) // null = never set up
  const [events, setEvents] = useState([])
  const [eventId, setEventId] = useState(null)
  const [orders, setOrders] = useState(null)
  const [totals, setTotals] = useState(false)
  const [error, setError] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const eventRef = useRef(null)

  const refresh = useCallback(async () => {
    const id = eventRef.current
    if (!id) return
    try {
      const list = await getOrders(id)
      if (eventRef.current !== id) return
      setOrders(list)
      setNow(Date.now())
      setError('')
    } catch {
      setError("Orders couldn't be loaded. Trying again shortly.")
    }
  }, [])

  const show = useCallback(id => {
    eventRef.current = id
    setEventId(id)
    setOrders(null)
    refresh()
  }, [refresh])

  const start = useCallback(() => Promise.all([findOrderPage(), getOrderEvents()]).then(([p, list]) => {
    setPage(p)
    setEvents(list)
    setError('')
    if (p) show(p.event_id)
  }).catch(() => setError("Your orders couldn't be loaded. Check your connection and reload the page.")), [show])
  useEffect(() => { start() }, [start])

  // Every order also writes a bell notification, which arrives live. The
  // timer covers a lost connection and payments marked on another device.
  const hasPage = !!page
  useEffect(() => {
    if (!hasPage) return undefined
    const look = () => { if (!document.hidden) refresh() }
    const channel = supabase.channel(`orders-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `photographer_id=eq.${userId}` }, look)
      .subscribe()
    const timer = setInterval(look, POLL_MS)
    document.addEventListener('visibilitychange', look)
    return () => {
      supabase.removeChannel(channel)
      clearInterval(timer)
      document.removeEventListener('visibilitychange', look)
    }
  }, [hasPage, refresh, userId])

  const { markPaid, busy, undoBar } = useMarkPaid(refresh)

  if (page === undefined) return error ? <p role="alert" className="text-sm" style={{ color: 'var(--danger)' }}>{error}</p> : null
  if (page === null) {
    return (
      <div className="flex flex-col items-center py-20 text-center">
        <ShoppingBag size={26} style={{ color: 'var(--text-muted)' }} />
        <h2 className="font-medium mt-4 mb-1" style={{ color: 'var(--text)' }}>Take orders at your booth</h2>
        <p className="text-sm mb-6" style={{ color: 'var(--text-secondary)', maxWidth: 420 }}>Customers scan one code, choose what they want and pay. Each order arrives here as an invoice.</p>
        <Button onClick={() => navigate('/tools/orders')}>Set up your order page</Button>
      </div>
    )
  }

  const event = events.find(e => e.id === eventId)
  const groups = [['waiting', 'Waiting for payment'], ['paid', 'Paid'], ['cancelled', 'Cancelled']]
    .map(([state, title]) => ({ state, title, list: (orders || []).filter(o => o.state === state) })).filter(g => g.list.length)
  const sum = state => (orders || []).filter(o => o.state === state).reduce((n, o) => n + (state === 'paid' ? o.total : o.balance), 0)

  const tips = (orders || []).reduce((n, o) => n + (o.state === 'paid' ? o.tip : 0), 0)

  async function toggleOpen(open) {
    setPage(p => ({ ...p, is_open: open }))
    try { setPage(await updateOrderPage(userId, { is_open: open })) } catch {
      setPage(p => ({ ...p, is_open: !open }))
      setError("That couldn't be saved. Check your connection and try again.")
    }
  }

  return (
    <div className="space-y-4" data-testid="orders-view">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <PortalMenu mobileList triggerLabel="Choose an event" triggerTestId="order-event"
          trigger={<><CalendarDays size={15} /><span className="truncate">{event?.name || 'Event'}</span><ChevronDown size={14} /></>}
          triggerClassName="inline-flex items-center gap-2 px-3 rounded-lg text-sm font-medium min-w-0"
          triggerStyle={{ height: 40, maxWidth: 260, background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border-strong)', cursor: 'pointer' }}
          items={events.map(e => ({ label: e.name, selected: e.id === eventId, onClick: () => show(e.id) }))} />
        <p className="text-sm" style={{ margin: 0, color: 'var(--text-secondary)' }} data-testid="order-sums"><b style={{ color: 'var(--text)' }}>{price(sum('paid'))}</b> paid{tips > 0 && `, including ${price(tips)} in tips`}, <b style={{ color: 'var(--text)' }}>{price(sum('waiting'))}</b> waiting</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 sm:ml-auto">
          <Toggle checked={page.is_open} onChange={toggleOpen} label="Taking orders" testId="orders-open" />
          <Button variant="secondary" disabled={!orders} onClick={() => setTotals(true)}><ChartNoAxesColumn size={15} />{phone ? 'Totals' : 'Event totals'}</Button>
          <Button variant="secondary" onClick={() => navigate('/tools/orders')}><Settings2 size={15} />{phone ? 'Setup' : 'Items, code and sign'}</Button>
        </div>
      </div>
      {error && <p role="alert" className="text-sm" style={{ margin: 0, color: 'var(--danger)' }}>{error}</p>}
      {orders && !groups.length && (
        <p className="py-16 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>{page.is_open || eventId !== page.event_id ? 'No orders yet. New ones show up here by themselves.' : 'No orders yet. Switch on “Taking orders” when you’re ready.'}</p>
      )}
      {groups.map(g => {
        const cards = phone && g.state === 'waiting'
        return (
          <section key={g.state} aria-label={g.title}>
            <h2 className="text-sm font-semibold" style={{ margin: '0 0 10px', color: 'var(--text)' }}>{g.title}</h2>
            <ul className={cards ? 'flex flex-col gap-3' : 'rounded-2xl overflow-hidden'} style={{ margin: 0, padding: 0, listStyle: 'none', border: cards ? 'none' : '1px solid var(--border)' }}>
              {g.list.map((o, i) => (
                <OrderRow key={o.id} order={o} now={now} phone={phone} first={i === 0} busy={busy === o.id} onOpen={() => navigate(`/invoices/${o.id}`)}
                  onPay={method => markPaid({ invoiceId: o.id, method, label: orderTitle(o.number), amount: o.balance, isOrder: true })} />
              ))}
            </ul>
          </section>
        )
      })}
      {totals && <EventTotals name={event?.name} orders={orders || []} onClose={() => setTotals(false)} />}
      {undoBar}
    </div>
  )
}
