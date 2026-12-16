import { supabase } from '../supabaseClient.js'

// ── Client shot list page (/poses/:token), v1.7.0 ────────────────────────
// Visitors have no table access; everything goes through the SECURITY
// DEFINER functions in sql/124 (and 133 for branding). The viewer id that
// get_or_create_shot_list_viewer_by_token hands back is the visitor's
// credential for favorites (and later comments and uploads), kept in this
// browser per link.

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL

function storageKey(token) {
  return `fv-shotlist-viewer-${token}`
}

// The list's access code (sql/138), remembered per link once it worked, so
// the visitor isn't asked again before they join.
function codeKey(token) {
  return `fv-shotlist-code-${token}`
}

export function getStoredShotListCode(token) {
  try { return localStorage.getItem(codeKey(token)) } catch { return null }
}

export function storeShotListCode(token, code) {
  try { localStorage.setItem(codeKey(token), code) } catch { /* private mode */ }
}

export function forgetShotListCode(token) {
  try { localStorage.removeItem(codeKey(token)) } catch { /* private mode */ }
}

export function getStoredShotListViewer(token) {
  try {
    const raw = localStorage.getItem(storageKey(token))
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function forgetShotListViewer(token) {
  try { localStorage.removeItem(storageKey(token)) } catch { /* private mode */ }
}

// Everything the page shows, or null when the link is wrong or turned off.
// A list with an access code answers { code_required, code_wrong?,
// too_many_attempts?, branding, session } until the visitor has joined or
// passes the right code.
export async function getShotListByToken(token, viewerId = null, code = null) {
  const { data, error } = await supabase.rpc('get_shot_list_by_token', { p_token: token, p_viewer_id: viewerId, p_code: code })
  if (error) throw error
  return data || null
}

// Tells the studio this person has the list open (sql/142), so a reply
// they've already seen isn't emailed to them. Best effort; the database
// records it at most twice a minute.
export async function markShotListOpen(token, viewerId) {
  if (!viewerId) return
  try { await supabase.rpc('mark_shot_list_open', { p_token: token, p_viewer_id: viewerId }) } catch { /* next time */ }
}

// The "Stop these emails" link in a reply email. Returns { ok, session_name }.
export async function stopShotListReplyEmails(unsubscribeToken) {
  const { data, error } = await supabase.rpc('stop_shot_list_reply_emails', { p_unsubscribe: unsubscribeToken })
  if (error) throw error
  return data || { ok: false }
}

// Signs the visitor in to this list by name and email. The same email on
// another device gets the same viewer back (and so the same favorites).
// A list with an access code needs it here too; a wrong one gets no viewer.
export async function joinShotList(token, { name, email, code = null }) {
  const { data, error } = await supabase.rpc('get_or_create_shot_list_viewer_by_token', {
    p_token: token, p_email: email, p_display_name: name, p_code: code,
  })
  if (error) throw error
  if (!data?.id) throw new Error('Access code required')
  const viewer = { id: data.id, display_name: data.display_name }
  try { localStorage.setItem(storageKey(token), JSON.stringify(viewer)) } catch { /* private mode */ }
  return viewer
}

// Returns true when the pose is now a favorite, false when it was removed.
export async function toggleShotListFavorite(viewerId, itemId) {
  const { data, error } = await supabase.rpc('toggle_shot_list_favorite', { p_viewer_id: viewerId, p_item_id: itemId })
  if (error) throw error
  return data
}

// Images come through the worker, which checks the key is on this list
// (shot_list_key_visible) before serving it.
export function shotListImageUrl(key, token, viewerId) {
  const params = new URLSearchParams({ shot_list: token })
  if (viewerId) params.set('viewer', viewerId)
  return `${WORKER_URL}/preview/${encodeURIComponent(key)}?${params}`
}

// A profile photo in the conversations: only the photographer's, public
// through the worker's /avatar/ route. Clients show as initials (sql/138).
export function shotListAvatarUrl(key) {
  if (!key || !/\/watermarks\/avatar-[^/]+$/.test(key)) return null
  return `${WORKER_URL}/avatar/${encodeURIComponent(key)}`
}

// A comment on one pose (itemId) or on the whole list (itemId null).
// Returns the new comment in the same shape the list's comments come in.
export async function addShotListComment(viewerId, itemId, body) {
  const { data, error } = await supabase.rpc('add_shot_list_comment', {
    p_viewer_id: viewerId, p_item_id: itemId, p_body: body,
  })
  if (error) throw error
  return data
}

// A visitor's own reference photo (v1.7.0 step 6c). The photo is shrunk in
// the browser first (same settings as Pose Library uploads: WebP, long edge
// 1200 px), then sent to the r2-worker's /shot-list-upload with the list's
// token and the visitor's viewer id. The worker stores it and records it
// through record_shot_list_upload, which checks the list is open, uploads are
// on, the person is under their limit, and marks it pending when the
// photographer approves uploads first. Returns { id, status }.
export async function uploadShotListReference(token, viewerId, file) {
  const { compressForUpload } = await import('./imageProcessor.js')
  let blob
  try {
    blob = await compressForUpload(file, 1200, 0.85)
  } catch {
    throw new Error(`Couldn’t read ${file.name}. Try a JPEG or PNG photo.`)
  }
  if (blob.size > 5 * 1024 * 1024) throw new Error(`${file.name} is too large, even after shrinking it.`)
  let width = null, height = null
  try {
    const bmp = await createImageBitmap(blob)
    width = bmp.width; height = bmp.height
    bmp.close()
  } catch { /* size is optional */ }

  const form = new FormData()
  form.append('file', blob, 'reference.webp')
  form.append('token', token)
  form.append('viewer_id', viewerId)
  if (width) form.append('width', String(width))
  if (height) form.append('height', String(height))
  const res = await fetch(`${WORKER_URL}/shot-list-upload`, { method: 'POST', body: form })
  let body = null
  try { body = await res.json() } catch { /* not JSON */ }
  if (!res.ok || !body?.ok) {
    const msg = body?.error || ''
    if (res.status === 429) throw new Error('Too many uploads at once. Wait a minute and try again.')
    if (/limit/i.test(msg)) throw new Error('You’ve reached your upload limit for this shot list.')
    if (/locked/i.test(msg)) throw new Error('This shot list was just locked, so uploads are closed.')
    if (/turned off/i.test(msg)) throw new Error('Uploads have been turned off for this shot list.')
    throw new Error(msg || 'Couldn’t add that photo. Please try again.')
  }
  return body.item
}
