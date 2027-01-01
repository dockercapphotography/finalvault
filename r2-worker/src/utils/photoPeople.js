/**
 * Galleries whose photos go to the people in them (sql/198).
 *
 * A personal link (X-Person-Token, or ?person= for <img> tags) opens that
 * person's own photos and looks at everyone else's, and downloads only their
 * own. The database decides, file by file.
 *
 * In such a gallery some photos are hidden from everyone else: with someone
 * under 18 in them, or not matched to anybody yet. The gallery's own link and
 * the website must not open those either, whatever page asks.
 */
import { rpc } from './supabase.js'

const TOKEN_RE = /^[0-9a-f]{64}$/

// The photographer whose file it is, or null. Throws when the database can't be asked.
export async function personFileOwner(env, token, key, { download = false, size = 'web' } = {}) {
  if (!TOKEN_RE.test(token || '')) return null
  const res = await rpc(env, 'person_photo_access', { p_token: token, p_key: key, p_download: download, p_size: size })
  if (!res.ok) throw new Error(res.error)
  return typeof res.data === 'string' ? res.data : null
}

// "Nothing in this gallery can be hidden" is remembered briefly, so a normal
// gallery is one question and not one per photo.
const PLAIN_TTL_MS = 20_000
const PLAIN_MAX = 2000
const plainUntil = new Map()

export function _resetPlainCache() { plainUntil.clear() }

// Fails closed: when the database can't be asked, the photo counts as hidden.
export async function isHiddenPhoto(env, galleryId, key) {
  if (!galleryId) return false
  if ((plainUntil.get(galleryId) || 0) > Date.now()) return false
  const res = await rpc(env, 'hidden_photo_keys', { p_gallery: galleryId, p_keys: [key] })
  if (!res.ok) {
    // A database without sql/198 has nothing to hide.
    if (/could not find the function/i.test(res.error || '')) return false
    console.error('Hidden photo check failed:', res.error)
    return true
  }
  if (res.data?.any === false) {
    if (plainUntil.size >= PLAIN_MAX) plainUntil.clear()
    plainUntil.set(galleryId, Date.now() + PLAIN_TTL_MS)
    return false
  }
  return !Array.isArray(res.data?.keys) || res.data.keys.includes(key)
}
