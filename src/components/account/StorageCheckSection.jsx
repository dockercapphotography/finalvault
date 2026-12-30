import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, RefreshCw, Trash2 } from 'lucide-react'
import { supabase } from '../../supabaseClient.js'
import { runStorageCheck, summarize, deleteLeftovers, deletableTotals, GROUPS } from '../../utils/storageCheckApi.js'
import { formatBytes } from '../../utils/formatters.js'
import SettingsSection from '../ui/SettingsSection.jsx'
import Button from '../ui/Button.jsx'

// Admin report: gallery and folder-cover files in storage that nothing uses
// any more (deleted galleries, deleted photos, strays), by account. Reads
// only. A delete button is planned once these numbers have proven right.
// Runs when you press the button, not when the page opens: it reads the
// whole bucket.
export default function StorageCheckSection() {
  const [status, setStatus] = useState('idle') // idle | running | done | error
  const [scanned, setScanned] = useState(0)
  const [result, setResult] = useState(null)
  const [names, setNames] = useState({})
  const [error, setError] = useState('')
  const stopped = useRef(false)
  const [delStep, setDelStep] = useState('closed') // closed | confirm | deleting | done | error
  const [typed, setTyped] = useState('')
  const [deletedSoFar, setDeletedSoFar] = useState(0)
  const [delResult, setDelResult] = useState(null)
  const [delError, setDelError] = useState('')

  useEffect(() => () => { stopped.current = true }, [])

  async function run() {
    stopped.current = false
    setStatus('running'); setScanned(0); setError(''); setResult(null)
    setDelStep('closed'); setTyped(''); setDelResult(null); setDelError('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) throw new Error('Please sign in again.')
      const found = await runStorageCheck({ token: session.access_token, onProgress: setScanned, isCancelled: () => stopped.current })
      if (!found) return
      const ids = Object.keys(found.byAccount)
      const map = {}
      if (ids.length > 0) {
        const { data } = await supabase.from('photographers').select('id, display_name').in('id', ids)
        for (const p of data || []) map[p.id] = p.display_name
      }
      setNames(map)
      setResult(found)
      setStatus('done')
    } catch (err) {
      setError(err.message || 'The check failed.')
      setStatus('error')
    }
  }

  // Deletes only the "Deleted galleries" and "Deleted photos" groups, and never
  // more files than the number typed. The worker checks the database again
  // just before each batch goes.
  async function runDelete(maxFiles) {
    setDelStep('deleting'); setDeletedSoFar(0); setDelError('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) throw new Error('Please sign in again.')
      const out = await deleteLeftovers({ token: session.access_token, maxFiles, onProgress: setDeletedSoFar, isCancelled: () => stopped.current })
      setDelResult(out)
      setDelStep('done')
    } catch (err) {
      setDelResult({ deleted: err.deleted || 0 })
      setDelError(err.message || 'Deleting failed.')
      setDelStep('error')
    }
  }

  const sum = result ? summarize(result) : null
  const del = sum ? deletableTotals(sum) : { files: 0, bytes: 0 }
  const cell = (groups, key) => groups[key]
    ? <><span style={{ color: 'var(--text)' }}>{groups[key].files.toLocaleString()}</span><span style={{ color: 'var(--text-muted)' }}> · {formatBytes(groups[key].bytes)}</span></>
    : <span style={{ color: 'var(--text-muted)' }}>—</span>

  return (
    <SettingsSection
      title="Storage check"
      description="Finds gallery files in storage that nothing uses any more. Running the check changes nothing; deleting is a separate step you confirm."
      action={
        <Button variant="secondary" size="sm" onClick={run} disabled={status === 'running'}>
          <RefreshCw size={13} className={status === 'running' ? 'animate-spin' : ''} />
          {status === 'running' ? 'Checking...' : result || status === 'error' ? 'Run again' : 'Run check'}
        </Button>
      }>
      {status === 'idle' && (
        <div className="px-5 py-4 text-sm" data-testid="storage-check-idle" style={{ background: 'var(--surface)', color: 'var(--text-muted)' }}>
          Reads every gallery file in storage and compares it with the database. It can take a minute on a large bucket.
        </div>
      )}

      {status === 'running' && (
        <div className="px-5 py-4 text-sm" data-testid="storage-check-running" role="status" style={{ background: 'var(--surface)', color: 'var(--text-secondary)' }}>
          Checked {scanned.toLocaleString()} files so far...
        </div>
      )}

      {status === 'error' && (
        <div className="px-5 py-4 flex items-start gap-2 text-sm" data-testid="storage-check-error" role="alert" style={{ background: 'var(--surface)', color: 'var(--danger)' }}>
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{error}</span>
        </div>
      )}

      {status === 'done' && sum && (
        <div style={{ background: 'var(--surface)' }}>
          <div className="px-5 py-4" data-testid="storage-check-summary">
            <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>
              {sum.files === 0
                ? 'No leftover files found.'
                : `${sum.files.toLocaleString()} leftover files, ${formatBytes(sum.bytes)}`}
            </p>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              Checked {result.checked.toLocaleString()} gallery and folder-cover files ({result.scanned.toLocaleString()} files in all)
              {result.missing > 0 ? `. ${result.missing.toLocaleString()} current photos were not found in storage` : ''}.
              Files uploaded in the last 48 hours are skipped.
            </p>
          </div>

          {del.files > 0 && delStep !== 'done' && (
            <div className="px-5 py-4 space-y-3" data-testid="storage-check-delete" style={{ borderTop: '1px solid var(--border)' }}>
              {delStep === 'closed' && (
                <>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    Files of deleted galleries and deleted photos can be removed for good. The "Other" group is never deleted here.
                  </p>
                  <Button variant="danger" size="sm" onClick={() => { setTyped(''); setDelStep('confirm') }}>
                    <Trash2 size={13} /> Delete {del.files.toLocaleString()} leftover files
                  </Button>
                </>
              )}
              {(delStep === 'confirm' || delStep === 'deleting' || delStep === 'error') && (
                <>
                  <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                    This permanently deletes up to <strong>{del.files.toLocaleString()}</strong> files ({formatBytes(del.bytes)}) of deleted galleries and deleted photos. It can't be undone.
                    Files that are in use again, or uploaded in the last 48 hours, are skipped.
                  </p>
                  <div>
                    <label htmlFor="storage-delete-count" className="text-xs font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>
                      Type <span className="font-mono" style={{ color: 'var(--text)' }}>{del.files}</span> to confirm
                    </label>
                    <input
                      id="storage-delete-count" type="text" inputMode="numeric" value={typed} disabled={delStep === 'deleting'} autoComplete="off"
                      onChange={e => setTyped(e.target.value)}
                      data-testid="storage-check-delete-input"
                      className="rounded-lg px-3 py-2 text-sm"
                      style={{ width: 160, background: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--text)', outline: 'none' }}
                    />
                  </div>
                  {delStep === 'deleting' && (
                    <p className="text-xs" role="status" data-testid="storage-check-delete-progress" style={{ color: 'var(--text-muted)' }}>
                      Deleting... {deletedSoFar.toLocaleString()} files removed so far
                    </p>
                  )}
                  {delStep === 'error' && (
                    <p className="text-xs rounded-lg p-3" role="alert" data-testid="storage-check-delete-error" style={{ background: 'var(--danger-subtle)', color: 'var(--danger)' }}>
                      {delError}{delResult?.deleted ? ` ${delResult.deleted.toLocaleString()} files were deleted before it stopped.` : ''}
                    </p>
                  )}
                  <div className="flex gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setDelStep('closed')} disabled={delStep === 'deleting'}>Cancel</Button>
                    <Button variant="danger" size="sm" onClick={() => runDelete(del.files)}
                      disabled={typed.trim() !== String(del.files) || delStep === 'deleting'}>
                      {delStep === 'deleting' ? 'Deleting...' : 'Delete files'}
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}

          {delStep === 'done' && delResult && (
            <div className="px-5 py-4" role="status" data-testid="storage-check-delete-done" style={{ borderTop: '1px solid var(--border)' }}>
              <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>
                Deleted {delResult.deleted.toLocaleString()} files ({formatBytes(delResult.bytes)}).
              </p>
              <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                {delResult.skipped > 0 ? `${delResult.skipped.toLocaleString()} were skipped because they are in use again. ` : ''}
                {delResult.capReached ? 'More leftovers turned up than the number you confirmed, so it stopped there. ' : ''}
                Run the check again to see what is left.
              </p>
            </div>
          )}

          {sum.rows.length > 0 && (
            <div className="overflow-x-auto" style={{ borderTop: '1px solid var(--border)' }}>
              <table className="w-full text-sm" data-testid="storage-check-table" style={{ borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ background: 'var(--bg-subtle)' }}>
                    <th className="text-left font-medium text-xs px-5 py-2" style={{ color: 'var(--text-muted)' }}>Account</th>
                    {GROUPS.map(g => (
                      <th key={g.key} title={g.hint} className="text-right font-medium text-xs px-3 py-2 whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>{g.label}</th>
                    ))}
                    <th className="text-right font-medium text-xs px-5 py-2" style={{ color: 'var(--text-muted)' }}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {sum.rows.map(r => (
                    <tr key={r.account} data-testid="storage-check-row" style={{ borderTop: '1px solid var(--border)' }}>
                      <td className="px-5 py-2.5">
                        <span style={{ color: 'var(--text)' }}>{names[r.account] || 'Account no longer exists'}</span>
                        <span className="block text-xs" style={{ color: 'var(--text-muted)', fontFamily: 'monospace' }}>{r.account.slice(0, 8)}</span>
                      </td>
                      {GROUPS.map(g => <td key={g.key} className="text-right px-3 py-2.5 whitespace-nowrap">{cell(r.groups, g.key)}</td>)}
                      <td className="text-right px-5 py-2.5 whitespace-nowrap font-medium" style={{ color: 'var(--text)' }}>{formatBytes(r.bytes)}</td>
                    </tr>
                  ))}
                  <tr style={{ borderTop: '1px solid var(--border-strong)', background: 'var(--bg-subtle)' }}>
                    <td className="px-5 py-2.5 font-medium" style={{ color: 'var(--text)' }}>All accounts</td>
                    {GROUPS.map(g => <td key={g.key} className="text-right px-3 py-2.5 whitespace-nowrap">{cell(sum.sums, g.key)}</td>)}
                    <td className="text-right px-5 py-2.5 whitespace-nowrap font-medium" style={{ color: 'var(--text)' }}>{formatBytes(sum.bytes)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}

          <div className="px-5 py-4 space-y-1" style={{ borderTop: '1px solid var(--border)' }}>
            {GROUPS.map(g => (
              <p key={g.key} className="text-xs" style={{ color: 'var(--text-muted)' }}>
                <span style={{ color: 'var(--text-secondary)' }}>{g.label}:</span> {g.hint}
              </p>
            ))}
          </div>

          {GROUPS.some(g => result.samples[g.key].length > 0) && (
            <details className="px-5 py-3" style={{ borderTop: '1px solid var(--border)' }}>
              <summary className="text-xs cursor-pointer" style={{ color: 'var(--text-secondary)' }}>Example file names</summary>
              <div className="mt-2 space-y-2">
                {GROUPS.filter(g => result.samples[g.key].length > 0).map(g => (
                  <div key={g.key}>
                    <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{g.label}</p>
                    {result.samples[g.key].map(k => (
                      <p key={k} className="text-xs break-all" style={{ color: 'var(--text-muted)', fontFamily: 'monospace' }}>{k}</p>
                    ))}
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}
    </SettingsSection>
  )
}
