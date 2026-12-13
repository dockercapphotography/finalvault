import { useState, useEffect } from 'react'
import { supabase } from '../supabaseClient.js'
import { fetchPreviewObjectUrl } from '../utils/r2.js'

// Preview object URLs for Pose Library images, fetched through the worker
// with the photographer's login. A pose's file never changes after upload
// (editing tags only changes the row), so the key alone is the cache key --
// unlike gallery previews, which use updated_at because they can be
// re-watermarked. Failures are reported so the card can stop spinning.
export function usePosePreviews(poses) {
  const [urls, setUrls] = useState({})
  const [failed, setFailed] = useState({})

  useEffect(() => {
    if (!poses?.length) return
    let cancelled = false
    ;(async () => {
      const { data: { session } } = await supabase.auth.getSession()
      const token = session?.access_token
      await Promise.all(poses.map(async pose => {
        if (urls[pose.id] || failed[pose.id]) return
        try {
          const url = await fetchPreviewObjectUrl({ key: pose.r2_key, token, cacheBust: 'pose' })
          if (!cancelled) setUrls(prev => ({ ...prev, [pose.id]: url }))
        } catch {
          if (!cancelled) setFailed(prev => ({ ...prev, [pose.id]: true }))
        }
      }))
    })()
    return () => { cancelled = true }
    // urls/failed are read only to skip work already done
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poses])

  return { previewUrls: urls, previewFailed: failed }
}
