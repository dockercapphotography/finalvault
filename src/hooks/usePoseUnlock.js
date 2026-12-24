import { useSyncExternalStore } from 'react'
import { subscribeUnlock, unlockVersion, getUnlockToken, getUnlockExpiry } from '../utils/poseUnlockStore.js'

// v1.7.1 item 6: whether this tab is unlocked right now, and until when.
// Re-renders the moment the unlock starts or ends.
export function usePoseUnlock() {
  useSyncExternalStore(subscribeUnlock, unlockVersion)
  return { unlocked: !!getUnlockToken(), expiresAt: getUnlockExpiry() }
}
