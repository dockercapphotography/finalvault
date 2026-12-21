import { useState, useEffect } from 'react'
import { supabase } from '../supabaseClient.js'

// The photographer's current login token, kept up to date.
//
// Pages that put the token in image links (`/preview/{key}?token=...`)
// used to read it once when the page opened. The token expires after an
// hour and, since the image server checks expiry (v1.7.0), every image
// link built after that failed until the page was reloaded. Supabase
// refreshes the token on its own and announces it here, so links built
// from this hook always carry a token that works.
export function useAuthToken() {
  const [token, setToken] = useState(null)

  useEffect(() => {
    let cancelled = false
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!cancelled) setToken(session?.access_token || null)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setToken(session?.access_token || null)
    })
    return () => { cancelled = true; subscription.unsubscribe() }
  }, [])

  return token
}

// A number that goes up whenever images that failed to load are worth
// trying again: the tab is shown again (a laptop waking up, coming back
// to the app), the connection comes back, or the login token was
// refreshed. Hooks that load previews add it to their effect so a
// failure while the computer was asleep doesn't stay broken until a
// reload.
export function usePreviewRetryKey() {
  const [retryKey, setRetryKey] = useState(0)

  useEffect(() => {
    const bump = () => setRetryKey(k => k + 1)
    const onVisible = () => { if (document.visibilityState === 'visible') bump() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', bump)
    const { data: { subscription } } = supabase.auth.onAuthStateChange(event => {
      if (event === 'TOKEN_REFRESHED') bump()
    })
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', bump)
      subscription.unsubscribe()
    }
  }, [])

  return retryKey
}
