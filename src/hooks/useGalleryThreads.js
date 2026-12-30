import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabaseClient.js'
import { useLiveTopic, usePhotographerTopic } from './useLiveTopic.js'
import { LIVE_POLL_MS } from '../utils/liveBus.js'

// v1.7.3: a gallery's comments for the photographer, kept fresh while the page
// is open. Used by the Messages conversation and the Activity > Comments cards.
// Comments live in gallery_comments; replies go through addPhotographerReply.
const POLL_MS = 8000

export function viewerName(v) {
  return v?.display_name || (v?.email || '').split('@')[0] || 'Guest'
}

// Chat-shaped comments for one conversation.
export function toChat(rows) {
  return rows.map(r => ({
    id: r.id, body: r.body, created_at: r.created_at, image_id: r.image_id || null,
    mine: !!r.photographer_id, from_photographer: !!r.photographer_id,
    author: r.photographer_id ? 'You' : viewerName(r.gallery_viewers), author_id: r.viewer_id || null, avatar_key: null,
  }))
}

// The whole gallery first, then one conversation per photo, newest first.
// readAt: when you last read this gallery's comments (for the unread counts).
export function groupThreads(rows, images, readAt) {
  const by = { gallery: [] }
  for (const r of rows || []) (r.image_id ? (by[r.image_id] ||= []) : by.gallery).push(r)
  const last = cs => (cs.length ? cs[cs.length - 1].created_at : '')
  const since = readAt ? Date.parse(readAt) : 0
  const make = (key, title, image) => {
    const cs = by[key] || []
    return { key, title, image, cs, last: cs[cs.length - 1] || null,
      unread: cs.filter(c => !c.photographer_id && Date.parse(c.created_at) > since).length }
  }
  return [
    make('gallery', 'Whole gallery', null),
    ...Object.keys(by).filter(k => k !== 'gallery').sort((a, b) => last(by[b]).localeCompare(last(by[a])))
      .map(k => make(k, images[k]?.file_name || 'Photo', images[k] || null)),
  ]
}

export function useGalleryThreads(galleryId) {
  const [rows, setRows] = useState(null)
  const [images, setImages] = useState({})
  const [token, setToken] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => { supabase.auth.getSession().then(({ data: { session } }) => setToken(session?.access_token || null)) }, [])

  const load = useCallback(async () => {
    try {
      const { data, error: err } = await supabase
        .from('gallery_comments')
        .select('id, image_id, body, created_at, viewer_id, photographer_id, gallery_viewers(display_name, email)')
        .eq('gallery_id', galleryId).is('deleted_at', null)
        .order('created_at', { ascending: true }).limit(1000)
      if (err) throw err
      let rowsIn = data || []
      const ids = [...new Set(rowsIn.map(r => r.image_id).filter(Boolean))]
      if (ids.length) {
        const { data: imgs } = await supabase.from('gallery_images').select('id, file_name, preview_r2_key, updated_at, deleted_at').in('id', ids)
        const live = Object.fromEntries((imgs || []).filter(i => !i.deleted_at).map(i => [i.id, i]))
        // A photo that was deleted takes its conversation out of view; the comments themselves are kept.
        rowsIn = rowsIn.filter(r => !r.image_id || live[r.image_id])
        setImages(live)
      }
      setRows(rowsIn)
      setError('')
    } catch (e) {
      setError(e.message || 'Couldn’t load the comments.')
      setRows(prev => prev || [])
    }
  }, [galleryId])

  const liveTopic = usePhotographerTopic()
  const live = useLiveTopic(liveTopic, load)
  useEffect(() => {
    const first = setTimeout(load, 0)
    const t = setInterval(() => { if (document.visibilityState === 'visible') load() }, live ? LIVE_POLL_MS : POLL_MS)
    return () => { clearTimeout(first); clearInterval(t) }
  }, [load, live])

  return { rows, images, token, error, reload: load }
}
