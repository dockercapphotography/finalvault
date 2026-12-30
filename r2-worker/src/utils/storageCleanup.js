/**
 * Storage check delete (v1.7.3): which unused files may be deleted.
 *
 * Only gallery files that the database says belong to a deleted gallery or a
 * deleted photo, and are not used by anything now. The "other" group (unused
 * files nothing explains) and folder covers are never deleted. Files uploaded
 * in the last 48 hours are skipped, as in the check.
 */
import { GALLERY_FILE, RECENT_MS } from './storageCheck.js'

export const DELETABLE_GROUPS = ['gallery-deleted', 'deleted-photo']

// One answer row from fv_storage_check -> the group to delete from, or null.
export function deletableGroup(answer) {
  if (!answer || answer.used) return null
  if (answer.gallery_deleted) return 'gallery-deleted'
  if (answer.deleted_photo) return 'deleted-photo'
  return null
}

// objects: [{ key, size, uploaded }], answers: rows from fv_storage_check.
// A file with no answer is left alone.
export function pickDeletable(objects, answers, now = Date.now()) {
  const byKey = new Map(answers.map(a => [a.key, a]))
  const out = []
  for (const o of objects) {
    if (!GALLERY_FILE.test(o.key)) continue
    if (now - new Date(o.uploaded).getTime() < RECENT_MS) continue
    const group = deletableGroup(byKey.get(o.key))
    if (group) out.push({ key: o.key, size: o.size || 0, group })
  }
  return out
}
