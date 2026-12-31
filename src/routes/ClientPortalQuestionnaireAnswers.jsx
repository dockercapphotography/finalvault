import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { usePortalData } from '../hooks/usePortalData.js'
import { PortalScreens, InvoicePortalLayout } from '../components/invoices/PortalInvoiceParts.jsx'
import { PortalPage, SessionTag, StatusPill, cardStyle } from '../components/portal/PortalKit.jsx'
import { getQuestionnaireAnswers, answerText } from '../utils/portalQuestionnaires.js'
import { formatDate } from '../utils/formatters.js'

// -- Client Portal: View answers (v1.7.3) ---------------------------------------
// What the client sent, question by question, read-only. It shows the
// questions as they were when the form was sent in.

function Body({ token, data, submissionId }) {
  const [state, setState] = useState({ status: 'loading', submission: null, error: '' })

  useEffect(() => {
    let cancelled = false
    getQuestionnaireAnswers(token, submissionId)
      .then(submission => { if (!cancelled) setState({ status: 'ready', submission, error: '' }) })
      .catch(e => { if (!cancelled) setState({ status: 'error', submission: null, error: e.message || 'Could not load these answers.' }) })
    return () => { cancelled = true }
  }, [token, submissionId])

  const s = state.submission
  const questions = Array.isArray(s?.questions) ? s.questions : []
  const answers = s?.answers && typeof s.answers === 'object' ? s.answers : {}

  return (
    <InvoicePortalLayout token={token} data={data}>
      <PortalPage title={s?.questionnaire_name || 'Your answers'} testid="portal-questionnaire-answers" max={820}
        subtitle={s ? undefined : 'What you sent us.'}>
        <Link to={`/client/${token}/questionnaires`} data-testid="portal-answers-back"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: 'var(--link)', textDecoration: 'none' }}>
          <ArrowLeft size={14} />Questionnaires
        </Link>
        {state.status === 'loading' && (
          <div className="flex items-center justify-center py-16">
            <div className="w-5 h-5 border-2 border-t-transparent rounded-full animate-spin" style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} />
          </div>
        )}
        {state.status === 'error' && (
          <p role="alert" data-testid="portal-answers-error" style={{ ...cardStyle, padding: 20, margin: 0, fontSize: 14, color: 'var(--text-secondary)' }}>{state.error}</p>
        )}
        {s && (
          <>
            <div className="flex items-center flex-wrap gap-2" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              {s.session_name && <SessionTag>{s.session_name}</SessionTag>}
              <StatusPill tone="ok">Submitted</StatusPill>
              {s.submitted_at && <span>{formatDate(s.submitted_at)}</span>}
            </div>
            <section style={{ ...cardStyle, padding: '8px 22px' }}>
              {questions.length === 0 && (
                <p style={{ margin: 0, padding: '14px 0', fontSize: 14, color: 'var(--text-muted)' }}>This submission has no questions.</p>
              )}
              {questions.map((q, i) => {
                const text = answerText(answers[q.id])
                return (
                  <div key={q.id || i} data-testid="portal-answer" style={{ padding: '14px 0', borderTop: i === 0 ? 'none' : '1px solid var(--border)' }}>
                    <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{q.label}</p>
                    {text
                      ? <p style={{ margin: '4px 0 0', fontSize: 15, fontWeight: 500, color: 'var(--text)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{text}</p>
                      : <p style={{ margin: '4px 0 0', fontSize: 14, color: 'var(--text-muted)' }}>No answer</p>}
                  </div>
                )
              })}
            </section>
          </>
        )}
      </PortalPage>
    </InvoicePortalLayout>
  )
}

export default function ClientPortalQuestionnaireAnswers() {
  const { token, submissionId } = useParams()
  const portal = usePortalData(token)

  return (
    <PortalScreens token={token} portal={portal}>
      {data => <Body token={token} data={data} submissionId={submissionId} />}
    </PortalScreens>
  )
}
