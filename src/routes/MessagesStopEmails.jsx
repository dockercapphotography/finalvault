import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CheckCircle2 } from 'lucide-react'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { stopMessageReplyEmails } from '../utils/portalMessages.js'
import { LoadingScreen, ErrorScreen } from './SubmitForm.jsx'

// /stop-message-emails?u={unsubscribe token} -- the "Stop these emails" link
// in a Messages reply email (sql/162). Turns reply emails off for that one
// conversation. The messages themselves stay in the client portal.
export default function MessagesStopEmails() {
  const [params] = useSearchParams()
  const [result, setResult] = useState(undefined) // undefined working, null failed
  useDocumentTitle('Email preferences', { suffix: false })

  useEffect(() => {
    let cancelled = false
    stopMessageReplyEmails(params.get('u') || '')
      .then(r => { if (!cancelled) setResult(r?.ok ? r : null) })
      .catch(() => { if (!cancelled) setResult(null) })
    return () => { cancelled = true }
  }, [params])

  if (result === undefined) return <LoadingScreen />
  if (!result) return <ErrorScreen title="Link not recognized" message="This link may be incomplete. Copy the whole link from the email, or ask your photographer to stop the emails." />

  return (
    <div data-testid="messages-stop-emails" style={{ minHeight: '100vh', background: '#f9fafb', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div style={{ maxWidth: 420, width: '100%', textAlign: 'center', fontFamily: 'system-ui, sans-serif' }}>
        <div style={{ width: 56, height: 56, borderRadius: '50%', background: '#dcfce7', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
          <CheckCircle2 size={26} style={{ color: '#16a34a' }} />
        </div>
        <h1 style={{ fontSize: 20, fontWeight: 700, color: '#111', margin: '0 0 8px' }}>You won’t get reply emails</h1>
        <p style={{ fontSize: 15, color: '#6b7280', margin: 0, lineHeight: 1.6 }}>
          We’ll stop emailing you when your photographer replies{result.session_name ? ` in the ${result.session_name} chat` : ''}. You can still read every message in your client portal.
        </p>
      </div>
    </div>
  )
}
