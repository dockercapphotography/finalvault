import { useEffect } from 'react'
import { Copy, MoreHorizontal, Pencil, Plus, Star, StarOff, Trash2 } from 'lucide-react'
import PortalMenu from '../ui/PortalMenu.jsx'
import { useNewAccount } from './newAccount.js'

// One kind of template on the New UI's Account page: a compact list that opens
// a template with a click. Empty kinds take one line.
//
//   kind       counted under this name
//   empty      what happens without a template
//   line(t)    the gray line under the name; extra(t), before(t), warn(t) optional
//   onDefault  leave out when there is no default to pick

export default function TemplateGroup({ kind, title, empty, loaded, templates, line, extra, before, warn, defaultId, onNew, onEdit, onDuplicate, onDelete, onDefault, deleteNote = 'This cannot be undone.', testId }) {
  const onCount = useNewAccount()?.onCount
  const count = loaded ? templates.length : null
  useEffect(() => { if (count !== null) onCount?.(kind, count) }, [onCount, kind, count])
  const gray = { color: 'var(--text-secondary)' }
  return (
    <section className="rounded-2xl overflow-hidden" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }} data-testid={`templates-${kind}`}>
      <div className="flex items-center gap-3 pl-5 pr-2.5" style={{ minHeight: 56 }}>
        <h3 className="flex-1 min-w-0 font-semibold" style={{ margin: 0, fontSize: 15, color: 'var(--text)' }}>{title}</h3>
        <button type="button" onClick={onNew} data-testid={testId ? `${testId}-new` : undefined} aria-label={`New template: ${title}`} className="fv-ghost flex items-center gap-1.5 h-10 px-3 rounded-lg text-sm font-medium" style={{ background: 'none', border: 'none', color: 'var(--accent-ink, var(--accent))', cursor: 'pointer' }}><Plus size={16} />New</button>
      </div>
      {loaded && !templates.length && <p className="text-sm px-5 py-3.5" style={{ ...gray, margin: 0, borderTop: '1px solid var(--border)' }}>{empty}</p>}
      {templates.map(t => {
        const isDefault = defaultId === t.id
        return (
          <div key={t.id} className="flex items-center pr-2.5" style={{ borderTop: '1px solid var(--border)' }} data-testid={testId ? `${testId}-row` : 'template-item'}>
            <button type="button" onClick={() => onEdit(t)} className="fv-ghost flex items-center gap-3 flex-1 min-w-0 text-left text-sm pl-5 pr-3 py-3" style={{ minHeight: 60, background: 'none', border: 'none', color: 'var(--text)', cursor: 'pointer' }}>
              {before?.(t)}
              <span className="flex-1 min-w-0">
                <span className="flex items-baseline gap-2 min-w-0"><b className="font-semibold truncate">{t.name}</b>{extra && <span className="shrink-0" style={gray}>{extra(t)}</span>}</span>
                <span className="block truncate" style={gray}>{line(t)}</span>
                {warn?.(t)?.map(w => <span key={w} className="block" style={{ color: 'var(--ink-amber, #b45309)' }} data-testid="contract-template-retired-variable">{w}</span>)}
              </span>
              {isDefault && <span className="shrink-0 text-[13px] font-medium px-2 py-0.5 rounded-md" style={{ background: 'rgba(var(--tint, 99,102,241),0.1)', color: 'var(--ink-indigo, #4f46e5)' }}>Default</span>}
            </button>
            <PortalMenu trigger={<MoreHorizontal size={17} />} triggerLabel={`Options for ${t.name}`} triggerClassName="w-10 h-10 rounded-lg flex items-center justify-center shrink-0" triggerStyle={{ background: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}
              items={[
                { label: 'Edit', icon: <Pencil size={13} />, onClick: () => onEdit(t) },
                { label: 'Duplicate', icon: <Copy size={13} />, onClick: () => onDuplicate(t) },
                ...(onDefault ? [{ label: isDefault ? 'Clear default' : 'Make default', icon: isDefault ? <StarOff size={13} /> : <Star size={13} />, onClick: () => onDefault(t) }] : []),
                { label: 'Delete', icon: <Trash2 size={13} />, danger: true, onClick: () => {}, confirm: { title: `Delete "${t.name}"?`, message: deleteNote, confirmLabel: 'Delete', onConfirm: () => onDelete(t.id) } },
              ]} />
          </div>
        )
      })}
    </section>
  )
}
