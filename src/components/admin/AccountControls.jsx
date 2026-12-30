import { useState } from 'react'
import { Ban, RotateCcw, Trash2, AlertTriangle } from 'lucide-react'
import Modal from '../ui/Modal.jsx'
import Button from '../ui/Button.jsx'
import { formatBytes, formatDate } from '../../utils/formatters.js'
import { isDisabled, isTestAccount, setAccountDisabled, deleteAccount } from '../../utils/adminAccountsApi.js'

// One user's account line on the Admin > Users tab (v1.7.2): email, sign-in
// state, and Disable / Enable / Delete. Admins and your own account get no
// buttons. Delete is only offered for a disabled account.
export default function AccountControls({ person, account, isSelf, galleries, bytes, onChanged, onDeleted, onToast }) {
  const [modal, setModal] = useState(null) // 'disable' | 'delete'
  const [busy, setBusy] = useState(false)
  const disabled = isDisabled(account)
  const name = person.display_name || account.email
  const canAct = !person.is_admin && !isSelf

  async function setDisabled(next) {
    setBusy(true)
    try {
      const bannedUntil = await setAccountDisabled(person.id, next)
      onChanged(person.id, { banned_until: bannedUntil })
      onToast(next ? `${name} is disabled` : `${name} can sign in again`, 'success')
      setModal(null)
    } catch (err) {
      onToast(err.message || 'Could not change the account', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex items-center justify-between gap-2 flex-wrap" data-testid={`admin-account-${person.id}`}>
      <p className="text-xs min-w-0 break-all" style={{ color: 'var(--text-muted)' }}>
        <span data-testid="admin-account-email">{account.email}</span>
        {' · '}
        {account.last_sign_in_at ? `Last sign-in ${formatDate(account.last_sign_in_at)}` : 'Never signed in'}
        {!account.email_confirmed && ' · Email not confirmed'}
        {disabled && <span style={{ color: 'var(--danger)' }}> · Disabled</span>}
      </p>
      {canAct && (
        <div className="flex items-center gap-2 shrink-0">
          {disabled ? (
            <button type="button" onClick={() => setDisabled(false)} disabled={busy}
              data-testid="admin-account-enable"
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium"
              style={{ background: 'var(--surface-raised)', color: 'var(--text)', cursor: busy ? 'not-allowed' : 'pointer', border: 'none' }}>
              <RotateCcw size={11} /> Enable
            </button>
          ) : (
            <button type="button" onClick={() => setModal('disable')}
              data-testid="admin-account-disable"
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium"
              style={{ background: 'var(--surface-raised)', color: 'var(--text)', cursor: 'pointer', border: 'none' }}>
              <Ban size={11} /> Disable
            </button>
          )}
          {disabled && (
            <button type="button" onClick={() => setModal('delete')}
              data-testid="admin-account-delete"
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium"
              style={{ background: 'var(--danger-subtle)', color: 'var(--danger)', cursor: 'pointer', border: 'none' }}>
              <Trash2 size={11} /> Delete
            </button>
          )}
        </div>
      )}

      {modal === 'disable' && (
        <Modal title={`Disable ${name}?`} onClose={() => !busy && setModal(null)} size="sm">
          <div className="space-y-4" data-testid="admin-disable-modal">
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              They won't be able to sign in. Everything they have stays, and you can enable them again at any time.
              If they are signed in right now, they lose access within about an hour.
            </p>
            <TestAccountWarning account={account} />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setModal(null)} disabled={busy}>Cancel</Button>
              <Button onClick={() => setDisabled(true)} disabled={busy}>{busy ? 'Disabling…' : 'Disable'}</Button>
            </div>
          </div>
        </Modal>
      )}

      {modal === 'delete' && (
        <DeleteModal
          person={person} account={account} name={name} galleries={galleries} bytes={bytes}
          onClose={() => setModal(null)}
          onDeleted={() => { setModal(null); onDeleted(person.id); onToast(`${name} was deleted`, 'success') }}
        />
      )}
    </div>
  )
}

function TestAccountWarning({ account }) {
  if (!isTestAccount(account)) return null
  return (
    <p className="flex items-start gap-2 text-xs rounded-lg p-3" data-testid="admin-test-account-warning"
      style={{ background: 'var(--warning-subtle)', color: 'var(--warning)' }}>
      <AlertTriangle size={14} className="shrink-0 mt-0.5" />
      This looks like a test account. Your Playwright tests sign in with it, so they will fail while it is disabled or deleted.
    </p>
  )
}

function DeleteModal({ person, account, name, galleries, bytes, onClose, onDeleted }) {
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [files, setFiles] = useState(0)
  const [error, setError] = useState('')
  const matches = typed.trim().toLowerCase() === (account.email || '').toLowerCase() && !!account.email

  async function run() {
    setBusy(true)
    setError('')
    try {
      await deleteAccount(person.id, typed.trim(), setFiles)
      onDeleted()
    } catch (err) {
      setError(err.message || 'Could not delete the account')
      setBusy(false)
    }
  }

  const facts = [
    `${galleries || 0} ${galleries === 1 ? 'gallery' : 'galleries'}`,
    `${account.clients || 0} ${account.clients === 1 ? 'client' : 'clients'}`,
    `${account.sessions || 0} ${account.sessions === 1 ? 'session' : 'sessions'}`,
    formatBytes(bytes || 0).replace(' ', '\u00a0'),
  ].join(', ')

  return (
    <Modal title={`Delete ${name}?`} onClose={() => !busy && onClose()} closable={!busy} size="sm">
      <div className="space-y-4" data-testid="admin-delete-modal">
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          This permanently deletes the account and everything in it: {facts}. Their files are removed from storage.
          This can't be undone.
        </p>
        <TestAccountWarning account={account} />
        <div>
          <label htmlFor="admin-delete-email" className="text-xs font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>
            Type <span className="font-mono" style={{ color: 'var(--text)' }}>{account.email}</span> to confirm
          </label>
          <input
            id="admin-delete-email" type="text" value={typed} disabled={busy} autoComplete="off"
            onChange={e => setTyped(e.target.value)}
            data-testid="admin-delete-email-input"
            className="w-full rounded-lg px-3 py-2 text-sm"
            style={{ background: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--text)', outline: 'none' }}
          />
        </div>
        {busy && (
          <p className="text-xs" style={{ color: 'var(--text-muted)' }} data-testid="admin-delete-progress">
            Deleting… {files > 0 ? `${files} files removed so far` : ''}
          </p>
        )}
        {error && (
          <p className="text-xs rounded-lg p-3" role="alert" data-testid="admin-delete-error"
            style={{ background: 'var(--danger-subtle)', color: 'var(--danger)' }}>{error}</p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="danger" onClick={run} disabled={!matches || busy}>
            {busy ? 'Deleting…' : 'Delete account'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
