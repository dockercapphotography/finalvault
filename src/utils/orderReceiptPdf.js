import { methodLabel, orderTitle } from './orderApi.js'
import { blackLogo } from '../components/orders/sign.js'
import { pdfText } from './shotListPdf.js'

// The PDF receipt of a paid order. Made in the browser, so the customer's page
// and the emailed receipt use the same one. order: from getOrder (get_order).

const W = 612, M = 64 // US Letter, points
const money = n => (Number(n) || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
const day = d => new Date(`${d}T00:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })

export const receiptFilename = order => `Receipt_${order.number == null ? 'Tip' : `Order_${order.number}`}_Invoice_${order.invoice_number}.pdf`

export async function buildOrderReceiptPdf(order) {
  const [{ jsPDF }, logo] = await Promise.all([import('jspdf'), blackLogo([order.logo_dark_key, order.logo_key], 800, 200)])
  const doc = new jsPDF({ unit: 'pt', format: 'letter', compress: true })
  const right = W - M
  const text = (s, x, y, size, weight = 'normal', align = 'left', color = 0) => {
    doc.setFont('helvetica', weight).setFontSize(size).setTextColor(color)
    doc.text(typeof s === 'string' ? pdfText(s) : s, x, y, { align })
  }
  const rule = (y, width = 0.75, color = 205) => { doc.setDrawColor(color).setLineWidth(width); doc.line(M, y, right, y) }

  if (logo) {
    const k = Math.min(200 / logo.width, 50 / logo.height)
    doc.addImage(logo.toDataURL('image/png'), 'PNG', M, 56, logo.width * k, logo.height * k, undefined, 'FAST')
  } else text(order.studio, M, 84, 18, 'bold')

  text('Receipt', M, 162, 30, 'bold')
  text([orderTitle(order.number), order.event].filter(Boolean).join(', '), M, 184, 11, 'normal', 'left', 90)

  const facts = [['Paid by', order.name], ['Paid to', order.studio], ['Date', order.paid_on && day(order.paid_on)], ['Invoice', `#${order.invoice_number}`]].filter(f => f[1])
  let y = 222
  for (const [name, value] of facts) {
    text(name, M, y, 11, 'normal', 'left', 90)
    const lines = doc.setFont('helvetica', 'normal').setFontSize(11).splitTextToSize(pdfText(value), right - M - 90)
    text(lines, M + 90, y, 11)
    y += 18 * lines.length
  }
  y += 16
  rule(y, 1.5, 0)
  for (const l of order.items || []) {
    const qty = Number(l.qty)
    const lines = doc.setFont('helvetica', 'normal').setFontSize(12).splitTextToSize(pdfText(`${l.title}${l.choice ? `, ${l.choice}` : ''}`), right - M - 110)
    const h = 30 + (lines.length - 1) * 15 + (qty !== 1 ? 14 : 0)
    if (y + h > 700) { doc.addPage(); y = 60 }
    text(lines, M, y + 20, 12)
    if (qty !== 1) text(`${qty} x ${money(l.price)}`, M, y + 20 + lines.length * 15 - 1, 10, 'normal', 'left', 90)
    text(money(l.price * qty), right, y + 20, 12, 'normal', 'right')
    y += h
    rule(y)
  }
  // Discounts or tax added to the invoice afterwards.
  const changes = Number(order.total) - (order.items || []).reduce((n, l) => n + Math.round(l.price * l.qty * 100), 0) / 100
  if (Math.abs(changes) >= 0.005) {
    text('Discounts and tax', M, y + 20, 12)
    text(money(changes), right, y + 20, 12, 'normal', 'right')
    y += 30
  }
  const ways = (order.paid_with || []).filter(Boolean).map(id => (id === 'cash' ? 'cash' : methodLabel(id)))
  text(ways.length ? `Paid with ${ways.join(' and ')}` : 'Paid', M, y + 30, 15, 'bold')
  text(money(order.total), right, y + 30, 15, 'bold', 'right')
  return doc.output('blob')
}
