import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle, Receipt, ChevronRight, Copy, Check, ExternalLink } from 'lucide-react'
import ClientPortalLayout from '../layout/ClientPortalLayout.jsx'
import PortalPasswordGate from '../layout/PortalPasswordGate.jsx'
import { formatMoney } from '../../utils/invoiceApi.js'
import {
  clientPaymentLabel, invoiceTitle, needsPayment, payOption, nextAmountText, pendingInvoiceCount, shortDate,
} from '../../utils/portalInvoices.js'
import { pendingShotListCount } from '../../utils/portalShotLists.js'
import { newGalleryCount, needsSignature } from '../../utils/portalHome.js'
import { PortalShell, IconTile, cardStyle } from '../portal/PortalKit.jsx'

// ── Client Portal invoice pieces (v1.6.0) ────────────────────────────────

const AMBER = 'var(--warning)'

export function PortalNotFound() {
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

// Layout with every badge count worked out from the payload.
export function InvoicePortalLayout({ token, data, fill = false, children }) {
  return (
    <ClientPortalLayout
      token={token}
      photographerId={data?.client?.photographer_id}
      pendingContracts={(data?.contracts || []).filter(needsSignature).length}
      pendingQuestionnaires={(data?.pending_questionnaires || []).length}
      pendingInvoices={pendingInvoiceCount(data)}
      pendingGalleries={newGalleryCount(data)}
      pendingShotLists={pendingShotListCount(data)}
      fill={fill}
    >
      {children}
    </ClientPortalLayout>
  )
}

// Handles the loading / password / not-found screens for a usePortalData
// result; renders children(data) once the payload is ready.
export function PortalScreens({ token, portal, children }) {
  if (portal.status === 'notFound') return <PortalNotFound />
  if (portal.status === 'gate') {
    return <PortalPasswordGate token={token} gateResult={portal.gateResult} onUnlock={portal.unlock} />
  }
  if (portal.status !== 'ready') {
    return (
      <ClientPortalLayout token={token} pendingContracts={0} pendingQuestionnaires={0}>
        <div className="flex items-center justify-center py-24">
          <div className="w-5 h-5 border-2 border-t-transparent rounded-full animate-spin"
            style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} />
        </div>
      </ClientPortalLayout>
    )
  }
  return children(portal.data)
}

export function StatusText({ inv }) {
  const s = clientPaymentLabel(inv)
  return <span style={{ color: s.color, fontWeight: 500 }}>{s.label}</span>
}

// The Pay action: a button to the photographer's payment page (amount
// filled in where the platform allows), or a Zelle address to copy.
export function PayAction({ inv, compact = false }) {
  const [copied, setCopied] = useState(false)
  const option = payOption(inv)
  if (!option) return null
  const amount = nextAmountText(inv)

  if (option.kind === 'link') {
    return (
      <a href={option.href} target="_blank" rel="noopener noreferrer" data-testid="portal-pay-link"
        className="flex items-center justify-center gap-2 w-full rounded-lg text-sm font-medium"
        style={{ background: 'var(--accent)', color: 'var(--accent-fg)', textDecoration: 'none', padding: compact ? '9px 12px' : '11px 14px' }}
        onClick={e => e.stopPropagation()}>
        Pay {amount} with {option.label}
        <ExternalLink size={14} />
      </a>
    )
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(option.value)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard blocked: the address is on screen to copy by hand.
    }
  }

  return (
    <div className="rounded-lg px-3 py-2.5" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
      data-testid="portal-pay-text" onClick={e => e.stopPropagation()}>
      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Send {amount} with {option.label} to</p>
      <div className="flex items-center gap-2 mt-0.5">
        <span className="text-sm font-medium flex-1 min-w-0 break-all" style={{ color: 'var(--text)' }}>{option.value}</span>
        <button type="button" onClick={copy} aria-label="Copy"
          className="flex items-center gap-1 text-xs font-medium rounded-md px-2 py-1 shrink-0"
          style={{ background: 'var(--accent-soft)', color: 'var(--link)', border: 'none', cursor: 'pointer' }}>
          {copied ? <Check size={13} /> : <Copy size={13} />}{copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  )
}

function dueLine(inv) {
  const parts = [`Invoice #${inv.invoice_number}`]
  if (needsPayment(inv) && inv.next_due_date) {
    parts.push(`${inv.is_overdue ? 'Was due' : 'Due'} ${shortDate(inv.next_due_date)}`)
  }
  return parts.join(' · ')
}

// "Needs payment" card: the amount due and the Pay action.
export function DueInvoiceCard({ inv, token }) {
  const partOfSchedule = (inv.schedule || []).length > 1 && Number(inv.next_amount) < Number(inv.balance_due)
  return (
    <div data-testid="portal-invoice-due" style={{ ...cardStyle, padding: 16, borderColor: inv.is_overdue ? 'var(--danger)' : 'var(--border)' }}>
      <Link to={`/client/${token}/invoices/${inv.id}`} className="flex items-start gap-3.5" style={{ textDecoration: 'none' }}>
        <IconTile icon={Receipt} tone={inv.is_overdue ? 'bad' : 'warn'} />
        <div className="flex-1 min-w-0">
          <p style={{ margin: 0, fontSize: 15, fontWeight: 600, color: 'var(--text)', overflowWrap: 'anywhere' }}>{invoiceTitle(inv)}</p>
          <p style={{ margin: '3px 0 0', fontSize: 13, color: inv.is_overdue ? 'var(--danger)' : 'var(--text-muted)' }}>{dueLine(inv)}</p>
        </div>
        <div className="text-right shrink-0">
          <p style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>{nextAmountText(inv)} due</p>
          <p style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--text-muted)' }}>
            {partOfSchedule ? `of ${formatMoney(inv.balance_due)} left` : <StatusText inv={inv} />}
          </p>
        </div>
        <ChevronRight size={16} className="shrink-0 mt-0.5" style={{ color: 'var(--text-muted)' }} />
      </Link>
      <div className="mt-3.5"><PayAction inv={inv} compact /></div>
    </div>
  )
}

export function PaidInvoiceRow({ inv, token }) {
  const lastPaid = (inv.payments || []).map(p => p.paid_date).sort().pop()
  return (
    <Link to={`/client/${token}/invoices/${inv.id}`} data-testid="portal-invoice-paid"
      className="flex items-center gap-3.5" style={{ ...cardStyle, padding: '14px 16px', textDecoration: 'none' }}>
      <IconTile icon={CheckCircle} tone="ok" />
      <div className="flex-1 min-w-0">
        <p style={{ margin: 0, fontSize: 15, fontWeight: 600, color: 'var(--text)', overflowWrap: 'anywhere' }}>{invoiceTitle(inv)}</p>
        <p style={{ margin: '3px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
          Invoice #{inv.invoice_number}{lastPaid ? ` \u00b7 Paid ${shortDate(lastPaid)}` : ''}
        </p>
      </div>
      <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text)' }} className="shrink-0">{formatMoney(inv.total)}</span>
      <ChevronRight size={16} className="shrink-0" style={{ color: 'var(--text-muted)' }} />
    </Link>
  )
}

export function EmptyInvoices() {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <Receipt size={28} style={{ color: 'var(--text-muted)', marginBottom: 10 }} />
      <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>No invoices yet</p>
      <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
        Invoices will show up here once your photographer sends one.
      </p>
    </div>
  )
}
