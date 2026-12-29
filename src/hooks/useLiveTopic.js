import { useEffect, useRef, useState } from 'react'
import { supabase } from '../supabaseClient.js'
import { subscribeTopic } from '../utils/liveBus.js'

// Listens for live pings on a topic (see utils/liveBus.js). onPing runs a
// moment after the last ping of a burst. Returns true while the live socket
// is healthy, so the page can slow its polling. A null topic listens to nothing.
export function useLiveTopic(topic, onPing) {
  const [live, setLive] = useState(false)
  const latest = useRef(onPing)
  useEffect(() => { latest.current = onPing })

  useEffect(() => {
    if (!topic) return undefined
    let timer = null
    const ping = () => {
      clearTimeout(timer)
      timer = setTimeout(() => latest.current?.(), 250)
    }
    const off = subscribeTopic(topic, ping, setLive)
    return () => { clearTimeout(timer); off() }
  }, [topic])

  return topic ? live : false
}

// "photographer:<signed-in user id>", or null until it is known.
let cachedId = null
export function usePhotographerTopic() {
  const [id, setId] = useState(cachedId)
  useEffect(() => {
    if (cachedId) return undefined
    let cancelled = false
    supabase.auth.getSession().then(({ data }) => {
      cachedId = data?.session?.user?.id || null
      if (!cancelled) setId(cachedId)
    })
    return () => { cancelled = true }
  }, [])
  return id ? `photographer:${id}` : null
}
