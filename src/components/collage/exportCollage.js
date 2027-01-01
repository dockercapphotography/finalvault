import { supabase } from '../../supabaseClient.js'
import { generatePreview, generateWebJpeg } from '../../utils/imageProcessor.js'
import { uploadToR2, deleteFromR2, buildOriginalKey, buildPreviewKey, buildWebKey } from '../../utils/r2.js'
import { addImage } from '../../utils/imageApi.js'
import { checkStorageCapacity } from '../../hooks/useImageUpload.js'
import { SIZES, sizeKey, adjustImage } from './engine.js'
import { decodeImage } from './photos.js'

// One slide of a collage as an image file. full: use the full-size photos,
// opened one at a time so a big collage doesn't fill the memory.
export async function renderSlide(collage, slide, full) {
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
    const r = collage.rect(c)
    if (r.x >= (slide + 1) * w || r.x + r.w <= slide * w) continue
    if (!full) {
      collage.drawPhoto(g, k, c, collage.previewImage(c.p))
      continue
    }
    const src = await decodeImage(p.blob)
    collage.drawPhoto(g, k, c, adjustImage(src, S.ph[c.p]?.adj, collage.place(c).w * k * 1.5))
    src.close?.()
  }
  collage.drawOverlays(g, k)
  const type = 'image/' + S.fmt
  const blob = await new Promise(done => canvas.toBlob(done, type, S.q / 100))
  canvas.width = canvas.height = 0
  if (!blob) throw new Error('Export failed. The size may be too large for this browser, so try a lower resolution.')
  if (blob.type !== type) throw new Error("This browser can't make WEBP files. Choose JPG or PNG.")
  return blob
}

const safeName = name => name.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '') || 'collage'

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
