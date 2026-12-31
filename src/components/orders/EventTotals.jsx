import Modal from '../ui/Modal.jsx'
import { PAYMENT_METHODS } from '../../utils/invoiceApi.js'
import { eventTotals, price } from '../../utils/orderApi.js'

// What one event brought in: each item with how many were sold, tips, and how
// people paid. Counts paid orders only.

function Line({ title, detail, qty, amount, strong }) {
  return (
    <tr style={{ borderTop: '1px solid var(--border)' }}>
      <th scope="row" className="text-left py-2.5 pr-3" style={{ fontWeight: strong ? 600 : 500 }}>{title}{detail && <span className="block text-xs font-normal mt-0.5" style={{ color: 'var(--text-secondary)' }}>{detail}</span>}</th>
      <td className="text-right py-2.5 px-3 align-top" style={{ color: 'var(--text-secondary)' }}>{qty}</td>
      <td className="text-right py-2.5 align-top" style={{ fontWeight: strong ? 600 : 500 }}>{price(amount)}</td>
    </tr>
  )
}

export default function EventTotals({ name, orders, onClose }) {
  const t = eventTotals(orders)
  const label = id => PAYMENT_METHODS.find(m => m.id === id)?.label || 'Other'
  const head = { color: 'var(--text-secondary)', fontWeight: 500 }
  return (
    <Modal title={name || 'Event totals'} onClose={onClose}>
      <div className="flex flex-col gap-6 text-sm" style={{ color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }} data-testid="event-totals">
        {!t.total ? <p style={{ margin: 0, color: 'var(--text-secondary)' }}>Nothing is marked paid yet. Totals count paid orders only.</p> : <>
          <table className="w-full" style={{ borderCollapse: 'collapse' }}>
            <thead><tr><th scope="col" className="text-left pb-2" style={head}>Sold</th><th scope="col" className="text-right pb-2 px-3" style={head}>Number</th><th scope="col" className="text-right pb-2" style={head}>Amount</th></tr></thead>
            <tbody>
              {t.items.map((i, n) => <Line key={n} title={i.title} detail={i.choices.map(([c, q]) => `${c} ${q}`).join(', ')} qty={i.qty} amount={i.amount} />)}
              {t.tips > 0 && <Line title="Tips" qty={t.tipCount} amount={t.tips} />}
              {t.changes !== 0 && <Line title="Discounts and tax" amount={t.changes} />}
              <Line strong title="Total paid" detail={`${t.orders} ${t.orders === 1 ? 'order' : 'orders'}`} amount={t.total} />
            </tbody>
          </table>
          <table className="w-full" style={{ borderCollapse: 'collapse' }}>
            <thead><tr><th scope="col" className="text-left pb-2" style={head}>Paid with</th><th scope="col" className="sr-only">Number</th><th scope="col" className="text-right pb-2" style={head}>Amount</th></tr></thead>
            <tbody>{t.methods.map(m => <Line key={m.id} title={label(m.id)} amount={m.amount} />)}</tbody>
          </table>
        </>}
        {t.waiting > 0 && <p style={{ margin: 0, color: 'var(--text-secondary)' }}>{price(t.waiting)} is still waiting for payment and isn&rsquo;t counted.</p>}
      </div>
    </Modal>
  )
}
