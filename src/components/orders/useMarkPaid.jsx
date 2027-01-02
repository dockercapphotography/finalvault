import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import PortalMenu from '../ui/PortalMenu.jsx'
import { deletePayment, PAYMENT_METHODS } from '../../utils/invoiceApi.js'
import { markInvoicePaid, price, sendOrderReceipt } from '../../utils/orderApi.js'
import { BOTTOM_INSET } from '../../utils/bottomInset.js'

const UNDO_MS = 7000

// One-tap "Mark paid" with an Undo. A cash order's receipt goes out once Undo
// is gone, so a slip never emails anyone.
export function useMarkPaid(onChanged, bottom = 72) {
  const [bar, setBar] = useState(null) // { text, paymentId?, error? }
  const [busy, setBusy] = useState(null)
  const last = useRef(null)
  const timer = useRef(null)

  const finish = useCallback(() => {
    clearTimeout(timer.current)
    if (last.current?.receipt) sendOrderReceipt(last.current.invoiceId).catch(() => {})
    last.current = null
    setBar(null)
  }, [])
  useEffect(() => () => {
    clearTimeout(timer.current)
    if (last.current?.receipt) sendOrderReceipt(last.current.invoiceId).catch(() => {})
    last.current = null
  }, [])

  // label: "Order 14" or "Invoice #1042"
  const markPaid = useCallback(async ({ invoiceId, method, label, amount, isOrder }) => {
    finish()
    setBusy(invoiceId)
    try {
      const paymentId = await markInvoicePaid(invoiceId, method)
      const name = PAYMENT_METHODS.find(m => m.id === method)?.label
      last.current = paymentId ? { invoiceId, receipt: isOrder && method === 'cash' } : null
      setBar({ paymentId, text: paymentId ? `${label} paid, ${price(amount)}${name ? (method === 'cash' ? ' in cash' : ` with ${name}`) : ''}` : `${label} was already paid` })
    } catch {
      setBar({ error: true, text: `${label} couldn't be marked paid. Check your connection and try again.` })
    }
    timer.current = setTimeout(finish, UNDO_MS)
    await Promise.resolve(onChanged?.()).catch(() => {})
    setBusy(null)
  }, [finish, onChanged])

  async function undo() {
    clearTimeout(timer.current)
    last.current = null
    const id = bar.paymentId
    setBar(null)
    try {
      await deletePayment(id)
    } catch {
      setBar({ error: true, text: "That couldn't be undone. Open the invoice to delete the payment." })
      timer.current = setTimeout(finish, UNDO_MS)
    }
    await onChanged?.()
  }

  const undoBar = bar && (
    <div role="status" data-testid="mark-paid-bar" className="fixed left-1/2 z-40 flex items-center gap-2 rounded-xl pl-4 pr-2 text-sm"
      style={{ bottom: `calc(${bottom}px + ${BOTTOM_INSET})`, transform: 'translateX(-50%)', width: 'max-content', maxWidth: 'calc(100vw - 32px)', minHeight: 48, background: bar.error ? '#991b1b' : 'var(--fill-pop, #111827)', color: '#fff', boxShadow: '0 6px 20px rgba(0,0,0,0.25)' }}>
      <span className="py-2 pr-2">{bar.text}</span>
      {bar.paymentId && <button type="button" onClick={undo} className="px-3 font-semibold" style={{ height: 40, background: 'none', border: 'none', color: '#c7d2fe', cursor: 'pointer' }}>Undo</button>}
    </div>
  )
  return { markPaid, busy, undoBar }
}

// The button itself: tap for the expected way to pay, the arrow for another.
export function MarkPaidButton({ method, onPay, disabled, big, long, quiet, testId }) {
  const label = PAYMENT_METHODS.find(m => m.id === method)?.label
  const h = big ? 46 : 36
  const colors = quiet
    ? { background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border-strong)' }
    : { background: 'var(--accent)', color: 'var(--accent-fg)', border: '1px solid var(--accent)' }
  return (
    <span className={`${long ? 'flex w-full' : 'inline-flex'} shrink-0`} style={{ opacity: disabled ? 0.5 : 1 }}>
      <button type="button" disabled={disabled} onClick={() => onPay(method)} data-testid={testId}
        className={`px-3.5 font-medium ${long ? 'flex-1' : ''}`} style={{ ...colors, height: h, borderRadius: '8px 0 0 8px', fontSize: big ? 15 : 14, cursor: 'pointer' }}>
        {long && label ? `Mark paid with ${method === 'cash' ? 'cash' : label}` : 'Mark paid'}
      </button>
      <PortalMenu mobileList trigger={<ChevronDown size={16} />} triggerLabel="Paid another way" triggerTestId={testId && `${testId}-other`}
        triggerStyle={{ ...colors, height: h, width: h, padding: 0, borderRadius: '0 8px 8px 0', borderLeft: quiet ? 'none' : '1px solid rgba(255,255,255,0.45)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', pointerEvents: disabled ? 'none' : undefined }}
        items={PAYMENT_METHODS.map(m => ({ label: m.label, onClick: () => onPay(m.id) }))} />
    </span>
  )
}
