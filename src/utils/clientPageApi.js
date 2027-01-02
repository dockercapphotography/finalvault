import { supabase } from '../supabaseClient.js'
import { todayIso } from './invoiceApi.js'
import { orderTitle } from './orderApi.js'

// The Client pages in the New UI (sql/202).

const checked = ({ data, error }) => { if (error) throw error; return data }

// client id -> { next, last, galleries, owes, overdue, booth, event, event_at,
// spent, pick, in_gallery, sent_at }
export async function getClientDetails() {
  const rows = checked(await supabase.rpc('get_client_list', { p_today: todayIso() }))
  return new Map(rows.map(r => [r.id, r]))
}

export const moveToClients = async id => checked(await supabase.from('clients').update({ moved_to_clients: true }).eq('id', id).select('id').single())

// Newest first, orders from the order page included.
export async function getClientInvoices(clientId) {
  const [rows, totals] = await Promise.all([
    supabase.from('invoices').select('id, invoice_number, status, created_at, due_date, session_id, sessions(name), invoice_orders(order_number, placed_at, order_events(name))')
      .eq('client_id', clientId).order('created_at', { ascending: false }).then(checked),
    supabase.from('invoice_totals').select('invoice_id, total, amount_paid, balance_due, payment_status, is_overdue, next_due_date').eq('client_id', clientId).then(checked),
  ])
  const byId = Object.fromEntries(totals.map(t => [t.invoice_id, t]))
  return rows.map(({ invoice_orders, sessions, ...r }) => {
    const t = byId[r.id] || {}, o = Array.isArray(invoice_orders) ? invoice_orders[0] : invoice_orders
    return {
      ...r,
      title: o ? orderTitle(o.order_number) : `Invoice ${r.invoice_number}`,
      order: o ? { placed_at: o.placed_at, event: o.order_events?.name || '' } : null,
      session_name: sessions?.name || '',
      total: Number(t.total || 0), balance_due: Number(t.balance_due || 0), payment_status: t.payment_status || 'unpaid',
      is_overdue: !!t.is_overdue, next_due_date: t.next_due_date || r.due_date || null,
    }
  })
}

// Events where they filled out a form, newest first: what they picked there and
// whether their photos were sent.
export async function getClientEvents(clientId) {
  const forms = checked(await supabase.from('session_submissions').select('id, session_id, submitted_at, credit_handle, sessions(name, session_date)').eq('client_id', clientId).order('submitted_at', { ascending: false }))
  if (!forms.length) return []
  const ids = forms.map(f => f.id)
  const [picks, people] = await Promise.all([
    supabase.from('booth_picks').select('id, photos, kept, submission_id, invoice_id').in('submission_id', ids).then(checked),
    supabase.from('photo_people').select('submission_id, sent_at, opened_at, photo_person_images(image_id)').in('submission_id', ids).then(checked),
  ])
  return forms.map(f => {
    const p = people.find(x => x.submission_id === f.id)
    return { ...f, name: f.sessions?.name || 'Event', pick: picks.find(b => b.submission_id === f.id) || null, photos: p ? { count: p.photo_person_images.length, sent_at: p.sent_at, opened_at: p.opened_at } : null }
  })
}

// Someone the order page added, with nothing else since. The same rule as
// get_client_list in sql/202.
export const isBoothBuyer = ({ client, invoices, sessions, galleries, contracts }) =>
  !client.moved_to_clients && !sessions.length && !galleries.length && !contracts.length
  && invoices.every(i => i.order) && invoices.some(i => i.order.placed_at === client.created_at)

// ── Dates ────────────────────────────────────────────────────────────────
const at = iso => new Date(String(iso).length === 10 ? `${iso}T12:00:00` : iso)
// "January 24", with the year when it isn't this one
export const longDay = iso => { const d = at(iso); return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }) }
export const monthOf = iso => at(iso).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
