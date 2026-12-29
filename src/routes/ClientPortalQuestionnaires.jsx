import { useParams } from 'react-router-dom'
import { ClipboardList } from 'lucide-react'
import { usePortalData } from '../hooks/usePortalData.js'
import { PortalScreens, InvoicePortalLayout } from '../components/invoices/PortalInvoiceParts.jsx'
import { PortalPage, GroupCard, ListRow, SessionTag, EmptyState, primaryButton } from '../components/portal/PortalKit.jsx'

// -- Client Portal: Questionnaires (redesigned v1.7.2) --------------------------
// Laid out like Contracts: one card per group, one row per item. Only what
// is still outstanding is listed; completed ones drop off.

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
                <GroupCard title="To fill in" count={questionnaires.length}>
                  {questionnaires.map((q, i) => {
                    const href = `/submit/${q.submit_token}?q=${q.questionnaire_id}`
                    return (
                      <ListRow key={q.session_id} first={i === 0} icon={ClipboardList}
                        title={<a href={href} style={{ color: 'inherit', textDecoration: 'none' }}>{q.questionnaire_name}</a>}
                        meta={<>{q.session_name && <SessionTag>{q.session_name}</SessionTag>}</>}
                        action={<a href={href} style={primaryButton}>Start</a>} />
                    )
                  })}
                </GroupCard>
              )}
            </PortalPage>
          </InvoicePortalLayout>
        )
      }}
    </PortalScreens>
  )
}
