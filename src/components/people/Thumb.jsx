import { unlockParam } from '../../utils/poseUnlockStore.js'

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL

// A gallery photo, for the photographer.
export default function Thumb({ image, token, className = '', style }) {
  return (
    <span className={`block overflow-hidden rounded-md shrink-0 ${className}`} style={{ background: 'var(--surface-raised)', ...style }}>
      {token && image && <img src={`${WORKER_URL}/preview/${encodeURIComponent(image.preview_r2_key)}?token=${token}${unlockParam()}`} alt={image.file_name || 'Photo'} loading="lazy" className="block w-full h-full object-cover" style={{ objectPosition: '50% 20%' }} />}
    </span>
  )
}
