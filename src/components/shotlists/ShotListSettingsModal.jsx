import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Copy, Trash2 } from 'lucide-react'
import Modal from '../ui/Modal.jsx'
import Button from '../ui/Button.jsx'
import Input from '../ui/Input.jsx'
import Toggle from '../ui/Toggle.jsx'
import { useNewUi } from '../../hooks/useNewUi.js'
import { useScrollLock } from '../../hooks/useScrollLock.js'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import BottomSheet from '../layout/BottomSheet.jsx'

// Shot list settings: what clients can do on the list's page, the note shown
// at the top, the switches to lock the list or turn its link off, and an
// optional access code (sql/138). Saves everything at once.
//
// New UI (Dec 15 mockups): a side panel (the slide-up sheet on phones) grouped as
// Sharing (link, access code, lock), What clients can do, and the note for
// clients, with the client link's Copy and Delete shot list inside it.

// Desktop: a panel that slides in from the right over a dimmed page, and
// slides back out when closed. Phones: the app's slide-up BottomSheet, with
// the title at the top and Cancel / Save kept in view at the bottom.
//
// closeRef.current() closes it with the animation, then calls onClose.
function SettingsPanel({ title, onClose, footer, children, closeRef }) {
  const phone = useMediaQuery('(max-width: 767px)')
  const [visible, setVisible] = useState(false)
  const sheetRef = useRef(null)
  const closing = useRef(false)

  useScrollLock(!phone)
  useEffect(() => {
    if (phone) return
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true)))
    return () => cancelAnimationFrame(frame)
  }, [phone])

  function requestClose() {
    if (closing.current) return
    closing.current = true
    if (phone) { sheetRef.current ? sheetRef.current.close() : onClose(); return }
    setVisible(false)
    setTimeout(onClose, 250)
  }
  useEffect(() => {
    if (closeRef) closeRef.current = requestClose
    function onKey(e) { if (e.key === 'Escape') requestClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })

  const header = (
    <div className="flex items-center px-5 py-4 shrink-0" style={{ borderBottom: '1px solid var(--border)' }}>
      <h2 className="flex-1 text-base font-semibold" style={{ color: 'var(--text)', margin: 0 }}>{title}</h2>
      <button type="button" onClick={requestClose} aria-label="Close" className="flex items-center justify-center rounded-lg"
        style={{ width: 34, height: 34, background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}><X size={18} /></button>
    </div>
  )

  if (phone) {
    return (
      <BottomSheet ref={sheetRef} open onClose={onClose} maxHeight="92vh">
        <div role="dialog" aria-label={title} data-testid="shot-list-settings-panel">
          <div className="flex items-center px-5 pb-3" style={{ borderBottom: '1px solid var(--border)' }}>
            <h2 className="flex-1 text-base font-semibold" style={{ color: 'var(--text)', margin: 0 }}>{title}</h2>
          </div>
          <div className="px-4 py-4">{children}</div>
          <div className="flex gap-2 px-4 pt-3 [&>*]:flex-1" style={{ position: 'sticky', bottom: 0, background: 'var(--surface)', borderTop: '1px solid var(--border)', paddingBottom: 'calc(12px + env(safe-area-inset-bottom))' }}>{footer}</div>
        </div>
      </BottomSheet>
    )
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end"
      style={{ background: visible ? 'rgba(17,24,39,0.35)' : 'rgba(17,24,39,0)', transition: 'background 0.25s ease' }}
      onMouseDown={e => { if (e.target === e.currentTarget) requestClose() }}>
      <aside role="dialog" aria-label={title} data-testid="shot-list-settings-panel" className="flex flex-col w-[500px] max-w-full h-full shadow-xl"
        style={{ background: 'var(--surface)', borderLeft: '1px solid var(--border)', transform: visible ? 'translateX(0)' : 'translateX(100%)', transition: 'transform 0.25s cubic-bezier(0.32, 0.72, 0, 1)' }}>
        {header}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4" style={{ overscrollBehavior: 'contain' }}>{children}</div>
        <div className="flex justify-end gap-2 px-5 py-3.5 shrink-0" style={{ borderTop: '1px solid var(--border)' }}>{footer}</div>
      </aside>
    </div>,
    document.body,
  )
}

function Group({ title, children }) {
  return (
    <section className="rounded-xl px-4 py-1" style={{ border: '1px solid var(--border)' }}>
      <h3 className="text-xs font-bold uppercase" style={{ margin: '12px 0 6px', letterSpacing: '0.06em', color: 'var(--text-secondary)' }}>{title}</h3>
      <div className="space-y-3 pb-3">{children}</div>
    </section>
  )
}

// Codes people can read out and type: no 0/O or 1/I/L.
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
function makeAccessCode(length = 6) {
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  return Array.from(bytes, b => CODE_LETTERS[b % CODE_LETTERS.length]).join('')
}
export default function ShotListSettingsModal({ list, onSave, onClose, shareUrl, onDelete }) {
  const newUi = useNewUi()
  const [linkCopied, setLinkCopied] = useState(false)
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
  const closeRef = useRef(null)
  // The New UI panel closes itself with its animation; the old modal is
  // closed by onSave (or onClose) in the card.
  const close = () => (newUi && closeRef.current ? closeRef.current() : onClose())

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
      if (newUi) close()
    } catch (err) {
      setError(err.message || 'Couldn’t save the settings.')
      setSaving(false)
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl)
      setLinkCopied(true)
      setTimeout(() => setLinkCopied(false), 2000)
    } catch {
      window.prompt('Copy this link:', shareUrl)
    }
  }

  const noteField = (
    <Input type="textarea" label={newUi ? undefined : 'Note to clients'} value={form.intro_note} onChange={set('intro_note')}
      placeholder="Anything they should know before picking poses" hint="Shown at the top of the shot list." />
  )
  const clientsCan = (
    <>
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
    </>
  )
  const linkToggle = (
    <Toggle checked={form.is_active} onChange={set('is_active')} label="Link is on"
      description="Turn off to stop anyone opening the shot list." testId="shot-list-active" />
  )
  const codeToggle = (
    <>
      <Toggle checked={form.require_access_code} onChange={setRequireCode} label="Require an access code"
        description="People need the code as well as the link. Anyone who already joined stays in." testId="shot-list-require-code" />
      {form.require_access_code && (
        <div className="pl-11 space-y-1.5" style={{ maxWidth: 360 }}>
          <label className="text-sm font-medium" style={{ color: 'var(--text)' }}>Access code</label>
          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0">
              <Input value={form.access_code} onChange={set('access_code')} placeholder="The code clients type" />
            </div>
            <Button variant="secondary" onClick={() => set('access_code')(makeAccessCode())}>New code</Button>
          </div>
          <p className="text-xs" style={{ color: codeError ? 'var(--danger)' : 'var(--text-muted)', margin: 0 }}>{codeError || 'Not case-sensitive.'}</p>
        </div>
      )}
    </>
  )
  const lockToggle = (
    <Toggle checked={form.is_locked} onChange={set('is_locked')} label="Lock the list"
      description="Clients can still view it, but can't favorite, comment or upload." testId="shot-list-locked" />
  )
  const errorLine = error && <p className="text-sm" style={{ color: 'var(--danger)' }}>{error}</p>
  const buttons = (
    <>
      <Button variant="secondary" onClick={close} disabled={saving}>Cancel</Button>
      <Button onClick={handleSave} disabled={saving || !!maxUploadsError || !!codeError}>{saving ? 'Saving…' : 'Save'}</Button>
    </>
  )

  if (newUi) {
    return (
      <SettingsPanel title="Shot list settings" onClose={onClose} footer={buttons} closeRef={closeRef}>
        <div className="space-y-4" data-testid="shot-list-settings">
          <Group title="Sharing">
            {linkToggle}
            {form.is_active && shareUrl && (
              <div className="pl-11 flex items-center gap-2">
                <span className="flex-1 min-w-0 truncate text-xs rounded-lg px-2.5 py-2" style={{ background: 'var(--surface-raised)', color: 'var(--text-secondary)' }}>{shareUrl}</span>
                <Button variant="secondary" onClick={copyLink}><Copy size={13} className="mr-1 inline" />{linkCopied ? 'Copied' : 'Copy'}</Button>
              </div>
            )}
            {codeToggle}
            {lockToggle}
          </Group>
          <Group title="What clients can do">{clientsCan}</Group>
          <Group title="Note for clients">{noteField}</Group>
          {errorLine}
          {onDelete && (
            <div className="flex items-center justify-between gap-3 px-1 pt-1">
              <button type="button" onClick={onDelete} className="inline-flex items-center gap-1.5 text-sm"
                style={{ background: 'none', border: 'none', padding: 0, color: 'var(--danger)', cursor: 'pointer' }}>
                <Trash2 size={14} />Delete shot list
              </button>
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Your poses stay in the Pose Library</span>
            </div>
          )}
        </div>
      </SettingsPanel>
    )
  }

  return (
    <Modal title="Shot list settings" onClose={onClose} size="md">
      <div className="space-y-5" data-testid="shot-list-settings">
        {noteField}

        <div className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Clients can</p>
          {clientsCan}
        </div>

        <div className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Access</p>
          {lockToggle}
          {linkToggle}
          {codeToggle}
        </div>

        {errorLine}
        <div className="flex justify-end gap-2">
          {buttons}
        </div>
      </div>
    </Modal>
  )
}
