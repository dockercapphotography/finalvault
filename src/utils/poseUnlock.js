// v1.7.1 item 6: pose PIN and locked folders, from the app's side.
// The rules live in the database (sql/151); these wrap its functions.
import { supabase } from '../supabaseClient.js'
import { setUnlock, clearUnlock, getUnlockToken } from './poseUnlockStore.js'
import { clearPoseBlobs } from './r2.js'

export { getUnlockToken }

// Pictures of locked poses must not outlive the unlock: forget them in this
// tab's memory and in the device cache.
// No keys: every pose picture goes. With keys: only those (the page keeps
// showing the rest, so nothing flashes).
export async function purgePoseCaches(keys) {
  clearPoseBlobs(keys)
  try {
    if (typeof caches === 'undefined') return
    const cache = await caches.open('r2-preview-cache')
    const reqs = await cache.keys()
    const hit = url => { const u = decodeURIComponent(url); return keys ? keys.some(k => u.includes(k)) : u.includes('/poses/') }
    await Promise.all(reqs.filter(r => hit(r.url)).map(r => cache.delete(r)))
  } catch { /* no cache API here */ }
}
export const purgePoseKeys = keys => (keys?.length ? purgePoseCaches(keys) : Promise.resolve())

function checked(res) {
  if (res.error) throw new Error(res.error.message || 'Something went wrong')
  return res.data
}

// { has_pin, unlocked, unlocked_until, wait_seconds, locked_folders }
export async function getPinStatus() {
  const status = checked(await supabase.rpc('pose_pin_status'))
  if (!status.unlocked) clearUnlock()   // the server says our token is gone
  return status
}

// Both return { ok: true } or { ok: false, error, tries_left?, wait_seconds? }.
export async function unlockWithPin(pin) {
  const r = checked(await supabase.rpc('unlock_poses', { p_pin: pin }))
  if (r.ok) setUnlock(r.token, r.expires_at)
  return r
}
export async function savePin(pin, oldPin = null) {
  const r = checked(await supabase.rpc('set_pose_pin', { p_pin: pin, p_old_pin: oldPin }))
  if (r.ok) setUnlock(r.token, r.expires_at)
  return r
}

// Take the PIN away for good: needs the PIN; every locked folder is unlocked
// for good. { ok, unlocked_folders } or { ok: false, error, tries_left? }.
export async function removePin(pin) {
  const r = checked(await supabase.rpc('remove_pose_pin', { p_pin: pin }))
  if (r.ok) clearUnlock()
  return r
}

// "Forgot PIN?": the server emails a one-time link to the address recorded
// when the PIN was set. Returns { ok, email } with the address masked.
export async function requestPinReset() {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Your session has expired. Sign in again.')
  const resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-pose-pin-reset`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY },
  })
  const result = await resp.json().catch(() => ({}))
  if (!resp.ok || !result.ok) throw new Error(result.error || "The email couldn't be sent.")
  return result
}
// The link's token and the new PIN. { ok } (and the PIN is unlocked for 10
// minutes) or { ok: false, error: 'bad_link' | 'bad_format' }.
export async function completePinReset(token, pin) {
  const r = checked(await supabase.rpc('complete_pose_pin_reset', { p_token: token, p_new_pin: pin }))
  if (r.ok) setUnlock(r.token, r.expires_at)
  return r
}
// Is this reset link still good for the signed-in account? Does not use it up.
// If the check itself fails, say yes: the real step still checks.
export async function checkPinReset(token) {
  const { data, error } = await supabase.rpc('check_pose_pin_reset', { p_token: token })
  return error ? true : !!data
}
export async function getAccountEmail() {
  const { data: { session } } = await supabase.auth.getSession()
  return session?.user?.email || ''
}

// Keep the unlock going while the person works.
export async function extendUnlock() {
  if (!getUnlockToken()) return false
  const { data, error } = await supabase.rpc('extend_pose_unlock')
  if (error) return false
  if (!data?.ok) { clearUnlock(); purgePoseCaches(); return false }
  setUnlock(getUnlockToken(), data.expires_at)
  return true
}

export async function lockNow() {
  await supabase.rpc('lock_poses')
  clearUnlock()   // the page drops the pictures that just went away when it reloads
}

export async function setFolderLocked(folderId, locked) {
  checked(await supabase.rpc('set_pose_folder_locked', { p_folder_id: folderId, p_locked: locked }))
}
