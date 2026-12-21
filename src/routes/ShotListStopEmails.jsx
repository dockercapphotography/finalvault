import { useEffect, useState } from 'react'
import { useParams, useSearchParams, Link } from 'react-router-dom'
import { CheckCircle2 } from 'lucide-react'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { stopShotListReplyEmails } from '../utils/shotListPublicApi.js'
import { LoadingScreen, ErrorScreen } from './SubmitForm.jsx'

// /poses/:token/stop-emails?u={unsubscribe token} -- the "Stop these
// emails" link in a shot list reply email (sql/142). Turns reply emails off
// for that person on that list only.
export default function ShotListStopEmails() {
  const { token } = useParams()
  const [params] = useSearchParams()
  const [result, setResult] = useState(undefined) // undefined working, null failed
  useDocumentTitle('Email preferences', { suffix: false })

  useEffect(() => {
    let cancelled = false
    stopShotListReplyEmails(params.get('u') || '')
      .then(r => { if (!cancelled) setResult(r?.ok ? r : null) })
      .catch(() => { if (!cancelled) setResult(null) })
    return () => { cancelled = true }
  }, [params])

  if (result === undefined) return <LoadingScreen />
  if (!result) return <ErrorScreen title="Link not recognized" message="This link may be incomplete. Copy the whole link from the email, or ask your photographer to stop the emails." />

  return (
    <div data-testid="shot-list-stop-emails" style={{ minHeight: '100vh', background: '#f9fafb', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div style={{ maxWidth: 420, width: '100%', textAlign: 'center', fontFamily: 'system-ui, sans-serif' }}>
        <div style={{ width: 56, height: 56, borderRadius: '50%', background: '#dcfce7', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
          <CheckCircle2 size={26} style={{ color: '#16a34a' }} />
        </div>
        <h1 style={{ fontSize: 20, fontWeight: 700, color: '#111', margin: '0 0 8px' }}>You won’t get reply emails</h1>
        <p style={{ fontSize: 15, color: '#6b7280', margin: '0 0 20px', lineHeight: 1.6 }}>
          We’ll stop emailing you when your photographer replies{result.session_name ? ` on the ${result.session_name} shot list` : ''}. You can still see every reply on the shot list.
        </p>
        <Link to={`/poses/${token}`} style={{ color: '#6366f1', fontSize: 15, fontWeight: 600, textDecoration: 'none' }}>Open the shot list</Link>
      </div>
    </div>
  )
}
