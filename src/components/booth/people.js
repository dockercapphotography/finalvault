// Who is in which photos, and what they picked, as plain data. Every function
// takes the state and returns a new one.
//
// people:  [{ id, at, picks, code }], oldest first. at: when their first photo came
//          in. picks: null, or { at, ids } once they are done. code: see
//          useCodes.js.
// who:     photo id -> person id
// pending: photos that came in while that person was picking, and that the
//          photographer still has to place
// next:    "Next person" was pressed since the last photo
// showing: the person whose code is on the monitor
// draft:   the picking going on now: { person, off, view, at, set, hidden,
//          zoom, undo, look, laid }. view: all, one or some. at: the photo that the
//          keys work on. set: the photos side by side in "some", or none yet. look: only showing
//          saved picks, nothing changes. laid: the photos that have a place in
//          the overview. One that is turned off leaves its place empty, so
//          nothing moves until the overview is opened again.

export const GAP = 120 // seconds without a photo: probably the next person

export const emptyState = run => ({ run, people: [], who: {}, pending: [], next: false, last: 0, draft: null, showing: null })

// Their name once the form is filled out, until then the time of their first photo.
export const called = person => person.code?.done?.name || new Date(person.at * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

const sorted = people => [...people].sort((a, b) => a.at - b.at)

// photos: new ones, in the order they came in: [{ id, found }]
export function arrive(state, photos) {
  const s = { ...state, who: { ...state.who }, pending: [...state.pending], people: [...state.people] }
  const known = new Set(s.pending)
  for (const p of photos) {
    if (s.who[p.id] || known.has(p.id)) continue
    const person = s.people.at(-1)
    const fresh = !person || s.next || person.picks || p.found - s.last > GAP
    if (fresh) {
      s.people = sorted([...s.people, { id: p.id, at: p.found, picks: null }])
      s.who[p.id] = p.id
      s.next = false
    } else if (s.draft?.person === person.id) s.pending.push(p.id)
    else s.who[p.id] = person.id
    s.last = Math.max(s.last, p.found)
  }
  return s
}

// The photos of one person, in order. Their numbers are their places in this list.
export const photosOf = (state, photos, person) => photos.filter(p => state.who[p.id] === person)

// Puts photos with a person, or with a new one (to: null). They are not among
// that person's picks yet.
export function move(state, photos, ids, to) {
  const moving = new Set(ids), who = { ...state.who }
  const at = Math.min(...photos.filter(p => moving.has(p.id)).map(p => p.found))
  let people = state.people
  const target = to || ids[0]
  if (!to) people = [...people.map(p => (p.id === target ? { ...p, id: `${p.id}+` } : p)), { id: target, at, picks: null }]
  // The person was named after this photo, and keeps the rest of them.
  if (!to) for (const [photo, person] of Object.entries(who)) if (person === target) who[photo] = `${target}+`
  for (const id of ids) who[id] = target
  const left = new Set(Object.values(who))
  people = people.filter(p => left.has(p.id)).map(p => (p.picks ? { ...p, picks: { ...p.picks, ids: p.picks.ids.filter(id => who[id] === p.id) } } : p))
  return { ...state, who, people: sorted(people), pending: state.pending.filter(id => !moving.has(id)) }
}

// ── Picking ──

export function beginPick(state, photos, person, look = false) {
  const mine = photosOf(state, photos, person).map(p => p.id)
  const picks = state.people.find(p => p.id === person).picks
  const off = picks ? mine.filter(id => !picks.ids.includes(id)) : []
  const free = state.people.find(p => p.id === person).code?.free
  return { ...state, showing: null, draft: { person, free, off, laid: mine.filter(id => !off.includes(id)), view: 'all', at: mine.find(id => !off.includes(id)) || mine[0], set: [], hidden: false, zoom: null, undo: null, look } }
}

const codeFor = (code, now, free) => (code?.done ? code : { id: crypto.randomUUID(), ...code, want: now, full: false, ...(free !== undefined && { free }) })

// keep: save the picks. Photos nobody placed belong to the next person.
// code: make a code for them too. Once their form is done it stays as it is.
export function endPick(state, photos, keep, now, code = false) {
  const { draft } = state
  let s = { ...state, draft: null }
  if (keep) {
    const ids = photosOf(state, photos, draft.person).map(p => p.id).filter(id => !draft.off.includes(id))
    s.people = s.people.map(p => (p.id === draft.person ? { ...p, picks: { at: now, ids }, ...(code && ids.length > 0 && { code: codeFor(p.code, now, draft.free) }) } : p))
    if (code && ids.length && !state.people.find(p => p.id === draft.person).code?.done) s.showing = draft.person
  }
  if (s.pending.length) s = move(s, photos, s.pending, null)
  return s
}

// The next photo that is still in, leaving out some.
function after(draft, ids, from, by, skip = []) {
  const n = ids.length, start = ids.indexOf(from)
  for (let k = 1; k <= n; k++) {
    const id = ids[(start + by * k + n * k) % n]
    if (!skip.includes(id) && !draft.off.includes(id)) return id
  }
  return null
}

const inSet = (draft, ids, id) => ids.filter(x => x === id || draft.set.includes(x))

// Takes one away from the photos side by side. Without any, the monitor shows all.
function away(draft, id) {
  const set = draft.set.filter(x => x !== id)
  return { ...draft, set, at: id === draft.at && set.length ? set.at(-1) : draft.at }
}

// A click on a photo, or its number. Normally that photo is shown alone. While
// comparing it joins the others. One that is there already becomes the one the
// keys work on, and the next click takes it away.
export function show(draft, ids, id) {
  if (draft.view !== 'some') return { ...draft, at: id, view: 'one' }
  if (draft.set.includes(id)) return id === draft.at ? away(draft, id) : { ...draft, at: id }
  // One that is turned off can only be brought back.
  return { ...draft, at: id, set: draft.off.includes(id) ? draft.set : inSet(draft, ids, id) }
}

// Ctrl and a click: starts comparing with that photo, or takes it away at once.
export function add(draft, ids, id) {
  const d = setView(draft, ids, 'some')
  if (!d.set.includes(id)) return show(d, ids, id)
  return draft.view === 'some' ? away(d, id) : d
}

// Starts with the photo shown alone, or with none.
const compare = draft => ({ ...draft, view: 'some', set: draft.view === 'one' && !draft.off.includes(draft.at) ? [draft.at] : [] })

// Side by side, the next photo takes the place of the one the keys work on.
export function step(draft, ids, by) {
  if (draft.view === 'some') {
    const id = after(draft, ids, draft.at, by, draft.set)
    if (!id) return draft
    return { ...draft, at: id, set: draft.set.includes(draft.at) ? draft.set.map(x => (x === draft.at ? id : x)) : inSet(draft, ids, id) }
  }
  const id = after(draft, ids, draft.at, by)
  return id ? { ...draft, at: id, view: 'one' } : draft
}

export function setView(draft, ids, view) {
  if (view === 'some') return draft.view === 'some' ? draft : compare(draft)
  if (view === 'all') return { ...draft, view, laid: ids.filter(id => !draft.off.includes(id)), zoom: null }
  return { ...draft, view }
}

// C again leaves the comparison.
export const toggleCompare = (draft, ids) => setView(draft, ids, draft.view === 'some' ? 'one' : 'some')

// Places of photos that were turned off go away, and the rest is laid out again.
export const closeGaps = (draft, ids) => (draft.view === 'some' ? { ...draft, set: draft.set.filter(id => !draft.off.includes(id)) } : setView(draft, ids, 'all'))

export const zoom = draft => ({ ...draft, view: draft.view === 'all' ? 'one' : draft.view, zoom: draft.zoom ? null : { x: 0.5, y: 0.3 } })

// Turns a photo off or back on. What was turned off leaves the monitor. Alone,
// the next one comes up in its place. Next to others its place stays empty, so
// that nothing moves.
export function flip(draft, ids, id = draft.at) {
  if (draft.look) return draft
  const undo = { off: draft.off, at: draft.at, set: draft.set, view: draft.view, id }
  if (draft.off.includes(id)) return { ...draft, off: draft.off.filter(x => x !== id), set: draft.view === 'some' ? inSet(draft, ids, id) : draft.set, undo }
  const d = { ...draft, off: [...draft.off, id], undo }
  if (d.view !== 'some' || d.set.every(x => d.off.includes(x))) {
    d.at = after(d, ids, id, 1) || id
    if (d.view === 'some' && d.set.length) d.set = [d.at]
  }
  if (d.off.length === ids.length) { d.view = 'all'; d.zoom = null }
  return d
}

export function undo(draft) {
  if (!draft.undo || draft.look) return draft
  const { off, at, set, view } = draft.undo
  return { ...draft, off, at, set, view, undo: null }
}
