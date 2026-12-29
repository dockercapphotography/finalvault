import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { ListChecks, Lock, Copy, Check } from 'lucide-react'
import { usePortalData } from '../hooks/usePortalData.js'
import { useMediaQuery } from '../hooks/useMediaQuery.js'
import { portalShotListUrl } from '../utils/portalShotLists.js'
import { shotListImageUrl } from '../utils/shotListPublicApi.js'
import { PortalScreens, InvoicePortalLayout } from '../components/invoices/PortalInvoiceParts.jsx'
import { PortalPage, StatusPill, SessionTag, EmptyState, cardStyle, primaryButton, ghostButton } from '../components/portal/PortalKit.jsx'

// Client portal: the client's shot lists (v1.7.0 step 9, sql/143; the board
// look in v1.7.2, sql/172). One card per list whose link is on: the session,
// how many poses, how many the client has picked and commented on, a progress
// bar, the photographer's note, the access code if there is one, and Open,
// which goes to the shot list with the join form filled in. "New" marks lists
// the client hasn't joined yet (the sidebar dot follows the same rule). A list
// whose code the photographer keeps back shows as Locked with an Unlock button.
// Under the cards, the poses of the selected list as a grid, picks marked.

function poseWord(n) {
  return `${n} pose${n === 1 ? '' : 's'}`
}

function ShotListCard({ list, client, selected, selectable, onSelect }) {
  const [copied, setCopied] = useState(false)
  const url = portalShotListUrl(list, client)
  const locked = list.is_locked
  // A list the photographer keeps the code for, that the client hasn't opened yet.
  const gated = !!list.code_withheld && !list.joined
  const picked = list.picked_count || 0
  const total = list.pose_count || 0
  const pct = total > 0 ? Math.min(100, Math.round((picked / total) * 100)) : 0

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(list.access_code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* the code is on screen anyway */ }
  }

  const meta = list.joined
    ? `${poseWord(total)} · ${picked} picked · ${list.comment_count || 0} comment${list.comment_count === 1 ? '' : 's'}`
    : poseWord(total)

  return (
    <section data-testid="portal-shot-list" data-selected={selected ? 'true' : 'false'}
      onClick={selectable ? onSelect : undefined}
      style={{ ...cardStyle, padding: '18px 20px', cursor: selectable ? 'pointer' : 'default',
        borderColor: selected ? 'var(--accent)' : 'var(--border)' }}>
      <div className="flex gap-2 flex-wrap" style={{ marginBottom: 8 }}>
        {gated && <StatusPill>Locked</StatusPill>}
        {!gated && !list.joined && !locked && <StatusPill tone="accent">New</StatusPill>}
        {!gated && list.joined && !locked && <StatusPill tone="accent">Open</StatusPill>}
        {locked && <StatusPill>View only</StatusPill>}
        <SessionTag>{list.session_name || 'Session'}</SessionTag>
      </div>
      <p style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>Shot list</p>

      {gated ? (
        <p data-testid="portal-shot-list-code-withheld" className="flex items-center gap-1.5"
          style={{ margin: '4px 0 12px', fontSize: 13, color: 'var(--text-secondary)' }}>
          <Lock size={14} />Enter the code from your photographer
        </p>
      ) : (
        <p style={{ margin: '4px 0 12px', fontSize: 13, color: 'var(--text-secondary)' }}>{meta}</p>
      )}

      {!gated && list.joined && total > 0 && (
        <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} data-testid="portal-shot-list-progress"
          style={{ height: 6, borderRadius: 3, background: 'var(--border)', marginBottom: 12 }}>
          <div style={{ width: `${pct}%`, height: 6, borderRadius: 3, background: 'var(--accent)' }} />
        </div>
      )}

      {list.intro_note && (
        <p style={{ margin: '0 0 12px', fontSize: 14, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>{list.intro_note}</p>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        {gated ? (
          <a href={url} target="_blank" rel="noopener noreferrer" data-testid="portal-shot-list-unlock" style={ghostButton}>Unlock</a>
        ) : (
          <a href={url} target="_blank" rel="noopener noreferrer" style={primaryButton}>
            {list.joined ? 'Open shot list' : 'Pick your poses'}
          </a>
        )}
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
      </div>
    </section>
  )
}

// One pose: the picture (the worker checks it is on the list), its number, and
// "Favorite" when the client has picked it. A picture that won't load leaves
// the grey tile with its name.
function PoseTile({ pose, n, list, url }) {
  const [broken, setBroken] = useState(false)
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Pose ${n}`} data-testid="portal-shot-list-pose"
      style={{ position: 'relative', display: 'block', textDecoration: 'none' }}>
      <div style={{ position: 'relative', width: '100%', aspectRatio: '3 / 4', background: 'var(--surface-raised)', borderRadius: 12, overflow: 'hidden',
        display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)', fontSize: 12 }}>
        {pose.image_key && !broken
          ? <img src={shotListImageUrl(pose.image_key, list.share_token, list.viewer_id)} alt="" loading="lazy" onError={() => setBroken(true)}
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
          : <span>Pose {n}</span>}
      </div>
      <span style={{ position: 'absolute', top: 8, left: 8, width: 24, height: 24, borderRadius: '50%', background: 'var(--surface)', color: 'var(--text)',
        fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--border)' }}>{n}</span>
      {pose.picked && (
        <span data-testid="portal-shot-list-pose-picked" style={{ position: 'absolute', bottom: 8, left: 8 }}><StatusPill tone="accent">Favorite</StatusPill></span>
      )}
    </a>
  )
}

function PoseGrid({ list, client }) {
  const phone = useMediaQuery('(max-width: 639px)')
  const poses = list.poses || []
  const total = list.pose_count || poses.length
  const url = portalShotListUrl(list, client)
  return (
    <section data-testid="portal-shot-list-poses" className="space-y-3">
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>Poses for {list.session_name || 'this session'}</h2>
        <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
          {list.joined ? `${list.picked_count || 0} of ${total} picked` : poseWord(total)}
        </span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${phone ? 2 : 4}, minmax(0, 1fr))`, gap: phone ? 10 : 14 }}>
        {poses.map((p, i) => <PoseTile key={p.id} pose={p} n={i + 1} list={list} url={url} />)}
      </div>
      {total > poses.length && (
        <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
          Showing {poses.length} of {total}. <a href={url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--link)', fontWeight: 600 }}>Open the shot list</a> to see them all.
        </p>
      )}
    </section>
  )
}

function ShotListsBody({ lists, data }) {
  const withPoses = lists.filter(l => (l.poses || []).length > 0)
  const [chosen, setChosen] = useState(null)
  const shown = withPoses.find(l => l.id === chosen) || withPoses[0] || null
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 420px), 1fr))', gap: 16 }}>
        {lists.map(l => (
          <ShotListCard key={l.id} list={l} client={data.client}
            selectable={withPoses.length > 1 && (l.poses || []).length > 0}
            selected={withPoses.length > 1 && shown?.id === l.id}
            onSelect={() => setChosen(l.id)} />
        ))}
      </div>
      {shown && <PoseGrid list={shown} client={data.client} />}
    </>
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
              ) : <ShotListsBody lists={lists} data={data} />}
            </PortalPage>
          </InvoicePortalLayout>
        )
      }}
    </PortalScreens>
  )
}
