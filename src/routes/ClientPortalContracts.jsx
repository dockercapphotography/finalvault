import { useParams } from 'react-router-dom'
import { FileText, CheckCircle, Clock } from 'lucide-react'
import { usePortalData } from '../hooks/usePortalData.js'
import { PortalScreens, InvoicePortalLayout } from '../components/invoices/PortalInvoiceParts.jsx'
import { PortalPage, SectionLabel, ItemCard, EmptyState, SessionLink, primaryButton } from '../components/portal/PortalKit.jsx'

// -- Client Portal: Contracts (restyled v1.7.2) --------------------------------
// The RPC already leaves out 'void'. Three real buckets: 'sent' means the
// client hasn't acted at all; 'pending_photographer' means the client signed
// and is waiting on the counter-signature (nothing for them to do, so no
// button); 'signed' opens the detail page.

function day(iso, withYear = false) {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString('en-US', withYear ? { month: 'short', day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric' })
}

function forSession(token, data, c) {
  return c.session_id ? <SessionLink token={token} data={data} sessionId={c.session_id} fallbackName={c.session_name} /> : null
}

export default function ClientPortalContracts() {
  const { token } = useParams()
  const portal = usePortalData(token)

  return (
    <PortalScreens token={token} portal={portal}>
      {data => {
        const contracts = data.contracts || []
        const needsSig = contracts.filter(c => c.status === 'sent')
        const awaiting = contracts.filter(c => c.status === 'pending_photographer')
        const signed = contracts.filter(c => c.status === 'signed')
        const subtitle = needsSig.length > 0
          ? `${needsSig.length} ${needsSig.length === 1 ? 'agreement needs' : 'agreements need'} your signature`
          : contracts.length > 0 ? 'Nothing waiting on you.' : null

        return (
          <InvoicePortalLayout token={token} data={data}>
            <PortalPage title="Contracts" subtitle={subtitle} testid="portal-contracts">
              {contracts.length === 0 ? (
                <EmptyState icon={FileText} title="No contracts yet" text="Contracts will show up here once your photographer sends one." />
              ) : (
                <>
                  {needsSig.length > 0 && (
                    <section>
                      <SectionLabel tone="warn">Needs your signature</SectionLabel>
                      <div className="space-y-3">
                        {needsSig.map(c => (
                          <ItemCard key={c.id} icon={Clock} tone="warn" highlight title={c.title}
                            lines={[c.sent_at ? `Sent ${day(c.sent_at)}` : 'Awaiting signature', forSession(token, data, c)]}
                            action={<a href={`/sign/${c.sign_token}`} style={primaryButton}>Review &amp; sign</a>} />
                        ))}
                      </div>
                    </section>
                  )}
                  {awaiting.length > 0 && (
                    <section>
                      <SectionLabel>Awaiting your photographer</SectionLabel>
                      <div className="space-y-3">
                        {awaiting.map(c => (
                          <ItemCard key={c.id} icon={Clock} tone="neutral" title={c.title}
                            lines={[`You signed ${day(c.signed_at)} \u00b7 waiting on your photographer`, forSession(token, data, c)]} />
                        ))}
                      </div>
                    </section>
                  )}
                  {signed.length > 0 && (
                    <section>
                      <SectionLabel>Signed</SectionLabel>
                      <div className="space-y-3">
                        {signed.map(c => (
                          <ItemCard key={c.id} icon={CheckCircle} tone="ok" chevron title={c.title}
                            to={`/client/${token}/contracts/${c.id}`}
                            lines={[`Signed ${day(c.signed_at, true)}`]} />
                        ))}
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
