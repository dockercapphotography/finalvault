// v1.7.1 item 6: the pose unlock this browser tab holds.
//
// After the right PIN the database hands back a short-lived unlock token. It
// is kept for this tab only (sessionStorage), sent with database and image
// requests, and forgotten when it runs out or when you press Lock now.
// No other imports here on purpose: supabaseClient.js reads this file.

const KEY = 'fv-pose-unlock'
let state = read()
let version = 0
let timer = null
const listeners = new Set()

function read() {
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) || 'null')
    if (s && s.token && s.expiresAt > Date.now()) return s
  } catch { /* private mode or bad data: start locked */ }
  return null
}
function write() {
  try {
    if (state) sessionStorage.setItem(KEY, JSON.stringify(state))
    else sessionStorage.removeItem(KEY)
  } catch { /* nothing to do */ }
}
function changed() {
  version += 1
  write()
  clearTimeout(timer)
  if (state) {
    timer = setTimeout(() => {
      if (state && state.expiresAt <= Date.now()) clearUnlock()
      else changed()
    }, Math.min(Math.max(state.expiresAt - Date.now() + 250, 500), 2 ** 31 - 1))
  }
  listeners.forEach(l => l())
}

export function getUnlockToken() {
  return state && state.expiresAt > Date.now() ? state.token : null
}
export function getUnlockExpiry() { return state ? state.expiresAt : null }
export function setUnlock(token, expiresAt) {
  state = { token, expiresAt: typeof expiresAt === 'number' ? expiresAt : new Date(expiresAt).getTime() }
  changed()
}
export function clearUnlock() {
  if (!state) return
  state = null
  changed()
}
export function subscribeUnlock(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
export function unlockVersion() { return version }

// The same unlock for <img src> links, which cannot carry headers: "&unlock=..."
// (or nothing while locked). Append it right after "?token=...".
export function unlockParam() {
  const token = getUnlockToken()
  return token ? `&unlock=${encodeURIComponent(token)}` : ''
}

// Headers for the image worker. Empty while locked.
export function poseUnlockHeaders() {
  const token = getUnlockToken()
  return token ? { 'X-Pose-Unlock': token } : {}
}

if (state) changed()
