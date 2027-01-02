import { supabase } from '../supabaseClient.js'

// ── Codes for photos picked at the booth (sql/197) ───────────────────────

const checked = ({ data, error }) => { if (error) throw error; return data }

// Customer
export const codesOpen = async slug => checked(await supabase.rpc('booth_codes_open', { p_slug: slug }))
export const findPicks = async (slug, code) => checked(await supabase.rpc('find_booth_picks', { p_slug: slug, p_code: code }))
export const getPicks = async token => checked(await supabase.rpc('get_booth_picks', { p_token: token }))
// { done, order_token } or { error }
export const finishPicks = async ({ token, key, kept, form, method, items, total, tip }) => checked(await supabase.rpc('finish_booth_picks', {
  p_token: token, p_key: key, p_kept: kept, p_form: form, p_method: method, p_items: items, p_total: total, p_tip: tip,
}))

// Photographer
export const savePicks = async p => checked(await supabase.rpc('save_booth_picks', {
  p_id: p.id, p_session: p.session, p_questionnaire: p.form || null, p_free: p.free, p_extra: p.extra || null, p_photos: p.photos, p_images: p.images,
}))
export const getDonePicks = async ids => checked(await supabase.from('booth_picks').select('id, kept, order_number, invoice_id, done_at, submission:session_submissions(credit_handle)').in('id', ids).not('done_at', 'is', null))
// Which of these invoices are paid.
export const getPaid = async ids => checked(await supabase.from('invoice_totals').select('invoice_id').in('invoice_id', ids).eq('payment_status', 'paid')).map(r => r.invoice_id)

export const picksUrl = token => `${window.location.origin}/picks/${token}`
// A copy that runs on the photographer's computer: phones can't open its codes.
export const onlyHere = () => /^(localhost|127\.)/.test(window.location.hostname)

// The cheapest way to get n more photos: [{ id, name, qty, price }]. A bundle can
// be cheaper than fewer single photos, and then holds more than they picked.
export function bestPrice(n, items, extraId) {
  const ways = items.filter(i => !i.sold_out && !i.choices.length && (i.id === extraId || (i.deal_item_id === extraId && i.deal_qty)))
    .map(i => ({ item: i, covers: i.id === extraId ? 1 : i.deal_qty, cents: Math.round(i.price * 100) }))
  const best = [{ cents: 0, uses: [] }]
  for (let k = 1; k <= n; k++) {
    for (const w of ways) {
      const before = best[Math.max(0, k - w.covers)]
      if (before && (!best[k] || before.cents + w.cents < best[k].cents)) best[k] = { cents: before.cents + w.cents, uses: [...before.uses, w.item] }
    }
    if (!best[k]) return null // nothing to sell them with
  }
  const lines = new Map()
  for (const i of best[n].uses) lines.set(i.id, { id: i.id, name: i.name, price: i.price, qty: (lines.get(i.id)?.qty || 0) + 1 })
  // spare: how many more would cost the same
  const covers = best[n].uses.reduce((sum, i) => sum + ways.find(w => w.item === i).covers, 0)
  return { lines: [...lines.values()], total: best[n].cents / 100, spare: covers - n }
}
