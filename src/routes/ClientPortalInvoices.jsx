import { useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { usePortalData } from '../hooks/usePortalData.js'
import { useMediaQuery } from '../hooks/useMediaQuery.js'
import { invoicesOf, needsPayment, invoiceTitle, nextAmountText, payOption, shortDate } from '../utils/portalInvoices.js'
import { formatMoney } from '../utils/invoiceApi.js'
import { downloadPortalInvoicePdf } from '../utils/invoicePdf.js'
import {
  PortalScreens, InvoicePortalLayout, PayAction, EmptyInvoices,
} from '../components/invoices/PortalInvoiceParts.jsx'
import {
  PortalPage, StatTile, StatusPill, FilterPills, SessionTag, cardStyle, primaryButton, ghostButton,
} from '../components/portal/PortalKit.jsx'

// -- Client Portal: Invoices list (v1.6.0, redesigned v1.7.2) ------------------
// Sent invoices only (drafts and voids never reach the portal). Three
// summary tiles, All / Due / Paid filters, then a table on a computer and
// compact rows on a phone.

const COLS = 'minmax(0,1.2fr) minmax(0,1.6fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1.1fr) minmax(0,1fr)'

function status(inv) {
  if (!needsPayment(inv)) return { tone: 'ok', label: 'Paid in full', short: 'Paid' }
  if (inv.is_overdue) return { tone: 'bad', label: 'Overdue', short: 'Overdue' }
  if (Number(inv.amount_paid) > 0) return { tone: 'warn', label: 'Partly paid', short: 'Partly paid' }
  return { tone: 'warn', label: 'Due', short: 'Due' }
}

// The Pay now button: a link out to the payment page, or (for Zelle and
// other text-only methods) a link to the invoice, where the address is shown.
function PayNow({ inv, token, small }) {
  const option = payOption(inv)
  const style = { ...primaryButton, padding: small ? '8px 14px' : '7px 16px' }
  if (option?.kind === 'link') {
    return (
      <a href={option.href} target="_blank" rel="noopener noreferrer" data-testid="portal-pay-link"
        title={`Pay ${nextAmountText(inv)} with ${option.label}`} style={style}>
        {small ? 'Pay' : 'Pay now'}
      </a>
    )
  }
  return <Link to={`/client/${token}/invoices/${inv.id}`} style={style}>{small ? 'Pay' : 'Pay now'}</Link>
}

function Receipt({ inv, token }) {
  const [busy, setBusy] = useState(false)
  async function go() {
    setBusy(true)
    try { await downloadPortalInvoicePdf(token, inv.id, inv.invoice_number) } catch { /* the invoice page shows errors */ } finally { setBusy(false) }
  }
  return <button type="button" onClick={go} disabled={busy} style={{ ...ghostButton, opacity: busy ? 0.6 : 1 }}>{busy ? '...' : 'Receipt'}</button>
}

function dueText(inv) {
  return needsPayment(inv) && inv.next_due_date ? shortDate(inv.next_due_date) : (needsPayment(inv) ? '' : 'Paid')
}

function Row({ inv, token, mobile, first }) {
  const st = status(inv)
  const due = needsPayment(inv)
  const title = invoiceTitle(inv)
  const partial = due && Number(inv.next_amount) > 0 && Number(inv.next_amount) < Number(inv.balance_due)
  const amount = due ? nextAmountText(inv) : formatMoney(inv.total)
  const payText = due && payOption(inv)?.kind === 'text'

  const line = mobile ? (
    <div className="flex items-center gap-2.5" style={{ padding: '12px 0' }}>
      <Link to={`/client/${token}/invoices/${inv.id}`} className="flex-1 min-w-0" style={{ textDecoration: 'none' }}>
        <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>#{inv.invoice_number} \u00b7 {amount}</p>
        <p style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>
          {title} \u00b7 {due ? (inv.next_due_date ? `${inv.is_overdue ? 'was due' : 'due'} ${shortDate(inv.next_due_date)}` : 'due') : 'paid'}
        </p>
      </Link>
      <StatusPill tone={st.tone}>{st.short}</StatusPill>
      {due && <PayNow inv={inv} token={token} small />}
    </div>
  ) : (
    <div style={{ display: 'grid', gridTemplateColumns: COLS, gap: 16, alignItems: 'center', padding: '14px 20px' }}>
      <Link to={`/client/${token}/invoices/${inv.id}`} style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', textDecoration: 'none' }}>#{inv.invoice_number}</Link>
      <div style={{ minWidth: 0 }}><SessionTag>{title}</SessionTag></div>
      <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{dueText(inv)}</div>
      <div>
        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>{amount}</div>
        {partial && <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>of {formatMoney(inv.balance_due)} left</div>}
      </div>
      <div><StatusPill tone={st.tone}>{st.label}</StatusPill></div>
      <div>{due ? <PayNow inv={inv} token={token} /> : <Receipt inv={inv} token={token} />}</div>
    </div>
  )

  return (
    <div data-testid={due ? 'portal-invoice-due' : 'portal-invoice-paid'} style={{ borderTop: first ? 'none' : '1px solid var(--border)', padding: mobile ? '0 16px' : 0 }}>
      {line}
      {payText && <div style={{ padding: mobile ? '0 0 12px' : '0 20px 14px' }}><PayAction inv={inv} compact /></div>}
    </div>
  )
}

export default function ClientPortalInvoices() {
  const { token } = useParams()
  const portal = usePortalData(token)
  const mobile = useMediaQuery('(max-width: 639px)')
  const [filter, setFilter] = useState('all')

  return (
    <PortalScreens token={token} portal={portal}>
      {data => {
        const invoices = invoicesOf(data)
        const due = invoices.filter(needsPayment)
          .sort((a, b) => (a.next_due_date || '9999') < (b.next_due_date || '9999') ? -1 : 1)
        const paid = invoices.filter(i => !needsPayment(i))
        const cents = n => Math.round(Number(n || 0) * 100)
        const owed = due.reduce((sum, i) => sum + cents(i.balance_due), 0) / 100
        const overdue = due.filter(i => i.is_overdue).reduce((sum, i) => sum + cents(i.balance_due), 0) / 100
        const received = invoices.reduce((sum, i) => sum + cents(i.amount_paid), 0) / 100
        const next = due.find(i => i.next_due_date)
        const withPayments = invoices.filter(i => Number(i.amount_paid) > 0).length
        const shown = filter === 'due' ? due : filter === 'paid' ? paid : [...due, ...paid]

        return (
          <InvoicePortalLayout token={token} data={data}>
            <PortalPage title="Invoices" subtitle={invoices.length > 0 ? 'Everything you owe and have paid.' : null} testid="portal-invoices" max={1080}>
              {invoices.length === 0 ? <EmptyInvoices /> : (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: mobile ? 'minmax(0,1fr)' : 'repeat(3, minmax(0,1fr))', gap: 16 }}>
                    <StatTile label="Balance due" value={formatMoney(owed)}
                      chip={overdue > 0 ? `${formatMoney(overdue)} overdue` : (due.length === 0 ? 'All paid' : `${due.length} ${due.length === 1 ? 'invoice' : 'invoices'}`)}
                      tone={overdue > 0 ? 'bad' : due.length === 0 ? 'ok' : 'warn'} />
                    {!mobile && (
                      <StatTile label="Next payment" value={next ? shortDate(next.next_due_date) : '\u2014'}
                        chip={next ? `Invoice #${next.invoice_number}` : 'Nothing due'} tone={next ? 'warn' : 'ok'} />
                    )}
                    {!mobile && (
                      <StatTile label="Paid so far" value={formatMoney(received)}
                        chip={`${withPayments} ${withPayments === 1 ? 'invoice' : 'invoices'}`} tone="ok" />
                    )}
                  </div>

                  <FilterPills value={filter} onChange={setFilter} options={[
                    { id: 'all', label: 'All', count: invoices.length },
                    { id: 'due', label: 'Due', count: due.length },
                    { id: 'paid', label: 'Paid', count: paid.length },
                  ]} />

                  <div style={{ ...cardStyle, borderRadius: 12, overflow: 'hidden' }}>
                    {!mobile && (
                      <div style={{ display: 'grid', gridTemplateColumns: COLS, gap: 16, padding: '10px 20px', borderBottom: '1px solid var(--border)', fontSize: 12, fontWeight: 600, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--text-secondary)', background: 'var(--surface-raised)' }}>
                        <div>Invoice</div><div>Session</div><div>Due</div><div>Amount</div><div>Status</div><div />
                      </div>
                    )}
                    {shown.length === 0 && (
                      <p style={{ margin: 0, padding: 24, fontSize: 14, color: 'var(--text-muted)' }}>
                        {filter === 'due' ? 'Nothing to pay right now.' : 'No paid invoices yet.'}
                      </p>
                    )}
                    {shown.map((inv, i) => <Row key={inv.id} inv={inv} token={token} mobile={mobile} first={i === 0} />)}
                  </div>
                </>
              )}
            </PortalPage>
          </InvoicePortalLayout>
        )
      }}
    </PortalScreens>
  )
}
