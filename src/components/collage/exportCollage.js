import { supabase } from '../../supabaseClient.js'
import { generatePreview, generateWebJpeg } from '../../utils/imageProcessor.js'
import { uploadToR2, deleteFromR2, buildOriginalKey, buildPreviewKey, buildWebKey } from '../../utils/r2.js'
import { addImage } from '../../utils/imageApi.js'
import { checkStorageCapacity } from '../../hooks/useImageUpload.js'
import { SIZES, sizeKey, adjustImage } from './engine.js'
import { FPS, encodeVideo } from '../tools/video.js'
import { decodeImage } from './photos.js'

// One slide of a collage on a canvas. full: use the full-size photos, opened
// one at a time so a big collage doesn't fill the memory. around: what sticks
// out on one end comes back in on the other, for a video that scrolls in a loop.
async function paintSlide(collage, slide, full, around = false) {
  const S = collage.S
  const k = S.scale, w = collage.slideW
  const canvas = document.createElement('canvas')
  canvas.width = w * k
  canvas.height = S.H * k
  const g = canvas.getContext('2d')
  if (!g) throw new Error('This size is too large for this browser. Try a lower resolution.')
  g.fillStyle = S.bg
  g.fillRect(0, 0, canvas.width, canvas.height)
  g.translate(-slide * w * k, 0)
  for (const c of S.cells) {
    const p = c.p && collage.pics.get(c.p)
    if (!p?.cv) continue
    const r = c.d ? collage.bounds(c) : collage.rect(c), edge = c.d ? w * 0.06 : 0 // its shadow
    const shifts = (around ? [-S.W, 0, S.W] : [0]).filter(x => r.x + x - edge < (slide + 1) * w && r.x + x + r.w + edge > slide * w)
    if (!shifts.length) continue
    const src = full && await decodeImage(p.blob)
    const pic = full ? adjustImage(src, S.ph[c.p]?.adj, collage.place(c).w * k * 1.5) : collage.previewImage(c.p)
    for (const x of shifts) {
      g.save()
      g.translate(x * k, 0)
      collage.drawCell(g, k, c, pic)
      g.restore()
    }
    src?.close?.()
  }
  collage.drawOverlays(g, k, !around)
  return canvas
}

export async function renderSlide(collage, slide, full) {
  const S = collage.S, canvas = await paintSlide(collage, slide, full)
  const type = 'image/' + S.fmt
  const blob = await new Promise(done => canvas.toBlob(done, type, S.q / 100))
  canvas.width = canvas.height = 0
  if (!blob) throw new Error('Export failed. The size may be too large for this browser, so try a lower resolution.')
  if (blob.type !== type) throw new Error("This browser can't make WEBP files. Choose JPG or PNG.")
  return blob
}

const safeName = name => name.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '') || 'collage'

// ── A video that scrolls past all slides ─────────────────────────────────

// Seconds per slide. Whole pixels per frame, so nothing flickers: a slide is
// 1080 wide, and at 30 pictures a second these move 6, 9 and 15 pixels.
export const SPEEDS = { slow: ['Slow', 6], medium: ['Medium', 4], fast: ['Fast', 2.4] }
export const SCROLL = { w: 1080, h: 1920 }

// The slides of the tall version next to each other, ready to scroll.
export async function scrollStrip(collage, full, onProgress, stopped = () => false) {
  await collage.loadFonts()
  const at = collage.atSize(`${SCROLL.w}x${SCROLL.h}`)
  at.S.scale = 1
  const list = []
  for (let i = 0; i < at.S.slides; i++) {
    if (stopped()) return null
    onProgress?.(i, at.S.slides)
    list.push(await paintSlide(at, i, full, true))
  }
  // The logo stays where it is while the photos go by.
  if (at.logoOn) {
    list.logo = document.createElement('canvas')
    list.logo.width = SCROLL.w
    list.logo.height = SCROLL.h
    at.drawLogo(list.logo.getContext('2d'), 1)
  }
  return list
}

// How it looks after x pixels.
export function drawScroll(g, strip, x, k = 1) {
  const w = SCROLL.w, first = Math.floor(x / w)
  for (const i of [first, first + 1]) g.drawImage(strip[i % strip.length], (i * w - x) * k, 0, w * k, SCROLL.h * k)
  if (strip.logo) g.drawImage(strip.logo, 0, 0, w * k, SCROLL.h * k)
}

export async function renderScroll(collage, name, speed, onProgress, stopped) {
  const strip = await scrollStrip(collage, true, (i, n) => onProgress(`Preparing ${i + 1} of ${n}…`), stopped)
  if (!strip) return null
  const step = SCROLL.w / SPEEDS[speed][1] / FPS
  const blob = await encodeVideo({
    width: SCROLL.w, height: SCROLL.h, frames: Math.round((strip.length * SCROLL.w) / step),
    draw: (g, i) => drawScroll(g, strip, i * step), onProgress: q => onProgress(`Making the video, ${Math.round(q * 100)}%`), stopped,
  })
  strip.forEach(c => { c.width = c.height = 0 })
  return blob && new File([blob], `${safeName(name)}_scroll.mp4`, { type: blob.type })
}

// Every size and slide asked for. onProgress(done, total) as they finish.
export async function renderAll(collage, name, onProgress) {
  await collage.loadFonts()
  const S = collage.S
  const sizes = S.set.length ? S.set : ['']
  const total = sizes.length * S.slides
  const ext = S.fmt === 'jpeg' ? 'jpg' : S.fmt
  const files = []
  for (const key of sizes) {
    const at = collage.atSize(key)
    const tag = sizes.length > 1 ? '_' + SIZES.find(z => sizeKey(z) === key).short.toLowerCase() : ''
    for (let i = 0; i < S.slides; i++) {
      onProgress?.(files.length, total)
      const part = S.slides > 1 ? '_' + String(i + 1).padStart(2, '0') : ''
      files.push(new File([await renderSlide(at, i, true)], `${safeName(name)}${tag}${part}.${ext}`, { type: 'image/' + S.fmt }))
    }
  }
  return files
}

function download(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

// Also used by the ad maker.
export async function downloadFiles(files, name) {
  if (files.length === 1) return download(files[0], files[0].name)
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  files.forEach(f => zip.file(f.name, f, { compression: 'STORE' }))
  download(await zip.generateAsync({ type: 'blob' }), `${safeName(name)}.zip`)
}

// Adds the images to the end of a gallery, the same three files a normal
// upload makes. No watermark: the collage has its own logo setting.
export async function saveToGallery(files, galleryId, onProgress) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Please sign in again.')
  const photographerId = session.user.id
  const token = session.access_token
  const room = await checkStorageCapacity(photographerId, files)
  if (!room.allowed) throw new Error(room.message)

  const { data: last, error } = await supabase
    .from('gallery_images').select('sort_order').eq('gallery_id', galleryId).is('deleted_at', null)
    .order('sort_order', { ascending: false }).limit(1)
  if (error) throw error
  let order = (last?.[0]?.sort_order ?? -1) + 1

  for (const [i, file] of files.entries()) {
    onProgress?.(i, files.length)
    const id = crypto.randomUUID()
    const keys = [
      buildOriginalKey(photographerId, galleryId, id, file.name.split('.').pop()),
      buildPreviewKey(photographerId, galleryId, id),
      buildWebKey(photographerId, galleryId, id),
    ]
    try {
      const [preview, web] = await Promise.all([generatePreview(file), generateWebJpeg(file)])
      await Promise.all([
        uploadToR2({ file, key: keys[0], token }),
        uploadToR2({ file: new File([preview], `${id}.webp`, { type: 'image/webp' }), key: keys[1], token }),
        uploadToR2({ file: new File([web], `${id}.jpg`, { type: 'image/jpeg' }), key: keys[2], token }),
      ])
      const im = await decodeImage(file)
      const { width, height } = im
      im.close?.()
      await addImage({
        id, gallery_id: galleryId, photographer_id: photographerId,
        original_r2_key: keys[0], preview_r2_key: keys[1], web_r2_key: keys[2],
        file_name: file.name, file_size: file.size, preview_size: preview.size, web_size: web.size,
        file_type: file.type, width, height, sort_order: order++, set_id: null, watermark_id: null,
      })
    } catch (err) {
      keys.forEach(key => deleteFromR2({ key, token }).catch(() => {}))
      throw new Error(i ? `Saved ${i} of ${files.length} images, then stopped: ${err.message}` : err.message, { cause: err })
    }
  }
}
