// The gap a phone bottom bar leaves for the device's bottom edge. Normally that
// is the browser's own env(safe-area-inset-bottom). Some in-app browsers on
// Android (Facebook's, for one) report an inset even though the page already
// ends above the phone's own buttons, which left a thick empty strip under the
// bar. On Android the inset only matters for an installed app, so outside one
// it is ignored. iPhones and installed apps keep the real value.
function ignoreInset() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false
  const android = /Android/i.test(navigator.userAgent || '')
  const installed = !!window.matchMedia?.('(display-mode: standalone)').matches
  return android && !installed
}

export const BOTTOM_INSET = ignoreInset() ? '0px' : 'env(safe-area-inset-bottom)'
