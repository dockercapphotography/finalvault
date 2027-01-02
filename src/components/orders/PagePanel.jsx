import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Copy, Download } from 'lucide-react'
import QRCode from 'qrcode'
import Button from '../ui/Button.jsx'
import Toggle from '../ui/Toggle.jsx'
import { PanelSection } from '../tools/controls.jsx'
import CoverPhoto from './CoverPhoto.jsx'
import SavedField from './SavedField.jsx'
import { saveBlob, signMethods } from './sign.js'
import { ORDER_METHODS, methodLabel, printedOrderUrl } from '../../utils/orderApi.js'
import { parseMoneyInput } from '../../utils/invoiceApi.js'
import { payLink } from '../../utils/payLinks.js'

// Order page setup, Page: the permanent code, the top of the page, ways to
// pay, tips and receipts.

const muted = { margin: 0, color: 'var(--text-secondary)' }
const label = 'flex flex-col gap-1.5 text-sm'
const text = { color: 'var(--text)' }

export default function PagePanel({ page, profile, userId, onPage, onOldPhoto, onTyping }) {
  const url = printedOrderUrl(page.slug)
  const [copied, setCopied] = useState(false)
  const [qr, setQr] = useState('')
  const links = profile.payment_links || {}
  const ready = ORDER_METHODS.filter(m => m.id === 'cash' || (links[m.id] || '').trim())
  const on = signMethods(page, profile)
  const venmo = links.venmo?.trim() && page.methods.includes('venmo') && !payLink('venmo', links.venmo.trim(), 1).filled
  useEffect(() => { QRCode.toDataURL(url, { width: 480, margin: 1, errorCorrectionLevel: 'M' }).then(setQr) }, [url])

  return (
    <>
      <PanelSection title="Your code">
        <div className="flex items-center gap-4">
          {qr && <img src={qr} alt="QR code for your order page" className="rounded-lg shrink-0" style={{ width: 96, height: 96, border: '1px solid var(--border)' }} />}
          <div className="flex flex-col items-start gap-2">
            <Button size="sm" variant="secondary" onClick={() => navigator.clipboard.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) }, () => {})}><Copy size={14} />{copied ? 'Copied' : 'Copy link'}</Button>
            <Button size="sm" variant="secondary" onClick={() => QRCode.toDataURL(url, { width: 1600, margin: 2, errorCorrectionLevel: 'M' }).then(d => fetch(d)).then(r => r.blob()).then(b => saveBlob(b, 'order_code.png'))}><Download size={14} />Download code</Button>
          </div>
        </div>
        <a href={url} target="_blank" rel="noreferrer" className="text-sm font-medium" style={{ color: 'var(--accent-ink, var(--accent))', overflowWrap: 'anywhere' }} data-testid="order-url">{url.replace(/^https?:\/\//, '')}</a>
        <p className="text-xs" style={muted}>This code never changes. You can change items, prices and events without printing it again.</p>
      </PanelSection>
      <PanelSection title="Top of the page">
        <label className={label} style={text}>Headline<SavedField value={page.headline} maxLength={40} onSave={headline => onPage({ headline })} onTyping={v => onTyping(v === null ? null : { headline: v })} data-testid="page-headline" /></label>
        <CoverPhoto page={page} userId={userId} onPage={onPage} onOldPhoto={onOldPhoto} />
      </PanelSection>
      <PanelSection title="Ways to pay">
        {ready.map(m => <Toggle key={m.id} label={methodLabel(m.id)} checked={page.methods.includes(m.id)} disabled={on.length === 1 && on[0].id === m.id}
          onChange={yes => onPage({ methods: yes ? [...page.methods, m.id] : page.methods.filter(x => x !== m.id) })} />)}
        <p className="text-xs" style={muted}>To add more, save your payment links in <Link to="/account?tab=payment" style={{ color: 'var(--accent-ink, var(--accent))' }}>Account, Invoicing</Link>.</p>
        {venmo && <p className="text-xs rounded-lg px-3 py-2.5" style={{ margin: 0, background: 'var(--surface-raised)', color: 'var(--text)' }}>Your Venmo link can&rsquo;t carry the amount, so customers type it themselves. A link like https://venmo.com/YourUsername fills it in.</p>}
      </PanelSection>
      <PanelSection title="Tips">
        <Toggle checked={page.tips_on} onChange={tips_on => onPage({ tips_on })} label="Take tips" description="On top of an order, or on their own" testId="tips-on" />
        {page.tips_on && <>
          <fieldset style={{ margin: 0, padding: 0, border: 'none' }}>
            <legend className="text-sm" style={{ ...text, padding: 0, marginBottom: 6 }}>Amounts to suggest</legend>
            <div className="grid grid-cols-3 gap-2">
              {page.tip_amounts.map((amount, i) => <SavedField key={i} aria-label={`Amount ${i + 1}`} inputMode="decimal" value={String(Number(amount))} maxLength={7} check={v => { const n = parseMoneyInput(v); return n >= 1 && n <= 1000 ? n : null }}
                onSave={n => onPage({ tip_amounts: page.tip_amounts.map((x, j) => (j === i ? n : Number(x))) })} />)}
            </div>
            <p className="text-xs" style={{ ...muted, marginTop: 6 }}>Customers can also enter their own amount.</p>
          </fieldset>
          <label className={label} style={text}>Message<SavedField value={page.tip_text} maxLength={80} onSave={tip_text => onPage({ tip_text })} /></label>
        </>}
      </PanelSection>
      <PanelSection title="Receipts" last>
        <Toggle checked={page.cash_receipts} onChange={cash_receipts => onPage({ cash_receipts })} label="Email a receipt for cash orders" description="Sent when you mark the order paid. Venmo and PayPal send their own." />
      </PanelSection>
    </>
  )
}
