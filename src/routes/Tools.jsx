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

function editedOn(when) {
  const d = new Date(when), now = new Date()
  if (d.toDateString() === now.toDateString()) return 'Edited today'
  return `Edited ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' })}`
}

export default function Tools() {
  const navigate = useNavigate()
  const [projects, setProjects] = useState(null)
  const [renaming, setRenaming] = useState(null)
  const [error, setError] = useState('')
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

      <section aria-label="Collage" className="rounded-xl overflow-hidden flex flex-col sm:flex-row" style={{ maxWidth: 760, background: 'var(--surface)', border: '1px solid var(--border)' }}>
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

      {error && <p role="alert" className="text-sm" style={{ margin: 0, color: 'var(--danger)' }}>{error}</p>}

      {projects?.length > 0 && (
        <section aria-label="Your collages">
          <h2 className="text-base font-semibold" style={{ margin: '0 0 12px', color: 'var(--text)' }}>Your collages</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4" data-testid="collage-list">
            {projects.map(p => (
              <div key={p.id} className="relative min-w-0">
                <button type="button" onClick={() => navigate(`/tools/collage/${p.id}`)} className="block w-full text-left" style={{ background: 'none', border: 'none', padding: 0 }}>
                  <span className="flex items-center justify-center rounded-xl p-2.5" style={{ height: 160, background: 'var(--surface-raised)' }}>
                    {p.thumb ? <img src={p.thumb} alt="" className="max-w-full max-h-full" style={{ boxShadow: '0 1px 4px rgba(0,0,0,0.2)' }} />
                      : p.locked ? <Lock size={22} style={{ color: 'var(--text-muted)' }} aria-label="Uses photos from a locked gallery" /> : <Images size={22} style={{ color: 'var(--text-muted)' }} />}
                  </span>
                  <span className="block text-sm font-medium truncate mt-2" style={{ color: 'var(--text)' }}>{p.name}</span>
                  <span className="block text-xs" style={{ color: 'var(--text-secondary)' }}>{editedOn(p.updatedAt)}</span>
                </button>
                <div className="absolute top-2 right-2">
                  <PortalMenu mobileList trigger={<MoreVertical size={14} />} triggerLabel={`Options for ${p.name}`}
                    triggerClassName="w-7 h-7 rounded-full flex items-center justify-center" triggerStyle={{ background: 'rgba(0,0,0,0.45)', color: '#fff', cursor: 'pointer' }}
                    items={[
                      { label: 'Rename', icon: <Pencil size={13} />, onClick: () => setRenaming(p) },
                      { label: 'Duplicate', icon: <Copy size={13} />, onClick: () => change(() => duplicateProject(p.id)) },
                      { label: 'Delete', icon: <Trash2 size={13} />, danger: true, onClick: () => {}, confirm: { title: `Delete "${p.name}"?`, message: 'This cannot be undone.', confirmLabel: 'Delete', onConfirm: () => change(() => deleteProject(p.id)) } },
                    ]} />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
      <RenameModal open={!!renaming} value={renaming?.name} title="Rename collage" onClose={() => setRenaming(null)}
        onSave={name => change(() => renameProject(renaming, name.slice(0, 60)))} />
    </div>
  )
}
