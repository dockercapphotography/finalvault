import { useState, useEffect } from 'react'
import SettingsSection from '../ui/SettingsSection.jsx'
import Toggle from '../ui/Toggle.jsx'
import { getEmailNotificationPreferences, updateEmailNotificationPreference } from '../../utils/push.js'

// Emails FinalVault sends the photographer (v1.5.17). Same row layout and
// optimistic toggle handling as BellNotificationsSection. Starts with the
// one worth switching off -- the "New review" email; more rows can be
// added here as columns land on email_notification_preferences (sql/094).
const EVENT_TYPES = [
  { key: 'testimonial', label: 'New review', desc: 'Email me when a client sends a review' },
]

export default function EmailNotificationsSection({ photographerId, onSaveState }) {
  const [preferences, setPreferences] = useState(null)
  const [prefBusy, setPrefBusy] = useState(null)
  const [error, setError] = useState('')
  const [delayMinutes, setDelayMinutes] = useState('10')

  useEffect(() => {
    if (!photographerId) return
    getEmailNotificationPreferences(photographerId).then(p => {
      setPreferences(p)
      setDelayMinutes(String(p.reply_email_delay_minutes ?? 10))
    }).catch(() => {})
  }, [photographerId])

  async function handleToggle(key, next) {
    if (prefBusy) return
    setPrefBusy(key)
    const previous = preferences
    setPreferences(p => ({ ...p, [key]: next }))
    try {
      await updateEmailNotificationPreference(photographerId, key, next)
      onSaveState?.('saved')
    } catch {
      setPreferences(previous)
      setError('Could not save that. Try again.')
      onSaveState?.('error')
    } finally {
      setPrefBusy(null)
    }
  }

  // How long to wait after the studio's last reply before the client gets
  // one email (sql/176). A plain number, saved on blur; kept between 1 and
  // 120, and anything that is not a number goes back to what was saved.
  async function handleDelayBlur() {
    const parsed = parseInt(delayMinutes, 10)
    const saved = preferences?.reply_email_delay_minutes ?? 10
    const value = Number.isFinite(parsed) ? Math.min(120, Math.max(1, parsed)) : saved
    setDelayMinutes(String(value))
    if (value === saved) return
    const previous = preferences
    setPreferences(p => ({ ...p, reply_email_delay_minutes: value }))
    try {
      await updateEmailNotificationPreference(photographerId, 'reply_email_delay_minutes', value)
      onSaveState?.('saved')
    } catch {
      setPreferences(previous)
      setDelayMinutes(String(saved))
      setError('Could not save that. Try again.')
      onSaveState?.('error')
    }
  }

  if (!preferences) return null

  return (
    <SettingsSection
      title="Email Notifications"
      description="Emails FinalVault sends you when something needs your attention.">
      {EVENT_TYPES.map((row, i) => (
        <div key={row.key} className="flex items-center justify-between px-5 py-4"
          style={{ borderTop: i > 0 ? '1px solid var(--border)' : 'none', borderBottom: 'none', background: 'var(--surface)' }}>
          <div>
            <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>{row.label}</p>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>{row.desc}</p>
          </div>
          <div style={{ opacity: prefBusy === row.key ? 0.5 : 1, pointerEvents: prefBusy === row.key ? 'none' : 'auto' }}>
            <Toggle checked={preferences[row.key]} onChange={next => handleToggle(row.key, next)} />
          </div>
        </div>
      ))}
      <div className="flex items-center justify-between px-5 py-4"
        style={{ borderTop: '1px solid var(--border)', borderBottom: 'none', background: 'var(--surface)' }}>
        <div>
          <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>Wait before emailing replies</p>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>After you reply in Messages, wait this long before your client gets an email, so a run of replies becomes one email</p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="number"
            min={1}
            max={120}
            aria-label="Minutes to wait before emailing replies"
            value={delayMinutes}
            onChange={e => setDelayMinutes(e.target.value)}
            onBlur={handleDelayBlur}
            className="text-sm text-right"
            style={{ width: 56, padding: '4px 6px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
          />
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>min</span>
        </div>
      </div>
      {error && <p className="text-xs mt-2 px-5" style={{ color: 'var(--error, var(--ink-red, #e5484d))' }}>{error}</p>}
    </SettingsSection>
  )
}
