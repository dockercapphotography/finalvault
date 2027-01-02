// Client-facing API — viewers, favorites, comments
import { supabaseAnon as supabase } from '../supabaseClientAnon.js'
import { supabase as supabaseAuthed } from '../supabaseClient.js'

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL

// Server-side lookup (sql/097): display-safe columns only -- never the
// gallery password or download PIN -- and only for an active, unexpired
// gallery. Throws when nothing comes back, like the old .single() did,
// so callers keep showing "Could not load gallery."
export async function getGalleryByToken(token) {
  const { data, error } = await supabase.rpc('get_gallery_by_share_token', { p_token: token })
  if (error) throw error
  if (!data) throw new Error('Gallery not found')
  return data
}

// Compared in the database (sql/097) -- the password never reaches the browser.
export async function verifyGalleryPassword(galleryId, password) {
  const { data, error } = await supabase.rpc('gallery_password_matches', {
    p_gallery_id: galleryId, p_password: password,
  })
  if (error) throw error
  return data === true
}

// Compared in the database (sql/097) -- the PIN never reaches the browser.
export async function verifyDownloadPin(galleryId, pin) {
  const { data, error } = await supabase.rpc('gallery_download_pin_matches', {
    p_gallery_id: galleryId, p_pin: pin,
  })
  if (error) throw error
  return data === true
}

export async function getPhotographerName(photographerId) {
  const { data } = await supabase
    .from('photographers')
    .select('display_name, business_name')
    .eq('id', photographerId)
    .single()
  return data?.business_name || data?.display_name || null
}

/**
 * Photographer's own account email, for the one case where a client-facing
 * page needs it: preview mode has no gallery_viewers record (no name-gate
 * runs when a photographer previews their own gallery), so there's no
 * viewer email to notify when a hi-res download queues async. Scoped
 * through gallery_id server-side, see sql/028.
 */
export async function getGalleryPhotographerEmail(galleryId) {
  const { data, error } = await supabase.rpc('get_gallery_photographer_email', {
    p_gallery_id: galleryId,
  })
  if (error) return null
  return data || null
}

export async function getPhotographerBranding(photographerId) {
  // v1.7.2: also the dark logo (sql/168). If that column is not readable yet
  // (migration not run), fall back to the original columns so the name and
  // logo still show.
  let { data, error } = await supabase
    .from('photographers')
    .select('display_name, business_name, logo_r2_key, logo_dark_r2_key, avatar_r2_key')
    .eq('id', photographerId)
    .single()
  if (error) {
    ;({ data } = await supabase
      .from('photographers')
      .select('display_name, business_name, logo_r2_key, avatar_r2_key')
      .eq('id', photographerId)
      .single())
  }
  return {
    name: data?.business_name || data?.display_name || null,
    logoR2Key: data?.logo_r2_key || null,
    logoDarkR2Key: data?.logo_dark_r2_key || null,
    avatarR2Key: data?.avatar_r2_key || null,
  }
}

// Module-level cache, keyed by token. Without this, every portal page
// (Galleries/Contracts/ContractDetail/Questionnaires) runs its own
// getPortalData call on mount -- since the portal is structured as real
// sub-routes (not tabs on one route, by design), navigating between
// sections remounts a fresh page component every time, which re-ran the
// full RPC from scratch on every single click. This was traced via console
// logging through a sidebar-header flash that initially looked like a
// branding-caching problem but was actually this -- the header had nothing
// to render because the *whole page's* photographer_id was still loading,
// not because branding itself was slow.
//
// Short TTL rather than a session-long cache: if a client signs a contract
// or submits a questionnaire (separate routes, /sign/:token and
// /submit/:token) and navigates back into the portal, a session-long cache
// would show stale data -- the contract would still look unsigned, the
// questionnaire would still look outstanding -- until a hard refresh.
// Explicit invalidation from those pages was considered but means coupling
// two unrelated routes to this cache and threading the portal token through
// to them just to clear one entry. A 30s TTL is a good-enough probabilistic
// fix instead: clicking between portal sections stays instant within that
// window (the actual problem this cache was built to solve), while anyone
// taking longer than that to sign or submit -- the realistic case -- gets
// fresh data automatically on their next portal page load, no extra
// plumbing required anywhere else.
const PORTAL_DATA_TTL_MS = 30_000
const portalDataCache = new Map() // token -> { data, expiresAt }

// Some clients now have an optional password gating their portal, checked
// server-side inside get_client_portal_data itself (see FinalVault handoff
// notes) -- the RPC has no notion of a session, so the correct password
// has to be resent on every call, not just the first one. sessionStorage
// (not localStorage) holds it for the tab's lifetime: long enough that
// navigating between portal sections doesn't re-prompt, short enough that
// closing the tab re-gates, which matters more here than for a typical
// login since this password guards contracts and gallery access codes.
const PORTAL_PW_STORAGE_PREFIX = 'fv-portal-pw-'

export function getStoredPortalPassword(token) {
  try {
    return sessionStorage.getItem(PORTAL_PW_STORAGE_PREFIX + token)
  } catch {
    return null // sessionStorage can throw in some privacy modes -- treat as "no password on hand"
  }
}

function storePortalPassword(token, password) {
  try {
    sessionStorage.setItem(PORTAL_PW_STORAGE_PREFIX + token, password)
  } catch {
    // Non-fatal -- worst case the client re-enters the password on next navigation.
  }
}

/**
 * Fetches everything the client portal needs in one round trip: the
 * client's display info, deduped galleries (linked directly OR via a
 * session, never both), contracts (pending + signed, voided excluded),
 * and outstanding questionnaires. Returns null if the token doesn't match
 * any client -- callers should treat that the same as a 404.
 *
 * If the client has a portal password set, the RPC instead returns
 * { password_required: true, locked, retry_after_seconds? } until a
 * correct password has been supplied. This function automatically resends
 * any password already confirmed correct earlier in the tab session (see
 * storePortalPassword above), so most callers never see that shape after
 * the first unlock -- only the initial gate (handled by
 * PortalPasswordGate.jsx via verifyPortalPassword) and a fresh tab need to
 * care about it.
 *
 * Cached per token for the page's lifetime -- see portalDataCache comment
 * above. Gate responses are never cached, since they're not real portal
 * data and could change on the very next attempt. Pass forceRefresh=true
 * to bypass the cache (e.g. after a client submits a questionnaire or
 * signs a contract, when the portal's own data genuinely needs to reflect
 * that change rather than serve stale state).
 */
export async function getPortalData(token, forceRefresh = false) {
  const cached = portalDataCache.get(token)
  if (!forceRefresh && cached && Date.now() < cached.expiresAt) {
    return cached.data
  }
  const storedPassword = getStoredPortalPassword(token)
  const { data, error } = await supabase.rpc('get_client_portal_data', {
    p_token: token,
    p_password: storedPassword || null,
  })
  if (error) throw error
  if (data && !data.password_required) {
    portalDataCache.set(token, { data, expiresAt: Date.now() + PORTAL_DATA_TTL_MS })
  }
  return data
}

/**
 * Submits a password attempt against a gated portal. On success, caches
 * the password for the rest of the tab session (so subsequent
 * getPortalData calls resend it automatically) and warms the data cache
 * with the now-unlocked payload. On failure, returns the RPC's gate
 * response as-is (password_required/locked/error) for the caller to
 * render -- never throws for a wrong password, only for actual request
 * failures.
 */
export async function verifyPortalPassword(token, password) {
  const { data, error } = await supabase.rpc('get_client_portal_data', {
    p_token: token,
    p_password: password,
  })
  if (error) throw error
  if (data && !data.password_required) {
    storePortalPassword(token, password)
    portalDataCache.set(token, { data, expiresAt: Date.now() + PORTAL_DATA_TTL_MS })
  }
  return data
}

// Password the gate page confirmed for this gallery (ClientGallery.jsx).
export function getStoredGalleryPassword(galleryId) {
  try { return localStorage.getItem(`fv-pw-${galleryId}`) } catch { return null }
}

// A client gallery's photos and sets, checked server-side (sql/103):
// open gallery + correct password if it has one. Returns
// { images, sets }, { password_required: true }, or null.
export async function getClientGalleryContent(token, password = null) {
  const { data, error } = await supabase.rpc('get_client_gallery_content', {
    p_token: token,
    p_password: password || null,
  })
  if (error) throw error
  return data ?? null
}

// Preview mode (?preview=1): the photographer's own login reads their
// own gallery through their normal policies. Anyone else gets nothing:
// signed out, the photo tables aren't readable at all (sql/135), so don't ask.
export async function getOwnGalleryContent(galleryId) {
  const { data: { session } } = await supabaseAuthed.auth.getSession()
  if (!session) return { images: [], sets: [] }
  const [imgs, sets] = await Promise.all([
    supabaseAuthed
      .from('gallery_images')
      .select('id, preview_r2_key, original_r2_key, web_r2_key, file_name, file_size, width, height, sort_order, set_id, watermark_id, updated_at, allow_downloads, watermarks(r2_key, opacity, position, scale)')
      .eq('gallery_id', galleryId)
      .is('deleted_at', null)
      .order('sort_order', { ascending: true }),
    supabaseAuthed
      .from('gallery_sets')
      .select('id, name, sort_order, allow_downloads')
      .eq('gallery_id', galleryId)
      .order('sort_order', { ascending: true }),
  ])
  if (imgs.error) throw imgs.error
  if (sets.error) throw sets.error
  // Same rule the client list uses (sql/145): a photo downloads only if it
  // and its set both allow it.
  const setAllows = new Map((sets.data || []).map(st => [st.id, st.allow_downloads !== false]))
  const images = (imgs.data || []).map(i => ({
    ...i,
    allow_downloads: i.allow_downloads !== false && (i.set_id ? setAllows.get(i.set_id) !== false : true),
  }))
  return { images, sets: sets.data || [] }
}

export async function getOrCreateViewer(galleryId, email, displayName = null, shareToken) {
  const storageKey = `fv-viewer-${galleryId}`
  const existing = localStorage.getItem(storageKey)
  if (existing) {
    const { id: viewerId } = JSON.parse(existing)
    await supabase.rpc('touch_gallery_viewer', { p_viewer_id: viewerId })
    return JSON.parse(existing)
  }
  // Finds an existing viewer for this gallery+email server-side before
  // creating a new one, so the same person visiting from a different
  // device/browser (no localStorage entry) reconnects to their existing
  // favorites/comments/selections instead of starting a disconnected new
  // viewer identity every time.
  //
  // Keyed by share token (sql/101): the server only creates/returns a
  // viewer for a gallery that is active and unexpired.
  const { data, error } = await supabase.rpc('get_or_create_gallery_viewer_by_token', {
    p_token: shareToken,
    p_email: email,
    p_display_name: displayName,
  })
  if (error) throw error
  localStorage.setItem(storageKey, JSON.stringify(data))
  return data
}

export function getViewerFromSession(galleryId) {
  const stored = localStorage.getItem(`fv-viewer-${galleryId}`)
  return stored ? JSON.parse(stored) : null
}

// Viewer actions below go through sql/101's functions, which act only on
// the caller's own viewer_id and only while the gallery is open.
export async function getViewerFavorites(galleryId, viewerId) {
  const { data, error } = await supabase.rpc('get_viewer_favorites', { p_viewer_id: viewerId })
  if (error) throw error
  return new Set(data || [])
}

// Returns the new state: true = favorited, false = removed.
export async function toggleFavorite(galleryId, imageId, viewerId) {
  const { data, error } = await supabase.rpc('toggle_gallery_favorite', {
    p_viewer_id: viewerId,
    p_image_id: imageId,
  })
  if (error) throw error
  return data
}

export async function getComments(galleryId, imageId = null, viewerId = null) {
  // 2026-06-28: scoped to the caller's own comments + all photographer
  // comments, rather than every viewer's comments. RLS (see
  // 029_gallery_comments_rls_scope_viewer.sql) enforces this as a ceiling
  // regardless of what's requested here, but the app should still ask for
  // the right thing rather than rely on the database to silently narrow
  // an over-broad request.
  //
  // 2026-10-25: now enforced server-side by get_gallery_comments (sql/101)
  // -- same rows and shape. Without a viewer: photographer comments only.
  const { data, error } = await supabase.rpc('get_gallery_comments', {
    p_gallery_id: galleryId,
    p_image_id: imageId || null,
    p_viewer_id: viewerId || null,
  })
  if (error) throw error
  return data || []
}

// Every conversation in the gallery at once (v1.7.3, sql/180): the whole-gallery
// one (image_id null) and one per photo. Same rows the per-photo call allows.
export async function getGalleryCommentThreads(galleryId, viewerId = null) {
  const { data, error } = await supabase.rpc('get_gallery_comment_threads', {
    p_gallery_id: galleryId,
    p_viewer_id: viewerId || null,
  })
  if (error) throw error
  return data || []
}

export async function addComment(galleryId, imageId, viewerId, body) {
  const { data, error } = await supabase.rpc('add_gallery_comment', {
    p_viewer_id: viewerId,
    p_image_id: imageId || null,
    p_body: body,
  })
  if (error) throw error
  await logActivity(galleryId, viewerId, 'comment', imageId || null, { comment_body: body })
  return data
}

// Someone's own link (/photos/:token, sql/198) uses the same page and functions
// as a gallery's link. Its token is passed around marked, so each request
// shows the image server the right kind.
const PERSONAL = 'person:'
export const personalAccess = token => PERSONAL + token
export const personToken = access => (access?.startsWith(PERSONAL) ? access.slice(PERSONAL.length) : null)
const accessHeader = access => (personToken(access) ? { 'X-Person-Token': personToken(access) } : { 'X-Share-Token': access })

export function getPreviewUrl(r2Key, shareToken, cacheBust) {
  const base = `${WORKER_URL}/preview/${encodeURIComponent(r2Key)}`
  if (personToken(shareToken)) return `${base}?person=${personToken(shareToken)}${cacheBust ? `&t=${encodeURIComponent(cacheBust)}` : ''}`
  const bust = cacheBust ? `&t=${encodeURIComponent(cacheBust)}` : ''
  return shareToken
    ? `${base}?share_token=${shareToken}${bust}`
    : bust
      ? `${base}?${bust.slice(1)}`
      : base
}

/**
 * Download a web-size (2048px, watermarked) JPEG.
 * Passes the image's stored watermark_id so the worker applies the exact
 * watermark that was baked into the preview.
 *
 * @param {string} originalR2Key  - image.original_r2_key
 * @param {string} fileName       - desired download filename (should end in _web.jpg)
 * @param {string} shareToken
 * @param {string|null} pinToken
 * @param {string|null} watermarkId - image.watermark_id
 */
export async function downloadWebSize(originalR2Key, fileName, shareToken, pinToken = null, watermarkId = null, webR2Key = null) {
  const params = new URLSearchParams({ size: 'web' })
  if (watermarkId) params.set('watermark_id', watermarkId)
  if (webR2Key) params.set('web_key', encodeURIComponent(webR2Key))

  const headers = {}
  if (shareToken) Object.assign(headers, accessHeader(shareToken))
  if (pinToken) headers['X-Download-Pin'] = pinToken

  const resp = await fetch(
    `${WORKER_URL}/download/${encodeURIComponent(originalR2Key)}?${params}`,
    { headers, credentials: 'omit' }
  )
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}))
    throw new Error(err.error || 'Download failed')
  }

  const blob = await resp.blob()
  triggerBrowserDownload(blob, fileName)
}

/**
 * Download the original high-resolution file (no watermark, no resize).
 *
 * @param {string} originalR2Key
 * @param {string} fileName
 * @param {string|null} shareToken
 * @param {string|null} pinToken
 */
export async function downloadHiRes(originalR2Key, fileName, shareToken = null, pinToken = null) {
  const params = new URLSearchParams({ size: 'hires' })

  const headers = {}
  if (shareToken) Object.assign(headers, accessHeader(shareToken))
  if (pinToken) headers['X-Download-Pin'] = pinToken

  const resp = await fetch(
    `${WORKER_URL}/download/${encodeURIComponent(originalR2Key)}?${params}`,
    { headers, credentials: 'omit' }
  )
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}))
    throw new Error(err.error || 'Download failed')
  }

  const blob = await resp.blob()
  triggerBrowserDownload(blob, fileName)
}

/**
 * @deprecated Use downloadWebSize() instead.
 */
export async function downloadPreview(originalR2Key, fileName, shareToken = null, pinToken = null, watermarkId = null) {
  return downloadWebSize(originalR2Key, fileName, shareToken, pinToken, watermarkId)
}

/**
 * @deprecated Use downloadHiRes() instead.
 */
export async function downloadOriginal(originalR2Key, fileName, shareToken = null, pinToken = null, hires = true, watermarkId = null) {
  if (hires) return downloadHiRes(originalR2Key, fileName, shareToken, pinToken)
  return downloadWebSize(originalR2Key, fileName, shareToken, pinToken, watermarkId)
}

/**
 * Download a ZIP of multiple images.
 *
 * size='hires': hits the worker, ZIPs raw originals in one streamed
 *               response (worker-side, no CPU issue on our end).
 * size='web':   worker resizes + watermarks each image server-side (same
 *               pipeline as the single-image "download web-size" button),
 *               we just collect the finished bytes into a ZIP in the
 *               browser. Sequential to keep memory manageable.
 *
 * @param {string} galleryId
 * @param {string} shareToken
 * @param {string[]} imageKeys        - original_r2_key values
 * @param {string[]} fileNames        - display filenames
 * @param {string} galleryTitle
 * @param {string|null} downloadPin
 * @param {string} size               - 'web' | 'hires'
 * @param {Array<string|null>} watermarkIds - image.watermark_id values, used for the size='web' fallback path when web_key is unavailable
 * @param {Array<string|null>} webKeys - image.web_r2_key values, used for the size='web' fast path (pre-generated JPEG, skips server-side WASM processing)
 * @param {function} onProgress       - called with (current, total) after each image
 */
// Sync/async threshold for ZIP downloads (spec section 7, question 1,
// decided Aug 22, 2026 for hi-res; reused as-is for web-size per the
// v1.5.8 decision, Aug 23, 2026): below BOTH limits, stream/process
// synchronously for instant gratification. At or above EITHER one,
// queue an async job via /zip-jobs instead -- "whichever hits first."
// Threshold is measured against ORIGINAL file sizes for both sizes, not
// estimated web-output size, since that's what's known up front.
export const SYNC_ZIP_MAX_IMAGES = 25
export const SYNC_ZIP_MAX_BYTES = 250 * 1024 * 1024 // 250MB

export function shouldQueueZip(imageCount, totalBytes) {
  return imageCount > SYNC_ZIP_MAX_IMAGES || totalBytes > SYNC_ZIP_MAX_BYTES
}

/**
 * Queues an async ZIP job (Tier 3) instead of processing it synchronously
 * -- used once a gallery crosses the threshold above. The person gets an
 * email at notifyEmail when it's ready instead of waiting on this
 * request. Returns { ok, jobId }.
 *
 * v1.5.8: `size` ('hires' | 'web') is the only new thing the client sends
 * -- watermarkIds/webKeys are looked up server-side from gallery_images,
 * not sent from here, so this stays simple regardless of size.
 */
export async function queueZip(shareToken, imageKeys, fileNames, notifyEmail, viewerId, size = 'hires', downloadPin = null) {
  const headers = {
    'Content-Type': 'application/json',
    'X-Share-Token': shareToken,
  }
  if (downloadPin) headers['X-Download-Pin'] = downloadPin

  const resp = await fetch(`${WORKER_URL}/zip-jobs`, {
    method: 'POST',
    headers,
    credentials: 'omit',
    body: JSON.stringify({ imageKeys, fileNames, notifyEmail, viewerId, size }),
  })
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}))
    throw new Error(err.error || 'Failed to queue download')
  }
  return resp.json()
}

export async function downloadZip(galleryId, shareToken, imageKeys, fileNames = [], galleryTitle = 'gallery', downloadPin = null, size = 'hires', watermarkIds = [], webKeys = [], onProgress = null) {
  if (size === 'web') {
    return downloadZipClientSide(imageKeys, fileNames, galleryTitle, shareToken, downloadPin, watermarkIds, webKeys, onProgress)
  }

  // Hires: worker streams the ZIP back one image at a time — raw originals,
  // no processing. We read the response as a stream (rather than resp.blob())
  // so we can report real download progress instead of the UI sitting idle
  // until the entire archive has arrived.
  const headers = {
    'Content-Type': 'application/json',
    'X-Share-Token': shareToken,
  }
  if (downloadPin) headers['X-Download-Pin'] = downloadPin

  const resp = await fetch(`${WORKER_URL}/download-zip`, {
    method: 'POST',
    headers,
    credentials: 'omit',
    body: JSON.stringify({ galleryId, imageKeys, fileNames, size: 'hires', watermarkIds }),
  })
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}))
    throw new Error(err.error || 'Download failed')
  }

  const reader = resp.body.getReader()
  const chunks = []
  let bytesReceived = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    bytesReceived += value.byteLength
    onProgress?.(bytesReceived)
  }

  const blob = new Blob(chunks, { type: 'application/zip' })
  const safeName = galleryTitle.replace(/[^a-z0-9]/gi, '_').toLowerCase()
  triggerBrowserDownload(blob, `${safeName}.zip`)
}

/**
 * Web ZIP assembly.
 * Requests size=web per image -- the Worker resizes and watermarks
 * server-side (same pipeline the single-image "download web-size" button
 * uses), including allow_hires_download permission not applying here,
 * since size=web never returns a hi-res file regardless of that setting.
 * We just collect the already-finished bytes into a ZIP. Sequential to
 * keep peak memory to one image at a time, same as before.
 */
// Worker allows 100 req/min/IP on /download/ -- 650ms between requests
// keeps a full batch at ~92/min, under the limit with margin.
const DOWNLOAD_PACE_MS = 650
const MAX_429_RETRIES = 3

async function downloadZipClientSide(imageKeys, fileNames, galleryTitle, shareToken, downloadPin, watermarkIds, webKeys, onProgress) {
  const JSZip = (await import('jszip')).default
  const zip = new JSZip()
  const total = imageKeys.length
  let lastRequestAt = 0

  for (let i = 0; i < imageKeys.length; i++) {
    const key = imageKeys[i]
    const fileName = fileNames[i] || key.split('/').pop().replace(/\.[^.]+$/, '_web.jpg')
    const watermarkId = watermarkIds[i] || null
    const webKey = webKeys[i] || null

    try {
      const headers = { 'X-Share-Token': shareToken }
      if (downloadPin) headers['X-Download-Pin'] = downloadPin
      const params = new URLSearchParams({ size: 'web' })
      if (watermarkId) params.set('watermark_id', watermarkId)
      if (webKey) params.set('web_key', encodeURIComponent(webKey))
      const url = `${WORKER_URL}/download/${encodeURIComponent(key)}?${params}`

      let resp
      for (let attempt = 0; attempt <= MAX_429_RETRIES; attempt++) {
        const waitMs = lastRequestAt + DOWNLOAD_PACE_MS - Date.now()
        if (waitMs > 0) await new Promise(r => setTimeout(r, waitMs))
        lastRequestAt = Date.now()

        resp = await fetch(url, { headers, credentials: 'omit' })
        if (resp.status !== 429) break
        if (attempt === MAX_429_RETRIES) break

        const retryAfterSec = parseInt(resp.headers.get('Retry-After'), 10)
        const backoffMs = Number.isFinite(retryAfterSec) ? retryAfterSec * 1000 : 5000
        await new Promise(r => setTimeout(r, backoffMs))
      }
      if (!resp.ok) continue

      const blob = await resp.blob()
      zip.file(fileName, blob)
    } catch (err) {
      console.error(`Failed to fetch ${fileName}:`, err)
    }

    onProgress?.(i + 1, total)
  }

  const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'STORE' })
  const safeName = galleryTitle.replace(/[^a-z0-9]/gi, '_').toLowerCase()
  triggerBrowserDownload(zipBlob, `${safeName}.zip`)
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

async function triggerBrowserDownload(blob, fileName) {
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream
  if (isIOS && navigator.canShare) {
    try {
      const ext = fileName.split('.').pop().toLowerCase()
      const mimeType = blob.type || (ext === 'zip' ? 'application/zip' : 'image/jpeg')
      const file = new File([blob], fileName, { type: mimeType })
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: fileName })
        return
      }
    } catch (err) {
      if (err.name === 'AbortError') return
      console.warn('Share failed, falling back:', err)
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function logActivity(galleryId, viewerId, action, imageId = null, metadata = null) {
  if (action === 'view') {
    const key = `fv-viewed-${galleryId}`
    if (sessionStorage.getItem(key)) return
    sessionStorage.setItem(key, '1')
  }
  // Activity is recorded against a real viewer only (sql/101). Every
  // non-preview visitor has one -- the name gate creates it.
  if (!viewerId) return
  try {
    const { error } = await supabase.rpc('log_gallery_activity', {
      p_viewer_id: viewerId,
      p_action: action,
      p_image_id: imageId || null,
      p_metadata: metadata || null,
    })
    if (error) console.warn('Activity log failed:', error)
  } catch (err) {
    console.warn('Activity log failed:', err)
  }
}

