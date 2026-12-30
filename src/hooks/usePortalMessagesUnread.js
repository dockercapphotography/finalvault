import { useEffect, useState } from 'react'
import { listPortalConversations, unreadConversationCount, PORTAL_MESSAGES_CHANGED } from '../utils/portalMessages.js'
import { subscribeTopic } from '../utils/liveBus.js'

// How many of the client's conversations have a reply they have not read,
// for the dot on the portal's Messages link. Every portal page builds its own
// layout, so the last answer is kept per token for 30 seconds: moving between
// sections does not ask again. A failed look (no password yet, offline) counts
// as zero, quietly.

const TTL_MS = 30000
const cache = new Map()

export function usePortalMessagesUnread(token) {
  const [n, setN] = useState(() => cache.get(token)?.n || 0)

  useEffect(() => {
    if (!token) return undefined
    let cancelled = false
    function look(force) {
      const c = cache.get(token)
      if (!force && c && Date.now() - c.at < TTL_MS) return
      listPortalConversations(token)
        .then(list => {
          const count = unreadConversationCount(list)
          cache.set(token, { n: count, at: Date.now() })
          if (!cancelled) setN(count)
        })
        .catch(() => { if (!cancelled) setN(0) })
    }
    look(false)
    const onChanged = () => look(true)
    window.addEventListener(PORTAL_MESSAGES_CHANGED, onChanged)
    const offLive = subscribeTopic(`portal:${token}`, onChanged, null)
    return () => { cancelled = true; offLive(); window.removeEventListener(PORTAL_MESSAGES_CHANGED, onChanged) }
  }, [token])

  return n
}
