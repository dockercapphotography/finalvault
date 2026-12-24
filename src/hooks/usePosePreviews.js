import { useState, useEffect, useMemo } from 'react'
import { supabase } from '../supabaseClient.js'
import { fetchPreviewObjectUrl, subscribePosePurge } from '../utils/r2.js'
import { usePreviewRetryKey } from './useAuthToken.js'

// Preview object URLs for Pose Library images, fetched through the worker
// with the photographer's login. Cached by the file's key, not the pose:
// a file never changes once stored, but rotating a pose saves a new file
// under a new key, and the new picture must replace the old one on screen.
// Failures are reported so the card can stop spinning.
export function usePosePreviews(poses) {
  const [urls, setUrls] = useState({})     // r2_key -> object URL
  const [failed, setFailed] = useState({}) // r2_key -> retry round it failed in
  // A failure is tried again in the next round: the tab is shown again,
  // the connection comes back, or the login token is refreshed.
  const retryKey = usePreviewRetryKey()
  // When poses lock again their pictures are thrown away (utils/r2.js), so
  // whatever this hook holds is dead: start over and fetch what is shown.
  const [epoch, setEpoch] = useState(0)
  useEffect(() => subscribePosePurge(keys => {
    if (!keys) { setUrls({}); setFailed({}); setEpoch(e => e + 1); return }
    const drop = prev => { const next = { ...prev }; for (const k of keys) delete next[k]; return next }
    setUrls(drop); setFailed(drop)
  }), [])

  useEffect(() => {
    if (!poses?.length) return
    let cancelled = false
    ;(async () => {
      const { data: { session } } = await supabase.auth.getSession()
      const token = session?.access_token
      await Promise.all(poses.map(async pose => {
        const key = pose.r2_key
        if (urls[key] || failed[key] === retryKey) return
        try {
          const url = await fetchPreviewObjectUrl({ key, token, cacheBust: 'pose' })
          if (!cancelled) {
            setUrls(prev => ({ ...prev, [key]: url }))
            setFailed(prev => { if (!(key in prev)) return prev; const next = { ...prev }; delete next[key]; return next })
          }
        } catch {
          if (!cancelled) setFailed(prev => ({ ...prev, [key]: retryKey }))
        }
      }))
    })()
    return () => { cancelled = true }
    // urls/failed are read only to skip work already done
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poses, retryKey, epoch])

  // Looked up by pose id, as the page and cards expect.
  const previewUrls = useMemo(() => {
    const byId = {}
    for (const p of poses || []) if (urls[p.r2_key]) byId[p.id] = urls[p.r2_key]
    return byId
  }, [poses, urls])
  const previewFailed = useMemo(() => {
    const byId = {}
    for (const p of poses || []) if (p.r2_key in failed) byId[p.id] = true
    return byId
  }, [poses, failed])

  return { previewUrls, previewFailed }
}
