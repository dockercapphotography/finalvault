import { getOrCreateViewer } from './clientApi.js'

// -- Opening a gallery from the Client Portal (v1.7.2) ------------------------
// The portal already shows the client a gallery's password and download PIN,
// so clicking a gallery there should not ask for them again. Before the
// gallery opens we do what its gate page would have done after the client
// typed their details:
//   - remember the password (the same localStorage key the gate uses),
//   - register the client as a viewer under their own email,
//   - remember the download PIN, which the photo page tries before asking.
// Only for the gallery that was clicked. If anything here fails, or a saved
// code is out of date, the gallery just shows its normal prompt.

const PW_KEY = id => `fv-pw-${id}`
const PIN_KEY = id => `fv-dlpin-${id}`

export function getStoredDownloadPin(galleryId) {
  try { return localStorage.getItem(PIN_KEY(galleryId)) } catch { return null }
}

export function clearStoredDownloadPin(galleryId) {
  try { localStorage.removeItem(PIN_KEY(galleryId)) } catch { /* private mode */ }
}

export async function prepareGalleryAccess(gallery, client) {
  try {
    if (gallery.require_password && gallery.plain_password) localStorage.setItem(PW_KEY(gallery.id), gallery.plain_password)
    if (gallery.require_download_pin && gallery.plain_download_pin) localStorage.setItem(PIN_KEY(gallery.id), gallery.plain_download_pin)
  } catch { /* private mode: the gallery will ask */ }

  if (client?.email) {
    const name = [client.first_name, client.last_name].filter(Boolean).join(' ').trim() || null
    try {
      // Never wait more than 2.5 seconds for this: the gallery can ask for an email instead.
      await Promise.race([
        getOrCreateViewer(gallery.id, client.email, name, gallery.share_token),
        new Promise(resolve => setTimeout(resolve, 2500)),
      ])
    } catch { /* the gate will ask */ }
  }
}

// Opens the gallery in a new tab once it is prepared. The tab is opened
// straight away (phones only allow that from a tap) and sent to the gallery
// when the preparation is done.
export async function openPortalGallery(gallery, client) {
  const url = `/g/${gallery.share_token}`
  const tab = window.open('about:blank', '_blank')
  await prepareGalleryAccess(gallery, client)
  if (tab && !tab.closed) tab.location.href = url
  else window.location.assign(url)
}
