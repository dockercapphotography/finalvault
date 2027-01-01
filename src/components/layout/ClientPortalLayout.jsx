import { useState, useEffect } from 'react'
import ClientPortalSidebar from './ClientPortalSidebar.jsx'
import { getPhotographerBranding } from '../../utils/clientApi.js'
import { usePortalMessagesUnread } from '../../hooks/usePortalMessagesUnread.js'
import { usePortalTheme } from '../../hooks/usePortalTheme.js'
import { useAppHeight, APP_HEIGHT } from '../../hooks/useAppHeight.js'

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL

// Root cause, confirmed by elimination across several debugging rounds:
// ClientPortalLayout is rendered fresh by each route page's own JSX (it's
// not a persistent wrapper around the router), so React treats it as a
// brand new component instance on every navigation. useState(null) resets
// to null on every fresh mount regardless of any external cache --
// caching getPortalData (see clientApi.js) made the *data fetch* fast,
// but did nothing for this component's own local state, which always
// starts blank the instant the component is recreated. A lazy initializer
// that reads this cache synchronously during the very first render (before
// React paints anything) is what actually prevents the visible flash --
// this was tried once, then removed as "redundant" when the data-fetch
// cache seemed to fix things, but it was never redundant: it was the only
// thing actually preventing this specific remount-reset symptom.
const brandingCache = new Map()

// Analogous to PageWrapper.jsx, but PageWrapper hardcodes the authenticated
// Sidebar directly rather than accepting it as a prop -- so this is a
// parallel wrapper rather than a parameterized version of that one.
export default function ClientPortalLayout({ token, photographerId, pendingContracts, pendingQuestionnaires, pendingInvoices, pendingShotLists, pendingGalleries = 0, fill = false, children }) {
  useAppHeight()
  const unreadMessages = usePortalMessagesUnread(token)
  const { resolved: portalTheme } = usePortalTheme()
  const [branding, setBranding] = useState(() =>
    photographerId ? (brandingCache.get(photographerId) || null) : null
  )

  useEffect(() => {
    if (!photographerId) return
    const cached = brandingCache.get(photographerId)
    if (cached) {
      setBranding(cached)
      return
    }
    getPhotographerBranding(photographerId).then(({ name, logoR2Key, logoDarkR2Key, avatarR2Key }) => {
      const result = {
        name,
        logoUrl: logoR2Key ? `${WORKER_URL}/logo/${encodeURIComponent(logoR2Key)}` : null,
        logoDarkUrl: logoDarkR2Key ? `${WORKER_URL}/logo/${encodeURIComponent(logoDarkR2Key)}` : null,
        avatarR2Key: avatarR2Key || null,
      }
      brandingCache.set(photographerId, result)
      setBranding(result)
    })
  }, [photographerId])

  return (
    <div className={`fv-portal ${fill ? '' : 'min-h-screen'} flex`} data-pt={portalTheme} style={{ ...(fill ? { height: APP_HEIGHT } : {}), background: 'var(--bg)', color: 'var(--text)' }}>
      <ClientPortalSidebar
        token={token}
        branding={branding}
        pendingContracts={pendingContracts}
        pendingQuestionnaires={pendingQuestionnaires}
        pendingInvoices={pendingInvoices}
        pendingShotLists={pendingShotLists}
        pendingMessages={unreadMessages}
        pendingGalleries={pendingGalleries}
      />
      <div className="flex-1 flex flex-col min-w-0">
        <main className={`flex-1 p-7 pt-[calc(1.75rem+56px)] md:pt-7 pb-[calc(1.75rem+72px+env(safe-area-inset-bottom))] md:pb-7 ${fill ? 'min-h-0 overflow-hidden flex flex-col' : 'overflow-auto'}`}>
          {fill ? <div className="flex-1 min-h-0">{children}</div> : children}
        </main>
      </div>
    </div>
  )
}
