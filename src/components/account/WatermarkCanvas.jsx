import { useEffect, useRef, useState } from 'react'
import { compositeWatermark } from '../../utils/imageProcessor.js'
import { darkTwin } from '../../utils/watermarkApi.js'
import { workerFetch } from '../collage/photos.js'

// A photo with a watermark on it, drawn by the same code as for an upload.
//   photo  { cv } or { open }, see utils/samplePhotos.js

const files = new Map() // r2 key -> Promise<object URL>
function file(key) {
  if (!key) return null
  if (!files.has(key)) files.set(key, workerFetch('watermark', key).then(b => URL.createObjectURL(b)).catch(err => { files.delete(key); throw err }))
  return files.get(key)
}

export default function WatermarkCanvas({ photo, watermark: w, className = '', style, label }) {
  const ref = useRef(null)
  const [state, setState] = useState('loading') // loading | ready | failed
  useEffect(() => {
    let gone = false
    ;(async () => {
      try {
        const [picture, url, darkUrl] = await Promise.all([photo.cv || photo.open(), file(w.r2_key), file(darkTwin(w.r2_key))])
        const cv = Object.assign(document.createElement('canvas'), { width: picture.width, height: picture.height }), g = cv.getContext('2d', { willReadFrequently: true })
        g.drawImage(picture, 0, 0)
        await compositeWatermark(g, { url, darkUrl, opacity: w.opacity, position: w.position, scale: w.scale }, cv.width, cv.height)
        if (gone || !ref.current) return
        ref.current.width = cv.width; ref.current.height = cv.height
        ref.current.getContext('2d').drawImage(cv, 0, 0)
        setState('ready')
      } catch { if (!gone) setState('failed') }
    })()
    return () => { gone = true }
  }, [photo, w.r2_key, w.opacity, w.position, w.scale])
  return (
    <span className={`relative flex items-center justify-center overflow-hidden ${className}`} style={{ background: 'var(--surface-raised)', ...style }}>
      <canvas ref={ref} role="img" aria-label={label} data-testid="watermark-canvas" data-state={state} className="w-full h-full" style={{ objectFit: 'contain', opacity: state === 'ready' ? 1 : 0 }} />
      {state === 'loading' && <span className="absolute w-5 h-5 border-2 rounded-full animate-spin" style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} />}
      {state === 'failed' && <span className="absolute text-sm px-4 text-center" style={{ color: 'var(--text-secondary)' }}>This couldn&rsquo;t be shown.</span>}
    </span>
  )
}
