import { useCallback, useEffect, useRef, useState } from 'react'
import { Lock, LockOpen, Mail } from 'lucide-react'
import Modal from '../ui/Modal.jsx'
import Button from '../ui/Button.jsx'
import { usePoseUnlock } from '../../hooks/usePoseUnlock.js'
import { unlockWithPin, savePin, removePin, extendUnlock, lockNow, requestPinReset, getAccountEmail } from '../../utils/poseUnlock.js'

// v1.7.1 item 6: the pose PIN screens. One 6-digit PIN for the whole account;
// after the right PIN, locked folders are open for 10 idle minutes.

function waitText(seconds) {
  const m = Math.max(1, Math.ceil((seconds || 300) / 60))
  return `Too many wrong PINs. Try again in ${m} minute${m === 1 ? '' : 's'}.`
}

// Six boxes over one real input (so phones show the number pad and paste works).
// A plain text field, not a password field, so the browser does not offer to
// fill in saved passwords; the boxes only ever show dots.
export function PinBoxes({ value, onChange, onComplete, invalid = false, disabled = false, autoFocus = false, label = 'PIN', testId = 'pose-pin-input' }) {
  const ref = useRef(null)
  const [focused, setFocused] = useState(false)
  useEffect(() => { if (autoFocus) ref.current?.focus() }, [autoFocus])
  // The field is switched off while a PIN is being checked, and the browser
  // drops the cursor when that happens. Put it back when the field is on again.
  const hadFocus = useRef(false)
  useEffect(() => {
    if (focused) hadFocus.current = true
  }, [focused])
  useEffect(() => {
    if (!disabled && hadFocus.current) ref.current?.focus()
  }, [disabled])
  function handle(e) {
    const v = e.target.value.replace(/\D/g, '').slice(0, 6)
    onChange(v)
    if (v.length === 6 && onComplete) onComplete(v)
  }
  // The box that takes the next digit (the last one once all six are in).
  const active = Math.min(value.length, 5)
  return (
    <div className="relative" onClick={() => ref.current?.focus()} style={{ cursor: 'text' }}>
      <style>{'@keyframes fv-pin-caret{0%,49%{opacity:1}50%,100%{opacity:0}}'}</style>
      <div className="flex gap-2" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => {
          const here = focused && !disabled && i === active
          return (
            <div key={i} className="flex-1 flex items-center justify-center rounded-lg text-lg font-semibold"
              style={{
                height: 46, background: 'var(--surface)', color: 'var(--text)',
                border: `1.5px solid ${invalid ? 'var(--danger)' : here ? 'var(--accent)' : i < value.length ? 'var(--accent)' : 'var(--border-strong)'}`,
                boxShadow: here && !invalid ? '0 0 0 3px rgba(var(--tint, 99,102,241),0.25)' : 'none',
              }}>
              {i < value.length
                ? '\u2022'
                : here && value.length < 6
                  ? <span style={{ width: 2, height: 22, background: 'var(--text)', animation: 'fv-pin-caret 1s step-end infinite' }} />
                  : ''}
            </div>
          )
        })}
      </div>
      <input ref={ref} type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
        name="fv-pose-pin-digits" data-lpignore="true" data-1p-ignore="true" data-form-type="other"
        value={value} onChange={handle} disabled={disabled} aria-label={label} data-testid={testId}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        maxLength={6}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, fontSize: 16, cursor: 'text' }} />
    </div>
  )
}

// "Forgot PIN?": sends the reset link as soon as it is opened.
function ForgotPin({ onBack }) {
  const [state, setState] = useState({ phase: 'sending' })
  const started = useRef(false)
  const send = useCallback(async () => {
    setState({ phase: 'sending' })
    try {
      const r = await requestPinReset()
      setState({ phase: 'sent', email: r.email })
    } catch (err) {
      setState({ phase: 'error', message: err.message || "The email couldn't be sent." })
    }
  }, [])
  useEffect(() => {
    if (started.current) return
    started.current = true
    send()
  }, [send])
  return (
    <div className="flex flex-col gap-3 text-center" data-testid="pose-forgot-pin">
      <div className="mx-auto w-10 h-10 rounded-full flex items-center justify-center" style={{ background: 'var(--surface-raised)', color: 'var(--text-muted)' }}>
        <Mail size={18} />
      </div>
      {state.phase === 'sending' && <p className="text-sm" style={{ color: 'var(--text-secondary)', margin: 0 }}>Sending your reset link…</p>}
      {state.phase === 'sent' && (
        <div data-testid="pose-forgot-sent">
          <p className="text-sm font-semibold" style={{ color: 'var(--text)', margin: 0 }}>Check your email</p>
          <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)', margin: 0 }}>
            We sent a reset link to {state.email}. It works for 1 hour. Open it, sign in if asked, and choose a new PIN.
          </p>
        </div>
      )}
      {state.phase === 'error' && <p role="alert" className="text-sm" style={{ color: 'var(--danger)', margin: 0 }} data-testid="pose-forgot-error">{state.message}</p>}
      <div className="flex justify-center gap-2">
        <Button variant="secondary" onClick={onBack}>Back</Button>
        {state.phase !== 'sending' && <Button variant="secondary" onClick={send}>{state.phase === 'sent' ? 'Send again' : 'Try again'}</Button>}
      </div>
    </div>
  )
}

// Ask for the PIN. Used on the locked folder page and inside PinDialog.
export function PinEntry({ onUnlocked, submitLabel = 'Unlock', autoFocus = true }) {
  const [forgot, setForgot] = useState(false)
  const [pin, setPin] = useState('')
  const [message, setMessage] = useState(null)
  const [busy, setBusy] = useState(false)
  const [waiting, setWaiting] = useState(false)

  async function submit(value = pin) {
    if (busy || value.length !== 6) return
    setBusy(true)
    setMessage(null)
    try {
      const r = await unlockWithPin(value)
      if (r.ok) { onUnlocked?.(); return }
      setPin('')
      if (r.error === 'wait') { setWaiting(true); setMessage(waitText(r.wait_seconds)) }
      else if (r.error === 'wrong_pin') setMessage(`That PIN isn’t right. ${r.tries_left} ${r.tries_left === 1 ? 'try' : 'tries'} left.`)
      else if (r.error === 'no_pin') setMessage('No pose PIN has been set yet.')
      else setMessage('Enter the 6 digits of your pose PIN.')
    } catch (err) {
      setPin('')
      setMessage(err.message || 'Could not check the PIN, please try again.')
    } finally {
      setBusy(false)
    }
  }

  if (forgot) return <ForgotPin onBack={() => setForgot(false)} />
  return (
    <form onSubmit={e => { e.preventDefault(); submit() }} className="flex flex-col gap-3" data-testid="pose-pin-entry">
      <PinBoxes value={pin} onChange={setPin} onComplete={submit} invalid={!!message} disabled={busy || waiting} autoFocus={autoFocus} />
      {message && <p role="alert" className="text-sm" style={{ color: 'var(--danger)', margin: 0 }} data-testid="pose-pin-message">{message}</p>}
      <Button type="submit" disabled={busy || waiting || pin.length !== 6} className="w-full">{busy ? 'Checking…' : submitLabel}</Button>
      <div className="text-center">
        <button type="button" onClick={() => setForgot(true)} data-testid="pose-forgot-link"
          className="text-sm font-semibold" style={{ background: 'none', border: 'none', color: 'var(--accent-ink, var(--accent))', cursor: 'pointer', padding: 0 }}>
          Forgot PIN?
        </button>
      </div>
    </form>
  )
}

// mode 'set': choose a PIN (first lock) or change it (pass hasPin).
// mode 'enter': unlock. onDone() runs after success, then the dialog closes.
export default function PinDialog({ mode, title, description, submitLabel = 'Unlock for 10 minutes', onClose, onDone }) {
  const [pin, setPin] = useState('')
  const [again, setAgain] = useState('')
  const [message, setMessage] = useState(null)
  const [busy, setBusy] = useState(false)
  const [email, setEmail] = useState('')
  useEffect(() => {
    if (mode !== 'set') return undefined
    let cancelled = false
    getAccountEmail().then(e => { if (!cancelled) setEmail(e) }).catch(() => {})
    return () => { cancelled = true }
  }, [mode])

  async function save() {
    if (pin.length !== 6) { setMessage('Choose 6 digits.'); return }
    if (pin !== again) { setMessage('The two PINs don’t match.'); return }
    setBusy(true)
    setMessage(null)
    try {
      const r = await savePin(pin)
      if (!r.ok) { setMessage('Choose 6 digits.'); return }
      onDone?.()
      onClose()
    } catch (err) {
      setMessage(err.message || 'Could not save the PIN, please try again.')
    } finally {
      setBusy(false)
    }
  }

  if (mode === 'enter') {
    return (
      <Modal title={title || 'Enter your pose PIN'} onClose={onClose} size="sm">
        <div className="flex flex-col gap-4">
          {description && <p className="text-sm" style={{ color: 'var(--text-secondary)', margin: 0 }}>{description}</p>}
          <PinEntry submitLabel={submitLabel} onUnlocked={() => { onDone?.(); onClose() }} />
        </div>
      </Modal>
    )
  }
  return (
    <Modal title={title || 'Choose a pose PIN'} onClose={onClose} size="sm">
      <form className="flex flex-col gap-4" onSubmit={e => { e.preventDefault(); save() }} data-testid="pose-pin-set">
        {description && <p className="text-sm" style={{ color: 'var(--text-secondary)', margin: 0 }}>{description}</p>}
        <p className="text-sm" style={{ color: 'var(--text-secondary)', margin: 0 }}>
          This PIN is separate from your password, so if your password ever leaks, locked poses stay hidden.
          {email && ` If you forget it, we’ll email a reset link to ${email}.`}
        </p>
        <div>
          <p className="text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>New PIN</p>
          <PinBoxes value={pin} onChange={setPin} autoFocus label="New PIN" testId="pose-pin-new" disabled={busy} />
        </div>
        <div>
          <p className="text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>Repeat PIN</p>
          <PinBoxes value={again} onChange={setAgain} label="Repeat PIN" testId="pose-pin-repeat" disabled={busy} invalid={again.length === 6 && again !== pin} />
        </div>
        {message && <p role="alert" className="text-sm" style={{ color: 'var(--danger)', margin: 0 }}>{message}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy || pin.length !== 6 || again.length !== 6}>{busy ? 'Saving…' : 'Save PIN'}</Button>
        </div>
      </form>
    </Modal>
  )
}

// What a wrong PIN or a wait says, from the server's answer.
function pinProblem(r) {
  if (r.error === 'wait') return waitText(r.wait_seconds)
  if (r.error === 'wrong_pin') return `That PIN isn’t right. ${r.tries_left} ${r.tries_left === 1 ? 'try' : 'tries'} left.`
  if (r.error === 'no_pin') return 'No pose PIN has been set yet.'
  return 'Enter the 6 digits of your pose PIN.'
}

// Account page: change the PIN. Needs the current one.
export function ChangePinDialog({ onClose, onDone }) {
  const [oldPin, setOldPin] = useState('')
  const [pin, setPin] = useState('')
  const [again, setAgain] = useState('')
  const [message, setMessage] = useState(null)
  const [busy, setBusy] = useState(false)

  async function save() {
    if (pin !== again) { setMessage('The two new PINs don’t match.'); return }
    setBusy(true)
    setMessage(null)
    try {
      const r = await savePin(pin, oldPin)
      if (r.ok) { onDone?.(); onClose(); return }
      setOldPin('')
      setMessage(r.error === 'bad_format' ? 'Choose 6 digits.' : pinProblem(r))
    } catch (err) {
      setMessage(err.message || 'Could not change the PIN, please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Change your pose PIN" onClose={onClose} size="sm">
      <form className="flex flex-col gap-4" onSubmit={e => { e.preventDefault(); save() }} data-testid="pose-pin-change">
        <div>
          <p className="text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>Current PIN</p>
          <PinBoxes value={oldPin} onChange={setOldPin} autoFocus label="Current PIN" testId="pose-pin-old" disabled={busy} invalid={!!message && oldPin.length === 0} />
        </div>
        <div>
          <p className="text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>New PIN</p>
          <PinBoxes value={pin} onChange={setPin} label="New PIN" testId="pose-pin-new" disabled={busy} />
        </div>
        <div>
          <p className="text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>Repeat new PIN</p>
          <PinBoxes value={again} onChange={setAgain} label="Repeat new PIN" testId="pose-pin-repeat" disabled={busy} invalid={again.length === 6 && again !== pin} />
        </div>
        {message && <p role="alert" className="text-sm" style={{ color: 'var(--danger)', margin: 0 }} data-testid="pose-pin-message">{message}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy || oldPin.length !== 6 || pin.length !== 6 || again.length !== 6}>{busy ? 'Saving…' : 'Change PIN'}</Button>
        </div>
      </form>
    </Modal>
  )
}

// Account page: remove the PIN. Needs the PIN, then every locked folder is
// unlocked for good. lockedFolders is the count shown in the warning.
export function RemovePinDialog({ lockedFolders = 0, lockedGalleries = 0, onClose, onDone }) {
  const [pin, setPin] = useState('')
  const [message, setMessage] = useState(null)
  const [busy, setBusy] = useState(false)

  async function remove() {
    setBusy(true)
    setMessage(null)
    try {
      const r = await removePin(pin)
      if (r.ok) { onDone?.(r); onClose(); return }
      setPin('')
      setMessage(pinProblem(r))
    } catch (err) {
      setPin('')
      setMessage(err.message || 'Could not remove the PIN, please try again.')
    } finally {
      setBusy(false)
    }
  }

  const parts = []
  if (lockedFolders > 0) parts.push(lockedFolders === 1 ? '1 locked pose folder' : `${lockedFolders} locked pose folders`)
  if (lockedGalleries > 0) parts.push(lockedGalleries === 1 ? '1 locked gallery' : `${lockedGalleries} locked galleries`)
  const what = parts.length > 0
    ? `This unlocks ${parts.join(' and ')} for good, and deletes your PIN.`
    : 'This deletes your PIN.'
  return (
    <Modal title="Remove your pose PIN" onClose={onClose} size="sm">
      <form className="flex flex-col gap-4" onSubmit={e => { e.preventDefault(); if (pin.length === 6) remove() }} data-testid="pose-pin-remove">
        <p className="text-sm" style={{ color: 'var(--text-secondary)', margin: 0 }}>
          {what} Anyone who can sign in to your account will be able to see them. You can set a new PIN and lock things again any time.
        </p>
        <div>
          <p className="text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>Enter your PIN to confirm</p>
          <PinBoxes value={pin} onChange={setPin} onComplete={undefined} autoFocus label="PIN" testId="pose-pin-input" disabled={busy} invalid={!!message} />
        </div>
        {message && <p role="alert" className="text-sm" style={{ color: 'var(--danger)', margin: 0 }} data-testid="pose-pin-message">{message}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="danger" disabled={busy || pin.length !== 6}>{busy ? 'Removing…' : 'Remove PIN'}</Button>
        </div>
      </form>
    </Modal>
  )
}

function clock(ms) {
  const total = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

// Shown while unlocked: time left, and Lock now. Also keeps the unlock going
// while you are working (at most once a minute).
export function UnlockBar({ onLocked }) {
  const { unlocked, expiresAt } = usePoseUnlock()
  const [now, setNow] = useState(() => Date.now())
  const lastExtend = useRef(0)
  useEffect(() => {
    if (!unlocked) return undefined
    const tick = setInterval(() => setNow(Date.now()), 1000)
    function activity() {
      if (Date.now() - lastExtend.current < 60000) return
      lastExtend.current = Date.now()
      extendUnlock()
    }
    window.addEventListener('pointerdown', activity, { passive: true })
    window.addEventListener('keydown', activity)
    return () => {
      clearInterval(tick)
      window.removeEventListener('pointerdown', activity)
      window.removeEventListener('keydown', activity)
    }
  }, [unlocked])
  if (!unlocked) return null
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-sm" data-testid="pose-unlock-bar"
      style={{ background: 'var(--accent-subtle, var(--surface-raised))', border: '1px solid var(--border)', color: 'var(--text)' }}>
      <span className="flex items-center gap-2 min-w-0">
        <LockOpen size={15} className="shrink-0" />
        <span className="truncate">Locked folders and galleries unlocked · locks again in <strong>{clock((expiresAt || now) - now)}</strong></span>
      </span>
      <button type="button" onClick={async () => { await lockNow(); onLocked?.() }}
        className="shrink-0 font-semibold" style={{ background: 'none', border: 'none', color: 'var(--accent-ink, var(--accent))', cursor: 'pointer', padding: 0 }}>
        Lock now
      </button>
    </div>
  )
}

// What a locked gallery shows in place of its photos (v1.7.3).
export function LockedGalleryScreen({ name, onUnlocked }) {
  return (
    <div className="max-w-sm mx-auto text-center py-12 flex flex-col gap-4" data-testid="gallery-locked-screen">
      <div className="mx-auto w-12 h-12 rounded-full flex items-center justify-center" style={{ background: 'var(--surface-raised)', color: 'var(--text-muted)' }}>
        <Lock size={20} />
      </div>
      <div>
        <h2 className="text-base font-semibold" style={{ color: 'var(--text)', margin: 0 }}>This gallery is locked</h2>
        <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)', margin: 0 }}>Enter your PIN to open {name ? `“${name}”` : 'it'}.</p>
      </div>
      <div className="text-left"><PinEntry onUnlocked={onUnlocked} /></div>
    </div>
  )
}

// What a locked folder shows in place of its poses.
export function LockedFolderScreen({ name, onUnlocked }) {
  return (
    <div className="max-w-sm mx-auto text-center py-12 flex flex-col gap-4" data-testid="pose-locked-screen">
      <div className="mx-auto w-12 h-12 rounded-full flex items-center justify-center" style={{ background: 'var(--surface-raised)', color: 'var(--text-muted)' }}>
        <Lock size={20} />
      </div>
      <div>
        <h2 className="text-base font-semibold" style={{ color: 'var(--text)', margin: 0 }}>This folder is locked</h2>
        <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)', margin: 0 }}>Enter your pose PIN to open {name ? `“${name}”` : 'it'}.</p>
      </div>
      <div className="text-left"><PinEntry onUnlocked={onUnlocked} /></div>
    </div>
  )
}
