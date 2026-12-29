import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { ListChecks, Lock, Copy, Check, ArrowUpRight } from 'lucide-react'
import { usePortalData } from '../hooks/usePortalData.js'
import { portalShotListUrl } from '../utils/portalShotLists.js'
import { PortalScreens, InvoicePortalLayout } from '../components/invoices/PortalInvoiceParts.jsx'
import { PortalPage, IconTile, EmptyState, SessionLink, cardStyle, primaryButton } from '../components/portal/PortalKit.jsx'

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

  return (
    <div data-testid="portal-shot-list" style={{ ...cardStyle, padding: 16 }}>
      <div className="flex items-start gap-3.5">
        <IconTile icon={ListChecks} tone="accent" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p style={{ margin: 0, fontSize: 15, fontWeight: 600, color: 'var(--text)' }}>
              <SessionLink token={token} data={data} sessionId={list.session_id} fallbackName={list.session_name} />
            </p>
            {!list.joined && (
              <span style={{ fontSize: 11, fontWeight: 700, borderRadius: 999, padding: '2px 8px', background: 'var(--warning-subtle)', color: 'var(--warning)' }}>New</span>
            )}
            {list.is_locked && (
              <span style={{ fontSize: 11, fontWeight: 600, borderRadius: 999, padding: '2px 8px', background: 'var(--surface-raised)', color: 'var(--text-muted)' }}>View only</span>
            )}
          </div>
          <p style={{ margin: '3px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>{meta}</p>
          {list.intro_note && (
            <p style={{ margin: '8px 0 0', fontSize: 14, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>{list.intro_note}</p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 flex-wrap mt-3.5">
        <a href={portalShotListUrl(list, client)} target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5" style={primaryButton}>
          {list.joined ? 'Open shot list' : 'Pick your poses'}<ArrowUpRight size={14} style={{ display: 'inline', marginLeft: 4, verticalAlign: '-2px' }} />
        </a>
        {list.access_code && (
          <button type="button" onClick={copyCode} data-testid="portal-shot-list-code"
            title="Copy the access code"
            className="inline-flex items-center gap-1.5 rounded-lg px-3 text-sm"
            style={{ height: 36, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', cursor: 'pointer' }}>
            <Lock size={13} style={{ color: 'var(--text-muted)' }} />
            <span style={{ color: 'var(--text-muted)' }}>Access code</span>
            <b style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', letterSpacing: '0.06em' }}>{list.access_code}</b>
            {copied ? <Check size={13} style={{ color: 'var(--success)' }} /> : <Copy size={13} style={{ color: 'var(--text-muted)' }} />}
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
  const portal = usePortalData(token)

  return (
    <PortalScreens token={token} portal={portal}>
      {data => {
        const lists = data.shot_lists || []
        return (
          <InvoicePortalLayout token={token} data={data}>
            <PortalPage title="Shot lists" testid="portal-shot-lists"
              subtitle={lists.length > 0 ? 'Favorite the poses you love, leave comments and add your own ideas before your session.' : null}>
              {lists.length === 0 ? (
                <EmptyState icon={ListChecks} title="No shot lists yet"
                  text="When your photographer shares a shot list for one of your sessions, it shows up here." />
              ) : (
                <div className="space-y-3">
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
