import { useParams } from 'react-router-dom'
import { usePortalData } from '../hooks/usePortalData.js'
import { invoicesOf, needsPayment } from '../utils/portalInvoices.js'
import { formatMoney } from '../utils/invoiceApi.js'
import {
  PortalScreens, InvoicePortalLayout, DueInvoiceCard, PaidInvoiceRow, EmptyInvoices,
} from '../components/invoices/PortalInvoiceParts.jsx'
import { PortalPage, SectionLabel } from '../components/portal/PortalKit.jsx'

// -- Client Portal: Invoices list (v1.6.0, restyled v1.7.2) -------------------
// Sent invoices only (drafts and voids never reach the portal). What still
// needs paying comes first, then what's paid.

export default function ClientPortalInvoices() {
  const { token } = useParams()
  const portal = usePortalData(token)

  return (
    <PortalScreens token={token} portal={portal}>
      {data => {
        const invoices = invoicesOf(data)
        const due = invoices.filter(needsPayment)
          .sort((a, b) => (a.next_due_date || '9999') < (b.next_due_date || '9999') ? -1 : 1)
        const paid = invoices.filter(i => !needsPayment(i))
        const owed = due.reduce((sum, i) => sum + Math.round(Number(i.balance_due) * 100), 0) / 100
        const subtitle = due.length > 0
          ? `${formatMoney(owed)} left to pay across ${due.length} ${due.length === 1 ? 'invoice' : 'invoices'}`
          : invoices.length > 0 ? 'Everything is paid. Thank you!' : null

        return (
          <InvoicePortalLayout token={token} data={data}>
            <PortalPage title="Invoices" subtitle={subtitle} testid="portal-invoices">
              {invoices.length === 0 ? <EmptyInvoices /> : (
                <>
                  {due.length > 0 && (
                    <section>
                      <SectionLabel tone="warn">Needs payment</SectionLabel>
                      <div className="space-y-3">
                        {due.map(inv => <DueInvoiceCard key={inv.id} inv={inv} token={token} />)}
                      </div>
                    </section>
                  )}
                  {paid.length > 0 && (
                    <section>
                      <SectionLabel>Paid</SectionLabel>
                      <div className="space-y-3">
                        {paid.map(inv => <PaidInvoiceRow key={inv.id} inv={inv} token={token} />)}
                      </div>
                    </section>
                  )}
                </>
              )}
            </PortalPage>
          </InvoicePortalLayout>
        )
      }}
    </PortalScreens>
  )
}
