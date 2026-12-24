import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { CheckCircle2, Lock } from 'lucide-react'
import Button from '../components/ui/Button.jsx'
import { PinBoxes } from '../components/poses/PoseUnlock.jsx'
import { checkPinReset, completePinReset } from '../utils/poseUnlock.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'

// v1.7.1 item 6: the page the "Forgot PIN?" email opens. The one-time token
// is in the #fragment (#t=...). The photographer has to be signed in (the
// route sends them to sign in first and back here); the database checks the
// token belongs to their account.

export const AFTER_LOGIN_KEY = 'fv-after-login'

function tokenFrom(hash) {
  const m = /[#&]t=([0-9a-f]{20,})/i.exec(hash || '')
  return m ? m[1] : ''
}

function Heading({ icon, title, text, tint }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, textAlign: 'center' }}>
      <div style={{ width: 44, height: 44, borderRadius: 22, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--surface-raised)', color: tint || 'var(--text-muted)', marginBottom: 4 }}>{icon}</div>
      <h1 className="text-lg font-semibold" style={{ color: 'var(--text)', margin: 0 }}>{title}</h1>
      {text && <p className="text-sm" style={{ color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5 }}>{text}</p>}
    </div>
  )
}

export default function PosePinReset() {
  const { hash } = useLocation()
  const [token] = useState(() => tokenFrom(hash))
  const [pin, setPin] = useState('')
  const [again, setAgain] = useState('')
  const [message, setMessage] = useState(null)
  const [busy, setBusy] = useState(false)
  // checking -> form (link is good) | bad (expired, used, someone else's) -> done
  const [phase, setPhase] = useState(token ? 'checking' : 'bad')
  useDocumentTitle('Choose a new pose PIN')

  // Signed in and back here: the "go back after sign-in" note has done its job.
  useEffect(() => { try { sessionStorage.removeItem(AFTER_LOGIN_KEY) } catch { /* storage blocked */ } }, [])

  // Look at the link before asking for a PIN, so a dead link says so at once.
  useEffect(() => {
    if (!token) return undefined
    let cancelled = false
    checkPinReset(token).then(ok => { if (!cancelled) setPhase(ok ? 'form' : 'bad') })
    return () => { cancelled = true }
  }, [token])

  async function save() {
    if (pin.length !== 6) { setMessage('Choose 6 digits.'); return }
    if (pin !== again) { setMessage('The two PINs don’t match.'); return }
    setBusy(true)
    setMessage(null)
    try {
      const r = await completePinReset(token, pin)
      if (r.ok) setPhase('done')
      else if (r.error === 'bad_link') setPhase('bad')
      else setMessage('Choose 6 digits.')
    } catch (err) {
      setMessage(err.message || 'Could not save the PIN, please try again.')
    } finally {
      setBusy(false)
    }
  }

  const card = { maxWidth: 400, margin: '48px auto', padding: 28, borderRadius: 16, background: 'var(--surface)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 20 }
  const label = { color: 'var(--text-secondary)', margin: '0 0 6px' }

  if (phase === 'checking') {
    return (
      <div style={card} data-testid="pose-reset-checking">
        <Heading icon={<Lock size={20} />} title="Checking your link" text="One moment…" />
      </div>
    )
  }

  if (phase === 'done') {
    return (
      <div style={card} data-testid="pose-reset-done">
        <Heading icon={<CheckCircle2 size={22} />} tint="var(--success, #16a34a)" title="New PIN saved"
          text="Your locked folders are open for the next 10 minutes. After that, use the new PIN." />
        <Link to="/pose-library"><Button className="w-full">Go to the Pose Library</Button></Link>
      </div>
    )
  }

  if (phase === 'bad') {
    return (
      <div style={card} data-testid="pose-reset-bad">
        <Heading icon={<Lock size={20} />} title="This link doesn’t work"
          text="It may have expired (they last 1 hour), been used already, or belong to a different account. Open a locked folder and choose Forgot PIN? to get a new one." />
        <Link to="/pose-library"><Button variant="secondary" className="w-full">Go to the Pose Library</Button></Link>
      </div>
    )
  }

  return (
    <form style={card} onSubmit={e => { e.preventDefault(); save() }} data-testid="pose-reset-form">
      <Heading icon={<Lock size={20} />} title="Choose a new pose PIN" text="Six digits. It replaces your old PIN right away." />
      <div>
        <p className="text-xs font-semibold" style={label}>New PIN</p>
        <PinBoxes value={pin} onChange={setPin} autoFocus label="New PIN" testId="pose-pin-new" disabled={busy} />
      </div>
      <div>
        <p className="text-xs font-semibold" style={label}>Repeat PIN</p>
        <PinBoxes value={again} onChange={setAgain} label="Repeat PIN" testId="pose-pin-repeat" disabled={busy} invalid={again.length === 6 && again !== pin} />
      </div>
      {message && <p role="alert" className="text-sm" style={{ color: 'var(--danger)', margin: 0 }}>{message}</p>}
      <Button type="submit" disabled={busy || pin.length !== 6 || again.length !== 6} className="w-full">{busy ? 'Saving…' : 'Save new PIN'}</Button>
    </form>
  )
}
