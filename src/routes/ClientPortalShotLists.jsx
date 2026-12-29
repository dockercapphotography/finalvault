import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { ListChecks, Lock, Copy, Check } from 'lucide-react'
import { usePortalData } from '../hooks/usePortalData.js'
import { portalShotListUrl } from '../utils/portalShotLists.js'
import { PortalScreens, InvoicePortalLayout } from '../components/invoices/PortalInvoiceParts.jsx'
import { PortalPage, StatusPill, SessionTag, EmptyState, cardStyle, primaryButton, ghostButton } from '../components/portal/PortalKit.jsx'

// Client portal: the client's shot lists (v1.7.0 step 9, sql/143). One card
// per list whose link is on: the session and date, how many poses, the
// photographer's note, the access code if there is one, and Open, which
// goes to the shot list with the join form filled in. "New" marks lists
// the client hasn't joined yet (the sidebar dot follows the same rule).

function formatDate(d) {
  if (!d) return null
  return new Date(`${d}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}

function ShotListCard({ list, client, token, data }) {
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

  const locked = list.is_locked
  return (
    <section data-testid="portal-shot-list" style={{ ...cardStyle, padding: '18px 20px' }}>
      <div className="flex gap-2 flex-wrap" style={{ marginBottom: 8 }}>
        {!list.joined && !locked && <StatusPill tone="accent">New</StatusPill>}
        {list.joined && !locked && <StatusPill tone="accent">Open</StatusPill>}
        {locked && <StatusPill>View only</StatusPill>}
        <SessionTag>{list.session_name || 'Session'}</SessionTag>
      </div>
      <p style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>Shot list</p>
      <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>{meta}</p>
      {list.intro_note && (
        <p style={{ margin: '10px 0 0', fontSize: 14, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>{list.intro_note}</p>
      )}

      <div className="flex items-center gap-2 flex-wrap" style={{ marginTop: 14 }}>
        <a href={portalShotListUrl(list, client)} target="_blank" rel="noopener noreferrer" style={primaryButton}>
          {list.joined ? 'Open shot list' : 'Pick your poses'}
        </a>
        {list.access_code && (
          <button type="button" onClick={copyCode} data-testid="portal-shot-list-code"
            title="Copy the access code"
            style={{ ...ghostButton, padding: '8px 12px', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Lock size={13} style={{ color: 'var(--text-muted)' }} />
            <span style={{ color: 'var(--text-secondary)' }}>Access code</span>
            <b style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', letterSpacing: '0.06em' }}>{list.access_code}</b>
            {copied ? <Check size={13} style={{ color: 'var(--success)' }} /> : <Copy size={13} style={{ color: 'var(--text-muted)' }} />}
          </button>
        )}
        {list.code_withheld && (
          <span data-testid="portal-shot-list-code-withheld" className="inline-flex items-center gap-1.5 text-sm" style={{ color: 'var(--text-secondary)' }}>
            <Lock size={13} />Your photographer will send you the access code
          </span>
        )}
      </div>
    </section>
  )
}

export default function ClientPortalShotLists() {
  const { token } = useParams()
  const portal = usePortalData(token)

  return (
    <PortalScreens token={token} portal={portal}>
      {data => {
        const lists = data.shot_lists || []
        return (
          <InvoicePortalLayout token={token} data={data}>
            <PortalPage title="Shot lists" testid="portal-shot-lists" max={1080}
              subtitle={lists.length > 0 ? 'Pick the poses you like before the shoot.' : null}>
              {lists.length === 0 ? (
                <EmptyState icon={ListChecks} title="No shot lists yet"
                  text="When your photographer shares a shot list for one of your sessions, it shows up here." />
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 420px), 1fr))', gap: 16 }}>
                  {lists.map(l => <ShotListCard key={l.id} list={l} client={data.client} token={token} data={data} />)}
                </div>
              )}
            </PortalPage>
          </InvoicePortalLayout>
        )
      }}
    </PortalScreens>
  )
}
