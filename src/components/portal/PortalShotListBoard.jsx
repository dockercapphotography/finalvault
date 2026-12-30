import { useState } from 'react'
import { Lock, Copy, Check } from 'lucide-react'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import { portalShotListUrl } from '../../utils/portalShotLists.js'
import { shotListImageUrl } from '../../utils/shotListPublicApi.js'
import { StatusPill, SessionTag, cardStyle, primaryButton, ghostButton } from './PortalKit.jsx'

// -- Shot list board (v1.7.2, sql/172) ---------------------------------------
// The card and the pose grid for a client's shot list, as the Session page
// shows them. The card: whether the list is New / Open / Locked / View only,
// how many poses the client has picked and commented on, a progress bar, the
// photographer's note, the access code if there is one, and Open (which goes
// to the shot list with the join form filled in). A list whose code the
// photographer keeps back shows as Locked with an Unlock button. The grid:
// the list's poses, the client's favorites marked.

function poseWord(n) {
  return `${n} pose${n === 1 ? '' : 's'}`
}

export function ShotListCard({ list, client, showSession = true, selected = false, selectable = false, onSelect }) {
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
        {showSession && <SessionTag>{list.session_name || 'Session'}</SessionTag>}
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

export function PoseGrid({ list, client, title }) {
  const phone = useMediaQuery('(max-width: 639px)')
  const poses = list.poses || []
  const total = list.pose_count || poses.length
  const url = portalShotListUrl(list, client)
  return (
    <section data-testid="portal-shot-list-poses" className="space-y-3">
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>{title || `Poses for ${list.session_name || 'this session'}`}</h2>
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
