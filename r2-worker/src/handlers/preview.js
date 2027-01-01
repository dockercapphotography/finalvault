import { verifyJWT } from '../middleware/auth.js'
import { verifyShareToken, keyInSharedGallery } from '../middleware/shareToken.js'
import { verifyMicrositeAccess } from '../middleware/micrositeAccess.js'
import { verifyBookingCoverAccess } from '../middleware/bookingCoverAccess.js'
import { verifyQuestionnaireCoverAccess } from '../middleware/questionnaireCoverAccess.js'
import { verifyReviewImageAccess } from '../middleware/reviewImageAccess.js'
import { verifyShotListAccess } from '../middleware/shotListAccess.js'
import { poseKeyAccess, lockedResponse, unlockTokenFrom } from '../utils/poseLock.js'
import { galleryLockAccess, galleryLockedResponse } from '../utils/galleryLock.js'
import { isHiddenPhoto, personFileOwner } from '../utils/photoPeople.js'

/**
 * GET /preview/:key
 * Serve a watermarked WebP preview image.
 * Accessible by:
 *   - Photographer (JWT via Authorization header OR ?token= query param for <img> tags)
 *   - Client (X-Share-Token header OR ?share_token= query param)
 */
export async function handlePreview(request, env, corsHeaders) {
  const url = new URL(request.url)
  const key = decodeURIComponent(url.pathname.replace(/^\/preview\//, ''))

  if (!key) {
    return jsonResponse({ ok: false, error: 'No image key provided' }, 400, corsHeaders)
  }

  const hasJWT = request.headers.get('Authorization')?.startsWith('Bearer ')
  const queryToken = url.searchParams.get('token')           // JWT via query param (for <img> tags)
  const hasShareHeader = !!request.headers.get('X-Share-Token')
  const queryShareToken = url.searchParams.get('share_token')
  // Narrow carve-out for the client portal's cover thumbnails -- lets an
  // expired gallery's preview still render as a (dimmed, grayscale on the
  // frontend) memory cue, without loosening expiry for any other preview
  // caller. Real photo access (downloads, zips, the actual /g/:token
  // gallery view) is untouched -- this only ever reaches verifyShareToken,
  // never original.js or zip.js.
  const allowExpiredPreview = url.searchParams.get('allow_expired') === '1'

  // Public microsite request -- no client-supplied secret. Legitimacy is
  // verified entirely server-side by verifyMicrositeAccess() against
  // whether this exact key belongs to a currently-enabled microsite
  // (hero image, gallery source, or a testimonial photo). Deliberately
  // separate from the share-token path above: reusing a gallery's own
  // share_token here would leak full private-gallery access (including a
  // password-gate bypass) to anyone viewing the public site.
  const isMicrositeRequest = url.searchParams.get('microsite') === '1'

  // Public booking-page cover-photo request -- same no-client-secret model
  // as isMicrositeRequest above, just verified against signup_pages'
  // cover_image_r2_key + is_active instead of a microsite's fields. See
  // verifyBookingCoverAccess() for the exact check.
  const isBookingCoverRequest = url.searchParams.get('booking_cover') === '1'

  // Public questionnaire-template cover-photo request -- same
  // no-client-secret model again, verified against questionnaire_templates'
  // own cover_image_r2_key. See verifyQuestionnaireCoverAccess().
  const isQuestionnaireCoverRequest = url.searchParams.get('questionnaire_cover') === '1'

  // Public review page (/review/:token) -- the session gallery's cover
  // and its previews for the photo picker. Unlike the three modes above
  // this one IS gated by a secret (the review token), so it is served
  // private, not edge-cached. See verifyReviewImageAccess().
  const reviewToken = url.searchParams.get('review_token')
  const isReviewRequest = !!reviewToken

  // Public shot list page (/poses/:token) -- poses on that list, plus the
  // visitor's own pending uploads when ?viewer= is given. Gated by the
  // list's share token, so served private. See verifyShotListAccess().
  const shotListToken = url.searchParams.get('shot_list')
  const shotListViewer = url.searchParams.get('viewer')
  const isShotListRequest = !!shotListToken

  // A person's own link to a shared gallery (/photos/:token): their photos and
  // what everyone may look at. See photoPeople.js.
  const personToken = url.searchParams.get('person')

  if (!personToken && !hasJWT && !queryToken && !hasShareHeader && !queryShareToken && !isMicrositeRequest && !isBookingCoverRequest && !isQuestionnaireCoverRequest && !isReviewRequest && !isShotListRequest) {
    return jsonResponse({ ok: false, error: 'Authentication required' }, 401, corsHeaders)
  }

  let photographerId

  if (personToken) {
    photographerId = await personFileOwner(env, personToken, key)
    if (!photographerId) return jsonResponse({ ok: false, error: 'Access denied' }, 403, corsHeaders)
  } else if (hasJWT || queryToken) {
    // Photographer access — JWT from header or query param
    const authRequest = queryToken
      ? new Request(request.url, { headers: { 'Authorization': `Bearer ${queryToken}` } })
      : request
    const auth = await verifyJWT(authRequest, env)
    if (!auth.valid) return jsonResponse({ ok: false, error: auth.error }, 401, corsHeaders)
    photographerId = auth.userId
  } else if (hasShareHeader || queryShareToken) {
    // Client access — share token from header or query param
    const tokenRequest = queryShareToken
      ? new Request(request.url, {
          ...request,
          headers: { ...Object.fromEntries(request.headers), 'X-Share-Token': queryShareToken }
        })
      : request

    const shareAuth = await verifyShareToken(tokenRequest, env, false, allowExpiredPreview)
    if (!shareAuth.valid) return jsonResponse({ ok: false, error: shareAuth.error }, 403, corsHeaders)
    if (!keyInSharedGallery(key, shareAuth)) return jsonResponse({ ok: false, error: 'Access denied' }, 403, corsHeaders)
    if (await isHiddenPhoto(env, shareAuth.galleryId, key)) return jsonResponse({ ok: false, error: 'Access denied' }, 403, corsHeaders)
    photographerId = shareAuth.photographerId
  } else if (isMicrositeRequest) {
    // Public microsite access
    const micrositeAuth = await verifyMicrositeAccess(key, env)
    if (!micrositeAuth.valid) return jsonResponse({ ok: false, error: micrositeAuth.error }, 403, corsHeaders)
    photographerId = micrositeAuth.photographerId
  } else if (isBookingCoverRequest) {
    // Public booking-page cover-photo access
    const coverAuth = await verifyBookingCoverAccess(key, env)
    if (!coverAuth.valid) return jsonResponse({ ok: false, error: coverAuth.error }, 403, corsHeaders)
    photographerId = coverAuth.photographerId
  } else if (isQuestionnaireCoverRequest) {
    // Public questionnaire-template cover-photo access
    const qCoverAuth = await verifyQuestionnaireCoverAccess(key, env)
    if (!qCoverAuth.valid) return jsonResponse({ ok: false, error: qCoverAuth.error }, 403, corsHeaders)
    photographerId = qCoverAuth.photographerId
  } else if (isShotListRequest) {
    // Shot list page access -- token-scoped to that list's poses
    const shotAuth = await verifyShotListAccess(key, shotListToken, shotListViewer, env)
    if (!shotAuth.valid) return jsonResponse({ ok: false, error: shotAuth.error }, 403, corsHeaders)
    photographerId = shotAuth.photographerId
  } else {
    // Review page access -- token-scoped to one session's gallery
    const reviewAuth = await verifyReviewImageAccess(key, reviewToken, env)
    if (!reviewAuth.valid) return jsonResponse({ ok: false, error: reviewAuth.error }, 403, corsHeaders)
    photographerId = reviewAuth.photographerId
  }

  if (!key.startsWith(`photographers/${photographerId}/`)) {
    return jsonResponse({ ok: false, error: 'Access denied' }, 403, corsHeaders)
  }

  // v1.7.1: a locked pose's picture only goes to a photographer whose unlock
  // is alive, and is never cached (not here, not on the device).
  let poseAccess = 'open'
  if (!personToken && (hasJWT || queryToken)) {
    poseAccess = await poseKeyAccess(env, photographerId, key, unlockTokenFrom(request))
    const blocked = lockedResponse(poseAccess, corsHeaders)
    if (blocked) return blocked
    // v1.7.3: the same for a photo in a locked gallery.
    const galleryAccess = await galleryLockAccess(env, photographerId, { keys: [key] }, unlockTokenFrom(request))
    const galleryBlocked = galleryLockedResponse(galleryAccess, corsHeaders)
    if (galleryBlocked) return galleryBlocked
    if (galleryAccess === 'unlocked') poseAccess = 'unlocked'
  }

  try {
    const object = await env.BUCKET.get(key)
    if (!object) return jsonResponse({ ok: false, error: 'Image not found' }, 404, corsHeaders)

    const headers = new Headers(corsHeaders)
    headers.set('Content-Type', object.httpMetadata?.contentType || 'image/webp')
    // Public, unauthenticated-legitimacy requests (a microsite's own
    // gallery/hero/testimonial photos, a booking page's cover photo) are
    // identical for every visitor -- nothing here is scoped to who's
    // asking, verification only checks whether the key legitimately
    // belongs to a currently-enabled/active public page. The photographer-
    // JWT and share-token branches genuinely are viewer-scoped and stay
    // private. Marking every branch `private` (the prior blanket setting)
    // meant Cloudflare's edge could never cache the public ones: every
    // visitor to a microsite triggered a fresh Supabase verification
    // round-trip *and* R2 fetch for every image on the page, every time.
    const isPublicRequest = isMicrositeRequest || isBookingCoverRequest || isQuestionnaireCoverRequest
    headers.set(
      'Cache-Control',
      isPublicRequest
        ? 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400'
        : 'private, max-age=3600, stale-while-revalidate=86400'
    )
    headers.set('ETag', object.httpEtag || '')
    if (poseAccess === 'unlocked') headers.set('Cache-Control', 'private, no-store')

    // Derive a download filename from the R2 key, forcing .jpg extension
    // so mobile browsers (especially iOS Safari) don't save as .webp
    const rawName = key.split('/').pop() || 'image'
    const friendlyName = rawName.replace(/\.[^.]+$/, '_web.jpg')
    headers.set('Content-Disposition', `inline; filename="${friendlyName}"`)

    const ifNoneMatch = request.headers.get('If-None-Match')
    if (poseAccess !== 'unlocked' && ifNoneMatch && ifNoneMatch === object.httpEtag) {
      return new Response(null, { status: 304, headers })
    }

    return new Response(object.body, { status: 200, headers })
  } catch (err) {
    console.error('R2 preview fetch error:', err)
    return jsonResponse({ ok: false, error: 'Failed to fetch image' }, 500, corsHeaders)
  }
}

function jsonResponse(body, status, corsHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  })
}
