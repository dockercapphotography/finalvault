import { useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { FileText, Clock, CheckCircle } from 'lucide-react'
import { usePortalData } from '../hooks/usePortalData.js'
import { PortalScreens, InvoicePortalLayout } from '../components/invoices/PortalInvoiceParts.jsx'
import {
  PortalPage, GroupCard, ListRow, SessionTag, StatusPill, EmptyState, primaryButton, ghostButton,
} from '../components/portal/PortalKit.jsx'

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL

// -- Client Portal: Contracts (redesigned v1.7.2) -------------------------------
// The RPC already leaves out 'void'. 'sent' means the client hasn't acted;
// 'pending_photographer' means the client signed and the photographer still
// has to countersign (nothing for the client to do); 'signed' can be opened
// and downloaded.

function day(iso, withYear = false) {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString('en-US', withYear ? { month: 'short', day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric' })
}

function sessionTag(data, c) {
  const s = (data.sessions || []).find(x => x.id === c.session_id)
  const name = s?.name || c.session_name
  return name ? <SessionTag>{name}</SessionTag> : null
}

function DownloadPdf({ contract, token }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  async function go() {
    setBusy(true); setError(null)
    try {
      const resp = await fetch(`${WORKER_URL}/contract-pdf/${contract.id}?token=${token}`)
      if (!resp.ok) throw new Error('Could not download the PDF.')
      const blob = await resp.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${contract.title.replace(/[^a-z0-9]/gi, '_')}.pdf`
      document.body.appendChild(a); a.click(); document.body.removeChild(a)
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button type="button" onClick={go} disabled={busy} style={{ ...ghostButton, opacity: busy ? 0.6 : 1 }}>{busy ? 'Downloading...' : 'Download PDF'}</button>
      {error && <span role="alert" style={{ fontSize: 12, color: 'var(--danger)' }}>{error}</span>}
    </>
  )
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

        return (
          <InvoicePortalLayout token={token} data={data}>
            <PortalPage title="Contracts" subtitle="Agreements for your sessions." testid="portal-contracts" max={1080}>
              {contracts.length === 0 ? (
                <EmptyState icon={FileText} title="No contracts yet" text="Contracts will show up here once your photographer sends one." />
              ) : (
                <>
                  {needsSig.length > 0 && (
                    <GroupCard title="Needs your signature" count={needsSig.length}>
                      {needsSig.map((c, i) => (
                        <ListRow key={c.id} first={i === 0} icon={Clock} title={c.title}
                          meta={<>{sessionTag(data, c)}<span>{c.sent_at ? `Sent ${day(c.sent_at)}` : 'Awaiting signature'}</span></>}
                          action={<a href={`/sign/${c.sign_token}`} style={{ ...primaryButton, padding: '9px 18px' }}>Review &amp; sign</a>} />
                      ))}
                    </GroupCard>
                  )}
                  {awaiting.length > 0 && (
                    <GroupCard title="Awaiting your photographer">
                      {awaiting.map((c, i) => (
                        <ListRow key={c.id} first={i === 0} icon={Clock} title={c.title}
                          meta={<>{sessionTag(data, c)}<span>You signed {day(c.signed_at)}</span></>}
                          action={<StatusPill>Awaiting countersign</StatusPill>} />
                      ))}
                    </GroupCard>
                  )}
                  {signed.length > 0 && (
                    <GroupCard title="Signed">
                      {signed.map((c, i) => (
                        <ListRow key={c.id} first={i === 0} icon={CheckCircle} iconColor="var(--success)"
                          title={<Link to={`/client/${token}/contracts/${c.id}`} style={{ color: 'inherit', textDecoration: 'none' }}>{c.title}</Link>}
                          meta={<>{sessionTag(data, c)}<span>Signed {day(c.signed_at, true)}</span></>}
                          action={<><StatusPill tone="ok">Signed</StatusPill><DownloadPdf contract={c} token={token} /></>} />
                      ))}
                    </GroupCard>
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
