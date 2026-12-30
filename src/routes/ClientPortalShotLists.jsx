import { Navigate, useParams } from 'react-router-dom'
import { usePortalData } from '../hooks/usePortalData.js'
import { PortalScreens } from '../components/invoices/PortalInvoiceParts.jsx'

// Shot lists no longer have a page of their own in the Client Portal (v1.7.2):
// each session shows its shot list on the Session page. This route stays so
// old links, emails and bookmarks still land somewhere useful: on the
// session's page when the client has one shot list, otherwise on Sessions.

export default function ClientPortalShotLists() {
  const { token } = useParams()
  const portal = usePortalData(token)
  return (
    <PortalScreens token={token} portal={portal}>
      {data => {
        const lists = data.shot_lists || []
        const to = lists.length === 1 && lists[0].session_id
          ? `/client/${token}/sessions/${lists[0].session_id}`
          : `/client/${token}/sessions`
        return <Navigate to={to} replace />
      }}
    </PortalScreens>
  )
}
