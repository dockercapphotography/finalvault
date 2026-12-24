import { createClient } from '@supabase/supabase-js'
import { getUnlockToken } from './utils/poseUnlockStore.js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing Supabase environment variables. Check your .env file.')
}

// v1.7.1: while the pose PIN is unlocked, database requests carry the unlock
// token so the database shows locked poses (sql/151). Nothing is added when
// locked.
const restBase = `${supabaseUrl}/rest/v1/`
function fetchWithUnlock(input, init) {
  const token = getUnlockToken()
  const url = typeof input === 'string' ? input : input?.url
  if (!token || !url || !url.startsWith(restBase)) return fetch(input, init)
  const headers = new Headers(init?.headers || (typeof input === 'string' ? undefined : input.headers))
  headers.set('x-pose-unlock', token)
  return fetch(input, { ...init, headers })
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  global: { fetch: fetchWithUnlock },
})
