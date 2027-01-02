import { supabase } from '../../supabaseClient.js'
import { poseUnlockHeaders } from '../../utils/poseUnlockStore.js'
import { logoAddress } from '../../utils/logoFile.js'

// Collage maker: getting photos in.
//
// Gallery photos use the ORIGINAL file. The preview and the web size both
// have the photographer's watermark drawn into them, so a collage made from
// those would carry one watermark per photo.

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL
const WORKING_EDGE = 1600

export async function workerFetch(route, key) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Please sign in again.')
  const resp = await fetch(`${WORKER_URL}/${route}/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${session.access_token}`, ...poseUnlockHeaders() },
  })
  if (!resp.ok) throw new Error(`Photo could not be loaded (${resp.status}).`)
  return resp.blob()
}

export async function decodeImage(blob) {
  try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }) } catch { /* try an <img> instead (SVG, older browsers) */ }
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.naturalWidth || 1000
    c.height = img.naturalHeight || 1000
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    return c
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function shrink(im, edge) {
  const k = Math.min(1, edge / Math.max(im.width, im.height))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(im.width * k))
  c.height = Math.max(1, Math.round(im.height * k))
  const g = c.getContext('2d')
  g.imageSmoothingQuality = 'high'
  g.drawImage(im, 0, 0, c.width, c.height)
  return c
}

// The most colorful pixel of a tiny copy: offered as a background color.
function pickTint(cv) {
  const t = document.createElement('canvas')
  t.width = t.height = 12
  const g = t.getContext('2d', { willReadFrequently: true })
  g.drawImage(cv, 0, 0, 12, 12)
  const d = g.getImageData(0, 0, 12, 12).data
  let best = [128, 128, 128], top = -1
  for (let i = 0; i < d.length; i += 4) {
    const s = Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2])
    if (s > top) { top = s; best = [d[i], d[i + 1], d[i + 2]] }
  }
  return '#' + best.map(v => v.toString(16).padStart(2, '0')).join('')
}

async function openBlob(blob) {
  const im = await decodeImage(blob)
  const cv = shrink(im, WORKING_EDGE)
  const out = { w: im.width, h: im.height, cv, blob, tint: pickTint(cv) }
  im.close?.()
  return out
}

// A copy with more detail than the working copy, for zooming in. At most
// 4096 px on the long side, which every phone can still hold.
export async function loadSharp(blob, width) {
  const im = await decodeImage(blob)
  const cv = shrink(im, Math.min(4096, (width * Math.max(im.width, im.height)) / im.width))
  im.close?.()
  return cv
}

// A 40 px copy of the preview: a blurred stand-in while the original loads
// (far too small for the watermark in it to show).
export async function loadStandIn(previewKey) {
  const im = await decodeImage(await workerFetch('preview', previewKey))
  const out = { w: im.width, h: im.height, low: shrink(im, 40) }
  im.close?.()
  return out
}

// row = a gallery_images row. watermarked: the original is a type
// this browser can't open (an iPhone HEIC, a TIFF), so the web size is used.
export async function loadGalleryPhoto(row) {
  const original = await workerFetch('original', row.original_r2_key)
  try {
    return await openBlob(original)
  } catch (err) {
    const key = row.web_r2_key || row.preview_r2_key
    if (!key) throw err
    return { ...(await openBlob(await workerFetch('preview', key))), watermarked: true }
  }
}

// Current file names for saved gallery photos. A photo that is missing from
// the answer was deleted, or its gallery is locked right now.
export async function getGalleryPhotoRows(ids) {
  if (!ids.length) return []
  const { data, error } = await supabase
    .from('gallery_images')
    .select('id, gallery_id, file_name, original_r2_key, preview_r2_key, web_r2_key, width, height, hidden_from_others, gallery:galleries!gallery_images_gallery_id_fkey(title, is_locked)')
    .in('id', ids)
    .is('deleted_at', null)
  if (error) throw error
  return data
}

export async function loadLogos() {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) return {}
  const { data, error } = await supabase
    .from('photographers')
    .select('logo_r2_key, logo_dark_r2_key')
    .eq('id', session.user.id)
    .single()
  if (error) throw error
  const open = async key => {
    if (!key) return null
    const resp = await fetch(logoAddress(key))
    if (!resp.ok) return null
    const im = await decodeImage(await resp.blob())
    return { cv: shrink(im, 2000), w: im.width, h: im.height, key }
  }
  const [main, dark] = await Promise.all([open(data.logo_r2_key).catch(() => null), open(data.logo_dark_r2_key).catch(() => null)])
  return { main, dark }
}

// ── Uploaded files ────────────────────────────────────────────────────────

// Orientation tag of a TIFF header at p, or 0.
function orientationAt(d, p) {
  try {
    const le = d.getUint8(p) === 0x49
    let q = p + d.getUint32(p + 4, le)
    const n = d.getUint16(q, le)
    q += 2
    for (let i = 0; i < n; i++, q += 12) {
      if (d.getUint16(q, le) === 0x112) {
        const v = d.getUint16(q + 8, le)
        return v < 9 ? v : 0
      }
    }
  } catch { /* not a TIFF header */ }
  return 0
}

async function turned(src, o) {
  const w = src.width, h = src.height
  const c = document.createElement('canvas');
  [c.width, c.height] = o > 4 ? [h, w] : [w, h]
  const g = c.getContext('2d')
  const m = {
    2: [-1, 0, 0, 1, w, 0], 3: [-1, 0, 0, -1, w, h], 4: [1, 0, 0, -1, 0, h], 5: [0, 1, 1, 0, 0, 0],
    6: [0, 1, -1, 0, h, 0], 7: [0, -1, -1, 0, h, w], 8: [0, -1, 1, 0, 0, w],
  }[o]
  if (m) g.setTransform(...m)
  g.drawImage(src, 0, 0)
  return new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('encode'))), 'image/jpeg', 0.96))
}

// Every camera RAW file carries a JPEG the camera made; find the largest one.
async function jpegInsideRaw(file) {
  const u = new Uint8Array(await file.arrayBuffer())
  const d = new DataView(u.buffer)
  const n = u.length
  let best = null
  for (let p = u.indexOf(0xff); p >= 0 && p < n - 4; p = u.indexOf(0xff, p + 1)) {
    if (u[p + 1] !== 0xd8 || u[p + 2] !== 0xff) continue
    let q = p + 2, w = 0, h = 0, o = 0, ok = false
    while (q < n - 9 && u[q] === 0xff) {
      const m = u[q + 1], len = d.getUint16(q + 2)
      if (len < 2 || m === 0xc3) break
      if (m === 0xc0 || m === 0xc1 || m === 0xc2) { h = d.getUint16(q + 5); w = d.getUint16(q + 7) }
      if (m === 0xe1 && d.getUint32(q + 4) === 0x45786966) o = orientationAt(d, q + 10)
      if (m === 0xda) { ok = w > 0; break }
      q += 2 + len
    }
    if (!ok) continue
    let z = q
    do z = u.indexOf(0xff, z + 1); while (z >= 0 && z < n - 1 && u[z + 1] !== 0xd9)
    if (z < 0 || z >= n - 1) z = n - 2
    if (!best || w * h > best.w * best.h) best = { p, z: z + 2, w, h, o }
    p = z
  }
  if (!best) throw new Error('No photo found in this RAW file')
  let at = 0
  if (d.getUint32(4) === 0x66747970) { // Canon CR3: the orientation sits in a CMT1 box
    at = -1
    for (let i = 0; i < Math.min(n, 3e5) - 8; i++) {
      if (u[i] === 0x43 && u[i + 1] === 0x4d && u[i + 2] === 0x54 && u[i + 3] === 0x31) { at = i + 4; break }
    }
  }
  const o = at < 0 ? 0 : orientationAt(d, at)
  const blob = new Blob([u.subarray(best.p, best.z)], { type: 'image/jpeg' })
  // Turn it only if the JPEG doesn't say how itself and isn't upright already.
  if (best.o > 1 || o < 2 || (o > 4 && best.h > best.w)) return blob
  return turned(await decodeImage(blob), o)
}

const RAW = /\.(cr[23w]|nef|nrw|arw|sr2|dng|raf|orf|rw2|pef|srw)$/i
export const PHOTO_ACCEPT = 'image/*,.cr3,.cr2,.crw,.nef,.nrw,.arw,.dng,.raf,.orf,.rw2,.pef,.srw'

// Types every browser opens. Anything else (an iPhone HEIC opens in Safari
// only) is turned into one of these, so the collage works on other devices.
const KEEP = ['image/jpeg', 'image/png', 'image/webp']

async function portable(blob) {
  if (KEEP.includes(blob.type)) return blob
  const im = await decodeImage(blob)
  const cv = shrink(im, Infinity)
  im.close?.()
  const type = /svg|gif/.test(blob.type) ? 'image/png' : 'image/jpeg'
  return new Promise((ok, no) => cv.toBlob(b => (b ? ok(b) : no(new Error('encode'))), type, 0.95))
}

export async function openUpload(file) {
  const raw = RAW.test(file.name)
  const blob = await portable(raw ? await jpegInsideRaw(file) : file)
  return { ...(await openBlob(blob)), raw }
}

export const openStored = openBlob
