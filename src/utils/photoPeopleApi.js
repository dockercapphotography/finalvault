import { supabase } from '../supabaseClient.js'
import { supabaseAnon } from '../supabaseClientAnon.js'
import { readTaken } from '../components/booth/exif.js'
import { poseUnlockHeaders } from './poseUnlockStore.js'

// Edited photos to the people in them (sql/198).

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL
const checked = ({ data, error }) => { if (error) throw error; return data }

// ── Customer ─────────────────────────────────────────────────────────────
export const getPersonPhotos = async (token, look) => checked(await supabaseAnon.rpc('get_person_photos', { p_token: token, p_look: !!look }))
export const getPersonComments = async token => checked(await supabaseAnon.rpc('get_person_comments', { p_token: token })) || []

// ── Photographer ─────────────────────────────────────────────────────────
export const getDelivery = async galleryId => checked(await supabase.from('photo_deliveries').select('*, sessions(id, name)').eq('gallery_id', galleryId).maybeSingle())
export const startDelivery = async (galleryId, sessionId, range) => checked(await supabase.rpc('start_photo_delivery', { p_gallery: galleryId, p_session: sessionId, p_from: range?.[0] || null, p_to: range?.[1] || null }))
export const stopDelivery = async galleryId => checked(await supabase.rpc('stop_photo_delivery', { p_gallery: galleryId }))
export const syncDelivery = async galleryId => checked(await supabase.rpc('sync_photo_delivery', { p_gallery: galleryId }))
export const setPhotoPeople = async (galleryId, images, people, everyone = false) => checked(await supabase.rpc('set_photo_people', { p_gallery: galleryId, p_images: images, p_people: people, p_everyone: everyone }))
export const saveDelivery = async (galleryId, fields) => checked(await supabase.from('photo_deliveries').update(fields).eq('gallery_id', galleryId))

export async function getPeople(galleryId) {
  const rows = checked(await supabase.from('photo_people').select('id, submission_id, name, email, minor, token, sent_at, send_error, opened_at, photo_person_images(image_id)').eq('gallery_id', galleryId).order('created_at'))
  return rows.map(({ photo_person_images: links, ...p }) => ({ ...p, images: links.map(l => l.image_id) }))
}
export const getPeopleImages = async galleryId => checked(await supabase.from('gallery_images')
  .select('id, file_name, original_r2_key, preview_r2_key, updated_at, sort_order, taken, camera, hidden_from_others, for_everyone, people_by_hand')
  .eq('gallery_id', galleryId).is('deleted_at', null).order('sort_order').order('id'))
export const getSessionPicks = async sessionId => checked(await supabase.from('booth_picks')
  .select('id, code, token, photos, kept, submission_id, invoice_id, order_number, done_at, created_at').eq('session_id', sessionId).order('created_at', { ascending: false }))
// The small copies, for a week after picking: pick id -> photo id -> src
export async function getPickCopies(pickIds) {
  const out = new Map()
  for (let i = 0; i < pickIds.length; i += 20) {
    const rows = checked(await supabase.from('booth_pick_images').select('pick_id, photo_id, jpeg').in('pick_id', pickIds.slice(i, i + 20)))
    for (const r of rows) out.set(r.pick_id, { ...out.get(r.pick_id), [r.photo_id]: `data:image/jpeg;base64,${r.jpeg}` })
  }
  return out
}

// Where a gallery's photos came from and how far sending them is, for the
// session page and the gallery. One entry per gallery, newest first:
// { gallery, session, day, photos, matched, open, ready, due, opened }
//   open: photos nobody looked at yet that have no person
//   ready, due: people with photos and an email, and those still without theirs
async function deliveries(column, id) {
  const rows = checked(await supabase.from('photo_deliveries').select('gallery_id, from_at, created_at, galleries(id, title), sessions(id, name)').eq(column, id).order('created_at', { ascending: false }))
  return Promise.all(rows.map(async d => {
    const all = []
    for (let from = 0; ; from += 1000) {
      const part = checked(await supabase.from('gallery_images').select('id, people_by_hand').eq('gallery_id', d.gallery_id).is('deleted_at', null).order('id').range(from, from + 999))
      all.push(...part)
      if (part.length < 1000) break
    }
    const there = new Set(all.map(i => i.id))
    const people = (await getPeople(d.gallery_id)).map(p => ({ ...p, images: p.images.filter(i => there.has(i)) }))
    const owned = new Set(people.flatMap(p => p.images)), ready = people.filter(p => p.images.length && p.email)
    return {
      gallery: d.galleries, session: d.sessions, day: d.from_at ? dayOf(d.from_at) : null, people,
      photos: all.length, matched: owned.size, open: all.filter(i => !owned.has(i.id) && !i.people_by_hand).length,
      ready, due: ready.filter(p => !p.sent_at), opened: ready.filter(p => p.opened_at).length,
    }
  }))
}
export const getSessionDeliveries = id => deliveries('session_id', id)
export const getGalleryDelivery = async id => (await deliveries('gallery_id', id))[0] || null
// invoice id -> { total, paid }
export async function getOrderTotals(ids) {
  const out = new Map()
  for (let i = 0; i < ids.length; i += 100) for (const r of checked(await supabase.from('invoice_totals').select('invoice_id, total, payment_status').in('invoice_id', ids.slice(i, i + 100)))) out.set(r.invoice_id, { total: Number(r.total), paid: r.payment_status === 'paid' })
  return out
}

// Photos uploaded before sql/198 don't say when they were taken yet: reads the
// start of their originals. onProgress(done, total)
export async function readMissing(images, onProgress) {
  const todo = images.filter(i => i.taken === null)
  let at = 0, done = 0
  const next = async () => {
    while (at < todo.length) {
      const img = todo[at++]
      let shot = {}
      if (/\.jpe?g$/i.test(img.original_r2_key)) {
        const { data: { session } } = await supabase.auth.getSession()
        const resp = await fetch(`${WORKER_URL}/original/${encodeURIComponent(img.original_r2_key)}?head=1`, { headers: { Authorization: `Bearer ${session?.access_token}`, ...poseUnlockHeaders() } })
        if (!resp.ok) throw new Error('Could not read the photos')
        shot = await readTaken(await resp.blob())
      }
      checked(await supabase.from('gallery_images').update({ taken: shot.taken || '', camera: shot.camera || null }).eq('id', img.id))
      onProgress?.(++done, todo.length)
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, todo.length) }, next))
  return todo.length
}

// { results: [{ id, ok, error }], stopped } or throws
export async function sendLinks(galleryId, body) {
  const { data: { session } } = await supabase.auth.getSession()
  const resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-photo-links`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` }, body: JSON.stringify({ galleryId, ...body }),
  })
  const data = await resp.json().catch(() => ({}))
  if (!resp.ok) throw new Error(data.error || 'failed')
  return data
}

// ── Days ─────────────────────────────────────────────────────────────────
// A day as this computer sees it: '2027-01-09' and [start, end]
export const dayOf = at => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
export const dayRange = day => { const [y, m, d] = day.split('-').map(Number); return [new Date(y, m - 1, d).toISOString(), new Date(y, m - 1, d + 1).toISOString()] }
export const dayName = (day, long) => new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { weekday: long ? 'long' : 'short', month: long ? 'long' : 'short', day: 'numeric' })

// ── Why a photo has nobody ───────────────────────────────────────────────
// '2027:01:09 14:02:11.32' -> seconds
const seconds = t => { const m = /^(\d+):(\d+):(\d+) (\d+):(\d+):(\d+)/.exec(t || ''); return m ? Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5], m[6]) / 1000 : null }
const NEAR = 180

// { why, people: the ones it could be }
export function guess(image, picks, people) {
  const at = seconds(image.taken)
  if (at === null) return { why: 'It doesn’t say when it was taken.', people: [] }
  const bySubmission = new Map(people.map(p => [p.submission_id, p]))
  const close = picks.flatMap(b => b.photos.filter(x => x.taken && (!x.camera || !image.camera || x.camera === image.camera)).map(x => ({ b, off: Math.abs(seconds(x.taken) - at) })))
    .filter(c => c.off <= NEAR).sort((a, b) => a.off - b.off)
  const who = [...new Set(close.map(c => bySubmission.get(c.b.submission_id)).filter(Boolean))].slice(0, 3)
  if (close[0]?.off === 0) {
    if (!close[0].b.submission_id) return { why: 'Whoever picked it didn’t fill out the form.', people: [] }
    return { why: 'Taken in the same second as other people’s photos.', people: who }
  }
  if (who.length) return { why: 'Not one of the picks, but taken around the same time.', people: who }
  return { why: 'Nobody picked it.', people: [] }
}
