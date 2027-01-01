// The booth slideshow as plain data: settings, and which photos go together.
// The monitor and the controls both build it, so it has to come out the same
// in both from the same photos, settings, seed and shape of the monitor.

export const LAYOUTS = [['one', 'One'], ['two', 'Two'], ['three', 'Three'], ['collage', 'Collage'], ['mix', 'Mix']]
export const MAX_PHOTOS = 150
const DEFAULTS = { ids: [], layout: null, seconds: 8, shuffle: true, code: true, headline: 'Want your photo?', prices: 10 }

export function boothSettings(saved) {
  const s = { ...DEFAULTS, ...saved }
  if (!LAYOUTS.some(([id]) => id === s.layout)) s.layout = null // not chosen yet, see layoutFor
  s.seconds = Math.min(30, Math.max(3, Number(s.seconds) || DEFAULTS.seconds))
  s.ids = [...new Set(Array.isArray(s.ids) ? s.ids : [])]
  return s
}

// Until one is chosen: what suits tall photos best on that monitor.
export const layoutFor = (settings, tall) => settings.layout || (tall ? 'one' : 'two')

// The same order every time for the same seed, also after a photo is removed.
function place(id, seed) {
  let h = 2166136261 ^ (seed + 1)
  for (const c of `${seed}:${id}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  h ^= h >>> 13
  return Math.imul(h, 1540483477) >>> 0
}

const MIX = ['two', 'one', 'three', 'two', 'collage']
const kindFor = n => (n >= 3 ? 'three' : n === 2 ? 'two' : 'one')

// photos: [{ id, w, h }]. tall: the monitor is turned on its side. Tall photos
// are put together. Wide ones get a screen of their own, or go in pairs, one
// above the other, on a tall monitor. info: what store.js has loaded; without an
// order page there is no code and there are no prices.
export function buildSlides(photos, settings, seed, info, tall = false) {
  const { shuffle, prices } = settings, layout = layoutFor(settings, tall)
  const code = settings.code && !!info?.code
  const needs = { one: 1, two: 2, three: 3, collage: code || tall ? 6 : 7 }
  let rest = shuffle ? [...photos].sort((a, b) => place(a.id, seed) - place(b.id, seed) || (a.id < b.id ? -1 : 1)) : [...photos]
  const slides = [], every = code && info.items.length ? prices : 0
  let mix = 0, since = 0
  const add = (kind, group) => {
    slides.push({ kind, ids: group.map(p => p.id), key: `${kind}:${group.map(p => p.id).join()}` })
    since += group.length
    if (every && since >= every) { slides.push({ kind: 'prices', ids: [], key: `prices:${slides.length}` }); since = 0 }
  }
  while (rest.length) {
    const first = rest[0]
    if (first.w > first.h) {
      const pair = tall && layout !== 'one' ? rest.filter(p => p.w > p.h).slice(0, 2) : [first]
      add(pair.length === 2 ? 'wide' : 'one', pair)
      rest = rest.filter(p => !pair.includes(p))
      continue
    }
    const kind = layout === 'mix' ? MIX[mix++ % MIX.length] : layout
    const group = rest.filter(p => p.w <= p.h).slice(0, needs[kind])
    if (group.length === needs[kind]) add(kind, group)
    else { // not enough left for this layout: the largest that still fits
      group.length = Math.min(group.length, 3)
      add(kindFor(group.length), group)
    }
    rest = rest.filter(p => !group.includes(p))
  }
  // A short show gets its prices once each round.
  if (every && !slides.some(s => s.kind === 'prices')) slides.push({ kind: 'prices', ids: [], key: 'prices:end' })
  return slides
}

// Where to go on when the photos or settings changed: the screen that shows
// one of the same photos, or the same place in the new show.
export function keepPlace(before, at, after) {
  const ids = before[at]?.ids || []
  const same = after.findIndex(s => s.ids.some(id => ids.includes(id)))
  return same >= 0 ? same : Math.min(at, Math.max(0, after.length - 1))
}
