/**
 * v1.7.1 item 6: locked Pose Library folders.
 *
 * A signed-in photographer gets a locked pose's picture only while their
 * unlock is alive (the app sends the unlock token in X-Pose-Unlock, or
 * ?unlock= for <img> tags). The database decides (pose_key_access, sql/151):
 *   'open'     not a locked pose: serve as usual
 *   'unlocked' locked, valid unlock: serve, but never let it be cached
 *   'denied'   locked, no valid unlock
 *   'error'    could not ask: treated as closed
 * Clients on a shot list never come through here; they are checked against
 * the list itself.
 */
import { rpc } from './supabase.js'

const POSE_KEY_RE = /^photographers\/[0-9a-f-]{36}\/poses\//i

export function unlockTokenFrom(request) {
  const url = new URL(request.url)
  return request.headers.get('X-Pose-Unlock') || url.searchParams.get('unlock') || ''
}

export async function poseKeyAccess(env, photographerId, key, token) {
  // Only files in the pose area can be locked; skip the database for the rest.
  if (!POSE_KEY_RE.test(key)) return 'open'
  const res = await rpc(env, 'pose_key_access', {
    p_photographer: photographerId, p_key: key, p_token: token || null,
  })
  if (!res.ok) return 'error'
  return res.data === 'open' || res.data === 'unlocked' || res.data === 'denied' ? res.data : 'error'
}

// The answer to send when access is not granted, or null when it is.
export function lockedResponse(access, corsHeaders) {
  if (access === 'open' || access === 'unlocked') return null
  const locked = access === 'denied'
  return new Response(JSON.stringify(locked
    ? { ok: false, error: 'This pose is locked', locked: true }
    : { ok: false, error: 'Could not check this pose, please try again' }), {
    status: locked ? 403 : 503,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}
