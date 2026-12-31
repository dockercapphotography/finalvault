import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ClipboardList, CheckCircle } from 'lucide-react'
import { usePortalData } from '../hooks/usePortalData.js'
import { PortalScreens, InvoicePortalLayout } from '../components/invoices/PortalInvoiceParts.jsx'
import { PortalPage, GroupCard, ListRow, SessionTag, StatusPill, EmptyState, primaryButton, ghostButton } from '../components/portal/PortalKit.jsx'
import { listSubmittedQuestionnaires, savePortalPrefill } from '../utils/portalQuestionnaires.js'
import { formatDate } from '../utils/formatters.js'

// -- Client Portal: Questionnaires (redesigned v1.7.2, Submitted added v1.7.3) ---
// Laid out like Contracts: one card per group, one row per item. "To fill in"
// is what is still outstanding; "Submitted" is what the client has already
// sent, each with View answers.

function Body({ token, data }) {
  const pending = data.pending_questionnaires || []
  // undefined while looking; [] when none (or if the list could not be read).
  const [submitted, setSubmitted] = useState(undefined)

  useEffect(() => {
    let cancelled = false
    listSubmittedQuestionnaires(token)
      .then(rows => { if (!cancelled) setSubmitted(rows) })
      .catch(() => { if (!cancelled) setSubmitted([]) })
    return () => { cancelled = true }
  }, [token])

  const looking = submitted === undefined
  const done = submitted || []

  return (
    <InvoicePortalLayout token={token} data={data}>
      <PortalPage title="Questionnaires" subtitle="Short forms that help us plan your shoot." testid="portal-questionnaires" max={1080}>
        {pending.length === 0 && done.length === 0 && !looking && (
          <EmptyState icon={ClipboardList} title="Nothing outstanding"
            text="You're all caught up. Questionnaires you send will show up here." />
        )}
        {pending.length > 0 && (
          <GroupCard title="To fill in" count={pending.length}>
            {pending.map((q, i) => {
              const href = `/submit/${q.submit_token}?q=${q.questionnaire_id}`
              // Hand the client's name and email to the form (same tab only).
              const prefill = () => savePortalPrefill(q.submit_token, data.client)
              return (
                <ListRow key={`${q.session_id}-${q.questionnaire_id}`} first={i === 0} icon={ClipboardList}
                  title={<a href={href} onClick={prefill} style={{ color: 'inherit', textDecoration: 'none' }}>{q.questionnaire_name}</a>}
                  meta={<>{q.session_name && <SessionTag>{q.session_name}</SessionTag>}</>}
                  action={<a href={href} onClick={prefill} style={primaryButton}>Start</a>} />
              )
            })}
          </GroupCard>
        )}
        {done.length > 0 && (
          <GroupCard title="Submitted" testid="portal-questionnaires-submitted">
            {done.map((q, i) => (
              <ListRow key={q.submission_id} first={i === 0} icon={CheckCircle} iconColor="var(--success)" testid="portal-questionnaire-submitted"
                title={q.questionnaire_name}
                meta={<>
                  {q.session_name && <SessionTag>{q.session_name}</SessionTag>}
                  <StatusPill tone="ok">Submitted</StatusPill>
                  {q.submitted_at && <span>{formatDate(q.submitted_at)}</span>}
                </>}
                action={<Link to={`/client/${token}/questionnaires/${q.submission_id}`} style={ghostButton} data-testid="portal-questionnaire-view">View answers</Link>} />
            ))}
          </GroupCard>
        )}
      </PortalPage>
    </InvoicePortalLayout>
  )
}

export default function ClientPortalQuestionnaires() {
  const { token } = useParams()
  const portal = usePortalData(token)

  return (
    <PortalScreens token={token} portal={portal}>
      {data => <Body token={token} data={data} />}
    </PortalScreens>
  )
}
