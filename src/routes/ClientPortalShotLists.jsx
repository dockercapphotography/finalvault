import { useState, useEffect } from 'react'
import { useParams } from 'react-router-dom'
import { ListChecks, Lock, Copy, Check, ArrowUpRight } from 'lucide-react'
import { getPortalData } from '../utils/clientApi.js'
import { pendingInvoiceCount } from '../utils/portalInvoices.js'
import { pendingShotListCount, portalShotListUrl } from '../utils/portalShotLists.js'
import PortalPasswordGate from '../components/layout/PortalPasswordGate.jsx'
import ClientPortalLayout from '../components/layout/ClientPortalLayout.jsx'
import { newGalleryCount } from '../utils/portalHome.js'

// Client portal: the client's shot lists (v1.7.0 step 9, sql/143). One card
// per list whose link is on: the session and date, how many poses, the
// photographer's note, the access code if there is one, and Open, which
// goes to the shot list with the join form filled in. "New" marks lists
// the client hasn't joined yet (the sidebar dot follows the same rule).

function formatDate(d) {
  if (!d) return null
  return new Date(`${d}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}

function ShotListCard({ list, client }) {
  const [copied, setCopied] = useState(false)
  const date = formatDate(list.session_date)
  const meta = [date, `${list.pose_count} pose${list.pose_count === 1 ? '' : 's'}`].filter(Boolean).join(' · ')

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(list.access_code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* the code is on screen anyway */ }
  }

  return (
    <div data-testid="portal-shot-list" className="rounded-xl p-4"
      style={{ border: '1px solid var(--border)', background: 'var(--surface)' }}>
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0"
          style={{ background: 'rgba(99,102,241,0.08)' }}>
          <ListChecks size={16} style={{ color: '#6366f1' }} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-sm font-medium" style={{ color: 'var(--text)', margin: 0 }}>{list.session_name}</p>
            {!list.joined && (
              <span className="text-[11px] font-semibold rounded-full px-2" style={{ background: '#fef3c7', color: '#92400e' }}>New</span>
            )}
            {list.is_locked && (
              <span className="text-[11px] font-medium rounded-full px-2" style={{ background: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>View only</span>
            )}
          </div>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)', margin: '2px 0 0' }}>{meta}</p>
          {list.intro_note && (
            <p className="text-sm mt-2" style={{ color: 'var(--text-secondary)', margin: '8px 0 0', whiteSpace: 'pre-wrap' }}>{list.intro_note}</p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 flex-wrap mt-3">
        <a href={portalShotListUrl(list, client)} target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-lg px-3 text-sm font-medium"
          style={{ height: 34, background: '#6366f1', color: '#fff', textDecoration: 'none' }}>
          {list.joined ? 'Open shot list' : 'Pick your poses'}<ArrowUpRight size={14} />
        </a>
        {list.access_code && (
          <button type="button" onClick={copyCode} data-testid="portal-shot-list-code"
            title="Copy the access code"
            className="inline-flex items-center gap-1.5 rounded-lg px-3 text-sm"
            style={{ height: 34, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', cursor: 'pointer' }}>
            <Lock size={13} style={{ color: 'var(--text-muted)' }} />
            <span style={{ color: 'var(--text-muted)' }}>Access code</span>
            <b style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', letterSpacing: '0.06em' }}>{list.access_code}</b>
            {copied ? <Check size={13} style={{ color: '#16a34a' }} /> : <Copy size={13} style={{ color: 'var(--text-muted)' }} />}
          </button>
        )}
        {list.code_withheld && (
          <span data-testid="portal-shot-list-code-withheld" className="inline-flex items-center gap-1.5 text-sm" style={{ color: 'var(--text-muted)' }}>
            <Lock size={13} />Your photographer will send you the access code
          </span>
        )}
      </div>
    </div>
  )
}

export default function ClientPortalShotLists() {
  const { token } = useParams()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [gateResult, setGateResult] = useState(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      setNotFound(false)
      try {
        const result = await getPortalData(token)
        if (cancelled) return
        if (result?.password_required) { setGateResult(result); return }
        if (!result) { setNotFound(true); return }
        setData(result)
      } catch {
        if (!cancelled) setNotFound(true)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => { cancelled = true }
  }, [token])

  if (notFound) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4" style={{ background: 'var(--bg)' }}>
        <div className="text-center max-w-sm">
          <p className="text-base font-medium" style={{ color: 'var(--text)' }}>This link isn't valid</p>
          <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
            The link may have been regenerated. Contact your photographer for an updated link.
          </p>
        </div>
      </div>
    )
  }

  if (gateResult) {
    return (
      <PortalPasswordGate token={token} gateResult={gateResult}
        onUnlock={result => { setGateResult(null); setData(result) }} />
    )
  }

  if (loading || !data) {
    return (
      <ClientPortalLayout token={token} pendingContracts={0} pendingQuestionnaires={0}>
        <div className="flex items-center justify-center py-24">
          <div className="w-5 h-5 border-2 border-t-transparent rounded-full animate-spin"
            style={{ borderColor: '#6366f1', borderTopColor: 'transparent' }} />
        </div>
      </ClientPortalLayout>
    )
  }

  const lists = data.shot_lists || []

  return (
    <ClientPortalLayout
      token={token}
      photographerId={data.client?.photographer_id}
      pendingContracts={(data.contracts || []).filter(c => c.status !== 'signed').length}
      pendingQuestionnaires={(data.pending_questionnaires || []).length}
      pendingInvoices={pendingInvoiceCount(data)}
      pendingGalleries={newGalleryCount(data)}
      pendingShotLists={pendingShotListCount(data)}
    >
      <div className="space-y-5" style={{ maxWidth: 560 }}>
        <div>
          <h1 className="text-lg font-semibold" style={{ color: 'var(--text)' }}>Shot lists</h1>
          {lists.length > 0 && (
            <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
              Favorite the poses you love, leave comments and add your own ideas before your session.
            </p>
          )}
        </div>

        {lists.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <ListChecks size={28} style={{ color: 'var(--text-muted)', marginBottom: 10 }} />
            <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>No shot lists yet</p>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              When your photographer shares a shot list for one of your sessions, it shows up here.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {lists.map(l => <ShotListCard key={l.id} list={l} client={data.client} />)}
          </div>
        )}
      </div>
    </ClientPortalLayout>
  )
}
