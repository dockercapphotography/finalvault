import { supabase } from '../../supabaseClient.js'
import { getSignupPage, getSignupPages, getSlots } from '../../utils/signupApi.js'
import { decodeImage, shrink } from '../collage/photos.js'
import { ids } from './words.js'

// Ad maker: words that are already in the account. Signup pages give the
// event, the session types with their prices and how many times are open; the
// website gives packages and reviews.

const money = n => `$${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`
const short = t => { const s = (t || '').replace(/\s+/g, ' ').trim(); return s.length <= 34 ? s : '' }
const length = m => (!m ? '' : m % 60 ? `${m} min` : m === 60 ? '60 min' : `${m / 60} hours`)

// [{ id: 'page:…', name, text }], for the "Fill it in from" list.
export async function listSources() {
  const [pages, site] = await Promise.all([getSignupPages(), getSite()])
  return [
    ...pages.filter(p => !p.archived_at).map(p => ({ id: `page:${p.id}`, name: p.title || 'Signup page', text: p.slot_total ? `Signup page, ${p.slot_total - p.slot_claimed} of ${p.slot_total} times open` : 'Signup page' })),
    ...(site.packages.length ? [{ id: 'site', name: 'Your website prices', text: `${site.packages.length} package${site.packages.length === 1 ? '' : 's'}` }] : []),
  ]
}

async function getSite() {
  const { data, error } = await supabase.from('microsites').select('packages, testimonials').maybeSingle()
  if (error) return { packages: [], testimonials: [] }
  return {
    packages: (data?.packages || []).filter(p => p?.name && p.price),
    testimonials: (data?.testimonials || []).filter(t => t?.quote && t.name),
  }
}
export const listReviews = async () => (await getSite()).testimonials

// Who posts it, for the Instagram preview: the profile picture and name, and
// the handle from the Instagram link
// under Account > Social, otherwise made from the business name.
export async function readAccount(userId) {
  const { data } = await supabase.from('photographers').select('business_name, display_name, social_links, avatar_r2_key').eq('id', userId).maybeSingle()
  const name = data?.business_name || data?.display_name || ''
  const link = (data?.social_links?.instagram || '').trim()
  const handle = link.replace(/^https?:\/\//i, '').replace(/^(www\.)?instagram\.com\//i, '').replace(/^@/, '').split(/[/?#]/)[0]
  const photo = data?.avatar_r2_key ? await openAvatar(data.avatar_r2_key).catch(() => null) : null
  return { name, photo, handle: /^[\w.]{1,30}$/.test(handle) ? handle : name.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 30) || 'you' }
}

async function openAvatar(key) {
  const { data: { session } } = await supabase.auth.getSession()
  const resp = await fetch(`${import.meta.env.VITE_R2_WORKER_URL}/watermark/${encodeURIComponent(key)}`, { headers: { Authorization: `Bearer ${session.access_token}` } })
  return resp.ok ? shrink(await decodeImage(await resp.blob()), 320) : null
}

// Times nobody has taken yet and that haven't passed.
export async function openSpots(source) {
  if (!source?.startsWith('page:')) return null
  const slots = await getSlots(source.slice(5))
  return slots.length ? slots.filter(s => !s.claimed_at && new Date(s.start_time) > new Date()).length : null
}

// What a source knows: { title, offers, spots }.
export async function readSource(source) {
  if (source === 'site') {
    const { packages } = await getSite()
    return { offers: packages.slice(0, 6).map((p, i) => ({ id: ids(), big: String(p.price), label: short(p.name) || p.name.slice(0, 30), detail: short(p.price_note), on: i < 3 })) }
  }
  const [page, spots] = await Promise.all([getSignupPage(source.slice(5)), openSpots(source)])
  const offers = page.signup_shoot_types.slice(0, 6).map((t, i) => {
    const label = length(t.duration_minutes)
    return t.price == null
      ? { id: ids(), big: label || t.name, label: label ? short(t.name) : '', detail: '', on: i < 4 }
      : { id: ids(), big: money(t.price), label: label || short(t.name), detail: short(t.description) || (label ? short(t.name) : ''), on: i < 4 }
  })
  return { title: page.title || '', offers, spots }
}
