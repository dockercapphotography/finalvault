// The gap a phone bottom bar leaves for the device's bottom edge. Normally that
// is the browser's own env(safe-area-inset-bottom). Facebook's in-app
// browser on Android reports an inset even though its page already ends above
// the phone's own buttons, which left a thick empty strip under the bar. So the
// inset is ignored there, and only there: regular browsers (Chrome with swipe
// navigation draws the page right to the bottom edge), installed apps and
// iPhones keep the real value.
const IN_APP_BROWSER = /FB_IAB|FBAN|FBAV|Instagram|Messenger/i

function ignoreInset() {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  return /Android/i.test(ua) && IN_APP_BROWSER.test(ua)
}

export const BOTTOM_INSET = ignoreInset() ? '0px' : 'env(safe-area-inset-bottom)'
