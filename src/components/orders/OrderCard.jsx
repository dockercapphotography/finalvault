import { useState } from 'react'
import { Card, inputStyle } from '../invoices/invoiceUi.jsx'
import { methodLabel, orderTitle, saveOrderPhotos } from '../../utils/orderApi.js'

// Invoice page: where the order came from, and a place to note which photos
// the customer picked. The note saves by itself and is never shown to them.
export default function OrderCard({ invoiceId, order }) {
  const [photos, setPhotos] = useState(order.photos || '')
  const [saved, setSaved] = useState(order.photos || '')
  const [note, setNote] = useState('')

  async function save() {
    if (photos.trim() === saved) return
    setNote('Saving…')
    try {
      await saveOrderPhotos(invoiceId, photos)
      setSaved(photos.trim())
      setNote('Saved')
    } catch {
      setNote("Couldn't be saved. Check your connection and try again.")
    }
  }
  return (
    <Card title={orderTitle(order.order_number)} testId="order-card">
      <div className="px-5 py-4 flex flex-col gap-4">
        <p className="text-sm" style={{ margin: 0, color: 'var(--text)' }}>{order.event?.name}<span className="block text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
          {new Date(order.placed_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}, {order.order_number == null && order.customer_name && `from ${order.customer_name}, `}chose {methodLabel(order.method)}</span></p>
        {order.order_number != null && <label className="block text-sm font-medium" style={{ color: 'var(--text)' }}>Photos they picked
          <input value={photos} maxLength={500} placeholder="4821, 4830, 4844" onChange={e => { setPhotos(e.target.value); setNote('') }} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
            data-testid="order-photos" className="block w-full mt-1.5" style={inputStyle} />
          <span role="status" className="block text-xs font-normal mt-1.5" style={{ color: 'var(--text-secondary)' }}>{note || 'Only you see this.'}</span>
        </label>}
      </div>
    </Card>
  )
}
