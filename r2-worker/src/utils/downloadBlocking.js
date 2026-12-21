import { rpc } from './supabase.js'

/**
 * Which of these original keys in a gallery may not be downloaded (v1.7.0,
 * sql/145): a photo whose set has downloads off, or that has them off on
 * its own. Only client (share-token) downloads are checked; the
 * photographer can always download their own photos.
 *
 * Fails closed: if the database can't be asked, the caller refuses the
 * download rather than handing out a photo that may be blocked.
 */
export async function blockedDownloadKeys(env, galleryId, keys) {
  const res = await rpc(env, 'fv_download_blocked_keys', { p_gallery_id: galleryId, p_keys: keys })
  if (!res.ok) throw new Error(res.error || 'Could not check downloads')
  return Array.isArray(res.data) ? res.data : []
}

export const BLOCKED_MESSAGE = "Downloads aren't available for some of these photos"
