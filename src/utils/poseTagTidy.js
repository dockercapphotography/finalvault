// Finding tags that look alike (v1.7.1 tag tidy-up). Runs in the browser, so
// it is free and instant; the AI pass in the worker only adds meaning-based
// matches ("seated" and "sitting").
//
// Three kinds of match, all on the tag's words:
//   - same words: plurals, punctuation, word order and small linking words
//     don't matter ("legs focus" / "leg focus" / "focus on legs")
//   - one tag is the other plus a word or two ("bridal" / "bridal portrait")
//   - a small spelling difference in a longer tag ("silhouete" / "silhouette")
// Short tags never match on spelling, so "back" and "pack" stay apart.

const LINKING_WORDS = new Set(['a', 'an', 'the', 'on', 'of', 'in', 'with', 'and'])

function singular(w) {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y'
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) return w.slice(0, -1)
  return w
}

export function tagWords(tag) {
  return String(tag).toLowerCase().trim().replace(/[^a-z0-9\s-]/g, ' ').split(/[\s-]+/)
    .filter(w => w && !LINKING_WORDS.has(w)).map(singular)
}

// Same as the worker's tagKey: the words, sorted.
export function tagKey(tag) {
  return tagWords(tag).sort().join(' ')
}

export function editDistance(a, b) {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > 2) return 3
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[b.length]
}

// Do these two tags look like the same idea? Returns a short reason or null.
export function looksAlike(a, b) {
  if (a === b) return null
  const wa = tagWords(a), wb = tagWords(b)
  if (!wa.length || !wb.length) return null
  const ka = [...wa].sort().join(' '), kb = [...wb].sort().join(' ')
  if (ka === kb) return 'same words'
  const [short, long] = wa.length <= wb.length ? [wa, wb] : [wb, wa]
  if (short.length < long.length && long.length - short.length <= 2 && short.every(w => long.includes(w))) {
    return 'one contains the other'
  }
  const d = editDistance(ka, kb)
  if (d === 1 && Math.min(ka.length, kb.length) >= 6) return 'spelling'
  if (d === 2 && Math.min(ka.length, kb.length) >= 10) return 'spelling'
  return null
}

export function clusterSignature(tags) {
  return [...tags].map(t => String(t).toLowerCase().trim()).sort().join('|')
}

// tags: [{ tag, count }]. dismissed: Set of signatures the photographer said
// are not duplicates. Returns clusters of two or more, biggest first, each
// { tags: [tag, ...most used first], signature }.
export function findClusters(tags, dismissed = new Set()) {
  const names = tags.map(t => t.tag)
  const countOf = new Map(tags.map(t => [t.tag, t.count || 0]))
  const parent = names.map((_, i) => i)
  const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      if (looksAlike(names[i], names[j])) parent[find(i)] = find(j)
    }
  }
  const byRoot = new Map()
  names.forEach((n, i) => {
    const r = find(i)
    if (!byRoot.has(r)) byRoot.set(r, [])
    byRoot.get(r).push(n)
  })
  return [...byRoot.values()]
    .filter(c => c.length >= 2)
    .map(c => ({ tags: orderForKeeping(c, countOf), signature: clusterSignature(c) }))
    .filter(c => !dismissed.has(c.signature))
    .sort((a, b) => b.tags.length - a.tags.length || a.tags[0].localeCompare(b.tags[0]))
}

// Most used first (that one is kept by default), then shorter, then A to Z.
export function orderForKeeping(cluster, countOf) {
  return [...cluster].sort((a, b) =>
    (countOf.get(b) || 0) - (countOf.get(a) || 0) || a.length - b.length || a.localeCompare(b))
}

// When someone is about to add a new tag: the tags already on the list that
// look like it, best first (same words first), at most 3.
export function similarExisting(tag, existing) {
  const t = String(tag).toLowerCase().trim()
  const order = { 'same words': 0, 'one contains the other': 1, spelling: 2 }
  return existing
    .filter(e => e !== t)
    .map(e => ({ tag: e, why: looksAlike(t, e) }))
    .filter(x => x.why)
    .sort((a, b) => order[a.why] - order[b.why] || a.tag.length - b.tag.length)
    .slice(0, 3)
    .map(x => x.tag)
}
