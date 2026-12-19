import { useCallback, useState } from 'react'
import { ANNOUNCEMENT } from './siteConfig'

const STORAGE_KEY = 'applytic-announcement-dismissed'

// localStorage can throw (private mode, blocked storage). The bar must still
// work, it just will not remember being dismissed.
function readDismissed(): string | null {
  try { return localStorage.getItem(STORAGE_KEY) } catch { return null }
}

export function useAnnouncement() {
  const [dismissedId, setDismissedId] = useState<string | null>(readDismissed)

  const dismiss = useCallback(() => {
    try { localStorage.setItem(STORAGE_KEY, ANNOUNCEMENT.id) } catch { /* ignore */ }
    setDismissedId(ANNOUNCEMENT.id)
  }, [])

  return {
    visible: ANNOUNCEMENT.enabled && dismissedId !== ANNOUNCEMENT.id,
    dismiss,
  }
}

export type AnnouncementState = ReturnType<typeof useAnnouncement>
