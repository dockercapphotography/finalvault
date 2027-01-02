import { useSyncExternalStore } from 'react'

// Light or dark, for the photographer's own pages. Chosen per device in
// Account (Profile); 'auto' follows the device. Starts on light. index.html
// does the same before the app has loaded, so a dark page doesn't flash white:
// keep the two alike.

const KEY = 'fv-theme' // 'dark' | 'auto', or nothing for light
// Never dark: sign-in, and the booth monitor, which has its own colors.
const OURS = /^\/($|(galleries|messages|pose-library|pose-pin-reset|bookmarked|account|admin|clients|contracts|sessions|financials|invoices|tools|website)(\/|$))/
const NOT = /^\/(tools\/booth\/screen|website\/preview)/

const listeners = new Set()
const device = () => { try { return window.matchMedia('(prefers-color-scheme: dark)') } catch { return null } }

export function getTheme() {
  try { const v = localStorage.getItem(KEY); return v === 'dark' || v === 'auto' ? v : 'light' } catch { return 'light' }
}
export const isDark = () => { const t = getTheme(); return t === 'dark' || (t === 'auto' && !!device()?.matches) }

export function setTheme(theme) {
  try { if (theme === 'light') localStorage.removeItem(KEY); else localStorage.setItem(KEY, theme) } catch { /* only for now, then */ }
  listeners.forEach(fn => fn())
}

// Called when the address changes. ours: on FinalVault's own address, not on
// a photographer's domain.
export function applyTheme(path, ours) {
  document.documentElement.style.background = '' // set by index.html
  document.documentElement.dataset.theme = ours && OURS.test(path) && !NOT.test(path) && isDark() ? 'dark' : 'light'
}

export function subscribeTheme(fn) {
  const mq = device()
  listeners.add(fn)
  window.addEventListener('storage', fn)
  mq?.addEventListener?.('change', fn)
  return () => { listeners.delete(fn); window.removeEventListener('storage', fn); mq?.removeEventListener?.('change', fn) }
}
export const useTheme = () => useSyncExternalStore(subscribeTheme, getTheme, () => 'light')
