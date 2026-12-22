import { useEffect, useMemo, useState } from 'react'
import { Sparkles } from 'lucide-react'
import Button from '../ui/Button.jsx'
import Modal from '../ui/Modal.jsx'
import Badge from '../ui/Badge.jsx'
import {
  getPoseTagDismissals, addPoseTagDismissal, renamePoseTag, deletePoseTag,
  movePoseTagToGroup, tidyPoseTagsWithAi,
} from '../../utils/poseApi.js'
import { findClusters, clusterSignature, orderForKeeping } from '../../utils/poseTagTidy.js'

// ── Tidy up (v1.7.1) ─────────────────────────────────────────────────────
// One place to clean the tag list: tags that look like duplicates (merge
// them), tags sitting in "Other" (move them to a real group) and tags no
// pose uses (delete them). Duplicates are found here in the browser; the
// AI button adds meaning-based matches and group ideas, sending tag names
// only (never photos). Nothing changes until a button is pressed.

const selectStyle = {
  background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)',
  borderRadius: 8, padding: '8px 10px', fontSize: 14, outline: 'none', maxWidth: '100%',
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const isOther = g => g.name.trim().toLowerCase() === 'other'

function Section({ title, count, hint, children, testId }) {
  return (
    <section className="space-y-3" data-testid={testId}>
      <div>
        <h3 className="text-sm font-semibold" style={{ color: 'var(--text)', margin: 0 }}>
          {title}{count > 0 && <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}> · {count}</span>}
        </h3>
        {hint && <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)', margin: 0 }}>{hint}</p>}
      </div>
      {children}
    </section>
  )
}

function Empty({ children }) {
  return <p className="text-sm" style={{ color: 'var(--text-muted)', margin: 0 }}>{children}</p>
}

function ClusterCard({ cluster, rowOf, countOf, busy, onMerge, onDismiss }) {
  const [keep, setKeep] = useState(cluster.tags[0])
  const [skipped, setSkipped] = useState(() => new Set())
  const folded = cluster.tags.filter(t => t !== keep && !skipped.has(t))
  // A merged-away tag's definition goes with it; the kept tag keeps its own.
  const losing = folded.filter(t => rowOf(t)?.definition?.trim() || rowOf(t)?.manual_only)

  function toggle(t) {
    setSkipped(prev => {
      const next = new Set(prev)
      if (next.has(t)) next.delete(t); else next.add(t)
      return next
    })
  }

  return (
    <div className="rounded-lg p-3 space-y-2" data-testid="tidy-cluster"
      style={{ border: '1px solid var(--border)', background: 'var(--surface)' }}>
      <div className="flex items-center gap-2 flex-wrap">
        <p className="text-xs" style={{ color: 'var(--text-secondary)', margin: 0 }}>Keep this one, fold the rest into it:</p>
        {cluster.ai && <Badge>AI</Badge>}
      </div>
      <div className="space-y-0.5">
        {cluster.tags.map(t => {
          const row = rowOf(t)
          const isKeep = t === keep
          return (
            <div key={t} className="flex items-center gap-2" style={{ minHeight: 40 }}>
              <label className="flex items-center gap-2 flex-1 min-w-0" style={{ cursor: 'pointer', minHeight: 40 }}>
                <input type="radio" name={`keep-${cluster.signature}`} checked={isKeep} onChange={() => setKeep(t)}
                  aria-label={`Keep ${t}`} data-testid="tidy-keep" style={{ width: 18, height: 18, flexShrink: 0 }} />
                <span className="text-sm truncate" style={{ color: 'var(--text)', fontWeight: isKeep ? 600 : 400 }}>{t}</span>
                {row?.manual_only && <Badge>Manual only</Badge>}
                {row?.definition?.trim() && <Badge>Has definition</Badge>}
              </label>
              <span className="text-xs shrink-0" style={{ color: 'var(--text-muted)' }}>{plural(countOf(t), 'pose')}</span>
              <label className="flex items-center gap-1 text-xs shrink-0"
                style={{ color: 'var(--text-secondary)', cursor: isKeep ? 'default' : 'pointer', visibility: isKeep ? 'hidden' : 'visible', minHeight: 40 }}>
                <input type="checkbox" checked={!skipped.has(t)} onChange={() => toggle(t)} aria-label={`Merge ${t}`}
                  style={{ width: 16, height: 16 }} />
                merge
              </label>
            </div>
          )
        })}
      </div>
      {losing.length > 0 && (
        <p className="text-xs" style={{ color: 'var(--warning)', margin: 0 }}>
          {losing.map(t => `“${t}”`).join(', ')} {losing.length === 1 ? 'has a definition or manual-only setting that goes' : 'have definitions or manual-only settings that go'} with {losing.length === 1 ? 'it' : 'them'}. “{keep}” keeps its own.
        </p>
      )}
      <div className="flex items-center justify-end gap-2 flex-wrap">
        <Button variant="ghost" size="sm" onClick={onDismiss} disabled={busy}>Not duplicates</Button>
        <Button size="sm" onClick={() => onMerge(keep, folded)} disabled={busy || folded.length === 0}>
          {folded.length > 0 ? `Merge into “${keep}”` : 'Merge'}
        </Button>
      </div>
    </div>
  )
}

export default function PoseTagTidy({ vocabulary, tagCounts, aiAllowed, onChanged, onClose, onToast }) {
  const [dismissed, setDismissed] = useState(null) // Set of signatures; null while loading
  const [handled, setHandled] = useState(() => new Set()) // clusters merged or dismissed this visit
  const [movedTags, setMovedTags] = useState(() => new Set())
  const [deletedTags, setDeletedTags] = useState(() => new Set())
  const [picked, setPicked] = useState(() => new Set()) // unused tags ticked for deleting
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const [ai, setAi] = useState(null) // { duplicates, groups }
  const [aiRunning, setAiRunning] = useState(false)
  const [loadError, setLoadError] = useState(null)

  useEffect(() => {
    let cancelled = false
    getPoseTagDismissals()
      .then(s => { if (!cancelled) setDismissed(s) })
      .catch(err => { if (!cancelled) { setLoadError(err.message || 'Could not load your earlier answers'); setDismissed(new Set()) } })
    return () => { cancelled = true }
  }, [])

  const showError = err => onToast({ message: err?.message || 'Something went wrong', type: 'error' })
  const countOf = t => tagCounts[t] || 0
  const groups = useMemo(() => [...vocabulary].sort((a, b) => a.sort_order - b.sort_order), [vocabulary])
  const rows = useMemo(() => groups.flatMap(g => g.tags.map(t => ({ ...t, groupName: g.name, groupId: g.id }))), [groups])
  const rowMap = useMemo(() => new Map(rows.map(r => [r.tag, r])), [rows])
  const rowOf = t => rowMap.get(t)
  const live = useMemo(() => rows.filter(r => !deletedTags.has(r.tag)), [rows, deletedTags])

  // ── 1. Possible duplicates ──
  const clusters = useMemo(() => {
    if (!dismissed) return []
    const liveNames = new Set(live.map(r => r.tag))
    const local = findClusters(live.map(r => ({ tag: r.tag, count: countOf(r.tag) })), dismissed)
    const seen = new Set(local.map(c => c.signature))
    const countMap = new Map(live.map(r => [r.tag, countOf(r.tag)]))
    const fromAi = (ai?.duplicates || [])
      .map(c => c.filter(t => liveNames.has(t)))
      .filter(c => c.length >= 2)
      .map(c => ({ tags: orderForKeeping(c, countMap), signature: clusterSignature(c), ai: true }))
      .filter(c => !dismissed.has(c.signature) && !seen.has(c.signature))
    return [...local, ...fromAi].filter(c => !handled.has(c.signature))
  // countOf reads tagCounts
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, dismissed, ai, handled, tagCounts])

  async function handleMerge(cluster, keep, folded) {
    setBusy(true)
    try {
      for (const t of folded) await renamePoseTag(t, keep)
      setHandled(prev => new Set(prev).add(cluster.signature))
      setDeletedTags(prev => new Set([...prev, ...folded]))
      onToast({ message: `Merged ${folded.map(t => `“${t}”`).join(', ')} into “${keep}”`, type: 'success' })
      onChanged()
    } catch (err) { showError(err); onChanged() }
    finally { setBusy(false) }
  }

  async function handleDismiss(cluster) {
    setBusy(true)
    try {
      await addPoseTagDismissal(cluster.signature)
      setDismissed(prev => new Set(prev).add(cluster.signature))
    } catch (err) { showError(err) }
    finally { setBusy(false) }
  }

  // ── 2. In "Other" ──
  const otherGroup = groups.find(isOther)
  const targets = groups.filter(g => !isOther(g))
  const otherTags = otherGroup ? otherGroup.tags.filter(t => !movedTags.has(t.tag) && !deletedTags.has(t.tag)) : []

  async function handleMove(tagRow, groupId) {
    const group = groups.find(g => g.id === groupId)
    if (!group) return
    setBusy(true)
    try {
      await movePoseTagToGroup(tagRow, group)
      setMovedTags(prev => new Set(prev).add(tagRow.tag))
      onToast({ message: `“${tagRow.tag}” moved to ${group.name}`, type: 'success' })
      onChanged()
    } catch (err) { showError(err) }
    finally { setBusy(false) }
  }

  // ── 3. Never used ──
  const unused = live.filter(r => countOf(r.tag) === 0)
  const pickedUnused = unused.filter(r => picked.has(r.tag))

  function togglePicked(tag) {
    setConfirmDelete(false)
    setPicked(prev => {
      const next = new Set(prev)
      if (next.has(tag)) next.delete(tag); else next.add(tag)
      return next
    })
  }

  async function handleDeleteUnused() {
    setBusy(true)
    const done = []
    try {
      for (const r of pickedUnused) { await deletePoseTag(r.tag); done.push(r.tag) }
      onToast({ message: `Deleted ${plural(done.length, 'tag')}`, type: 'success' })
    } catch (err) { showError(err) }
    finally {
      setDeletedTags(prev => new Set([...prev, ...done]))
      setPicked(new Set())
      setConfirmDelete(false)
      setBusy(false)
      if (done.length) onChanged()
    }
  }

  // ── AI ──
  async function handleAi() {
    setAiRunning(true)
    try {
      const result = await tidyPoseTagsWithAi()
      setAi(result)
      const found = result.duplicates.length + Object.keys(result.groups).length
      onToast({ message: found ? 'AI ideas added below' : 'The AI found nothing more', type: 'success' })
    } catch (err) {
      onToast({
        message: err.status === 403 ? 'AI suggestions are not available right now (daily limit reached or switched off).' : err.message,
        type: 'error',
      })
    } finally { setAiRunning(false) }
  }

  const nothingToDo = dismissed && clusters.length === 0 && otherTags.length === 0 && unused.length === 0

  return (
    <Modal title="Tidy up tags" onClose={() => !busy && onClose()} size="lg">
      <div className="space-y-6" data-testid="pose-tag-tidy">
        {loadError && <p className="text-xs" style={{ color: 'var(--danger)', margin: 0 }}>{loadError}</p>}

        {aiAllowed && (
          <div className="flex items-center gap-3 flex-wrap rounded-lg p-3"
            style={{ background: 'var(--surface-raised)', border: '1px solid var(--border)' }}>
            <p className="text-xs flex-1" style={{ color: 'var(--text-secondary)', margin: 0, minWidth: 200 }}>
              The AI can spot tags that mean the same thing and suggest a group for tags in Other. It sees tag names only, never your photos, and counts as one AI use today.
            </p>
            <Button variant="secondary" size="sm" onClick={handleAi} disabled={aiRunning || busy} >
              <Sparkles size={13} />{aiRunning ? 'Looking…' : ai ? 'Ask again' : 'Find more with AI'}
            </Button>
          </div>
        )}

        {!dismissed && <Empty>Looking through your tags…</Empty>}
        {nothingToDo && <Empty>Your tag list looks tidy. Nothing to merge, move or delete.</Empty>}

        {dismissed && (
          <Section title="Possible duplicates" count={clusters.length} testId="tidy-duplicates"
            hint="Tags that look alike. Merging puts the poses from the others onto the one you keep.">
            {clusters.length === 0
              ? <Empty>No duplicates found.</Empty>
              : clusters.map(c => (
                <ClusterCard key={c.signature} cluster={c} rowOf={rowOf} countOf={countOf} busy={busy}
                  onMerge={(keep, folded) => handleMerge(c, keep, folded)} onDismiss={() => handleDismiss(c)} />
              ))}
          </Section>
        )}

        {dismissed && (
          <Section title="In “Other”" count={otherTags.length} testId="tidy-other"
            hint="Tags that landed in Other. Move each to the group it belongs in.">
            {otherTags.length === 0
              ? <Empty>{otherGroup ? 'Nothing left in Other.' : 'You have no Other group.'}</Empty>
              : (
                <div className="rounded-lg overflow-hidden" style={{ border: '1px solid var(--border)' }}>
                  {otherTags.map((t, i) => {
                    const idea = ai?.groups?.[t.tag]
                    const ideaGroup = idea && targets.find(g => g.name === idea)
                    return (
                      <div key={t.id} className="flex items-center gap-2 flex-wrap px-3 py-2" data-testid="tidy-other-row"
                        style={{ borderTop: i ? '1px solid var(--border)' : 'none', minHeight: 48 }}>
                        <span className="text-sm flex-1 min-w-0" style={{ color: 'var(--text)', minWidth: 120 }}>
                          {t.tag} <span className="text-xs" style={{ color: 'var(--text-muted)' }}>· {plural(countOf(t.tag), 'pose')}</span>
                        </span>
                        {ideaGroup && (
                          <Button variant="ghost" size="sm" disabled={busy} onClick={() => handleMove(t, ideaGroup.id)}>
                            <Sparkles size={12} />Move to {ideaGroup.name}
                          </Button>
                        )}
                        <select value="" disabled={busy || targets.length === 0} aria-label={`Move ${t.tag} to a group`}
                          onChange={e => e.target.value && handleMove(t, e.target.value)} style={selectStyle} data-testid="tidy-move">
                          <option value="">Move to…</option>
                          {targets.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                        </select>
                      </div>
                    )
                  })}
                </div>
              )}
          </Section>
        )}

        {dismissed && (
          <Section title="Never used" count={unused.length} testId="tidy-unused"
            hint="Tags no pose has. Deleting only removes them from your list.">
            {unused.length === 0
              ? <Empty>Every tag is used on at least one pose.</Empty>
              : (
                <>
                  <div className="rounded-lg overflow-hidden" style={{ border: '1px solid var(--border)' }}>
                    {unused.map((r, i) => (
                      <label key={r.id} className="flex items-center gap-3 px-3" data-testid="tidy-unused-row"
                        style={{ borderTop: i ? '1px solid var(--border)' : 'none', minHeight: 44, cursor: 'pointer' }}>
                        <input type="checkbox" checked={picked.has(r.tag)} onChange={() => togglePicked(r.tag)}
                          aria-label={`Select ${r.tag}`} style={{ width: 18, height: 18, flexShrink: 0 }} />
                        <span className="text-sm flex-1 min-w-0 truncate" style={{ color: 'var(--text)' }}>{r.tag}</span>
                        {(r.definition?.trim() || r.manual_only) && <Badge>{r.manual_only ? 'Manual only' : 'Has definition'}</Badge>}
                        <span className="text-xs shrink-0" style={{ color: 'var(--text-muted)' }}>{r.groupName}</span>
                      </label>
                    ))}
                  </div>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <Button variant="ghost" size="sm" disabled={busy}
                      onClick={() => { setConfirmDelete(false); setPicked(pickedUnused.length === unused.length ? new Set() : new Set(unused.map(r => r.tag))) }}>
                      {pickedUnused.length === unused.length ? 'Select none' : 'Select all'}
                    </Button>
                    {!confirmDelete ? (
                      <Button variant="danger" size="sm" disabled={busy || pickedUnused.length === 0} onClick={() => setConfirmDelete(true)}>
                        Delete selected{pickedUnused.length ? ` (${pickedUnused.length})` : ''}
                      </Button>
                    ) : (
                      <div className="flex items-center gap-2 flex-wrap" data-testid="tidy-confirm">
                        <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                          Delete {plural(pickedUnused.length, 'tag')} from your list?
                        </span>
                        <Button variant="secondary" size="sm" disabled={busy} onClick={() => setConfirmDelete(false)}>Cancel</Button>
                        <Button variant="danger" size="sm" disabled={busy} onClick={handleDeleteUnused}>Yes, delete</Button>
                      </div>
                    )}
                  </div>
                </>
              )}
          </Section>
        )}

        <div className="flex justify-end">
          <Button variant="secondary" onClick={onClose} disabled={busy}>Done</Button>
        </div>
      </div>
    </Modal>
  )
}
