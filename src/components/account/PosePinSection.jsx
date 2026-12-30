import { useCallback, useEffect, useState } from 'react'
import SettingsSection from '../ui/SettingsSection.jsx'
import Button from '../ui/Button.jsx'
import PinDialog, { ChangePinDialog, RemovePinDialog } from '../poses/PoseUnlock.jsx'
import { getPinStatus } from '../../utils/poseUnlock.js'

// v1.7.1 item 6: the Account page row for the pose PIN. Set one (or change or
// remove it) here; the first lock in the Pose Library also asks for one.
export default function PosePinSection() {
  const [status, setStatus] = useState(null) // { has_pin, locked_folders, pin_email } once loaded
  const [dialog, setDialog] = useState(null) // 'set' | 'change' | 'remove'
  const [msg, setMsg] = useState(null)

  const refresh = useCallback(() => {
    getPinStatus().then(setStatus).catch(() => setStatus({ has_pin: false, error: true }))
  }, [])
  useEffect(() => {
    let cancelled = false
    getPinStatus().then(s => { if (!cancelled) setStatus(s) }).catch(() => { if (!cancelled) setStatus({ has_pin: false, error: true }) })
    return () => { cancelled = true }
  }, [])

  const has = !!status?.has_pin
  return (
    <SettingsSection title="Pose PIN" description="A 6-digit PIN that guards locked pose folders and locked galleries. It is separate from your password.">
      <div className="px-5 py-4 flex flex-col gap-3" style={{ background: 'var(--surface)' }} data-testid="pose-pin-section">
        {!status && <p className="text-sm" style={{ color: 'var(--text-muted)', margin: 0 }}>Loading…</p>}
        {status?.error && <p className="text-sm" style={{ color: 'var(--danger)', margin: 0 }}>Could not load your PIN settings.</p>}
        {status && !status.error && !has && (
          <>
            <p className="text-sm" style={{ color: 'var(--text-secondary)', margin: 0 }}>No PIN set yet. You will be asked to choose one the first time you lock a pose folder or a gallery, or you can set it now.</p>
            <Button variant="secondary" onClick={() => setDialog('set')}>Set a PIN</Button>
          </>
        )}
        {status && !status.error && has && (
          <>
            <p className="text-sm" style={{ color: 'var(--text-secondary)', margin: 0 }}>
              Your PIN is set.{status.pin_email ? ` Reset links go to ${status.pin_email}.` : ''}
              {status.locked_folders > 0 ? ` ${status.locked_folders} locked ${status.locked_folders === 1 ? 'folder' : 'folders'}.` : ''}
              {status.locked_galleries > 0 ? ` ${status.locked_galleries} locked ${status.locked_galleries === 1 ? 'gallery' : 'galleries'}.` : ''}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setDialog('change')}>Change PIN</Button>
              <Button variant="danger" onClick={() => setDialog('remove')}>Remove PIN</Button>
            </div>
          </>
        )}
        {msg && <p className="text-sm" style={{ color: 'var(--success)', margin: 0 }} data-testid="pose-pin-section-msg">{msg}</p>}
      </div>
      {dialog === 'set' && (
        <PinDialog mode="set" title="Set your pose PIN" onClose={() => setDialog(null)}
          onDone={() => { setMsg('PIN saved.'); refresh() }} />
      )}
      {dialog === 'change' && (
        <ChangePinDialog onClose={() => setDialog(null)} onDone={() => { setMsg('PIN changed.'); refresh() }} />
      )}
      {dialog === 'remove' && (
        <RemovePinDialog lockedFolders={status?.locked_folders || 0} lockedGalleries={status?.locked_galleries || 0} onClose={() => setDialog(null)}
          onDone={() => { setMsg('PIN removed. Your folders and galleries are no longer locked.'); refresh() }} />
      )}
    </SettingsSection>
  )
}
