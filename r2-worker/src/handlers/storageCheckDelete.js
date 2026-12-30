import { requireAdmin } from '../utils/adminAuth.js'
import { rpc, json } from '../utils/supabase.js'
import { isCheckedKey } from '../utils/storageCheck.js'
import { pickDeletable } from '../utils/storageCleanup.js'

/**
 * POST /admin/storage-check/delete   { "maxFiles": 120, "cursor": "<from the last answer>" }
 * Admins only (checked in the database, not taken from the request).
 *
 * Deletes leftover gallery files that belong to a deleted gallery or a deleted
 * photo. Same listing and same database question as the check, with extra care:
 *   - maxFiles is the number the admin typed to confirm; the worker never
 *     deletes more than that, and stops when it is reached.
 *   - right before deleting, the database is asked again about exactly those
 *     files, and any that are in use now are skipped.
 *   - the "other" group, folder covers and files newer than 48 hours are never
 *     deleted.
 * Works through the bucket a few thousand files at a time. The app keeps
 * calling with the cursor until it is null, lowering maxFiles by what has been
 * deleted so far.
 */

const PAGES = 5
const PAGE_SIZE = 1000
const RPC_CHUNK = 500
const DELETE_CHUNK = 500
export const MAX_FILES = 1000000

async function askDatabase(env, keys) {
  let answers = []
  for (let i = 0; i < keys.length; i += RPC_CHUNK) {
    const res = await rpc(env, 'fv_storage_check', { p_keys: keys.slice(i, i + RPC_CHUNK) })
    if (!res.ok) return { ok: false, error: res.error }
    answers = answers.concat(res.data || [])
  }
  return { ok: true, answers }
}

export async function handleStorageCheckDelete(request, env, corsHeaders) {
  const admin = await requireAdmin(request, env, corsHeaders)
  if (admin.response) return admin.response

  const body = await request.json().catch(() => ({}))
  const maxFiles = body?.maxFiles
  if (!Number.isInteger(maxFiles) || maxFiles < 1 || maxFiles > MAX_FILES) {
    return json({ ok: false, error: 'The number of files to delete is needed' }, 400, corsHeaders)
  }
  let cursor = typeof body?.cursor === 'string' && body.cursor ? body.cursor : undefined

  const objects = []
  let next = null
  for (let i = 0; i < PAGES; i++) {
    const page = await env.BUCKET.list({ prefix: 'photographers/', limit: PAGE_SIZE, cursor })
    for (const o of page.objects) objects.push({ key: o.key, size: o.size, uploaded: o.uploaded })
    if (!page.truncated) { next = null; break }
    cursor = page.cursor
    next = cursor
  }

  // First look, then a second look at just the files about to go.
  const first = await askDatabase(env, objects.filter(o => isCheckedKey(o.key)).map(o => o.key))
  if (!first.ok) return json({ ok: false, error: `Database check failed: ${first.error}`, deleted: 0 }, 502, corsHeaders)
  const candidates = pickDeletable(objects, first.answers)
  const capReached = candidates.length > maxFiles
  const planned = candidates.slice(0, maxFiles)

  const second = await askDatabase(env, planned.map(c => c.key))
  if (!second.ok) return json({ ok: false, error: `Database check failed: ${second.error}`, deleted: 0 }, 502, corsHeaders)
  const listed = new Map(objects.map(o => [o.key, o]))
  const stillOk = new Set(pickDeletable(planned.map(c => listed.get(c.key)), second.answers).map(c => c.key))
  const confirmed = planned.filter(c => stillOk.has(c.key))
  const skipped = planned.length - confirmed.length

  let deleted = 0
  let bytes = 0
  try {
    for (let i = 0; i < confirmed.length; i += DELETE_CHUNK) {
      const chunk = confirmed.slice(i, i + DELETE_CHUNK)
      await env.BUCKET.delete(chunk.map(c => c.key))
      deleted += chunk.length
      bytes += chunk.reduce((n, c) => n + c.size, 0)
    }
  } catch (err) {
    console.error('Storage check delete stopped:', err)
    return json({ ok: false, error: 'Deleting stopped part way. Run the check again to see what is left.', deleted, bytes, skipped }, 502, corsHeaders)
  }
  console.log(JSON.stringify({ event: 'storage-check-delete', admin: admin.userId, deleted, bytes, skipped, capReached }))

  return json({ ok: true, cursor: capReached ? null : next, deleted, bytes, skipped, capReached }, 200, corsHeaders)
}
