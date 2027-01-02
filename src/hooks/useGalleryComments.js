import { useCallback, useEffect, useRef, useState } from 'react'
import { getGalleryCommentThreads, addComment, personToken } from '../utils/clientApi.js'
import { getPersonComments } from '../utils/photoPeopleApi.js'

// v1.7.3: the client's gallery comments, all conversations at once, kept
// fresh while the page is open (every 8 seconds on the Comments tab, every
// 30 seconds elsewhere so the badge still moves). Same idea as the shot list
// page: the browser remembers when each conversation was last read ('gallery'
// or a photo id), and the first visit counts nothing as new.
const LIVE_MS = 8000
const IDLE_MS = 30000

export function toChatComment(row, viewerId) {
  const fromStudio = !!row.photographer_id
  return {
    id: row.id,
    body: row.body,
    created_at: row.created_at,
    image_id: row.image_id || null,
    mine: !fromStudio && !!viewerId && row.viewer_id === viewerId,
    from_photographer: fromStudio,
    author: fromStudio
      ? (row.photographers?.display_name || null)
      : (row.gallery_viewers?.display_name || (row.gallery_viewers?.email || '').split('@')[0] || 'Guest'),
    author_id: row.viewer_id || null,
    avatar_key: fromStudio ? (row.photographers?.avatar_key || null) : null,
  }
}

export function useGalleryComments({ galleryId, viewerId, token, enabled, active }) {
  const [comments, setComments] = useState([])
  const [loaded, setLoaded] = useState(false)
  const storageKey = `fv-gallery-seen-${token}`
  const [seen, setSeen] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) || 'null')
      if (stored && typeof stored === 'object') return stored
    } catch { /* storage unavailable */ }
    const fresh = { init: new Date().toISOString() }
    try { localStorage.setItem(storageKey, JSON.stringify(fresh)) } catch { /* storage unavailable */ }
    return fresh
  })
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const reload = useCallback(async () => {
    if (!enabled || !galleryId) return
    try {
      const person = personToken(token)
      const rows = person ? await getPersonComments(person) : await getGalleryCommentThreads(galleryId, viewerId)
      if (alive.current) { setComments(rows.map(r => toChatComment(r, viewerId))); setLoaded(true) }
    } catch { /* keep what is on screen; the next check tries again */ }
  }, [enabled, galleryId, viewerId, token])

  useEffect(() => {
    if (!enabled) return undefined
    const first = setTimeout(reload, 0)
    const timer = setInterval(() => { if (document.visibilityState === 'visible') reload() }, active ? LIVE_MS : IDLE_MS)
    return () => { clearTimeout(first); clearInterval(timer) }
  }, [enabled, active, reload])

  const post = useCallback(async (imageId, body) => {
    const row = await addComment(galleryId, imageId || null, viewerId, body)
    // addComment's answer has no author name; show it straight away, the next check fills in the rest.
    const mine = toChatComment({ ...row, photographer_id: null, viewer_id: viewerId }, viewerId)
    if (alive.current) setComments(prev => (prev.some(c => c.id === mine.id) ? prev : [...prev, mine]))
    return mine
  }, [galleryId, viewerId])

  const markSeen = useCallback(key => {
    setSeen(prev => {
      const next = { ...prev, [key]: new Date().toISOString() }
      try { localStorage.setItem(storageKey, JSON.stringify(next)) } catch { /* storage unavailable */ }
      return next
    })
  }, [storageKey])

  // Messages from the studio newer than the last time that conversation was read.
  const unreadIn = useCallback((key, list) => {
    const since = Date.parse(seen[key] || seen.init)
    return list.filter(c => !c.mine && Date.parse(c.created_at) > since).length
  }, [seen])

  const unreadTotal = comments.length
    ? ['gallery', ...new Set(comments.filter(c => c.image_id).map(c => c.image_id))]
      .reduce((n, key) => n + unreadIn(key, comments.filter(c => (key === 'gallery' ? !c.image_id : c.image_id === key))), 0)
    : 0

  return { comments, loaded, reload, post, markSeen, unreadIn, unreadTotal }
}
