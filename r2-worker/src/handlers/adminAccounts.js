import { requireAdmin } from '../utils/adminAuth.js'
import { rpc, rest, json, UUID_RE } from '../utils/supabase.js'

/**
 * Admin account controls (v1.7.2). Both routes are admin-only.
 *
 * POST /admin/accounts/disable  { id, disabled: true | false }
 *   Uses Supabase's own account ban: the person can't sign in or refresh a
 *   session, and everything they have stays. Someone already signed in loses
 *   access when their current login expires (about an hour). Never for you or
 *   another admin. Enabling again is always allowed.
 *
 * POST /admin/accounts/delete  { id, email }
 *   Deletes a disabled, non-admin account. The database part is one
 *   all-or-nothing step (fv_admin_delete_account checks everything, including
 *   that the typed email matches); only after it succeeds are the account's
 *   files cleared from storage. A big account may need more than one call:
 *   filesDone says whether any are left, and calling again with the same id
 *   finishes the clean-up ("gone" = the account itself is already deleted).
 */

const BAN_FOREVER = '876000h' // about 100 years
const PURGE_BATCHES = 10      // up to 1,000 files each, per call

function readId(body) {
  const id = typeof body?.id === 'string' ? body.id.trim().toLowerCase() : ''
  return UUID_RE.test(id) ? id : null
}

export async function handleAccountDisable(request, env, corsHeaders) {
  const admin = await requireAdmin(request, env, corsHeaders)
  if (admin.response) return admin.response

  const body = await request.json().catch(() => ({}))
  const id = readId(body)
  if (!id || typeof body?.disabled !== 'boolean') {
    return json({ ok: false, error: 'An account and disabled true/false are needed' }, 400, corsHeaders)
  }

  if (body.disabled) {
    if (id === admin.userId) return json({ ok: false, error: 'You can\'t disable your own account' }, 400, corsHeaders)
    const target = await rest(env, `photographers?id=eq.${id}&select=is_admin`)
    if (!target.ok) return json({ ok: false, error: 'Could not look up that account' }, 502, corsHeaders)
    if (!target.data?.length) return json({ ok: false, error: 'Account not found' }, 404, corsHeaders)
    if (target.data[0].is_admin === true) {
      return json({ ok: false, error: 'Admin accounts can\'t be disabled here' }, 400, corsHeaders)
    }
  }

  const res = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${id}`, {
    method: 'PUT',
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ban_duration: body.disabled ? BAN_FOREVER : 'none' }),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const why = data?.msg || data?.message || data?.error_description || res.status
    return json({ ok: false, error: `Could not change the account (${why})` }, 502, corsHeaders)
  }
  return json({ ok: true, banned_until: data?.banned_until ?? null }, 200, corsHeaders)
}

// Clears everything under photographers/<id>/. Safe to call again.
async function purgeFiles(env, id) {
  const prefix = `photographers/${id}/`
  let deleted = 0
  for (let i = 0; i < PURGE_BATCHES; i++) {
    const page = await env.BUCKET.list({ prefix, limit: 1000 })
    if (page.objects.length === 0) return { deleted, done: true }
    await env.BUCKET.delete(page.objects.map(o => o.key))
    deleted += page.objects.length
  }
  const more = await env.BUCKET.list({ prefix, limit: 1 })
  return { deleted, done: more.objects.length === 0 }
}

export async function handleAccountDelete(request, env, corsHeaders) {
  const admin = await requireAdmin(request, env, corsHeaders)
  if (admin.response) return admin.response

  const body = await request.json().catch(() => ({}))
  const id = readId(body)
  if (!id) return json({ ok: false, error: 'An account is needed' }, 400, corsHeaders)
  const email = typeof body?.email === 'string' ? body.email : ''

  const res = await rpc(env, 'fv_admin_delete_account', { p_id: id, p_email: email, p_caller: admin.userId })
  if (!res.ok) return json({ ok: false, error: res.error }, 400, corsHeaders)
  const status = res.data?.status === 'deleted' ? 'deleted' : 'gone'

  try {
    const files = await purgeFiles(env, id)
    return json({ ok: true, status, deletedFiles: files.deleted, filesDone: files.done }, 200, corsHeaders)
  } catch (err) {
    console.error('Account file clean-up stopped:', err)
    return json({
      ok: false,
      accountDeleted: status === 'deleted',
      error: 'The account is deleted, but clearing its files stopped. Run Delete again to finish.',
    }, 502, corsHeaders)
  }
}
