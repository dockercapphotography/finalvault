import { useMemo, useState } from 'react'
import { Check, Search } from 'lucide-react'
import Button from '../ui/Button.jsx'
import Modal from '../ui/Modal.jsx'
import { fieldStyle } from '../tools/controls.jsx'
import Thumb from './Thumb.jsx'
import { count, personName } from './words.js'

// Who is in these photos. Saving replaces what was there.
//   onSave(peopleIds, everyone)
export default function PeopleDialog({ images, people, token, onSave, onClose }) {
  const [chosen, setChosen] = useState(() => new Set(people.filter(p => images.every(i => p.images.includes(i.id))).map(p => p.id)))
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const first = useMemo(() => new Set(chosen), []) // eslint-disable-line react-hooks/exhaustive-deps -- the order stays while choosing
  const q = query.trim().toLowerCase()
  const list = people.filter(p => !q || `${p.name} ${p.email}`.toLowerCase().includes(q)).sort((a, b) => first.has(b.id) - first.has(a.id) || personName(a).localeCompare(personName(b)))
  const minor = people.some(p => p.minor && chosen.has(p.id))
  const save = async (ids, everyone) => {
    setBusy(true)
    setError(false)
    try { await onSave(ids, everyone) } catch { setBusy(false); setError(true) }
  }
  const one = images.length === 1
  return (
    <Modal title={one ? 'Whose photo is this?' : `Whose photos are these ${images.length}?`} onClose={onClose}>
      <div className="fv-tool flex flex-col gap-4" data-testid="people-dialog">
        <div className="flex gap-2 overflow-x-auto pb-1">{images.slice(0, 12).map(i => <Thumb key={i.id} image={i} token={token} style={one ? { width: 150, height: 200 } : { width: 72, height: 96 }} />)}</div>
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search name or email" aria-label="Search people" style={{ ...fieldStyle, paddingLeft: 34 }} data-testid="people-search" />
        </div>
        <div className="flex flex-col overflow-y-auto rounded-lg" style={{ height: 232, border: '1px solid var(--border)' }}>
          {list.length === 0 && <p className="text-sm text-center py-8" style={{ color: 'var(--text-secondary)' }}>{people.length ? 'Nobody matches.' : 'Nobody filled out the form yet.'}</p>}
          {list.map(p => {
            const on = chosen.has(p.id)
            return (
              <button key={p.id} type="button" role="checkbox" aria-checked={on} onClick={() => setChosen(c => { const next = new Set(c); if (on) next.delete(p.id); else next.add(p.id); return next })}
                className="fv-ghost flex items-center gap-3 px-3 text-left text-sm shrink-0" style={{ minHeight: 48, background: 'transparent', border: 'none', borderBottom: '1px solid var(--border)', color: 'var(--text)' }}>
                <span className="flex items-center justify-center rounded shrink-0" style={{ width: 20, height: 20, background: on ? 'var(--accent)' : 'transparent', border: `1px solid ${on ? 'var(--accent)' : 'var(--border-strong)'}`, color: 'var(--accent-fg)' }}>{on && <Check size={14} strokeWidth={3} />}</span>
                <span className="flex-1 min-w-0"><span className="block font-medium truncate">{personName(p)}</span>{p.name && <span className="block text-xs truncate" style={{ color: 'var(--text-secondary)' }}>{p.email}</span>}</span>
                <span className="text-xs shrink-0" style={{ color: 'var(--text-secondary)' }}>{p.minor ? 'Under 18, ' : ''}{count(p.images.length)}</span>
              </button>
            )
          })}
        </div>
        {minor && <p className="text-sm" style={{ margin: 0, color: 'var(--text-secondary)' }}>With someone under 18, only the people you choose here can see {one ? 'it' : 'them'}.</p>}
        {error && <p role="alert" className="text-sm" style={{ margin: 0, color: 'var(--danger)' }}>That didn&rsquo;t save. Check your connection and try again.</p>}
        <div className="flex flex-wrap items-center gap-2">
          {chosen.size > 0 && <Button onClick={() => save([...chosen], false)} disabled={busy}><span data-testid="people-save">Give to {chosen.size === 1 ? personName(people.find(p => chosen.has(p.id))) : `${chosen.size} people`}</span></Button>}
          {!chosen.size && <><span className="text-sm" style={{ color: 'var(--text-secondary)' }}>Nobody&rsquo;s?</span><Button variant="secondary" onClick={() => save([], true)} disabled={busy}>Show to everyone</Button><Button variant="secondary" onClick={() => save([], false)} disabled={busy}>Keep hidden</Button></>}
        </div>
      </div>
    </Modal>
  )
}
