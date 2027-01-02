import { supabase } from '../supabaseClient.js'
import { generatePreview, generateWebJpeg } from './imageProcessor.js'
import { uploadToR2, bustPreviewCache } from './r2.js'
import { updateImageWatermark } from './imageApi.js'
import { darkTwin } from './watermarkApi.js'
import { poseUnlockHeaders } from './poseUnlockStore.js'

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL

// Picker value for "No watermark" (not a watermark id).
export const NO_WATERMARK = 'none'

/**
 * Remake the watermarked copies of some photos from their originals: the
 * preview clients see and, where the photo has one, the web-size JPEG they
 * download. watermark is a watermarks row, or null to remove the watermark.
 * Used by the gallery page (one photo, a selection, a set) and by Gallery
 * Settings (every photo, after the gallery's watermark changes).
 *
 * Before v1.7.0 only the preview was remade, so a web-size download kept
 * the old watermark. Re-uploading a web copy doesn't add to storage used:
 * the image server counts only the difference in size.
 *
 * onImageDone(image, { watermarkId, updatedAt, previewBlob }) runs after
 * each photo; onProgress(done, total) after each attempt. Photos that fail
 * are skipped and counted. Returns { updated, failed }.
 */
export async function rewatermarkImages({ images, watermark, onProgress, onImageDone }) {
  const { data: { session } } = await supabase.auth.getSession()
  const token = session?.access_token
  if (!token) throw new Error('You are signed out')

  let wm = null
  let wmBlobUrl = null
  let wmDarkUrl = null
  if (watermark) {
    // The watermark is fetched with the login header and drawn from a blob
    // URL (the canvas can't send auth headers itself).
    const open = async key => {
      const resp = await fetch(`${WORKER_URL}/watermark/${encodeURIComponent(key)}`, { headers: { Authorization: `Bearer ${token}` } })
      if (!resp.ok) throw new Error('Could not load the watermark')
      return URL.createObjectURL(await resp.blob())
    }
    wmBlobUrl = await open(watermark.r2_key)
    const dark = darkTwin(watermark.r2_key)
    if (dark) wmDarkUrl = await open(dark)
    wm = { url: wmBlobUrl, darkUrl: wmDarkUrl, opacity: watermark.opacity, position: watermark.position, scale: watermark.scale ?? 0.15 }
  }

  let updated = 0
  let failed = 0
  try {
    for (let n = 0; n < images.length; n++) {
      const img = images[n]
      try {
        const origResp = await fetch(`${WORKER_URL}/original/${encodeURIComponent(img.original_r2_key)}`, {
          headers: { Authorization: `Bearer ${token}`, 'X-Hires': 'true', ...poseUnlockHeaders() },
        })
        if (!origResp.ok) throw new Error('original not available')
        const original = await origResp.blob()

        const [previewBlob, webBlob] = await Promise.all([
          generatePreview(original, wm),
          img.web_r2_key ? generateWebJpeg(original, wm) : Promise.resolve(null),
        ])
        await uploadToR2({ file: new File([previewBlob], 'preview.webp', { type: 'image/webp' }), key: img.preview_r2_key, token })
        if (webBlob) {
          await uploadToR2({ file: new File([webBlob], 'web.jpg', { type: 'image/jpeg' }), key: img.web_r2_key, token })
        }
        const watermarkId = watermark?.id ?? null
        const updatedAt = await updateImageWatermark(img.id, watermarkId)
        bustPreviewCache(img.preview_r2_key)
        updated++
        onImageDone?.(img, { watermarkId, updatedAt, previewBlob })
      } catch (err) {
        console.warn(`Watermark failed for ${img.file_name || img.id}:`, err)
        failed++
      }
      onProgress?.(n + 1, images.length)
    }
  } finally {
    if (wmBlobUrl) URL.revokeObjectURL(wmBlobUrl)
    if (wmDarkUrl) URL.revokeObjectURL(wmDarkUrl)
  }
  return { updated, failed }
}
