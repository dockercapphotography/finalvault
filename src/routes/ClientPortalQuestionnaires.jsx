import { useParams } from 'react-router-dom'
import { ClipboardList } from 'lucide-react'
import { usePortalData } from '../hooks/usePortalData.js'
import { PortalScreens, InvoicePortalLayout } from '../components/invoices/PortalInvoiceParts.jsx'
import { PortalPage, ItemCard, EmptyState, primaryButton } from '../components/portal/PortalKit.jsx'

// -- Client Portal: Questionnaires (restyled v1.7.2) ---------------------------
// Only what is still outstanding is listed; completed ones drop off.

export default function ClientPortalQuestionnaires() {
  const { token } = useParams()
  const portal = usePortalData(token)

  return (
    <PortalScreens token={token} portal={portal}>
      {data => {
        const questionnaires = data.pending_questionnaires || []
        const subtitle = questionnaires.length > 0
          ? `${questionnaires.length} to complete`
          : null
        return (
          <InvoicePortalLayout token={token} data={data}>
            <PortalPage title="Questionnaires" subtitle={subtitle} testid="portal-questionnaires">
              {questionnaires.length === 0 ? (
                <EmptyState icon={ClipboardList} title="Nothing outstanding"
                  text="You're all caught up -- completed questionnaires don't stay listed here." />
              ) : (
                <div className="space-y-3">
                  {questionnaires.map(q => (
                    <ItemCard key={q.session_id} icon={ClipboardList} tone="warn" highlight
                      href={`/submit/${q.submit_token}?q=${q.questionnaire_id}`}
                      title={q.questionnaire_name}
                      lines={[q.session_name]}
                      action={<span style={primaryButton}>Start</span>} />
                  ))}
                </div>
              )}
            </PortalPage>
          </InvoicePortalLayout>
        )
      }}
    </PortalScreens>
  )
}
