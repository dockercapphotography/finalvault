import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Lock, Search } from 'lucide-react'
import Modal from '../ui/Modal.jsx'
import Button from '../ui/Button.jsx'
import PoseCard from '../poses/PoseCard.jsx'
import { getPoses, getPoseFolders } from '../../utils/poseApi.js'
import { usePosePreviews } from '../../hooks/usePosePreviews.js'
import { usePoseUnlock } from '../../hooks/usePoseUnlock.js'
import PinDialog from '../poses/PoseUnlock.jsx'

// "Add poses" for a shot list: pick from the Pose Library (archived poses
// left out), narrowed by folder and a search over names and tags. Every
// card is a tap-to-select card here. "Select all" picks everything showing,
// so choosing a folder and then Select all adds the whole folder.
//
// Poses already on the list aren't shown. Also used by the session wizard.
//
// Props:
//   excludeIds : ids of poses already on the list
//   sections   : the list's sections ([{ id, title }]), for "Add to"
//   onAdd      : async (poseIds, sectionId|null, poses) => void
//   onClose    : () => void

const selectStyle = {
  width: '100%', background: 'var(--surface)', border: '1px solid var(--border)',
  color: 'var(--text)', borderRadius: 8, padding: '9px 12px', fontSize: 14, outline: 'none',
}

export default function ShotListPosePicker({ excludeIds = [], sections = [], defaultSectionId = null, onAdd, onClose }) {
  const [poses, setPoses] = useState(null)
  const [folders, setFolders] = useState([])
  const [loadError, setLoadError] = useState('')
  const [folderId, setFolderId] = useState('')
  const [search, setSearch] = useState('')
  const [sectionId, setSectionId] = useState(defaultSectionId || '')
  const [selected, setSelected] = useState(() => new Set())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // Locked poses are left out until the PIN is entered; unlocking reloads the list.
  const { unlocked } = usePoseUnlock()
  const [pinDialog, setPinDialog] = useState(false)

  useEffect(() => {
    let cancelled = false
    Promise.all([getPoses(), getPoseFolders()])
      .then(([p, f]) => { if (!cancelled) { setPoses(p.filter(x => !x.archived_at)); setFolders(f) } })
      .catch(err => { if (!cancelled) setLoadError(err.message || 'Couldn’t load your poses.') })
    return () => { cancelled = true }
  }, [unlocked])
  const hasLockedFolders = folders.some(f => f.is_locked)
  const visibleFolders = unlocked ? folders : folders.filter(f => !f.is_locked)

  const excluded = useMemo(() => new Set(excludeIds), [excludeIds])
  const available = useMemo(() => (poses || []).filter(p => !excluded.has(p.id)), [poses, excluded])
  const hiddenCount = (poses || []).length - available.length

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return available.filter(p => {
      if (folderId && !p.folderIds.includes(folderId)) return false
      if (!q) return true
      return (p.title || '').toLowerCase().includes(q) || p.tags.some(t => t.includes(q))
    })
  }, [available, folderId, search])

  const { previewUrls, previewFailed } = usePosePreviews(shown)

  const allShownSelected = shown.length > 0 && shown.every(p => selected.has(p.id))
  const folderName = folders.find(f => f.id === folderId)?.name

  function toggle(id) {
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  function toggleAllShown() {
    setSelected(prev => {
      const next = new Set(prev)
      if (allShownSelected) shown.forEach(p => next.delete(p.id))
      else shown.forEach(p => next.add(p.id))
      return next
    })
  }

  async function handleAdd() {
    if (!selected.size) return
    setSaving(true)
    setError('')
    try {
      // Keep the library's order (newest first), whatever order they were tapped in.
      const chosen = available.filter(p => selected.has(p.id))
      await onAdd(chosen.map(p => p.id), sectionId || null, chosen)
    } catch (err) {
      setError(err.message || 'Couldn’t add these poses.')
      setSaving(false)
    }
  }

  const count = selected.size

  // Portaled to the page: inside the wizard's bottom sheet (which slides in
  // with a transform) a fixed-position dialog would be trapped in the sheet.
  return createPortal(
    <Modal title="Add poses" onClose={onClose} size="xl">
      <div data-testid="shot-list-picker">
        {loadError ? (
          <p className="text-sm" style={{ color: 'var(--danger)' }}>{loadError}</p>
        ) : poses === null ? (
          <div className="flex justify-center py-10">
            <div className="w-5 h-5 border-2 border-t-transparent rounded-full animate-spin"
              style={{ borderColor: '#6366f1', borderTopColor: 'transparent' }} />
          </div>
        ) : poses.length === 0 ? (
          <p className="text-sm py-6 text-center" style={{ color: 'var(--text-muted)' }}>
            Your Pose Library is empty. Upload poses there first, then add them here.
          </p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 mb-3">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
                <input
                  type="search"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search names or tags…"
                  aria-label="Search poses"
                  style={{ ...selectStyle, paddingLeft: 32 }}
                />
              </div>
              <select value={folderId} onChange={e => setFolderId(e.target.value)} aria-label="Folder" style={selectStyle}>
                <option value="">All poses</option>
                {visibleFolders.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </div>

            {hasLockedFolders && !unlocked && (
              <div className="flex items-center justify-between gap-3 rounded-lg px-3 py-2 mb-3 text-xs" data-testid="shot-list-picker-locked"
                style={{ background: 'var(--surface-raised)', border: '1px solid var(--border)', color: 'var(--text-secondary)' }}>
                <span className="flex items-center gap-1.5"><Lock size={12} />Poses in locked folders are left out.</span>
                <button type="button" onClick={() => setPinDialog(true)} className="font-semibold shrink-0"
                  style={{ color: 'var(--accent-ink, var(--accent))', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>Enter PIN to include them</button>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 mb-3">
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {shown.length} {shown.length === 1 ? 'pose' : 'poses'}
                {hiddenCount > 0 && ` · ${hiddenCount} already on this list`}
              </p>
              {shown.length > 0 && (
                <button type="button" onClick={toggleAllShown} className="text-xs font-medium"
                  style={{ color: 'var(--accent-ink, var(--accent))', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
                  {allShownSelected ? 'Clear selection' : folderName && !search.trim() ? `Select all in ${folderName}` : `Select all ${shown.length}`}
                </button>
              )}
            </div>

            {shown.length === 0 ? (
              <p className="text-sm py-8 text-center" style={{ color: 'var(--text-muted)' }}>
                {available.length === 0 ? 'Every pose in your library is already on this list.' : 'No poses match.'}
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
                {shown.map(p => (
                  <PoseCard
                    key={p.id}
                    pose={p}
                    previewUrl={previewUrls[p.id]}
                    previewFailed={previewFailed[p.id]}
                    selected={selected.has(p.id)}
                    selectionMode
                    onOpen={toggle}
                    onToggleSelect={toggle}
                  />
                ))}
              </div>
            )}
          </>
        )}

        {/* Footer stays in view while the grid scrolls. It sits over the
            dialog's 20px bottom padding (bottom: -20), so nothing shows below it. */}
        <div className="sticky -mx-6 -mb-5 mt-4 px-6 py-3 flex flex-wrap items-center gap-3"
          style={{ bottom: -20, background: 'var(--surface)', borderTop: '1px solid var(--border)', zIndex: 1 }}>
          {sections.length > 0 && (
            <label className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
              Add to
              <select value={sectionId} onChange={e => setSectionId(e.target.value)} aria-label="Add to section"
                style={{ ...selectStyle, width: 'auto', padding: '6px 10px', fontSize: 13 }}>
                <option value="">No section</option>
                {sections.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
              </select>
            </label>
          )}
          {error && <p className="text-xs" style={{ color: 'var(--danger)' }}>{error}</p>}
          <div className="flex gap-2 ml-auto">
            <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button onClick={handleAdd} disabled={!count || saving}>
              {saving ? 'Adding…' : count ? `Add ${count} ${count === 1 ? 'pose' : 'poses'}` : 'Add poses'}
            </Button>
          </div>
        </div>
      </div>
      {pinDialog && (
        <PinDialog mode="enter" title="Enter your pose PIN" description="To include poses from locked folders."
          onClose={() => setPinDialog(false)} onDone={() => setPinDialog(false)} />
      )}
    </Modal>,
    document.body,
  )
}
