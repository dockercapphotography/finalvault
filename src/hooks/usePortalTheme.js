import { useSyncExternalStore } from 'react'

// v1.7.2 portal refresh: the Client Portal follows the phone or computer's
// light/dark setting ("auto"), and the client can pick Light or Dark
// instead. The choice is remembered on this device only, under its own key,
// so it never touches the photographer app's theme. Every portal page builds
// its own layout, so the choice lives in a tiny shared store: a change on
// one page (or in another tab) reaches all of them.

const KEY = 'fv-portal-theme'
const listeners = new Set()

function readMode() {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : 'auto'
  } catch {
    return 'auto' // storage can throw in some privacy modes: follow the device
  }
}

function systemIsDark() {
  try { return window.matchMedia('(prefers-color-scheme: dark)').matches } catch { return false }
}

// One string, so useSyncExternalStore can tell when it changed:
// 'light' | 'dark' | 'auto-light' | 'auto-dark'.
function snapshot() {
  const mode = readMode()
  if (mode !== 'auto') return mode
  return systemIsDark() ? 'auto-dark' : 'auto-light'
}

function subscribe(cb) {
  listeners.add(cb)
  let mq = null
  try { mq = window.matchMedia('(prefers-color-scheme: dark)') } catch { /* no matchMedia */ }
  if (mq?.addEventListener) mq.addEventListener('change', cb)
  window.addEventListener('storage', cb)
  return () => {
    listeners.delete(cb)
    if (mq?.removeEventListener) mq.removeEventListener('change', cb)
    window.removeEventListener('storage', cb)
  }
}

export function setPortalThemeMode(mode) {
  try {
    if (mode === 'light' || mode === 'dark') localStorage.setItem(KEY, mode)
    else localStorage.removeItem(KEY)
  } catch { /* the choice just will not be remembered */ }
  listeners.forEach(cb => cb())
}

// mode: what the client chose ('auto' | 'light' | 'dark').
// resolved: what is actually showing ('light' | 'dark').
export function usePortalTheme() {
  const snap = useSyncExternalStore(subscribe, snapshot, () => 'auto-light')
  const mode = snap.startsWith('auto') ? 'auto' : snap
  const resolved = snap.endsWith('dark') ? 'dark' : 'light'
  return { mode, resolved, setMode: setPortalThemeMode }
}
