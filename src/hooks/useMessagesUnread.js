import { useEffect, useState } from 'react'
import { getUnreadCount, MESSAGES_CHANGED } from '../utils/messagesApi.js'

// How many conversations have a client message you have not read, for the
// badge on the Messages page link (sidebar and phone bar). One shared count
// for every place that shows it: it looks again every 60 seconds, when the
// tab comes back, and whenever the Messages page reads or sends something.
// A failed look leaves the last count in place.

let count = 0
let started = false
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
  setInterval(() => { if (document.visibilityState === 'visible') refresh() }, 60000)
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
