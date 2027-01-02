import { useNavigate } from 'react-router-dom'
import { Images, Megaphone, Monitor, Pencil, QrCode, Receipt } from 'lucide-react'
import Button from '../components/ui/Button.jsx'
import PageHeader from '../components/ui/PageHeader.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'

// Tools: small makers that use what is already in the account: collages,
// Instagram ads, the order page with its sign, and the slideshow for the booth.

export default function Tools() {
  const navigate = useNavigate()
  useDocumentTitle('Tools')

  return (
    <div className="space-y-7">
      <PageHeader title="Tools" subtitle="Made from the photos, logo and prices already in your account." />

      <section aria-label="Collage" className="rounded-xl overflow-hidden flex flex-col sm:flex-row" style={{ maxWidth: 760, background: 'var(--surface)', border: '1px solid var(--border)' }}>
        <div className="flex items-center justify-center shrink-0 p-6 sm:w-56" style={{ background: 'var(--surface-raised)' }} aria-hidden="true">
          <div className="grid gap-1.5" style={{ width: 112, height: 140, gridTemplateColumns: '2fr 1fr', gridTemplateRows: '1fr 1fr' }}>
            {['span 2', 'auto', 'auto'].map((row, i) => (
              <div key={i} className="flex items-center justify-center rounded" style={{ gridRow: row, background: i ? '#a5b4fc' : 'var(--accent)' }}>
                {i === 0 && <Images size={26} color="#fff" strokeWidth={1.6} />}
              </div>
            ))}
          </div>
        </div>
        <div className="flex flex-col items-start justify-center gap-1 p-5 sm:p-7">
          <h2 className="text-base font-semibold" style={{ margin: 0, color: 'var(--text)' }}>Collage</h2>
          <p className="text-sm" style={{ margin: '0 0 14px', color: 'var(--text-secondary)' }}>Pick photos from any gallery, choose a layout, and export for Instagram, a story or a print.</p>
          <Button onClick={() => navigate('/tools/collage')}><Images size={15} /><span data-testid="collage-open">Open</span></Button>
        </div>
      </section>

      <section aria-label="Instagram ads" className="rounded-xl overflow-hidden flex flex-col sm:flex-row" style={{ maxWidth: 760, background: 'var(--surface)', border: '1px solid var(--border)' }}>
        <div className="flex items-center justify-center shrink-0 p-6 sm:w-56" style={{ background: 'var(--surface-raised)' }} aria-hidden="true">
          <div className="flex flex-col justify-end rounded overflow-hidden" style={{ width: 112, height: 140, background: '#a5b4fc' }}>
            <div className="flex flex-col gap-1.5 p-3" style={{ background: 'var(--accent)' }}><div style={{ height: 14, background: '#fff', borderRadius: 2 }} /><div style={{ height: 6, width: '70%', background: '#fff', opacity: 0.7, borderRadius: 2 }} /></div>
          </div>
        </div>
        <div className="flex flex-col items-start justify-center gap-1 p-5 sm:p-7">
          <h2 className="text-base font-semibold" style={{ margin: 0, color: 'var(--text)' }}>Instagram ads</h2>
          <p className="text-sm" style={{ margin: '0 0 14px', color: 'var(--text-secondary)' }}>Posts, stories and short videos for your bookings, reviews and giveaways, filled in from your signup pages.</p>
          <Button onClick={() => navigate('/tools/ads')}><Megaphone size={15} /><span data-testid="ads-open">Open</span></Button>
        </div>
      </section>

      <section aria-label="Order page" className="rounded-xl overflow-hidden flex flex-col sm:flex-row" style={{ maxWidth: 760, background: 'var(--surface)', border: '1px solid var(--border)' }}>
        <div className="flex items-center justify-center shrink-0 p-6 sm:w-56" style={{ background: 'var(--surface-raised)' }} aria-hidden="true">
          <div className="flex items-center justify-center rounded" style={{ width: 112, height: 140, background: 'var(--accent)' }}><QrCode size={56} color="#fff" strokeWidth={1.4} /></div>
        </div>
        <div className="flex flex-col items-start justify-center gap-1 p-5 sm:p-7">
          <h2 className="text-base font-semibold" style={{ margin: 0, color: 'var(--text)' }}>Order page</h2>
          <p className="text-sm" style={{ margin: '0 0 14px', color: 'var(--text-secondary)' }}>Customers scan one code at your booth, choose what they want and pay. Each order becomes an invoice.</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => navigate('/tools/orders')}><Pencil size={15} /><span data-testid="order-setup">Set up</span></Button>
            <Button variant="secondary" onClick={() => navigate('/financials?view=orders')}><Receipt size={15} />See orders</Button>
          </div>
        </div>
      </section>

      <section aria-label="Booth screen" className="rounded-xl overflow-hidden flex flex-col sm:flex-row" style={{ maxWidth: 760, background: 'var(--surface)', border: '1px solid var(--border)' }}>
        <div className="flex items-center justify-center shrink-0 p-6 sm:w-56" style={{ background: 'var(--surface-raised)' }} aria-hidden="true">
          <div className="grid rounded overflow-hidden" style={{ width: 152, height: 86, gridTemplateColumns: '1fr 1fr 44px', gap: 3, background: '#0b0f19', border: '4px solid #0b0f19' }}>
            <div style={{ background: '#a5b4fc' }} /><div style={{ background: '#a5b4fc' }} /><div className="flex items-end justify-center pb-2" style={{ background: 'var(--accent)' }}><QrCode size={28} color="#fff" strokeWidth={1.6} /></div>
          </div>
        </div>
        <div className="flex flex-col items-start justify-center gap-1 p-5 sm:p-7">
          <h2 className="text-base font-semibold" style={{ margin: 0, color: 'var(--text)' }}>Booth screen</h2>
          <p className="text-sm" style={{ margin: '0 0 14px', color: 'var(--text-secondary)' }}>A slideshow for your booth’s monitor, with your order code and prices. Customers can pick their photos on it too, straight from Lightroom.</p>
          <Button onClick={() => navigate('/tools/booth')}><Monitor size={15} /><span data-testid="booth-open">Open</span></Button>
        </div>
      </section>
    </div>
  )
}
