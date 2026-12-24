// v1.7.1 item 6: pose PIN and locked folders, from the app's side.
// The rules live in the database (sql/151); these wrap its functions.
import { supabase } from '../supabaseClient.js'
import { setUnlock, clearUnlock, getUnlockToken } from './poseUnlockStore.js'
import { clearPoseBlobs } from './r2.js'

export { getUnlockToken }

// Pictures of locked poses must not outlive the unlock: forget them in this
// tab's memory and in the device cache.
export async function purgePoseCaches() {
  clearPoseBlobs()
  try {
    if (typeof caches === 'undefined') return
    const cache = await caches.open('r2-preview-cache')
    const reqs = await cache.keys()
    await Promise.all(reqs.filter(r => decodeURIComponent(r.url).includes('/poses/')).map(r => cache.delete(r)))
  } catch { /* no cache API here */ }
}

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
  clearUnlock()
  await purgePoseCaches()
}

export async function setFolderLocked(folderId, locked) {
  checked(await supabase.rpc('set_pose_folder_locked', { p_folder_id: folderId, p_locked: locked }))
  if (locked) await purgePoseCaches()
}
