import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Copy, Images, Lock, MoreVertical, Pencil, Plus, Trash2 } from 'lucide-react'
import PortalMenu from '../components/ui/PortalMenu.jsx'
import RenameModal from '../components/ui/RenameModal.jsx'
import { IconButton } from '../components/tools/controls.jsx'
import { deleteProject, duplicateProject, listProjects, renameProject } from '../components/collage/store.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useMediaQuery } from '../hooks/useMediaQuery.js'
import { APP_HEIGHT, useAppHeight } from '../hooks/useAppHeight.js'

// Tools -> Collage: start a new one, or go on with one made earlier.

function editedOn(when) {
  const d = new Date(when), now = new Date()
  if (d.toDateString() === now.toDateString()) return 'Edited today'
  return `Edited ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' })}`
}

// One saved collage. Its menu sits next to the name, clear of the picture.
function Saved({ project: p, onOpen, onRename, onDuplicate, onDelete }) {
  return (
    <div className="min-w-0">
      <button type="button" onClick={onOpen} aria-label={`Open ${p.name}`} className="flex items-center justify-center w-full rounded-xl p-3" style={{ height: 200, border: 'none', background: 'var(--surface-raised)', cursor: 'pointer' }}>
        {p.thumb ? <img src={p.thumb} alt="" className="max-w-full max-h-full" style={{ boxShadow: '0 1px 4px rgba(0,0,0,0.2)' }} />
          : p.locked ? <Lock size={22} style={{ color: 'var(--text-muted)' }} aria-label="Uses photos from a locked gallery" /> : <Images size={22} style={{ color: 'var(--text-muted)' }} />}
      </button>
      <div className="flex items-start mt-2">
        <button type="button" onClick={onOpen} tabIndex={-1} className="flex-1 min-w-0 text-left" style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}>
          <span className="block text-sm font-medium truncate" style={{ color: 'var(--text)' }}>{p.name}</span>
          <span className="block text-xs" style={{ color: 'var(--text-secondary)' }}>{editedOn(p.updatedAt)}</span>
        </button>
        <PortalMenu mobileList trigger={<MoreVertical size={16} />} triggerLabel={`Options for ${p.name}`}
          triggerClassName="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" triggerStyle={{ background: 'none', color: 'var(--text-secondary)', cursor: 'pointer', marginRight: -6 }}
          items={[
            { label: 'Rename', icon: <Pencil size={13} />, onClick: onRename },
            { label: 'Duplicate', icon: <Copy size={13} />, onClick: onDuplicate },
            { label: 'Delete', icon: <Trash2 size={13} />, danger: true, onClick: () => {}, confirm: { title: `Delete "${p.name}"?`, message: 'This cannot be undone.', confirmLabel: 'Delete', onConfirm: onDelete } },
          ]} />
      </div>
    </div>
  )
}

export default function CollageList() {
  const navigate = useNavigate()
  const phone = useMediaQuery('(max-width: 767px)')
  const [projects, setProjects] = useState(null)
  const [renaming, setRenaming] = useState(null)
  const [error, setError] = useState('')
  useAppHeight()
  useDocumentTitle('Collage')

  const refresh = useCallback(() => listProjects().then(list => { setProjects(list); setError('') })
    .catch(() => { setProjects(p => p || []); setError("Your collages couldn't be loaded. Check your connection and reload the page.") }), [])
  useEffect(() => { refresh() }, [refresh])

  // Runs a change from a menu, then shows the list as it is now.
  async function change(run) {
    let failed = ''
    try { await run() } catch (err) { failed = err.message || 'That didn’t work. Try again.' }
    await refresh()
    if (failed) setError(failed)
  }
  const create = () => navigate(`/tools/collage/${crypto.randomUUID()}`, { state: { isNew: true } })

  return (
    <div className="fv-tool flex flex-col" style={{ height: APP_HEIGHT, background: 'var(--bg)' }}>
      <header className="flex items-center gap-2 shrink-0" style={{ height: phone ? 56 : 64, padding: phone ? '0 12px 0 4px' : '0 24px 0 12px', background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
        <IconButton icon={ArrowLeft} iconSize={18} size={phone ? 44 : 36} label="Back to Tools" onClick={() => navigate('/tools')} />
        <h1 className="text-base font-semibold" style={{ margin: 0, color: 'var(--text)' }}>Collage</h1>
      </header>
      <main className="flex-1 min-h-0 overflow-y-auto">
        {error && <p role="alert" className="text-sm px-4 md:px-8 pt-6" style={{ margin: 0, color: 'var(--danger)' }}>{error}</p>}
        {!projects ? <div className="flex justify-center py-24"><div className="w-6 h-6 border-2 rounded-full animate-spin" style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} /></div> : (
          <div className="grid gap-x-5 gap-y-7 p-4 md:p-8" data-testid="collage-list" style={{ gridTemplateColumns: phone ? 'repeat(2, minmax(0, 1fr))' : 'repeat(auto-fill, minmax(210px, 1fr))', maxWidth: 1440 }}>
            <button type="button" onClick={create} className="fv-ghost flex flex-col items-center justify-center gap-3 rounded-xl text-sm font-semibold" data-testid="new-collage"
              style={{ height: 200, border: '2px dashed var(--border-strong)', background: 'var(--surface)', color: 'var(--text)', cursor: 'pointer' }}>
              <span className="flex items-center justify-center rounded-full" style={{ width: 44, height: 44, background: 'var(--accent)', color: 'var(--accent-fg)' }}><Plus size={22} /></span>New collage
            </button>
            {projects.map(p => <Saved key={p.id} project={p} onOpen={() => navigate(`/tools/collage/${p.id}`)} onRename={() => setRenaming(p)}
              onDuplicate={() => change(() => duplicateProject(p.id))} onDelete={() => change(() => deleteProject(p.id))} />)}
          </div>
        )}
      </main>
      <RenameModal open={!!renaming} value={renaming?.name} title="Rename collage" onClose={() => setRenaming(null)}
        onSave={name => change(() => renameProject(renaming, name.slice(0, 60)))} />
    </div>
  )
}
