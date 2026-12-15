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
export async function getShotListByToken(token, viewerId = null) {
  const { data, error } = await supabase.rpc('get_shot_list_by_token', { p_token: token, p_viewer_id: viewerId })
  if (error) throw error
  return data || null
}

// Signs the visitor in to this list by name and email. The same email on
// another device gets the same viewer back (and so the same favorites).
export async function joinShotList(token, { name, email }) {
  const { data, error } = await supabase.rpc('get_or_create_shot_list_viewer_by_token', {
    p_token: token, p_email: email, p_display_name: name,
  })
  if (error) throw error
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

// A comment on one pose (itemId) or on the whole list (itemId null).
// Returns the new comment in the same shape the list's comments come in.
export async function addShotListComment(viewerId, itemId, body) {
  const { data, error } = await supabase.rpc('add_shot_list_comment', {
    p_viewer_id: viewerId, p_item_id: itemId, p_body: body,
  })
  if (error) throw error
  return data
}
