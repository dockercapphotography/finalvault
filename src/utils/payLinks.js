// Payment links with the amount filled in. Venmo, PayPal and Cash App take one
// on a plain profile link (venmo.com/name, paypal.me/name, cash.app/$name).
// Any other link, such as Venmo's own QR link (venmo.com/code?user_id=...),
// opens as it is and the customer types the amount.
//
// { href, filled } for a link, { text } for something to copy (Zelle).
export function payLink(platform, value, amount, note) {
  let url = null
  try { url = new URL(value) } catch { /* not a link */ }
  if (platform === 'zelle' || url?.protocol !== 'https:') return { text: value }
  const host = url.hostname.replace(/^www\./, '')
  // Venmo also shares profiles as venmo.com/u/name; only the short form takes an amount.
  const path = url.pathname.replace(/\/+$/, '').replace(host === 'venmo.com' ? /^\/u(?=\/)/ : /(?!)/, '')
  const plain = /^\/[^/]+$/.test(path) && !url.search && !url.hash && amount > 0
  const fixed = Number(amount).toFixed(2)
  if (plain && platform === 'venmo' && host === 'venmo.com' && path !== '/code') {
    return { filled: true, href: `${url.origin}${path}?txn=pay&amount=${fixed}${note ? `&note=${encodeURIComponent(note)}` : ''}` }
  }
  if (platform === 'paypal' && host === 'paypal.com' && /^\/paypalme\/[^/]+$/.test(path) && !url.search && amount > 0) {
    return { filled: true, href: `${url.origin}${path}/${fixed}` }
  }
  if (plain && ((platform === 'paypal' && host === 'paypal.me') || (platform === 'cashapp' && host === 'cash.app'))) {
    return { filled: true, href: `${url.origin}${path}/${fixed}` }
  }
  return { filled: false, href: url.toString() }
}
