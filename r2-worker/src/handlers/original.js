import { verifyJWT } from '../middleware/auth.js'
import { verifyShareToken, keyInSharedGallery } from '../middleware/shareToken.js'
import { blockedDownloadKeys } from '../utils/downloadBlocking.js'
import { poseKeyAccess, lockedResponse, unlockTokenFrom } from '../utils/poseLock.js'
import { galleryLockAccess, galleryLockedResponse } from '../utils/galleryLock.js'

/**
 * GET /original/:key
 * Serve the original full-quality file.
 * Accessible by:
 *   - Photographer (JWT) — always
 *   - Client (X-Share-Token + optional X-Download-Pin) — only if gallery allows downloads
 *
 * Original key format:
 *   photographers/{photographerId}/galleries/{galleryId}/original/{imageId}.{ext}
 *
 * Served with content-disposition: attachment to trigger download.
 */
export async function handleOriginal(request, env, corsHeaders) {
  const url = new URL(request.url)
  const key = decodeURIComponent(url.pathname.replace(/^\/original\//, ''))

  if (!key) {
    return jsonResponse({ ok: false, error: 'No image key provided' }, 400, corsHeaders)
  }

  const hasJWT = request.headers.get('Authorization')?.startsWith('Bearer ')
  const hasShareToken = !!request.headers.get('X-Share-Token')

  if (!hasJWT && !hasShareToken) {
    return jsonResponse({ ok: false, error: 'Authentication required' }, 401, corsHeaders)
  }

  let photographerId
  let isClientDownload = false
  let downloadWatermarked = false
  let allowHiresDownload = false

  if (hasJWT) {
    // Photographer accessing their own original
    const auth = await verifyJWT(request, env)
    if (!auth.valid) {
      return jsonResponse({ ok: false, error: auth.error }, 401, corsHeaders)
    }
    photographerId = auth.userId
  } else {
    // Client download — requires share token and optional PIN
    const shareAuth = await verifyShareToken(request, env, true)
    if (!shareAuth.valid) {
      const status = shareAuth.needsPin ? 403 : 403
      return jsonResponse({ ok: false, error: shareAuth.error, needsPin: shareAuth.needsPin }, status, corsHeaders)
    }
    if (!shareAuth.allowDownloads) {
      return jsonResponse({ ok: false, error: 'Downloads are not enabled for this gallery' }, 403, corsHeaders)
    }
    if (!keyInSharedGallery(key, shareAuth)) {
      return jsonResponse({ ok: false, error: 'Access denied' }, 403, corsHeaders)
    }
    // v1.7.0 (145): a photo with downloads off can be viewed, not downloaded.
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
    isClientDownload = true
    downloadWatermarked = shareAuth.downloadWatermarked
    allowHiresDownload = shareAuth.allowHiresDownload
  }

  // Security: ensure the key belongs to this photographer
  if (!key.startsWith(`photographers/${photographerId}/`)) {
    return jsonResponse({ ok: false, error: 'Access denied' }, 403, corsHeaders)
  }

  // v1.7.1: a locked pose's original needs a live unlock.
  if (hasJWT) {
    const blocked = lockedResponse(await poseKeyAccess(env, photographerId, key, unlockTokenFrom(request)), corsHeaders)
    if (blocked) return blocked
    // v1.7.3: and an original in a locked gallery.
    const galleryBlocked = galleryLockedResponse(
      await galleryLockAccess(env, photographerId, { keys: [key] }, unlockTokenFrom(request)), corsHeaders)
    if (galleryBlocked) return galleryBlocked
  }

  // X-Hires header means client explicitly wants the original — skip watermark swap
  const hiresRequested = request.headers.get('X-Hires') === 'true'

  // If gallery is set to watermarked downloads, serve the preview instead
  const servePreview = isClientDownload && downloadWatermarked && !hiresRequested
  const fetchKey = servePreview
    ? key.replace('/original/', '/preview/').replace(/\.[^.]+$/, '.webp')
    : key

  // A client only gets the unwatermarked original when the gallery
  // allows hi-res downloads (same rule /download and the zips enforce).
  if (isClientDownload && !servePreview && !allowHiresDownload) {
    return jsonResponse({ ok: false, error: 'High resolution downloads are not enabled for this gallery' }, 403, corsHeaders)
  }

  try {
    // ?head=1: only the start, where a JPEG says when it was taken (sql/198).
    const head = hasJWT && url.searchParams.get('head') === '1'
    const object = await env.BUCKET.get(fetchKey, head ? { range: { offset: 0, length: 262144 } } : undefined)
    if (!object) {
      return jsonResponse({ ok: false, error: 'File not found' }, 404, corsHeaders)
    }

    const fileName = key.split('/').pop() || 'download'
    const headers = new Headers(corsHeaders)
    headers.set('Content-Type', object.httpMetadata?.contentType || 'application/octet-stream')
    headers.set('Content-Disposition', `attachment; filename="${fileName}"`)
    // No aggressive caching for downloads — force fresh fetch
    headers.set('Cache-Control', 'private, no-cache')

    return new Response(object.body, { status: 200, headers })
  } catch (err) {
    console.error('R2 original fetch error:', err)
    return jsonResponse({ ok: false, error: 'Failed to fetch file' }, 500, corsHeaders)
  }
}

function jsonResponse(body, status, corsHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  })
}
