import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Copy, Images, Lock, Monitor, MoreVertical, Pencil, Plus, QrCode, Receipt, Trash2 } from 'lucide-react'
import Button from '../components/ui/Button.jsx'
import PageHeader from '../components/ui/PageHeader.jsx'
import PortalMenu from '../components/ui/PortalMenu.jsx'
import RenameModal from '../components/ui/RenameModal.jsx'
import { deleteProject, duplicateProject, listProjects, renameProject } from '../components/collage/store.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'

// Tools: small makers that use what is already in the account: collages, and
// the order page with its sign, and the slideshow for the booth.

const FEW = 4 // collages shown before "Show all"

function editedOn(when) {
  const d = new Date(when), now = new Date()
  if (d.toDateString() === now.toDateString()) return 'Edited today'
  return `Edited ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' })}`
}

// One saved collage. Its menu sits next to the name, clear of the picture.
function Saved({ project: p, onOpen, onRename, onDuplicate, onDelete }) {
  return (
    <div className="min-w-0">
      <button type="button" onClick={onOpen} aria-label={`Open ${p.name}`} className="flex items-center justify-center w-full rounded-lg p-2.5" style={{ height: 150, border: 'none', background: 'var(--surface-raised)', cursor: 'pointer' }}>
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

export default function Tools() {
  const navigate = useNavigate()
  const [projects, setProjects] = useState(null)
  const [renaming, setRenaming] = useState(null)
  const [error, setError] = useState('')
  const [all, setAll] = useState(false)
  useDocumentTitle('Tools')

  const refresh = useCallback(() => listProjects().then(setProjects)
    .catch(() => setError("Your collages couldn't be loaded. Check your connection and reload the page.")), [])
  useEffect(() => { refresh() }, [refresh])

  // Runs a change from a card's menu, then shows the list as it is now.
  async function change(run) {
    setError('')
    let failed = ''
    try { await run() } catch (err) { failed = err.message || 'That didn’t work. Try again.' }
    await refresh()
    if (failed) setError(failed)
  }

  const create = () => navigate(`/tools/collage/${crypto.randomUUID()}`, { state: { isNew: true } })

  return (
    <div className="space-y-7">
      <PageHeader title="Tools" subtitle="Made from the photos, logo and prices already in your account." />

      <section aria-label="Collage" className="rounded-xl overflow-hidden" style={{ maxWidth: 760, background: 'var(--surface)', border: '1px solid var(--border)' }}>
        <div className="flex flex-col sm:flex-row">
          <div className="flex items-center justify-center shrink-0 p-6 sm:w-56" style={{ background: 'var(--surface-raised)' }} aria-hidden="true">
            <div className="grid gap-1.5" style={{ width: 112, height: 140, gridTemplateColumns: '2fr 1fr', gridTemplateRows: '1fr 1fr' }}>
              {['span 2', 'auto', 'auto'].map((row, i) => (
                <div key={i} className="flex items-center justify-center rounded" style={{ gridRow: row, background: i ? '#a5b4fc' : 'var(--accent)' }}>
                  {i === 0 && <Images size={26} color="#fff" strokeWidth={1.6} />}
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-col items-start justify-center gap-1 p-5 sm:p-7">
            <h2 className="text-base font-semibold" style={{ margin: 0, color: 'var(--text)' }}>Collage</h2>
            <p className="text-sm" style={{ margin: '0 0 14px', color: 'var(--text-secondary)' }}>Pick photos from any gallery, choose a layout, and export for Instagram, a story or a print.</p>
            <Button onClick={create}><Plus size={15} /><span data-testid="new-collage">New collage</span></Button>
          </div>
        </div>
        {error && <p role="alert" className="text-sm px-5 py-4" style={{ margin: 0, color: 'var(--danger)', borderTop: '1px solid var(--border)' }}>{error}</p>}
        {projects?.length > 0 && (
          <div className="p-5" style={{ borderTop: '1px solid var(--border)' }}>
            <div className="flex items-center justify-between gap-3 mb-3" style={{ minHeight: 30 }}>
              <h3 className="text-sm font-semibold" style={{ margin: 0, color: 'var(--text)' }}>Your collages</h3>
              {projects.length > FEW && <Button size="sm" variant="secondary" onClick={() => setAll(!all)}><span data-testid="collages-all">{all ? 'Show fewer' : `Show all ${projects.length}`}</span></Button>}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4" data-testid="collage-list">
              {(all ? projects : projects.slice(0, FEW)).map(p => <Saved key={p.id} project={p} onOpen={() => navigate(`/tools/collage/${p.id}`)} onRename={() => setRenaming(p)}
                onDuplicate={() => change(() => duplicateProject(p.id))} onDelete={() => change(() => deleteProject(p.id))} />)}
            </div>
          </div>
        )}
      </section>

      <section aria-label="Order page" className="rounded-xl overflow-hidden flex flex-col sm:flex-row" style={{ maxWidth: 760, background: 'var(--surface)', border: '1px solid var(--border)' }}>
        <div className="flex items-center justify-center shrink-0 p-6 sm:w-56" style={{ background: 'var(--surface-raised)' }} aria-hidden="true">
          <div className="flex items-center justify-center rounded" style={{ width: 112, height: 140, background: 'var(--accent)' }}><QrCode size={56} color="#fff" strokeWidth={1.4} /></div>
        </div>
        <div className="flex flex-col items-start justify-center gap-1 p-5 sm:p-7">
          <h2 className="text-base font-semibold" style={{ margin: 0, color: 'var(--text)' }}>Order page</h2>
          <p className="text-sm" style={{ margin: '0 0 14px', color: 'var(--text-secondary)' }}>Customers scan one code at your booth, choose what they want and pay. Each order becomes an invoice.</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => navigate('/tools/orders')}><Pencil size={15} /><span data-testid="order-setup">Set up</span></Button>
            <Button variant="secondary" onClick={() => navigate('/financials?view=orders')}><Receipt size={15} />See orders</Button>
          </div>
        </div>
      </section>

      <section aria-label="Booth screen" className="rounded-xl overflow-hidden flex flex-col sm:flex-row" style={{ maxWidth: 760, background: 'var(--surface)', border: '1px solid var(--border)' }}>
        <div className="flex items-center justify-center shrink-0 p-6 sm:w-56" style={{ background: 'var(--surface-raised)' }} aria-hidden="true">
          <div className="grid rounded overflow-hidden" style={{ width: 152, height: 86, gridTemplateColumns: '1fr 1fr 44px', gap: 3, background: '#0b0f19', border: '4px solid #0b0f19' }}>
            <div style={{ background: '#a5b4fc' }} /><div style={{ background: '#a5b4fc' }} /><div className="flex items-end justify-center pb-2" style={{ background: 'var(--accent)' }}><QrCode size={28} color="#fff" strokeWidth={1.6} /></div>
          </div>
        </div>
        <div className="flex flex-col items-start justify-center gap-1 p-5 sm:p-7">
          <h2 className="text-base font-semibold" style={{ margin: 0, color: 'var(--text)' }}>Booth screen</h2>
          <p className="text-sm" style={{ margin: '0 0 14px', color: 'var(--text-secondary)' }}>A slideshow for a second screen, with your order code and prices. Runs without internet once the photos are loaded.</p>
          <Button onClick={() => navigate('/tools/booth')}><Monitor size={15} /><span data-testid="booth-open">Open</span></Button>
        </div>
      </section>

      <RenameModal open={!!renaming} value={renaming?.name} title="Rename collage" onClose={() => setRenaming(null)}
        onSave={name => change(() => renameProject(renaming, name.slice(0, 60)))} />
    </div>
  )
}
