import { supabase } from '../supabaseClient.js'
import { decodeImage, shrink, workerFetch } from '../components/collage/photos.js'

// The photographer's own photos to try a watermark on: a dark, a medium and a
// light one of the latest. Without photos yet, plain backgrounds.

const LOOK_AT = 12
const COLUMNS = 'id, file_name, preview_r2_key, original_r2_key, watermark_id'
const PLAIN = [['dark', 'Dark', '#262a33', '#14161b'], ['medium', 'Medium', '#a2a8b3', '#7d8490'], ['light', 'Light', '#f6f7f9', '#dfe2e7']]
const LABELS = ['Dark', 'Medium', 'Light']

function plain([id, label, a, b]) {
  const cv = Object.assign(document.createElement('canvas'), { width: 1200, height: 900 }), g = cv.getContext('2d'), fill = g.createLinearGradient(0, 0, 1200, 900)
  fill.addColorStop(0, a); fill.addColorStop(1, b)
  g.fillStyle = fill
  g.fillRect(0, 0, 1200, 900)
  return { id, label, cv, thumb: cv }
}

function brightness(cv) {
  const t = shrink(cv, 24), px = t.getContext('2d').getImageData(0, 0, t.width, t.height).data
  let n = 0
  for (let i = 0; i < px.length; i += 4) n += 0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2]
  return n
}

// A preview already has its watermark in it, so those open the original.
async function clean(row, thumb) {
  if (!row.watermark_id && thumb) return thumb
  return shrink(await decodeImage(await workerFetch('original', row.original_r2_key)), 1200)
}

const sample = (row, label, thumb) => {
  let wait
  return { id: row.id, label, thumb, open: () => (wait ||= clean(row, thumb)).catch(err => { wait = null; throw err }) }
}

let known // kept while the app is open
export function getSamples() {
  return (known ||= (async () => {
    const { data, error } = await supabase.from('gallery_images').select(COLUMNS).is('deleted_at', null).not('preview_r2_key', 'is', null).order('uploaded_at', { ascending: false }).limit(LOOK_AT)
    if (error) throw error
    const seen = (await Promise.all((data || []).map(async row => {
      try { const thumb = shrink(await decodeImage(await workerFetch('preview', row.preview_r2_key)), 1200); return { row, thumb, n: brightness(thumb) } } catch { return null }
    }))).filter(Boolean).sort((a, b) => a.n - b.n)
    if (seen.length < 3) return PLAIN.map(plain)
    return [seen[0], seen[Math.floor(seen.length / 2)], seen[seen.length - 1]].map((s, i) => sample(s.row, LABELS[i], s.thumb))
  })().catch(() => { known = null; return PLAIN.map(plain) }))
}

// A photo chosen from a gallery.
export async function pickedSample(row) {
  const { data } = await supabase.from('gallery_images').select(COLUMNS).eq('id', row.id).single()
  return sample(data || row, 'Yours', shrink(await decodeImage(await workerFetch('preview', row.preview_r2_key)), 1200))
}
