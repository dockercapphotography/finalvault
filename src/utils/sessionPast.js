// Which sessions count as "past" (v1.7.1). Past sessions leave the board and
// the main list but are never deleted or changed: they live under the
// Past switch on the Sessions page, grouped by year, and searches find them.
//
//   Past    = archived, or delivered with a session date more than 30 days ago
//   Needs attention = not delivered or archived, and the session date is more
//             than 30 days ago (the photos may be waiting on you)
//
// Dates are the plain YYYY-MM-DD strings sessions store, compared as text.
// A delivered session with no date counts by when it was created.

export const PAST_AFTER_DAYS = 30

function pad(n) { return String(n).padStart(2, '0') }

// YYYY-MM-DD for `days` before `now`, in the user's own calendar day.
export function cutoffDate(now = new Date(), days = PAST_AFTER_DAYS) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function dayOf(session) {
  if (session.session_date) return session.session_date
  if (session.created_at) {
    const d = new Date(session.created_at)
    if (!Number.isNaN(d.getTime())) return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  }
  return null
}

export function isPastSession(session, cutoff) {
  if (session.status === 'archived') return true
  if (session.status !== 'delivered') return false
  const day = dayOf(session)
  return !!day && day < cutoff
}

// Whole days from a YYYY-MM-DD day to `now` (never negative).
export function daysSince(day, now = new Date()) {
  if (!day) return 0
  const [y, m, d] = day.split('-').map(Number)
  const then = new Date(y, m - 1, d)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.max(0, Math.round((today - then) / 86400000))
}

// Not delivered, not archived, and its date is well behind us. Sessions with
// no date are never flagged (usually fresh inquiries).
export function needsAttention(session, cutoff) {
  if (session.status === 'delivered' || session.status === 'archived') return false
  return !!session.session_date && session.session_date < cutoff
}

export function splitSessions(sessions, cutoff) {
  const current = [], past = []
  for (const s of sessions) (isPastSession(s, cutoff) ? past : current).push(s)
  return { current, past }
}

// [{ key: '2025', label: '2025', items: [...] }, ..., { key: 'none', label: 'No date' }]
// Years newest first (oldest first when `newestFirst` is false). Items keep
// the order they came in. Sessions with no date are grouped by the year they
// were created, like delivered ones, else go last under "No date".
export function groupByYear(sessions, newestFirst = true) {
  const groups = new Map()
  for (const s of sessions) {
    const day = dayOf(s)
    const key = day ? day.slice(0, 4) : 'none'
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(s)
  }
  const years = [...groups.keys()].filter(k => k !== 'none').sort()
  if (newestFirst) years.reverse()
  const out = years.map(k => ({ key: k, label: k, items: groups.get(k) }))
  if (groups.has('none')) out.push({ key: 'none', label: 'No date', items: groups.get('none') })
  return out
}
