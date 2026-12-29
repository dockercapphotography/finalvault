// v1.7.2: admin account controls (Admin > Users).
// The list comes from an admin-only database function (it holds the email and
// sign-in state, which the app can't read directly). Disable, enable and delete
// go through the worker, which checks again that you are an admin.
import { supabase } from '../supabaseClient.js'

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL

// id -> { id, email, created_at, last_sign_in_at, email_confirmed, banned_until, clients, sessions }
export async function listAccounts() {
  const { data, error } = await supabase.rpc('admin_list_accounts')
  if (error) throw new Error(error.message)
  return Object.fromEntries((data || []).map(a => [a.id, a]))
}

export function isDisabled(account) {
  return !!account?.banned_until && new Date(account.banned_until).getTime() > Date.now()
}

// Accounts the Playwright tests sign in with; the page warns before touching them.
export function isTestAccount(account) {
  return /@finalvault\.test$/i.test(account?.email || '')
}

async function post(path, body) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.access_token) throw new Error('Please sign in again.')
  const res = await fetch(`${WORKER_URL}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const out = await res.json().catch(() => null)
  if (!res.ok || !out?.ok) throw new Error(out?.error || `Something went wrong (${res.status})`)
  return out
}

// Resolves to the new banned_until (null when enabled).
export async function setAccountDisabled(id, disabled) {
  const out = await post('/admin/accounts/disable', { id, disabled })
  return out.banned_until ?? null
}

// Deletes the account, then keeps clearing its files until none are left.
// Resolves to the number of files removed.
export async function deleteAccount(id, email, onProgress) {
  let files = 0
  for (let i = 0; i < 200; i++) {
    const out = await post('/admin/accounts/delete', { id, email })
    files += out.deletedFiles || 0
    onProgress?.(files)
    if (out.filesDone) return files
  }
  throw new Error('Clearing the files is taking too long. Run Delete again to finish.')
}
