import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient.js'
import { getUnreadCount, MESSAGES_CHANGED } from '../utils/messagesApi.js'
import { subscribeTopic } from '../utils/liveBus.js'

// How many conversations have a client message you have not read, for the
// badge on the Messages page link (sidebar and phone bar). One shared count
// for every place that shows it: it looks again every 60 seconds, when the
// tab comes back, and whenever the Messages page reads or sends something.
// A failed look leaves the last count in place.

let count = 0
let started = false
let live = false
let liveId = null
let unsubLive = null
let tick = 0
const listeners = new Set()

function publish(n) {
  count = n
  listeners.forEach(fn => fn(n))
}

async function refresh() {
  try { publish(await getUnreadCount()) } catch { /* keep the old count */ }
}

function start() {
  if (started) return
  started = true
  refresh()
  // Live pings (sql/161) keep the badge current; the timer is the safety net
  // (every 20 seconds, or every minute while the live socket is healthy).
  setInterval(() => {
    tick += 1
    if (document.visibilityState === 'visible' && (!live || tick % 3 === 0)) refresh()
  }, 20000)
  supabase.auth.onAuthStateChange((_event, authSession) => {
    const id = authSession?.user?.id || null
    if (id === liveId) return
    liveId = id
    if (unsubLive) { unsubLive(); unsubLive = null }
    live = false
    // Out of the auth callback, so the subscribe cannot wait on the auth lock.
    if (id) setTimeout(() => { if (liveId === id) unsubLive = subscribeTopic(`photographer:${id}`, refresh, v => { live = v }) }, 0)
  })
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh() })
  window.addEventListener(MESSAGES_CHANGED, refresh)
}

export function useMessagesUnread() {
  const [n, setN] = useState(count)
  useEffect(() => {
    listeners.add(setN)
    start()
    return () => { listeners.delete(setN) }
  }, [])
  return n
}
