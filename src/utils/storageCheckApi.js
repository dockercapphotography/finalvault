// v1.7.2: Storage check (Account > Maintenance, admins). Asks the worker to
// look through the bucket a few thousand files at a time and adds the answers
// up. It only reads; nothing here deletes anything.

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL

export const GROUPS = [
  { key: 'gallery-deleted', label: 'Deleted galleries', hint: 'Files of galleries that no longer exist.' },
  { key: 'deleted-photo', label: 'Deleted photos', hint: 'Files of photos that were deleted earlier, mostly web-size copies.' },
  { key: 'other', label: 'Other', hint: 'Unused files nothing explains yet. Look at these first.' },
]

// Stop if far fewer of the current photos are found in storage than the
// database lists: it is probably the wrong bucket, and the numbers would mislead.
const MISSING_LIMIT = 0.05

export function addBatch(total, batch) {
  total.scanned += batch.scanned
  total.checked += batch.checked
  total.originalsFound += batch.originalsFound
  total.originalsTotal = batch.originalsTotal
  for (const [account, groups] of Object.entries(batch.byAccount || {})) {
    const row = (total.byAccount[account] ||= {})
    for (const [group, cell] of Object.entries(groups)) {
      const into = (row[group] ||= { files: 0, bytes: 0 })
      into.files += cell.files
      into.bytes += cell.bytes
    }
  }
  for (const g of GROUPS) {
    for (const key of batch.samples?.[g.key] || []) {
      if (total.samples[g.key].length < 5) total.samples[g.key].push(key)
    }
  }
  return total
}

export function emptyTotal() {
  return { scanned: 0, checked: 0, originalsFound: 0, originalsTotal: 0, byAccount: {}, samples: { 'gallery-deleted': [], 'deleted-photo': [], other: [] } }
}

// One line per account, biggest first, plus totals.
export function summarize(total) {
  const rows = Object.entries(total.byAccount).map(([account, groups]) => {
    let files = 0, bytes = 0
    for (const g of GROUPS) { files += groups[g.key]?.files || 0; bytes += groups[g.key]?.bytes || 0 }
    return { account, groups, files, bytes }
  }).sort((a, b) => b.bytes - a.bytes)
  const sums = {}
  for (const g of GROUPS) sums[g.key] = { files: 0, bytes: 0 }
  for (const r of rows) for (const g of GROUPS) {
    sums[g.key].files += r.groups[g.key]?.files || 0
    sums[g.key].bytes += r.groups[g.key]?.bytes || 0
  }
  return { rows, sums, files: rows.reduce((n, r) => n + r.files, 0), bytes: rows.reduce((n, r) => n + r.bytes, 0) }
}

// Throws with a plain message when the check can't be trusted. isCancelled()
// is asked between calls so leaving the page stops it.
export async function runStorageCheck({ token, onProgress, isCancelled = () => false }) {
  const total = emptyTotal()
  let cursor = null
  do {
    if (isCancelled()) return null
    const res = await fetch(`${WORKER_URL}/admin/storage-check`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cursor ? { cursor } : {}),
    })
    const body = await res.json().catch(() => null)
    if (!res.ok || !body?.ok) throw new Error(body?.error || `The check failed (${res.status})`)
    addBatch(total, body)
    cursor = body.cursor
    onProgress?.(total.scanned)
  } while (cursor)

  const missing = Math.max(0, total.originalsTotal - total.originalsFound)
  if (total.originalsTotal === 0 || missing / total.originalsTotal > MISSING_LIMIT) {
    throw new Error(`${missing} of ${total.originalsTotal} current photos were not found in this storage bucket, so the numbers can't be trusted. Nothing was changed.`)
  }
  return { ...total, missing, checkedAt: new Date().toISOString() }
}

// v1.7.3: delete the leftovers that belong to deleted galleries and deleted
// photos (never the "other" group). The caller has already had the admin type
// the number of files; the worker will not delete more than that.
export const DELETABLE_KEYS = ['gallery-deleted', 'deleted-photo']

export function deletableTotals(sum) {
  let files = 0, bytes = 0
  for (const k of DELETABLE_KEYS) { files += sum.sums[k]?.files || 0; bytes += sum.sums[k]?.bytes || 0 }
  return { files, bytes }
}

export async function deleteLeftovers({ token, maxFiles, onProgress, isCancelled = () => false }) {
  let cursor = null
  let deleted = 0, bytes = 0, skipped = 0, capReached = false
  do {
    if (isCancelled()) break
    const remaining = maxFiles - deleted
    if (remaining < 1) break
    const res = await fetch(`${WORKER_URL}/admin/storage-check/delete`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cursor ? { maxFiles: remaining, cursor } : { maxFiles: remaining }),
    })
    const body = await res.json().catch(() => null)
    if (body?.deleted) { deleted += body.deleted; bytes += body.bytes || 0 }
    if (!res.ok || !body?.ok) {
      const err = new Error(body?.error || `Deleting failed (${res.status})`)
      err.deleted = deleted
      throw err
    }
    skipped += body.skipped || 0
    capReached = capReached || !!body.capReached
    cursor = body.cursor
    onProgress?.(deleted)
  } while (cursor)
  return { deleted, bytes, skipped, capReached }
}
