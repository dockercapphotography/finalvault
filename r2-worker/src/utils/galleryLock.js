/**
 * v1.7.3: locked galleries.
 *
 * A signed-in photographer gets a locked gallery's files (pictures, originals,
 * downloads, zips, deletes) only while their unlock is alive: the same PIN
 * and the same unlock token as the Pose Library (X-Pose-Unlock, or ?unlock=
 * for <img> tags). The database decides (gallery_lock_access, sql/178):
 *   'open'     none of it is in a locked gallery: serve as usual
 *   'unlocked' it is, and the unlock is valid: serve, but never let it be cached
 *   'denied'   it is, and there is no valid unlock
 *   'error'    could not ask: treated as closed
 * Clients never come through here: their requests are checked against the
 * gallery's share token and its own password and PIN, as before.
 */
import { rpc } from './supabase.js'

const GALLERY_KEY_RE = /^photographers\/[0-9a-f-]{36}\/galleries\/([0-9a-f-]{36})\//i

// "This gallery is not locked" answers are remembered briefly, so viewing a
// gallery full of photos is one database question, not one per photo. A
// locked or unlocked answer is never remembered.
const OPEN_TTL_MS = 20_000
const OPEN_MAX = 2000
const openUntil = new Map()

export function _resetGalleryLockCache() { openUntil.clear() }

export async function galleryLockAccess(env, photographerId, { keys = [], galleryIds = [] } = {}, token = '') {
  const galleryKeys = keys.filter(k => typeof k === 'string' && GALLERY_KEY_RE.test(k))
  const ids = new Set(galleryIds.filter(Boolean))
  for (const k of galleryKeys) ids.add(k.match(GALLERY_KEY_RE)[1].toLowerCase())
  // Nothing here belongs to a gallery: skip the database.
  if (ids.size === 0) return 'open'

  const cacheKey = ids.size === 1 ? `${photographerId}:${[...ids][0]}` : null
  if (cacheKey && (openUntil.get(cacheKey) || 0) > Date.now()) return 'open'

  const res = await rpc(env, 'gallery_lock_access', {
    p_photographer: photographerId,
    p_gallery_ids: galleryIds.filter(Boolean),
    p_keys: galleryKeys,
    p_token: token || null,
  })
  if (!res.ok) return 'error'
  const answer = res.data === 'open' || res.data === 'unlocked' || res.data === 'denied' ? res.data : 'error'
  if (answer === 'open' && cacheKey) {
    if (openUntil.size >= OPEN_MAX) openUntil.clear()
    openUntil.set(cacheKey, Date.now() + OPEN_TTL_MS)
  }
  return answer
}

// The answer to send when access is not granted, or null when it is.
export function galleryLockedResponse(access, corsHeaders) {
  if (access === 'open' || access === 'unlocked') return null
  const locked = access === 'denied'
  return new Response(JSON.stringify(locked
    ? { ok: false, error: 'This gallery is locked', locked: true }
    : { ok: false, error: 'Could not check this gallery, please try again' }), {
    status: locked ? 403 : 503,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}
