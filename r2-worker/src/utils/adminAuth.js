import { verifyJWT } from '../middleware/auth.js'
import { rest, json } from './supabase.js'

/**
 * For admin-only routes. Checks the login, then asks the database whether this
 * account is an admin (the flag is never taken from the request).
 * Returns { userId } to carry on, or { response } to send back as is.
 */
export async function requireAdmin(request, env, corsHeaders) {
  const auth = await verifyJWT(request, env)
  if (!auth.valid) return { response: json({ ok: false, error: auth.error }, 401, corsHeaders) }
  const me = await rest(env, `photographers?id=eq.${encodeURIComponent(auth.userId)}&select=is_admin`)
  if (!me.ok) return { response: json({ ok: false, error: 'Could not check your access' }, 502, corsHeaders) }
  if (me.data?.[0]?.is_admin !== true) return { response: json({ ok: false, error: 'Admins only' }, 403, corsHeaders) }
  return { userId: auth.userId }
}
