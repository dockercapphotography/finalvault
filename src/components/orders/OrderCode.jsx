import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Copy, Download, Printer } from 'lucide-react'
import QRCode from 'qrcode'
import Button from '../ui/Button.jsx'
import RenameModal from '../ui/RenameModal.jsx'
import Toggle from '../ui/Toggle.jsx'
import CoverPhoto from './CoverPhoto.jsx'
import SignStyle from './SignStyle.jsx'
import { drawSign, printSign, saveBlob, SIGN_H, SIGN_W, signPdf } from './sign.js'
import { ORDER_METHODS, methodLabel, printedOrderUrl } from '../../utils/orderApi.js'
import { parseMoneyInput } from '../../utils/invoiceApi.js'
import { payLink } from '../../utils/payLinks.js'

// Order page setup, Page and code: the event, the permanent code, ways to
// pay, and the sign to print.

const text = { color: 'var(--text)' }
const muted = { color: 'var(--text-secondary)' }
const fieldStyle = { height: 38, boxSizing: 'border-box', padding: '0 12px', borderRadius: 8, fontSize: 14, background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border-strong)' }

function Box({ title, children }) {
  return <section className="rounded-xl px-5 py-4 flex flex-col gap-3" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}><h2 className="font-semibold" style={{ ...text, margin: 0, fontSize: 15 }}>{title}</h2>{children}</section>
}

// Saves when you leave the field or press Enter; an empty one goes back.
// check: turns the text into the value to save, or null to go back.
function SavedField({ value, onSave, check, ...rest }) {
  const [v, setV] = useState(value)
  const [from, setFrom] = useState(value)
  if (from !== value) { setFrom(value); setV(value) }
  const done = () => { const t = check ? check(v) : v.trim(); if (!t || String(t) === value) setV(value); else onSave(t) }
  return <input {...rest} value={v} onChange={e => setV(e.target.value)} onBlur={done} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} style={{ ...fieldStyle, width: '100%' }} />
}

export default function OrderCode({ page, event, rows, profile, userId, onPage, onRenameEvent, onNewEvent, onOldPhoto }) {
  const url = printedOrderUrl(page.slug)
  const [copied, setCopied] = useState(false)
  const [naming, setNaming] = useState(false)
  const [qr, setQr] = useState('')
  const [sign, setSign] = useState(null)
  const [signError, setSignError] = useState(false)
  const preview = useRef(null)
  const links = profile.payment_links || {}
  const ready = ORDER_METHODS.filter(m => m.id === 'cash' || (links[m.id] || '').trim())
  const on = ready.filter(m => page.methods.includes(m.id))
  const venmo = links.venmo?.trim() && page.methods.includes('venmo') && !payLink('venmo', links.venmo.trim(), 1).filled

  useEffect(() => { QRCode.toDataURL(url, { width: 480, margin: 1, errorCorrectionLevel: 'M' }).then(setQr) }, [url])

  const signData = JSON.stringify({
    studio: profile.business_name || profile.display_name || '', logoKeys: [profile.logo_dark_r2_key, profile.logo_r2_key], headline: page.headline, url,
    items: rows.filter(r => r.visible && r.on_sign && r.item.active).map(r => ({ name: r.item.name, price: r.item.default_unit_price, blurb: r.blurb || r.choices.map(c => c.name).join(', ') })),
    methods: on.map(m => (m.id === 'cash' ? 'cash' : m.label)),
    tips: page.tips_on && page.tip_on_sign, style: page.sign_style,
  })
  useEffect(() => {
    let stale = false
    // A color picker sends many changes in a row; draw once it slows down.
    const timer = setTimeout(() => drawSign(JSON.parse(signData)).then(cv => { if (!stale) { setSign(cv); setSignError(false) } }).catch(() => { if (!stale) setSignError(true) }), 80)
    return () => { stale = true; clearTimeout(timer) }
  }, [signData])
  useEffect(() => {
    const cv = preview.current
    if (!sign || !cv) return
    const g = cv.getContext('2d')
    g.imageSmoothingQuality = 'high'
    g.drawImage(sign, 0, 0, cv.width, cv.height)
  }, [sign])

  return (
    <div className="flex flex-col lg:flex-row gap-6 items-start">
      <div className="flex-1 min-w-0 w-full space-y-4">
        <Box title="Current event">
          <div className="flex flex-wrap gap-2.5">
            <div className="flex-1" style={{ minWidth: 180 }}><SavedField aria-label="Event name" value={event?.name || ''} maxLength={80} onSave={onRenameEvent} data-testid="event-name" /></div>
            <Button variant="secondary" onClick={() => setNaming(true)}>Start a new event</Button>
          </div>
          <p className="text-xs" style={{ ...muted, margin: 0 }}>New orders are filed under this name. A new event starts again at order 1.</p>
        </Box>
        <Box title="Your code">
          <div className="flex flex-wrap items-center gap-5">
            {qr && <img src={qr} alt="QR code for your order page" className="rounded-lg shrink-0" style={{ width: 132, height: 132, border: '1px solid var(--border)' }} />}
            <div className="flex-1 flex flex-col gap-2.5" style={{ minWidth: 200 }}>
              <a href={url} target="_blank" rel="noreferrer" className="block text-sm font-medium" style={{ color: 'var(--accent)', overflowWrap: 'anywhere' }} data-testid="order-url">{url.replace(/^https?:\/\//, '')}</a>
              <p className="text-xs" style={{ ...muted, margin: 0 }}>This code never changes. You can change items, prices and events without printing it again.</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => navigator.clipboard.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) }, () => {})}><Copy size={15} />{copied ? 'Copied' : 'Copy link'}</Button>
                <Button variant="secondary" onClick={() => QRCode.toDataURL(url, { width: 1600, margin: 2, errorCorrectionLevel: 'M' }).then(d => fetch(d)).then(r => r.blob()).then(b => saveBlob(b, 'order_code.png'))}><Download size={15} />Download code</Button>
              </div>
            </div>
          </div>
        </Box>
        <Box title="Ways to pay">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {ready.map(m => <Toggle key={m.id} label={methodLabel(m.id)} checked={page.methods.includes(m.id)} disabled={on.length === 1 && on[0].id === m.id}
              onChange={yes => onPage({ methods: yes ? [...page.methods, m.id] : page.methods.filter(x => x !== m.id) })} />)}
          </div>
          <p className="text-xs" style={{ ...muted, margin: 0 }}>To add more, save your payment links in <Link to="/account?tab=payment" style={{ color: 'var(--accent)' }}>Account, Invoicing</Link>.</p>
          {venmo && <p className="text-xs rounded-lg px-3 py-2.5" style={{ margin: 0, background: 'var(--surface-raised)', color: 'var(--text)' }}>Your Venmo link can&rsquo;t carry the amount, so customers type it themselves. A link like https://venmo.com/YourUsername fills it in.</p>}
        </Box>
        <Box title="Tips">
          <Toggle checked={page.tips_on} onChange={tips_on => onPage({ tips_on })} label="Take tips" description="On top of an order, or on their own" testId="tips-on" />
          {page.tips_on && <>
            <fieldset style={{ margin: 0, padding: 0, border: 'none' }}>
              <legend className="text-sm font-medium" style={{ ...text, padding: 0, marginBottom: 6 }}>Amounts to suggest</legend>
              <div className="grid grid-cols-3 gap-2.5" style={{ maxWidth: 300 }}>
                {page.tip_amounts.map((amount, i) => <SavedField key={i} aria-label={`Amount ${i + 1}`} inputMode="decimal" value={String(Number(amount))} maxLength={7} check={v => { const n = parseMoneyInput(v); return n >= 1 && n <= 1000 ? n : null }}
                  onSave={n => onPage({ tip_amounts: page.tip_amounts.map((x, j) => (j === i ? n : Number(x))) })} />)}
              </div>
              <p className="text-xs" style={{ ...muted, margin: '6px 0 0' }}>Customers can also enter their own amount.</p>
            </fieldset>
            <label className="block text-sm font-medium" style={text}>Message<span className="block mt-1.5 font-normal"><SavedField value={page.tip_text} maxLength={80} onSave={tip_text => onPage({ tip_text })} /></span></label>
            <Toggle checked={page.tip_on_sign} onChange={tip_on_sign => onPage({ tip_on_sign })} label="Say “Tips welcome” on the sign" testId="tips-sign" />
          </>}
        </Box>
        <Box title="Order page look">
          <label className="block text-sm font-medium" style={text}>Headline<span className="block mt-1.5 font-normal"><SavedField value={page.headline} maxLength={40} onSave={headline => onPage({ headline })} /></span></label>
          <div><h3 className="text-sm font-medium" style={{ ...text, margin: '0 0 8px' }}>Photo at the top</h3>
            <CoverPhoto page={page} userId={userId} onPage={onPage} onOldPhoto={onOldPhoto} />
          </div>
        </Box>
        <Box title="Sign style"><SignStyle saved={page.sign_style} onChange={(sign_style, soon) => onPage({ sign_style }, soon)} /></Box>
        <Box title="Receipts"><Toggle checked={page.cash_receipts} onChange={cash_receipts => onPage({ cash_receipts })} label="Email a receipt for cash orders" description="Sent when you mark the order paid. Venmo and PayPal send their own." /></Box>
      </div>
      <section aria-label="Sign" className="w-full lg:w-[400px] shrink-0 rounded-xl p-6 flex flex-col items-center gap-5 lg:sticky lg:top-4" style={{ background: 'var(--surface-raised)' }}>
        {signError ? <p role="alert" className="text-sm" style={{ color: 'var(--danger)' }}>The sign couldn&rsquo;t be drawn. Reload the page to try again.</p>
          : <canvas ref={preview} width={SIGN_W / 3} height={SIGN_H / 3} role="img" aria-label="Preview of the sign" data-testid="sign-preview" className="w-full" style={{ maxWidth: 330, aspectRatio: '8.5 / 11', background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,0.2), 0 8px 24px rgba(0,0,0,0.14)' }} />}
        <div className="flex gap-2">
          <Button disabled={!sign} onClick={() => printSign(sign)}><Printer size={15} />Print sign</Button>
          <Button variant="secondary" disabled={!sign} onClick={() => signPdf(sign).then(b => saveBlob(b, 'order_sign.pdf'))}><Download size={15} />PDF</Button>
        </div>
      </section>
      <RenameModal open={naming} value="" title="Start a new event" label="Event name" onClose={() => setNaming(false)} onSave={onNewEvent} />
    </div>
  )
}
