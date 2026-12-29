import { verifyJWT } from '../middleware/auth.js'
import { rpc, rest, json } from '../utils/supabase.js'
import { isCheckedKey, summarizeBatch } from '../utils/storageCheck.js'

/**
 * POST /admin/storage-check   { "cursor": "<from the last answer>" }   (omit to start)
 * Admins only (checked in the database, not taken from the request). Lists up
 * to PAGES x 1000 files of the bucket, asks the database which gallery and
 * folder-cover files nothing uses, and answers with counts per account and
 * group, a few example file names, and the cursor for the next call (null at
 * the end). The app keeps calling until the cursor is null and adds the
 * answers up. It never deletes anything.
 */

const PAGES = 5
const PAGE_SIZE = 1000
const RPC_CHUNK = 500

export async function handleStorageCheck(request, env, corsHeaders) {
  const auth = await verifyJWT(request, env)
  if (!auth.valid) return json({ ok: false, error: auth.error }, 401, corsHeaders)

  const me = await rest(env, `photographers?id=eq.${encodeURIComponent(auth.userId)}&select=is_admin`)
  if (!me.ok) return json({ ok: false, error: 'Could not check your access' }, 502, corsHeaders)
  if (me.data?.[0]?.is_admin !== true) return json({ ok: false, error: 'Admins only' }, 403, corsHeaders)

  const body = await request.json().catch(() => ({}))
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

  const keys = objects.filter(o => isCheckedKey(o.key)).map(o => o.key)
  // Ask the database a few hundred names at a time: its API cuts an answer off
  // at 1,000 rows, and a cut-off answer would look like "no answer" for the rest.
  let answers = []
  for (let i = 0; i < keys.length; i += RPC_CHUNK) {
    const res = await rpc(env, 'fv_storage_check', { p_keys: keys.slice(i, i + RPC_CHUNK) })
    if (!res.ok) return json({ ok: false, error: `Database check failed: ${res.error}` }, 502, corsHeaders)
    answers = answers.concat(res.data || [])
  }
  const total = await rpc(env, 'fv_storage_original_count', {})
  if (!total.ok) return json({ ok: false, error: `Database check failed: ${total.error}` }, 502, corsHeaders)

  let summary
  try {
    summary = summarizeBatch(objects, answers)
  } catch (err) {
    return json({ ok: false, error: String(err.message || err) }, 502, corsHeaders)
  }
  return json({ ok: true, cursor: next, originalsTotal: Number(total.data) || 0, ...summary }, 200, corsHeaders)
}
