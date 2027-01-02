import { useMemo, useState } from 'react'
import { Check, EyeOff } from 'lucide-react'
import Button from '../ui/Button.jsx'
import { fieldStyle } from '../tools/controls.jsx'
import { guess } from '../../utils/photoPeopleApi.js'
import Thumb from './Thumb.jsx'
import { count, personName } from './words.js'

const FEW = 12
const h2 = { margin: 0, color: 'var(--text)' }

// Which photo belongs to whom. Photos nobody was found for come first.
//   assign(images, peopleIds, everyone) saves; choose(images) opens the dialog
export default function PeopleMatch({ people, images, picks, token, assign, choose }) {
  const [selected, setSelected] = useState(() => new Set())
  const [all, setAll] = useState(false)
  const [query, setQuery] = useState('')
  const byId = useMemo(() => new Map(images.map(i => [i.id, i])), [images])
  const owned = useMemo(() => new Set(people.flatMap(p => p.images)), [people])
  const alone = images.filter(i => !owned.has(i.id))
  const open = alone.filter(i => !i.people_by_hand)
  const guesses = useMemo(() => new Map(images.filter(i => !owned.has(i.id) && !i.people_by_hand).map(i => [i.id, guess(i, picks, people)])), [images, owned, picks, people])
  const everyone = alone.filter(i => i.people_by_hand && i.for_everyone), kept = alone.filter(i => i.people_by_hand && !i.for_everyone)
  const q = query.trim().toLowerCase()
  const shown = people.filter(p => !q || `${p.name} ${p.email}`.toLowerCase().includes(q))
  const withPhotos = shown.filter(p => p.images.some(id => byId.has(id))), without = shown.filter(p => !p.images.some(id => byId.has(id)))
  const sel = open.filter(i => selected.has(i.id))
  const toggle = id => setSelected(s => { const next = new Set(s); if (next.has(id)) next.delete(id); else next.add(id); return next })

  const strip = (title, list, note) => list.length > 0 && (
    <section className="flex flex-col gap-2.5">
      <h2 className="text-sm font-semibold" style={h2}>{title} <span className="font-normal" style={{ color: 'var(--text-secondary)' }}>{note}</span></h2>
      <div className="flex flex-wrap gap-2">{list.map(i => <PhotoButton key={i.id} image={i} token={token} onClick={() => choose([i])} />)}</div>
    </section>
  )

  return (
    <div className="flex flex-col gap-7">
      {open.length > 0 && (
        <section className="rounded-xl p-4 sm:p-5 flex flex-col gap-4" data-testid="people-open" style={{ background: 'var(--warning-subtle)', border: '1px solid var(--line-amber, var(--warning))' }}>
          <div className="flex flex-wrap items-center gap-2" style={{ minHeight: 38 }}>
            <div className="flex-1" style={{ minWidth: 220 }}>
              <h2 className="text-sm font-semibold" style={h2}>{open.length === 1 ? '1 photo needs you' : `${open.length} photos need you`}</h2>
              <p className="text-sm" style={{ margin: '2px 0 0', color: 'var(--text-secondary)' }}>{sel.length ? `${sel.length} selected` : 'Hidden from everyone until you decide. Click photos to select them.'}</p>
            </div>
            {sel.length > 0
              ? <><Button onClick={() => choose(sel).then(ok => ok && setSelected(new Set()))}><span data-testid="people-choose">Choose a person</span></Button><Button variant="secondary" onClick={() => setSelected(new Set())}>Clear</Button></>
              : open.length > 1 && <Button variant="secondary" onClick={() => { setSelected(new Set(open.map(i => i.id))); setAll(true) }}>Select all</Button>}
          </div>
          <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}>
            {(all ? open : open.slice(0, FEW)).map(i => {
              const g = guesses.get(i.id), on = selected.has(i.id)
              return (
                <div key={i.id} className="flex flex-col gap-2 min-w-0" data-testid="people-open-photo">
                  <button type="button" aria-pressed={on} aria-label={`Select ${i.file_name || 'photo'}`} onClick={() => toggle(i.id)} className="relative block rounded-lg" style={{ padding: 0, border: 'none', background: 'none', boxShadow: on ? '0 0 0 2px var(--surface), 0 0 0 4px var(--accent)' : 'none' }}>
                    <Thumb image={i} token={token} style={{ width: '100%', aspectRatio: '3 / 4' }} />
                    {on && <span className="absolute top-2 right-2 flex items-center justify-center rounded-full" style={{ width: 24, height: 24, background: 'var(--accent)', color: 'var(--accent-fg)' }}><Check size={15} strokeWidth={3} /></span>}
                  </button>
                  <p className="text-xs" style={{ margin: 0, lineHeight: 1.4, color: 'var(--text)' }}><span className="block font-medium truncate" title={i.file_name}>{i.file_name}</span>{g.why}</p>
                  {g.people.map(p => <button key={p.id} type="button" onClick={() => assign([i], [p.id])} className="text-xs font-medium rounded-lg px-2.5 text-left truncate" style={{ minHeight: 32, background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border-strong)' }}>{personName(p)}</button>)}
                </div>
              )
            })}
          </div>
          {!all && open.length > FEW && <div><Button variant="secondary" onClick={() => setAll(true)}>Show all {open.length}</Button></div>}
        </section>
      )}

      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold flex-1" style={h2}>Matched</h2>
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search name" aria-label="Search people" style={{ ...fieldStyle, width: 200 }} />
        </div>
        {withPhotos.length === 0 && <p className="text-sm" style={{ margin: 0, color: 'var(--text-secondary)' }}>{q ? 'Nobody matches.' : images.length ? 'Nobody has photos yet. Select some above and choose a person.' : 'Add the edited photos to the gallery first.'}</p>}
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 260px), 1fr))' }}>
          {withPhotos.map(p => {
            const mine = p.images.map(id => byId.get(id)).filter(Boolean)
            return (
              <div key={p.id} className="rounded-xl p-3.5 flex flex-col gap-2.5" data-testid="people-person" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
                <div className="flex items-baseline gap-2 text-sm" style={{ color: 'var(--text)' }}><b className="font-semibold truncate flex-1" title={p.email}>{personName(p)}</b><span className="text-xs shrink-0" style={{ color: 'var(--text-secondary)' }}>{count(mine.length)}</span></div>
                <div className="flex flex-wrap gap-1.5">{mine.map(i => <PhotoButton key={i.id} image={i} token={token} onClick={() => choose([i])} />)}</div>
                {p.minor && <p className="text-xs flex items-center gap-1.5" style={{ margin: 0, color: 'var(--text-secondary)' }}><EyeOff size={13} />Under 18, hidden from others</p>}
              </div>
            )
          })}
        </div>
      </section>

      {strip('Shown to everyone', everyone, 'without belonging to anybody')}
      {strip('Kept hidden', kept, 'nobody but you sees these')}
      {without.length > 0 && (
        <section className="flex flex-col gap-2" data-testid="people-without">
          <h2 className="text-sm font-semibold" style={h2}>No photos yet, {count(without.length, 'form')}</h2>
          <p className="text-sm" style={{ margin: 0, lineHeight: 1.6, color: 'var(--text-secondary)' }}>{without.map(personName).join(', ')}</p>
        </section>
      )}
    </div>
  )
}

function PhotoButton({ image, token, onClick }) {
  return <button type="button" onClick={onClick} title={image.file_name} aria-label={`Change who is in ${image.file_name || 'this photo'}`} className="rounded-md" style={{ padding: 0, border: 'none', background: 'none' }}><Thumb image={image} token={token} style={{ width: 54, height: 72 }} /></button>
}
