import { supabase } from '../../supabaseClient.js'
import { decodeImage, shrink } from '../collage/photos.js'
import { makeCanvas } from './engine.js'

// Ad maker: taking the background away. Our Worker asks Cloudflare Images,
// which answers with the photo on a see-through background. Only how solid
// each pixel is gets kept (the mask), at most 1200 px, so the colors always
// come from the original photo.

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL
const EDGE = 1200

export const toBlob = (cv, type, q) => new Promise((ok, no) => cv.toBlob(b => (b ? ok(b) : no(new Error('encode'))), type, q))

// Where the person is, in parts of the picture: { x, y, w, h }.
export function findSubject(mask) {
  const t = makeCanvas(200, (200 * mask.height) / mask.width), g = t.getContext('2d', { willReadFrequently: true })
  g.drawImage(mask, 0, 0, t.width, t.height)
  const d = g.getImageData(0, 0, t.width, t.height).data
  let x0 = t.width, y0 = t.height, x1 = -1, y1 = -1
  for (let y = 0; y < t.height; y++) {
    for (let x = 0; x < t.width; x++) {
      if (d[(y * t.width + x) * 4 + 3] < 110) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  }
  if (x1 < 0) return null
  return { x: x0 / t.width, y: y0 / t.height, w: (x1 - x0 + 1) / t.width, h: (y1 - y0 + 1) / t.height }
}

// Keeps only how solid each pixel is.
function plain(im) {
  const c = shrink(im, EDGE), g = c.getContext('2d')
  g.globalCompositeOperation = 'source-in'
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  return c
}

export async function openMask(blob) {
  const im = await decodeImage(blob)
  const mask = plain(im)
  im.close?.()
  return mask
}

export async function removeBackground(photo) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Please sign in again.')
  const resp = await fetch(`${WORKER_URL}/cutout`, {
    method: 'POST', headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'image/jpeg' }, body: await toBlob(photo.cv, 'image/jpeg', 0.92),
  })
  if (!resp.ok) throw new Error(resp.status === 404 ? 'Cutouts aren’t set up on the server yet.' : (await resp.json().catch(() => null))?.error || 'The background couldn’t be removed.')
  const mask = await openMask(await resp.blob())
  if (!findSubject(mask)) throw new Error('No person was found in this photo.')
  return mask
}
