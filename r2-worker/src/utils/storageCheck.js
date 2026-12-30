/**
 * Storage check (v1.7.2): finds gallery and folder-cover files that nothing in
 * the database points at any more. Reads only. Mirrors list_r2_leftovers.mjs.
 *
 * The worker lists the bucket a few pages at a time; the database function
 * fv_storage_check (sql/164) says what each file name is. These helpers turn
 * that into counts per account and group.
 */

export const GALLERY_FILE = /^photographers\/[^/]+\/galleries\/([^/]+)\/(original|preview|web)\/[^/]+$/
export const FOLDER_COVER = /^photographers\/[^/]+\/folders\/[^/]+\/cover-[^/]+$/

// An upload may not have its row yet, so files newer than this are skipped.
export const RECENT_MS = 48 * 60 * 60 * 1000

export const GROUPS = ['gallery-deleted', 'deleted-photo', 'other']
export const SAMPLES_PER_GROUP = 5

// Only these file names are ever asked about or counted.
export function isCheckedKey(key) {
  return GALLERY_FILE.test(key) || FOLDER_COVER.test(key)
}

// objects: [{ key, size, uploaded: Date|string }], answers: rows from fv_storage_check.
// Returns this batch's numbers, ready to be added to the others.
export function summarizeBatch(objects, answers, now = Date.now()) {
  const byKey = new Map(answers.map(a => [a.key, a]))
  const out = { scanned: objects.length, checked: 0, originalsFound: 0, byAccount: {}, samples: {} }
  for (const g of GROUPS) out.samples[g] = []

  for (const o of objects) {
    if (!isCheckedKey(o.key)) continue
    out.checked++
    const a = byKey.get(o.key)
    if (!a) throw new Error('The database did not answer for every file')
    if (a.current_original) out.originalsFound++
    if (a.used) continue
    if (now - new Date(o.uploaded).getTime() < RECENT_MS) continue

    let group = 'other'
    if (a.gallery_deleted) group = 'gallery-deleted'
    else if (a.deleted_photo) group = 'deleted-photo'

    const account = o.key.split('/')[1]
    const row = (out.byAccount[account] ||= {})
    const cell = (row[group] ||= { files: 0, bytes: 0 })
    cell.files++
    cell.bytes += o.size || 0
    if (out.samples[group].length < SAMPLES_PER_GROUP) out.samples[group].push(o.key)
  }
  return out
}
