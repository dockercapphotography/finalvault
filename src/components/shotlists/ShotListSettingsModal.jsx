import { useState } from 'react'
import Modal from '../ui/Modal.jsx'
import Button from '../ui/Button.jsx'
import Input from '../ui/Input.jsx'
import Toggle from '../ui/Toggle.jsx'

// Shot list settings: what clients can do on the list's page, the note shown
// at the top, the switches to lock the list or turn its link off, and an
// optional access code (sql/138). Saves everything at once.

// Codes people can read out and type: no 0/O or 1/I/L.
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
function makeAccessCode(length = 6) {
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  return Array.from(bytes, b => CODE_LETTERS[b % CODE_LETTERS.length]).join('')
}
export default function ShotListSettingsModal({ list, onSave, onClose }) {
  const [form, setForm] = useState(() => ({
    intro_note: list.intro_note || '',
    allow_favorites: list.allow_favorites,
    allow_comments: list.allow_comments,
    allow_uploads: list.allow_uploads,
    require_upload_approval: list.require_upload_approval,
    max_uploads_per_viewer: String(list.max_uploads_per_viewer),
    is_locked: list.is_locked,
    is_active: list.is_active,
    require_access_code: !!list.require_access_code,
    access_code: list.access_code || '',
  }))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const set = key => value => setForm(f => ({ ...f, [key]: value }))
  const maxUploads = Number(form.max_uploads_per_viewer)
  const maxUploadsError = form.allow_uploads && (!Number.isInteger(maxUploads) || maxUploads < 1 || maxUploads > 100)
    ? 'Enter a number from 1 to 100.' : ''
  const code = form.access_code.trim()
  const codeError = form.require_access_code && (code.length < 4 || code.length > 40)
    ? 'Use 4 to 40 characters.' : ''

  function setRequireCode(on) {
    setForm(f => ({ ...f, require_access_code: on, access_code: on && !f.access_code.trim() ? makeAccessCode() : f.access_code }))
  }

  async function handleSave() {
    if (maxUploadsError || codeError) return
    setSaving(true)
    setError('')
    try {
      await onSave({
        intro_note: form.intro_note.trim() || null,
        allow_favorites: form.allow_favorites,
        allow_comments: form.allow_comments,
        allow_uploads: form.allow_uploads,
        require_upload_approval: form.require_upload_approval,
        ...(form.allow_uploads ? { max_uploads_per_viewer: maxUploads } : {}),
        is_locked: form.is_locked,
        is_active: form.is_active,
        require_access_code: form.require_access_code,
        // Kept when the switch is turned off, so turning it back on reuses it.
        access_code: code || null,
      })
    } catch (err) {
      setError(err.message || 'Couldn’t save the settings.')
      setSaving(false)
    }
  }

  return (
    <Modal title="Shot list settings" onClose={onClose} size="md">
      <div className="space-y-5" data-testid="shot-list-settings">
        <Input type="textarea" label="Note to clients" value={form.intro_note} onChange={set('intro_note')}
          placeholder="Anything they should know before picking poses" hint="Shown at the top of the shot list." />

        <div className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Clients can</p>
          <Toggle checked={form.allow_favorites} onChange={set('allow_favorites')} label="Favorite poses"
            description="Everyone on the list sees who favorited what." testId="shot-list-allow-favorites" />
          <Toggle checked={form.allow_comments} onChange={set('allow_comments')} label="Comment on poses"
            testId="shot-list-allow-comments" />
          <Toggle checked={form.allow_uploads} onChange={set('allow_uploads')} label="Add their own reference photos"
            testId="shot-list-allow-uploads" />
          {form.allow_uploads && (
            <div className="pl-11 space-y-3">
              <Toggle checked={form.require_upload_approval} onChange={set('require_upload_approval')}
                label="Approve uploads before others see them" testId="shot-list-require-approval" />
              <div style={{ maxWidth: 200 }}>
                <Input type="number" label="Uploads per person" value={form.max_uploads_per_viewer}
                  onChange={set('max_uploads_per_viewer')} error={maxUploadsError} />
              </div>
            </div>
          )}
        </div>

        <div className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Access</p>
          <Toggle checked={form.is_locked} onChange={set('is_locked')} label="Lock the list"
            description="Clients can still view it, but can't favorite, comment or upload." testId="shot-list-locked" />
          <Toggle checked={form.is_active} onChange={set('is_active')} label="Link is on"
            description="Turn off to stop anyone opening the shot list." testId="shot-list-active" />
          <Toggle checked={form.require_access_code} onChange={setRequireCode} label="Require an access code"
            description="People need the code as well as the link. Anyone who already joined stays in." testId="shot-list-require-code" />
          {form.require_access_code && (
            <div className="pl-11 flex items-end gap-2">
              <div style={{ maxWidth: 220, flex: 1 }}>
                <Input label="Access code" value={form.access_code} onChange={set('access_code')} error={codeError} placeholder="The code clients type"
                  hint="Not case-sensitive." />
              </div>
              <Button variant="secondary" onClick={() => set('access_code')(makeAccessCode())}>New code</Button>
            </div>
          )}
        </div>

        {error && <p className="text-sm" style={{ color: 'var(--danger)' }}>{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={handleSave} disabled={saving || !!maxUploadsError || !!codeError}>{saving ? 'Saving…' : 'Save'}</Button>
        </div>
      </div>
    </Modal>
  )
}
