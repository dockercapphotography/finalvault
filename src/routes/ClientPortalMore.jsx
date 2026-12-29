import { useState, useEffect } from 'react'
import { useParams, Link } from 'react-router-dom'
import { FileText, Receipt, ClipboardList, ListChecks, ChevronRight } from 'lucide-react'
import { getPortalData } from '../utils/clientApi.js'
import { pendingInvoiceCount, invoicesOf, needsPayment } from '../utils/portalInvoices.js'
import { formatMoney } from '../utils/invoiceApi.js'
import { pendingShotListCount } from '../utils/portalShotLists.js'
import PortalPasswordGate from '../components/layout/PortalPasswordGate.jsx'
import ClientPortalLayout from '../components/layout/ClientPortalLayout.jsx'
import PortalThemeToggle from '../components/layout/PortalThemeToggle.jsx'
import { newGalleryCount, needsSignature } from '../utils/portalHome.js'
import { PortalShell } from '../components/portal/PortalKit.jsx'

// The phone's "More" screen (v1.7.2): the sections that do not fit the
// bottom bar, each with what is waiting in it, and the Appearance switch.
// On a computer every section is already in the sidebar, so this page is
// only reached from a phone.

function Row({ to, Icon, label, sub, count, last }) {
  return (
    <Link
      to={to}
      className="flex items-center gap-3.5 px-4 py-3.5"
      style={{ textDecoration: 'none', borderBottom: last ? 'none' : '1px solid var(--border)' }}
    >
      <Icon size={20} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
      <div className="flex-1 min-w-0">
        <p className="text-[15px] font-semibold" style={{ color: 'var(--text)' }}>{label}</p>
        <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>{sub}</p>
      </div>
      {count > 0 && (
        <span style={{ fontSize: 12, fontWeight: 600, lineHeight: 1, padding: '5px 9px', borderRadius: 999, background: 'var(--warning-subtle)', color: 'var(--warning)' }}>{count}</span>
      )}
      <ChevronRight size={16} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
    </Link>
  )
}

export default function ClientPortalMore() {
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
        if (result?.password_required) {
          setGateResult(result)
          return
        }
        if (!result) {
          setNotFound(true)
          return
        }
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
      <PortalShell>
        <div className="min-h-screen flex items-center justify-center px-4">
          <div className="text-center max-w-sm">
            <p className="text-base font-medium" style={{ color: 'var(--text)' }}>This link isn't valid</p>
            <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
              The link may have been regenerated. Contact your photographer for an updated link.
            </p>
          </div>
        </div>
      </PortalShell>
    )
  }

  if (gateResult) {
    return (
      <PortalPasswordGate
        token={token}
        gateResult={gateResult}
        onUnlock={result => { setGateResult(null); setData(result) }}
      />
    )
  }

  if (loading || !data) {
    return (
      <ClientPortalLayout token={token} pendingContracts={0} pendingQuestionnaires={0}>
        <div className="flex items-center justify-center py-24">
          <div className="w-5 h-5 border-2 border-t-transparent rounded-full animate-spin"
            style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} />
        </div>
      </ClientPortalLayout>
    )
  }

  const contracts = (data.contracts || []).filter(needsSignature).length
  const invoices = pendingInvoiceCount(data)
  const forms = (data.pending_questionnaires || []).length
  const shotLists = pendingShotListCount(data)

  const sub = (n, one, none) => (n > 0 ? one : none)
  const owed = invoicesOf(data).filter(needsPayment).reduce((t, i) => t + Math.round(Number(i.balance_due) * 100), 0) / 100
  const listCount = (data.shot_lists || []).length

  return (
    <ClientPortalLayout
      token={token}
      photographerId={data.client?.photographer_id}
      pendingContracts={contracts}
      pendingQuestionnaires={forms}
      pendingInvoices={invoices}
      pendingGalleries={newGalleryCount(data)}
      pendingShotLists={shotLists}
    >
      <div className="space-y-5" style={{ maxWidth: 560 }}>
        <h1 className="text-[26px] font-bold" style={{ color: 'var(--text)', letterSpacing: '-0.02em' }}>More</h1>

        <div className="rounded-2xl overflow-hidden" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
          <Row to={`/client/${token}/contracts`} Icon={FileText} label="Contracts"
            sub={sub(contracts, `${contracts} to sign`, 'Nothing to sign')} count={contracts} />
          <Row to={`/client/${token}/invoices`} Icon={Receipt} label="Invoices"
            sub={sub(invoices, `${formatMoney(owed)} due`, 'Nothing to pay')} count={invoices} />
          <Row to={`/client/${token}/questionnaires`} Icon={ClipboardList} label="Questionnaires"
            sub={sub(forms, `${forms} to fill in`, 'Nothing to fill in')} count={forms} />
          <Row to={`/client/${token}/shot-lists`} Icon={ListChecks} label="Shot lists"
            sub={listCount > 0 ? `${listCount} ${listCount === 1 ? 'list' : 'lists'}` : 'No lists yet'} count={0} last />
        </div>

        <div className="rounded-2xl p-4" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
          <p className="text-[15px] font-bold" style={{ color: 'var(--text)' }}>Appearance</p>
          <p className="text-[13px] mt-1 mb-3" style={{ color: 'var(--text-secondary)' }}>
            Auto follows your phone. You can also choose.
          </p>
          <PortalThemeToggle />
        </div>
      </div>
    </ClientPortalLayout>
  )
}
