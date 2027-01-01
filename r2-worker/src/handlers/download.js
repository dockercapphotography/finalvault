/**
 * download.js — unified single-image download handler
 *
 * GET /download/:key?size=web|hires&watermark_id=...
 *
 * size=hires: fetch original → serve as-is, no watermark
 * size=web:   fetch original → resize to 2048px → apply watermark → encode JPEG
 *
 * watermark_id comes from gallery_images.watermark_id — the exact watermark
 * that was baked into the preview for this image.
 */

import { verifyJWT } from '../middleware/auth.js'
import { verifyShareToken, keyInSharedGallery } from '../middleware/shareToken.js'
import { fetchWatermarkById, processWebImage } from '../utils/imageProcess.js'
import { blockedDownloadKeys } from '../utils/downloadBlocking.js'
import { galleryLockAccess, galleryLockedResponse } from '../utils/galleryLock.js'
import { unlockTokenFrom } from '../utils/poseLock.js'
import { personFileOwner } from '../utils/photoPeople.js'
import { rest } from '../utils/supabase.js'

export async function handleDownload(request, env, corsHeaders) {
  const url = new URL(request.url)
  const key = decodeURIComponent(url.pathname.replace(/^\/download\//, ''))
  const size = url.searchParams.get('size') || 'web'
  let webKey = url.searchParams.get('web_key') || null
  let watermarkId = url.searchParams.get('watermark_id') || null

  if (!key) {
    return jsonResponse({ ok: false, error: 'No image key provided' }, 400, corsHeaders)
  }
  if (!['web', 'hires'].includes(size)) {
    return jsonResponse({ ok: false, error: 'Invalid size parameter. Use web or hires.' }, 400, corsHeaders)
  }

  const hasJWT = request.headers.get('Authorization')?.startsWith('Bearer ')
  const hasShareToken = !!request.headers.get('X-Share-Token')
  const personToken = request.headers.get('X-Person-Token')

  if (!hasJWT && !hasShareToken && !personToken) {
    return jsonResponse({ ok: false, error: 'Authentication required' }, 401, corsHeaders)
  }

  let photographerId

  if (personToken) {
    photographerId = await personFileOwner(env, personToken, key, { download: true, size })
    if (!photographerId) return jsonResponse({ ok: false, error: 'This photo can’t be downloaded with this link' }, 403, corsHeaders)
    // Which web copy and watermark is the photo's own, never the link's choice.
    if (size === 'web') {
      const row = await rest(env, `gallery_images?original_r2_key=eq.${encodeURIComponent(key)}&deleted_at=is.null&select=web_r2_key,watermark_id&limit=1`)
      if (!row.ok || !row.data?.length) return jsonResponse({ ok: false, error: 'File not found' }, 404, corsHeaders)
      webKey = row.data[0].web_r2_key ? encodeURIComponent(row.data[0].web_r2_key) : null
      watermarkId = row.data[0].watermark_id || null
    }
  } else if (hasJWT) {
    const auth = await verifyJWT(request, env)
    if (!auth.valid) {
      return jsonResponse({ ok: false, error: auth.error }, 401, corsHeaders)
    }
    photographerId = auth.userId
  } else {
    const shareAuth = await verifyShareToken(request, env, true)
    if (!shareAuth.valid) {
      return jsonResponse(
        { ok: false, error: shareAuth.error, needsPin: shareAuth.needsPin },
        403,
        corsHeaders
      )
    }
    if (!shareAuth.allowDownloads) {
      return jsonResponse(
        { ok: false, error: 'Downloads are not enabled for this gallery' },
        403,
        corsHeaders
      )
    }
    if (size === 'hires' && !shareAuth.allowHiresDownload) {
      return jsonResponse(
        { ok: false, error: 'High resolution downloads are not enabled for this gallery' },
        403,
        corsHeaders
      )
    }
    if (!keyInSharedGallery(key, shareAuth)) {
      return jsonResponse({ ok: false, error: 'Access denied' }, 403, corsHeaders)
    }
    // v1.7.0 (145): a photo in a set with downloads off, or switched off
    // on its own, can still be viewed but not downloaded.
    try {
      const blocked = await blockedDownloadKeys(env, shareAuth.galleryId, [key])
      if (blocked.length) {
        return jsonResponse({ ok: false, error: "Downloads aren't available for this photo" }, 403, corsHeaders)
      }
    } catch (err) {
      console.error('Download check failed:', err)
      return jsonResponse({ ok: false, error: 'Could not check this download, please try again' }, 503, corsHeaders)
    }
    photographerId = shareAuth.photographerId
  }

  // Security: key must belong to this photographer's originals
  if (!key.startsWith(`photographers/${photographerId}/`) || !key.includes('/original/')) {
    return jsonResponse({ ok: false, error: 'Access denied' }, 403, corsHeaders)
  }

  // v1.7.3: a photographer's own download from a locked gallery needs a live unlock.
  if (hasJWT && !personToken) {
    const galleryBlocked = galleryLockedResponse(
      await galleryLockAccess(env, photographerId, { keys: [key] }, unlockTokenFrom(request)), corsHeaders)
    if (galleryBlocked) return galleryBlocked
  }

  let originalObj
  try {
    originalObj = await env.BUCKET.get(key)
  } catch (err) {
    console.error('R2 fetch error:', err)
    return jsonResponse({ ok: false, error: 'Failed to fetch file' }, 500, corsHeaders)
  }
  if (!originalObj) {
    return jsonResponse({ ok: false, error: 'File not found' }, 404, corsHeaders)
  }

  const originalFileName = key.split('/').pop() || 'download'

  // --- HIRES: serve original as-is ---
  if (size === 'hires') {
    const headers = new Headers(corsHeaders)
    headers.set('Content-Type', originalObj.httpMetadata?.contentType || 'application/octet-stream')
    headers.set('Content-Disposition', `attachment; filename="${originalFileName}"`)
    headers.set('Cache-Control', 'private, no-cache')
    return new Response(originalObj.body, { status: 200, headers })
  }

  // --- WEB: serve pre-generated JPEG directly if available (fast path) ---
  if (size === 'web' && webKey) {
    // The pre-generated web copy must be the one sitting next to this
    // original (same gallery folder, /web/) -- never an arbitrary key.
    const decodedWebKey = decodeURIComponent(webKey)
    const galleryFolder = key.slice(0, key.indexOf('/original/'))
    if (!decodedWebKey.startsWith(`${galleryFolder}/web/`)) {
      return jsonResponse({ ok: false, error: 'Access denied' }, 403, corsHeaders)
    }
    try {
      const webObj = await env.BUCKET.get(decodedWebKey)
      if (webObj) {
        const webFileName = key.split('/').pop().replace(/\.[^.]+$/, '_web.jpg')
        const headers = new Headers(corsHeaders)
        headers.set('Content-Type', 'image/jpeg')
        headers.set('Content-Disposition', `attachment; filename="${webFileName}"`)
        headers.set('Cache-Control', 'private, max-age=86400')
        return new Response(webObj.body, { status: 200, headers })
      }
      // Fall through to WASM if web key not found in R2
    } catch (err) {
      console.error('Web key serve error, falling back to WASM:', err)
    }
  }

  // --- WEB: resize + watermark + JPEG (fallback for images without web_r2_key) ---
  try {
    const inputBytes = new Uint8Array(await originalObj.arrayBuffer())

    // Look up the watermark that was baked into this image's preview
    const wmConfig = watermarkId ? await fetchWatermarkById(watermarkId, env) : null

    // Retry once on WASM cold-start failures (unreachable error on first invocation)
    let jpegBytes
    try {
      jpegBytes = await processWebImage(inputBytes, wmConfig)
    } catch (wasmErr) {
      if (wasmErr.message?.includes('unreachable')) {
        await new Promise(r => setTimeout(r, 100))
        jpegBytes = await processWebImage(inputBytes, wmConfig)
      } else {
        throw wasmErr
      }
    }
    const webFileName = originalFileName.replace(/\.[^.]+$/, '_web.jpg')

    const headers = new Headers(corsHeaders)
    headers.set('Content-Type', 'image/jpeg')
    headers.set('Content-Disposition', `attachment; filename="${webFileName}"`)
    headers.set('Content-Length', jpegBytes.byteLength.toString())
    headers.set('Cache-Control', 'private, no-cache')

    return new Response(jpegBytes, { status: 200, headers })
  } catch (err) {
    console.error('Web image processing error:', err)
    return jsonResponse({ ok: false, error: 'Image processing failed: ' + err.message }, 500, corsHeaders)
  }
}

function jsonResponse(body, status, corsHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
