import { ChatAvatar } from '../chat/Chat.jsx'
import { useAuthToken } from '../../hooks/useAuthToken.js'
import { unlockParam } from '../../utils/poseUnlockStore.js'

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL

// v1.7.3: the round picture for a gallery conversation in Messages. It is the
// gallery's cover photo when there is one. With no cover (or if the picture
// will not load) ChatAvatar shows the gallery's initials, as before.
export default function GalleryCoverAvatar({ name, coverKey, size = 36 }) {
  const token = useAuthToken()
  const url = coverKey && token
    ? `${WORKER_URL}/preview/${encodeURIComponent(coverKey)}?token=${token}${unlockParam()}`
    : null
  // Keyed by the link so a new cover gets a fresh try after an earlier failure.
  return <ChatAvatar key={url || 'none'} name={name} url={url} size={size} />
}
