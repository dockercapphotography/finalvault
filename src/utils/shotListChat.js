// Helpers for the shot list conversations (ShotListChat, ShotListPage).

// Who wrote a comment, as one key per person (for grouping and face stacks).
export function authorKey(c) {
  return c.from_photographer ? 'photographer' : (c.author_id || `name:${c.author}`)
}

// The people in a set of comments, newest speaker first.
export function participants(comments, { studioName, avatarUrl }) {
  const seen = new Map()
  for (let i = comments.length - 1; i >= 0; i--) {
    const c = comments[i]
    const key = authorKey(c)
    if (seen.has(key)) continue
    seen.set(key, { key, name: c.from_photographer ? studioName : c.author, url: avatarUrl(c.avatar_key), mine: c.mine })
  }
  return [...seen.values()]
}

// "You, Jake and Ann Studio"
export function namesSentence(people) {
  const names = people.map(p => (p.mine ? 'You' : p.name))
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}
