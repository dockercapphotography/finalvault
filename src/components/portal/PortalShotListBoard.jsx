import { useState } from 'react'
import { ListChecks, Lock, Copy, Check, Heart, MessageCircle } from 'lucide-react'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import { portalShotListUrl } from '../../utils/portalShotLists.js'
import { shotListImageUrl } from '../../utils/shotListPublicApi.js'
import { StatusPill, primaryButton, ghostButton } from './PortalKit.jsx'

// -- Shot list on the Session page (v1.7.2, sql/172 and 173) -----------------
// Laid out like the photographer's shot list card: one card with an icon,
// the title, a one-line summary and the actions in its header, a Poses /
// Picked switch, then the poses in groups (poses with no section first, then
// each section, then clients' own photos). Each pose is a 4:5 tile with its
// name and note underneath, a heart when the client has picked it and a
// comment count when it has comments.
//
// The header shows New / Open (has the client joined?), View only (the
// photographer locked the list), or Locked (the photographer keeps the
// access code, so the poses stay hidden until it is entered on the shot
// list page). Open goes to the shot list with the join form filled in.

const card = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, overflow: 'hidden' }
const pad = '0 20px'

function poseWord(n) {
  return `${n} pose${n === 1 ? '' : 's'}`
}

function Tile({ pose, name, url, list }) {
  const [broken, setBroken] = useState(false)
  const hasBadge = pose.picked || pose.comment_count > 0
  return (
    <div data-testid="portal-shot-list-pose">
      <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${name}`} style={{ display: 'block', textDecoration: 'none' }}>
        <div style={{ position: 'relative', aspectRatio: '4 / 5', borderRadius: 8, overflow: 'hidden', background: 'var(--surface-raised)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
          {pose.image_key && !broken
            ? <img src={shotListImageUrl(pose.image_key, list.share_token, list.viewer_id)} alt="" loading="lazy" onError={() => setBroken(true)}
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
            : <span>{name}</span>}
          {hasBadge && (
            <span style={{ position: 'absolute', bottom: 6, right: 6, display: 'flex', alignItems: 'center', gap: 8, padding: '2px 8px', borderRadius: 999,
              background: 'rgba(17,24,39,0.72)', color: '#fff', fontSize: 12, fontWeight: 600 }}>
              {pose.picked && (
                <span data-testid="portal-shot-list-pose-picked" title="Your favorite" style={{ display: 'flex', alignItems: 'center' }}>
                  <Heart size={11} fill="#fda4af" style={{ color: '#fda4af' }} />
                </span>
              )}
              {pose.comment_count > 0 && (
                <span data-testid="portal-shot-list-pose-comments" title={`${pose.comment_count} comment${pose.comment_count === 1 ? '' : 's'}`}
                  style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                  <MessageCircle size={11} />{pose.comment_count}
                </span>
              )}
            </span>
          )}
        </div>
      </a>
      <p style={{ margin: '6px 0 0', fontSize: 12, fontWeight: 500, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</p>
      {pose.note && (
        <p data-testid="portal-shot-list-pose-note" style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--text-muted)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{pose.note}</p>
      )}
    </div>
  )
}

// The poses in the order the photographer's card shows them.
function groupPoses(poses, sections) {
  const library = poses.filter(p => p.source !== 'client')
  const known = new Set((sections || []).map(s => s.id))
  const groups = [{ key: 'top', title: null, items: library.filter(p => !p.section_id || !known.has(p.section_id)) }]
  for (const s of sections || []) groups.push({ key: s.id, title: s.title, items: library.filter(p => p.section_id === s.id) })
  const fromClients = poses.filter(p => p.source === 'client')
  if (fromClients.length) groups.push({ key: 'clients', title: 'From clients', items: fromClients })
  return groups.filter(g => g.items.length > 0)
}

export default function SessionShotList({ list, client }) {
  const phone = useMediaQuery('(max-width: 639px)')
  const [tab, setTab] = useState('poses')
  const [copied, setCopied] = useState(false)
  const url = portalShotListUrl(list, client)
  const locked = list.is_locked
  // A list the photographer keeps the code for, that the client hasn't opened yet.
  const gated = !!list.code_withheld && !list.joined
  const poses = list.poses || []
  const total = list.pose_count || poses.length
  const picked = list.picked_count || 0
  const comments = list.comment_count || 0
  const pct = total > 0 ? Math.min(100, Math.round((picked / total) * 100)) : 0
  const showTabs = list.joined && !gated && poses.length > 0
  const shown = tab === 'picked' ? poses.filter(p => p.picked) : poses
  const groups = groupPoses(shown, list.sections)

  const summary = gated
    ? 'Locked until you enter your photographer\u2019s code'
    : list.joined
      ? `${poseWord(total)} \u00b7 ${picked} picked \u00b7 ${comments} comment${comments === 1 ? '' : 's'}`
      : poseWord(total)

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(list.access_code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* the code is on screen anyway */ }
  }

  return (
    <section data-testid="portal-shot-list" style={card}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '14px 20px' }}>
        <span style={{ width: 32, height: 32, borderRadius: 8, background: 'var(--accent-soft)', color: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <ListChecks size={16} />
        </span>
        <div style={{ flex: '1 1 180px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600, color: 'var(--text)' }}>Shot list</h2>
            {gated && <StatusPill>Locked</StatusPill>}
            {!gated && !list.joined && !locked && <StatusPill tone="accent">New</StatusPill>}
            {!gated && list.joined && !locked && <StatusPill tone="accent">Open</StatusPill>}
            {locked && <StatusPill>View only</StatusPill>}
          </div>
          {gated ? (
            <p data-testid="portal-shot-list-code-withheld" style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 5 }}>
              <Lock size={12} />Enter the code from your photographer
            </p>
          ) : (
            <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>{summary}</p>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {list.access_code && (
            <button type="button" onClick={copyCode} data-testid="portal-shot-list-code" title="Copy the access code"
              style={{ ...ghostButton, padding: '7px 12px', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Lock size={13} style={{ color: 'var(--text-muted)' }} />
              <span style={{ color: 'var(--text-secondary)' }}>Access code</span>
              <b style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', letterSpacing: '0.06em' }}>{list.access_code}</b>
              {copied ? <Check size={13} style={{ color: 'var(--success)' }} /> : <Copy size={13} style={{ color: 'var(--text-muted)' }} />}
            </button>
          )}
          {gated ? (
            <a href={url} target="_blank" rel="noopener noreferrer" data-testid="portal-shot-list-unlock" style={ghostButton}>Unlock</a>
          ) : (
            <a href={url} target="_blank" rel="noopener noreferrer" style={primaryButton}>{list.joined ? 'Open shot list' : 'Pick your poses'}</a>
          )}
        </div>
      </div>

      {!gated && list.joined && total > 0 && (
        <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} data-testid="portal-shot-list-progress"
          style={{ height: 4, background: 'var(--border)' }}>
          <div style={{ width: `${pct}%`, height: 4, background: 'var(--accent)' }} />
        </div>
      )}

      {list.intro_note && (
        <p style={{ margin: 0, padding: '12px 20px', fontSize: 14, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap', borderTop: '1px solid var(--border)' }}>{list.intro_note}</p>
      )}

      {showTabs && (
        <div role="tablist" aria-label="Shot list" style={{ display: 'flex', padding: pad, borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)' }}>
          {[['poses', 'Poses', poses.length], ['picked', 'Picked', poses.filter(p => p.picked).length]].map(([key, label, count]) => {
            const active = tab === key
            return (
              <button key={key} type="button" role="tab" aria-selected={active} onClick={() => setTab(key)} data-testid={`portal-shot-list-tab-${key}`}
                style={{ height: 42, marginRight: 20, display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, background: 'none', border: 'none', cursor: 'pointer',
                  borderBottom: `2px solid ${active ? 'var(--accent)' : 'transparent'}`, color: active ? 'var(--text)' : 'var(--text-secondary)', fontWeight: active ? 600 : 500 }}>
                {label}<span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>{count}</span>
              </button>
            )
          })}
        </div>
      )}

      {!gated && poses.length > 0 && (
        <div data-testid="portal-shot-list-poses">
          {groups.length === 0 ? (
            <p style={{ margin: 0, padding: '24px 20px', textAlign: 'center', fontSize: 14, color: 'var(--text-muted)' }}>
              Nothing picked yet. Open the shot list and tap the heart on the poses you like.
            </p>
          ) : groups.map((g, i) => (
            <div key={g.key} style={{ padding: '16px 20px', borderTop: i > 0 || (!showTabs && !list.intro_note) ? '1px solid var(--border)' : 'none' }}>
              {g.title && (
                <p style={{ margin: '0 0 12px', fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>
                  {g.title}<span style={{ marginLeft: 8, fontSize: 12, fontWeight: 400, color: 'var(--text-muted)' }}>{g.items.length}</span>
                </p>
              )}
              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${phone ? 3 : 4}, minmax(0, 1fr))`, gap: 12 }}>
                {g.items.map(p => <Tile key={p.id} pose={p} name={p.title?.trim() || `Pose ${poses.indexOf(p) + 1}`} url={url} list={list} />)}
              </div>
            </div>
          ))}
          {total > poses.length && (
            <p style={{ margin: 0, padding: '0 20px 16px', fontSize: 13, color: 'var(--text-secondary)' }}>
              Showing {poses.length} of {total}. <a href={url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--link)', fontWeight: 600 }}>Open the shot list</a> to see them all.
            </p>
          )}
        </div>
      )}
    </section>
  )
}
