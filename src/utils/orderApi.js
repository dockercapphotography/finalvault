import { supabase } from '../supabaseClient.js'
import { INVOICE_PLATFORMS } from './invoiceApi.js'
import { deleteFiles } from './fileCleanup.js'
import { decodeImage, shrink } from '../components/collage/photos.js'
import { drawFramed } from '../components/orders/framing.js'

// ── Order page (sql/191) ─────────────────────────────────────────────────
// Customers go through the four public functions only. For the photographer,
// an order is an invoice with a row in invoice_orders.

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL
const checked = ({ data, error }) => { if (error) throw error; return data }

export const ORDER_METHODS = [...INVOICE_PLATFORMS.map(({ id, label }) => ({ id, label })), { id: 'cash', label: 'Cash' }]
export const methodLabel = id => ORDER_METHODS.find(m => m.id === id)?.label || id
// A tip without an order has no number.
export const orderTitle = number => (number == null ? 'Tip' : `Order ${number}`)
export const orderImage = key => (key ? `${WORKER_URL}/logo/${encodeURIComponent(key)}` : null)
// For the code and the sign: always the live address, so one printed from a
// test copy still works.
export const printedOrderUrl = slug => `https://final-vault.app/order/${slug}`
export const orderUrl = slug => `${window.location.origin}/order/${slug}`

// $10, but $12.50
export function price(value) {
  const n = Number(value) || 0
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: Number.isInteger(n) ? 0 : 2 })
}

// ── Customer ─────────────────────────────────────────────────────────────

export const getOrderPage = async slug => checked(await supabase.rpc('get_order_page', { p_slug: slug }))
export const getOrder = async token => checked(await supabase.rpc('get_order', { p_token: token }))
export const setOrderMethod = async (token, method) => checked(await supabase.rpc('set_order_method', { p_token: token, p_method: method }))

// { token, number } or { error: 'closed' | 'changed' | 'busy' | ... }
export const placeOrder = async ({ slug, key, name, email, method, items, total, tip }) => checked(await supabase.rpc('place_order', {
  p_slug: slug, p_key: key, p_name: name, p_email: email, p_method: method, p_items: items, p_total: total, p_tip: tip,
}))

// ── Photographer: setup ──────────────────────────────────────────────────

export const openOrderPage = async () => checked(await supabase.rpc('open_order_page'))
// Null until the setup page was opened once.
export const findOrderPage = async () => checked(await supabase.from('order_pages').select('*').maybeSingle())
export async function updateOrderPage(userId, fields) {
  return checked(await supabase.from('order_pages').update(fields).eq('photographer_id', userId).select('*').single())
}

export const getOrderEvents = async () => checked(await supabase.from('order_events').select('id, name, created_at, next_number').order('created_at', { ascending: false }))
export const startOrderEvent = async name => checked(await supabase.rpc('start_order_event', { p_name: name }))
// False when it can't go: it has orders. When it is the one taking orders,
// those go to `nextId` from then on.
export const deleteOrderEvent = async (id, nextId) => checked(await supabase.rpc('delete_order_event', { p_event_id: id, p_next_id: nextId }))
export async function renameOrderEvent(id, name) {
  checked(await supabase.from('order_events').update({ name }).eq('id', id).select('id').single())
}

export async function getOrderItems() {
  return checked(await supabase.from('order_page_items')
    .select('*, item:invoice_catalog_items(id, name, description, default_unit_price, unit_label, taxable_default, active)')
    .order('sort_order').order('created_at'))
}
export const addOrderItem = async fields => checked(await supabase.from('order_page_items').insert(fields).select('id').single())
export const updateOrderItem = async (id, fields) => checked(await supabase.from('order_page_items').update(fields).eq('id', id).select('id').single())
export const removeOrderItem = async id => checked(await supabase.from('order_page_items').delete().eq('id', id).select('id'))
export const sortOrderItems = ids => Promise.all(ids.map((id, i) => updateOrderItem(id, { sort_order: i })))

// Photos on the order page are public, so they are small copies kept next to
// the logos, which the image server already shows to anyone.
export async function uploadOrderPhoto(userId, source) {
  const cv = shrink(source, 1400)
  const g = cv.getContext('2d')
  g.globalCompositeOperation = 'destination-over' // see-through parts become white
  g.fillStyle = '#fff'
  g.fillRect(0, 0, cv.width, cv.height)
  const blob = await new Promise((ok, no) => cv.toBlob(b => (b ? ok(b) : no(new Error('The photo could not be read.'))), 'image/jpeg', 0.82))
  const key = `photographers/${userId}/logos/order-${crypto.randomUUID()}.jpg`
  const { data: { session } } = await supabase.auth.getSession()
  const form = new FormData()
  form.append('file', blob, 'photo.jpg')
  form.append('key', key)
  const res = await fetch(`${WORKER_URL}/watermark-upload`, { method: 'POST', headers: { Authorization: `Bearer ${session?.access_token}` }, body: form })
  if (res.status === 429) throw new Error('That was a lot of photos at once. Wait a minute and try again.')
  if (!res.ok) throw new Error('The photo could not be uploaded. Check your connection and try again.')
  return key
}

export const photoKeys = photos => [...new Set((photos || []).flatMap(p => [p.key, p.src]))]

// Uploads what is new: the whole photo once (src), to frame it again later,
// and the framed square customers get (key), kept small for a busy hall.
// Returns { photos, uploaded }; on an error the uploads are removed again.
export async function saveItemPhotos(userId, list) {
  const uploaded = [], photos = []
  const upload = async cv => { const key = await uploadOrderPhoto(userId, cv); uploaded.push(key); return key }
  try {
    for (const p of list) {
      let { key, src } = p
      if (!key || p.changed) {
        const source = p.source || await fetch(orderImage(src)).then(r => { if (!r.ok) throw new Error('The photo could not be loaded.'); return r.blob() }).then(decodeImage)
        src ||= await upload(source)
        key = await upload(drawFramed(source, p, 720))
      }
      photos.push({ key, src, x: p.x, y: p.y, zoom: Math.round(p.zoom * 1000) / 1000 })
    }
  } catch (err) {
    deleteFiles(uploaded)
    throw err
  }
  return { photos, uploaded }
}

// ── Photographer: orders ─────────────────────────────────────────────────

export function linesText(lines) {
  return [...(lines || [])].sort((a, b) => a.sort_order - b.sort_order).map(l => {
    const qty = Number(l.quantity)
    return `${qty === 1 ? '' : `${qty} × `}${l.title}${l.description ? ` (${l.description})` : ''}`
  }).join(', ')
}

export async function getOrders(eventId) {
  const rows = []
  for (let from = 0; ; from += 500) {
    const part = checked(await supabase.from('invoice_orders')
      .select('invoice_id, order_number, customer_name, method, photos, placed_at, invoice:invoices(status, invoice_number, invoice_line_items(catalog_item_id, title, description, quantity, unit_price, sort_order), invoice_payments(method, amount, created_at))')
      .eq('event_id', eventId).order('placed_at', { ascending: false }).order('invoice_id').range(from, from + 499))
    rows.push(...part)
    if (part.length < 500) break
  }
  const totals = {}
  for (let i = 0; i < rows.length; i += 100) {
    const part = checked(await supabase.from('invoice_totals').select('invoice_id, total, balance_due, payment_status')
      .in('invoice_id', rows.slice(i, i + 100).map(r => r.invoice_id)))
    part.forEach(t => { totals[t.invoice_id] = t })
  }
  return rows.map(r => {
    const t = totals[r.invoice_id] || {}
    const payment = [...r.invoice.invoice_payments].sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0]
    return {
      id: r.invoice_id, number: r.order_number, name: r.customer_name, photos: r.photos, placedAt: r.placed_at,
      items: linesText(r.invoice.invoice_line_items), lines: r.invoice.invoice_line_items, payments: r.invoice.invoice_payments,
      tip: r.invoice.invoice_line_items.filter(isTip).reduce((n, l) => n + lineCents(l), 0) / 100,
      total: Number(t.total || 0), balance: Number(t.balance_due || 0),
      state: r.invoice.status === 'void' ? 'cancelled' : t.payment_status === 'paid' ? 'paid' : 'waiting',
      method: payment?.method || r.method,
    }
  })
}

const isTip = l => !l.catalog_item_id && l.title === 'Tip'
const lineCents = l => Math.round(Number(l.quantity) * Number(l.unit_price) * 100)

// What was sold, from the paid orders only. Amounts in dollars.
export function eventTotals(orders) {
  const paid = orders.filter(o => o.state === 'paid')
  const items = {}, methods = {}
  let tips = 0, tipCount = 0, lines = 0, total = 0
  for (const o of paid) {
    total += Math.round(o.total * 100)
    let tipped = false
    for (const l of o.lines) {
      const cents = lineCents(l), qty = Number(l.quantity)
      lines += cents
      if (isTip(l)) { tips += cents; tipped = true; continue }
      const item = items[l.catalog_item_id || l.title] ||= { title: l.title, qty: 0, cents: 0, choices: {} }
      item.qty += qty
      item.cents += cents
      if (l.description) item.choices[l.description] = (item.choices[l.description] || 0) + qty
    }
    if (tipped) tipCount++
    for (const p of o.payments) methods[p.method || 'other'] = (methods[p.method || 'other'] || 0) + Math.round(Number(p.amount) * 100)
  }
  return {
    orders: paid.filter(o => o.number != null).length,
    items: Object.values(items).map(i => ({ title: i.title, qty: Math.round(i.qty * 100) / 100, amount: i.cents / 100, choices: Object.entries(i.choices).sort((a, b) => b[1] - a[1]) })).sort((a, b) => b.amount - a.amount),
    tips: tips / 100, tipCount,
    // Discounts or tax added to an invoice afterwards.
    changes: (total - lines) / 100,
    total: total / 100,
    methods: Object.entries(methods).map(([id, cents]) => ({ id, amount: cents / 100 })).sort((a, b) => b.amount - a.amount),
    waiting: orders.filter(o => o.state === 'waiting').reduce((n, o) => n + Math.round(o.balance * 100), 0) / 100,
  }
}

export async function saveOrderPhotos(invoiceId, photos) {
  checked(await supabase.from('invoice_orders').update({ photos: photos.trim() || null }).eq('invoice_id', invoiceId).select('invoice_id').single())
}

// Logs everything still owed. Null when it was already paid.
export async function markInvoicePaid(invoiceId, method) {
  const d = new Date()
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return checked(await supabase.rpc('mark_invoice_paid', { p_invoice: invoiceId, p_method: method || null, p_date: today }))
}

// The database decides whether one is due: cash orders only, once each.
// The PDF is made here and attached; without it the email still goes out.
export async function sendOrderReceipt(invoiceId) {
  let pdf = null
  try {
    const { token } = checked(await supabase.from('invoice_orders').select('token').eq('invoice_id', invoiceId).single())
    const { buildOrderReceiptPdf } = await import('./orderReceiptPdf.js')
    const blob = await buildOrderReceiptPdf(await getOrder(token))
    pdf = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(blob) })
  } catch { /* send it without the PDF */ }
  return checked(await supabase.rpc('send_order_receipt', { p_invoice: invoiceId, p_pdf: pdf }))
}
