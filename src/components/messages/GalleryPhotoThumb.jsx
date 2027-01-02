import { Images } from 'lucide-react'
import { unlockParam } from '../../utils/poseUnlockStore.js'

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL

// A square photo thumbnail for the photographer's views (or a gallery icon
// when there is no photo, as for "Whole gallery").
export default function GalleryPhotoThumb({ image, token, size = 44, radius = 10 }) {
  const box = { width: size, height: size, borderRadius: radius, flexShrink: 0, overflow: 'hidden', background: 'rgba(var(--tint, 99,102,241),0.10)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--ink-accent, #6366f1)' }
  if (!image?.preview_r2_key || !token) return <span style={box}><Images size={Math.round(size * 0.5)} /></span>
  return (
    <span style={box}>
      <img src={`${WORKER_URL}/preview/${encodeURIComponent(image.preview_r2_key)}?token=${token}${unlockParam()}`} alt="" draggable={false}
        onError={e => { e.currentTarget.style.display = 'none' }} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
    </span>
  )
}
