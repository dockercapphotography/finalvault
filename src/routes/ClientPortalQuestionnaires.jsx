import { useParams } from 'react-router-dom'
import { ClipboardList } from 'lucide-react'
import { usePortalData } from '../hooks/usePortalData.js'
import { PortalScreens, InvoicePortalLayout } from '../components/invoices/PortalInvoiceParts.jsx'
import { PortalPage, IconTile, SessionTag, StatusPill, EmptyState, cardStyle, primaryButton } from '../components/portal/PortalKit.jsx'

// -- Client Portal: Questionnaires (redesigned v1.7.2) --------------------------
// Only what is still outstanding is listed; completed ones drop off.

export default function ClientPortalQuestionnaires() {
  const { token } = useParams()
  const portal = usePortalData(token)

  return (
    <PortalScreens token={token} portal={portal}>
      {data => {
        const questionnaires = data.pending_questionnaires || []
        return (
          <InvoicePortalLayout token={token} data={data}>
            <PortalPage title="Questionnaires" subtitle="Short forms that help us plan your shoot." testid="portal-questionnaires" max={1080}>
              {questionnaires.length === 0 ? (
                <EmptyState icon={ClipboardList} title="Nothing outstanding"
                  text="You're all caught up -- completed questionnaires don't stay listed here." />
              ) : (
                <>
                  <h2 style={{ margin: '0 0 -8px', fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>To do</h2>
                  {questionnaires.map(q => (
                    <a key={q.session_id} href={`/submit/${q.submit_token}?q=${q.questionnaire_id}`}
                      className="flex items-center gap-4 flex-wrap" style={{ ...cardStyle, padding: 22, textDecoration: 'none' }}>
                      <IconTile icon={ClipboardList} tone="accent" size={44} />
                      <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                        <div className="flex gap-2 items-center flex-wrap" style={{ marginBottom: 6 }}>
                          <StatusPill tone="warn">To fill in</StatusPill>
                          {q.session_name && <SessionTag>{q.session_name}</SessionTag>}
                        </div>
                        <p style={{ margin: 0, fontSize: 17, fontWeight: 700, color: 'var(--text)', overflowWrap: 'anywhere' }}>{q.questionnaire_name}</p>
                      </div>
                      <span style={{ ...primaryButton, padding: '10px 22px' }}>Start</span>
                    </a>
                  ))}
                </>
              )}
            </PortalPage>
          </InvoicePortalLayout>
        )
      }}
    </PortalScreens>
  )
}
