import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { supabase } from '../../supabaseClient.js'
import { runStorageCheck, summarize, GROUPS } from '../../utils/storageCheckApi.js'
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

  useEffect(() => () => { stopped.current = true }, [])

  async function run() {
    stopped.current = false
    setStatus('running'); setScanned(0); setError(''); setResult(null)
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

  const sum = result ? summarize(result) : null
  const cell = (groups, key) => groups[key]
    ? <><span style={{ color: 'var(--text)' }}>{groups[key].files.toLocaleString()}</span><span style={{ color: 'var(--text-muted)' }}> · {formatBytes(groups[key].bytes)}</span></>
    : <span style={{ color: 'var(--text-muted)' }}>—</span>

  return (
    <SettingsSection
      title="Storage check"
      description="Finds gallery files in storage that nothing uses any more. It only reports; nothing is deleted."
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
