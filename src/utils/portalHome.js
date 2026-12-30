import { portalShotListUrl } from './portalShotLists.js'

// -- Client Portal Home (v1.7.2) ---------------------------------------------
// Pure helpers that turn the portal payload (get_client_portal_data, plus the
// Messages list) into what the Home page shows. No React, no network.
//
// "Needs attention" = a session with something for the client to do: sign an
// agreement, pay an invoice, fill in a questionnaire, join a shot list, or
// read a new message. Items that belong to no session (or every item, when
// the database has not been updated to send sessions yet) land in one plain
// group so nothing is hidden.

export function clientFirstName(data) {
  return (data?.client?.first_name || '').trim()
}

function todayKey(now = new Date()) {
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${m}-${d}`
}

// 'YYYY-MM-DD' -> Date at local midnight (avoids the off-by-one of new Date('YYYY-MM-DD')).
export function dayOf(dateStr) {
  if (!dateStr) return null
  const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number)
  if (!y || !m || !d) return null
  return new Date(y, m - 1, d)
}

// '10:00:00' -> '10:00 AM'
export function formatClock(t) {
  if (!t) return ''
  const [hh, mm] = String(t).split(':')
  const h = Number(hh)
  if (Number.isNaN(h)) return ''
  const ap = h >= 12 ? 'PM' : 'AM'
  return `${((h + 11) % 12) + 1}:${mm || '00'} ${ap}`
}

// A session the photographer has not booked yet (still an inquiry). The
// portal shows it, marked Pending.
export function isPendingSession(session) {
  return session?.status === 'inquiry'
}

// A link that opens the place in the phone's or browser's map.
export function mapsUrl(location) {
  const q = (location || '').trim()
  return q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : null
}

export function isGalleryOpen(g) {
  return !!g && g.is_active && !(g.expires_at && new Date(g.expires_at) < new Date())
}

// The most recent open gallery the client has never opened (null if none).
export function newGallery(data) {
  return (data?.galleries || []).find(g => isGalleryOpen(g) && g.viewed === false) || null
}

// Open galleries the client has never opened: the Galleries badge.
export function newGalleryCount(data) {
  return (data?.galleries || []).filter(g => isGalleryOpen(g) && g.viewed === false).length
}

export function latestGallery(data) {
  return (data?.galleries || []).find(isGalleryOpen) || null
}

export function needsSignature(contract) {
  return contract.status === 'sent'
}

// Everything the client still has to do for one session (or, with
// sessionId === null, for items that belong to no session).
export function todosFor(data, sessionId, token) {
  const known = new Set((data?.sessions || []).map(s => s.id))
  const same = id => (sessionId === null ? !id || !known.has(id) : id === sessionId)
  const out = []

  for (const c of data?.contracts || []) {
    if (!needsSignature(c) || !same(c.session_id)) continue
    out.push({
      key: `contract-${c.id}`, kind: 'contract',
      title: 'Sign your agreement', detail: c.title || 'Agreement',
      action: 'Sign', to: `/client/${token}/contracts/${c.id}`,
    })
  }

  for (const i of data?.invoices || []) {
    if (!(Number(i.balance_due) > 0) || !same(i.session_id)) continue
    const amount = Number(i.next_amount) > 0 ? Number(i.next_amount) : Number(i.balance_due)
    const money = amount.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
    const dueDay = dayOf(i.next_due_date || i.due_date)
    let due = ''
    if (i.is_overdue) due = 'overdue'
    else if (dueDay) due = `due ${dueDay.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
    out.push({
      key: `invoice-${i.id}`, kind: 'invoice', overdue: !!i.is_overdue,
      title: `Pay invoice #${i.invoice_number}`, detail: [money, due].filter(Boolean).join(' '),
      action: 'Pay', to: `/client/${token}/invoices/${i.id}`,
    })
  }

  for (const q of data?.pending_questionnaires || []) {
    if (!same(q.session_id)) continue
    out.push({
      key: `form-${q.session_id}-${q.questionnaire_id}`, kind: 'questionnaire',
      title: 'Complete your Questionnaire', detail: q.questionnaire_name || '',
      action: 'Fill in', href: `/submit/${q.submit_token}?q=${q.questionnaire_id}`,
    })
  }

  for (const l of data?.shot_lists || []) {
    if (l.joined || !same(l.session_id)) continue
    out.push({
      key: `shot-${l.id}`, kind: 'shotlist',
      title: 'Join your shot list', detail: 'Pick poses you like',
      action: 'Open', href: portalShotListUrl(l, data.client),
    })
  }
  return out
}

// What the Home page needs, in one object.
//   conversations: the Messages list (may be empty if Messages are off or failed).
export function buildHome(data, token, conversations = [], now = new Date()) {
  const today = todayKey(now)
  const sessions = data?.sessions || []
  const unreadBySession = new Map()
  for (const c of conversations || []) if (c.unread) unreadBySession.set(c.session_id, c)

  const groups = []
  for (const s of sessions) {
    const todos = todosFor(data, s.id, token)
    const unread = unreadBySession.get(s.id) || null
    if (todos.length || unread) groups.push({ session: s, todos, unread })
  }
  const loose = todosFor(data, null, token)
  if (loose.length) groups.push({ session: null, todos: loose, unread: null })

  // Upcoming sessions first (soonest first), then the most recent past ones.
  const dateOf = g => g.session?.session_date || ''
  groups.sort((a, b) => {
    const au = dateOf(a) >= today, bu = dateOf(b) >= today
    if (au !== bu) return au ? -1 : 1
    return au ? dateOf(a).localeCompare(dateOf(b)) : dateOf(b).localeCompare(dateOf(a))
  })

  const upcoming = sessions
    .filter(s => s.session_date && s.session_date >= today && s.status !== 'archived')
    .sort((a, b) => a.session_date.localeCompare(b.session_date))

  const attentionIds = new Set(groups.filter(g => g.session).map(g => g.session.id))
  const quiet = sessions.filter(s => !attentionIds.has(s.id)).length

  const unreadList = (conversations || []).filter(c => c.unread)
  return {
    groups,
    hero: newGallery(data),
    latest: latestGallery(data),
    nextShoot: upcoming[0] || null,
    unreadCount: unreadList.length,
    latestUnread: unreadList[0] || null,
    quietSessions: quiet,
    allSet: groups.length === 0,
  }
}

// -- Sessions list and Session page (v1.7.2) ---------------------------------

// 'upcoming', 'delivered' or 'past'. Pending inquiries count as upcoming.
export function sessionBucket(s, now = new Date()) {
  if (!s) return 'past'
  if (s.status === 'delivered') return 'delivered'
  if (s.status === 'completed' || s.status === 'archived') return 'past'
  if (s.session_date && s.session_date < todayKey(now)) return 'past'
  return 'upcoming'
}

// What the status chip says: { label, tone }.
export function sessionStatus(s, now = new Date()) {
  if (s?.status === 'inquiry') return { label: 'Pending', tone: 'neutral' }
  const b = sessionBucket(s, now)
  if (b === 'delivered') return { label: 'Delivered', tone: 'ok' }
  if (b === 'past') return { label: 'Past', tone: 'neutral' }
  return { label: 'Booked', tone: 'accent' }
}

// Everything the portal holds for one session.
export function sessionItems(data, sessionId) {
  return {
    contracts: (data?.contracts || []).filter(c => c.session_id === sessionId),
    invoices: (data?.invoices || []).filter(i => i.session_id === sessionId),
    questionnaires: (data?.pending_questionnaires || []).filter(q => q.session_id === sessionId),
    shotLists: (data?.shot_lists || []).filter(l => l.session_id === sessionId),
    galleries: (data?.galleries || []).filter(g => g.session_id === sessionId && isGalleryOpen(g)),
  }
}

// "Getting ready: n of m done". Counts the agreements, invoices, questionnaires
// and shot lists the session has. null when it has none.
export function sessionProgress(data, sessionId) {
  const it = sessionItems(data, sessionId)
  const parts = [
    ...it.contracts.map(c => !needsSignature(c)),
    ...it.invoices.map(i => !(Number(i.balance_due) > 0)),
    ...it.questionnaires.map(() => false),
    ...it.shotLists.map(l => !!l.joined),
  ]
  if (!parts.length) return null
  return { done: parts.filter(Boolean).length, total: parts.length }
}

export const SESSION_FILTERS = ['all', 'upcoming', 'delivered', 'past']

// The Sessions list: rows in order (upcoming soonest first, then the rest
// newest first), each with its open items, plus the count for every filter.
export function buildSessionsList(data, token, conversations = [], { filter = 'all', query = '' } = {}, now = new Date()) {
  const unread = new Set((conversations || []).filter(c => c.unread).map(c => c.session_id))
  const q = query.trim().toLowerCase()
  const rows = (data?.sessions || []).map(s => {
    const todos = todosFor(data, s.id, token)
    const open = todos.length + (unread.has(s.id) ? 1 : 0)
    const items = sessionItems(data, s.id)
    return { session: s, bucket: sessionBucket(s, now), status: sessionStatus(s, now), open, galleries: items.galleries.length, shotList: items.shotLists[0] || null }
  })
  const counts = { all: rows.length, upcoming: 0, delivered: 0, past: 0 }
  for (const r of rows) counts[r.bucket] += 1

  const date = r => r.session.session_date || ''
  rows.sort((a, b) => {
    const au = a.bucket === 'upcoming', bu = b.bucket === 'upcoming'
    if (au !== bu) return au ? -1 : 1
    if (au) {
      if (!date(a) !== !date(b)) return date(a) ? -1 : 1
      return date(a).localeCompare(date(b))
    }
    return date(b).localeCompare(date(a))
  })

  const shown = rows.filter(r =>
    (filter === 'all' || r.bucket === filter) &&
    (!q || `${r.session.name || ''} ${r.session.location || ''}`.toLowerCase().includes(q)))
  return { rows: shown, counts }
}

// "Friday, Jan 29 - 10:00 AM to 1:00 PM" (or "No date yet").
export function whenLine(s) {
  const d = dayOf(s?.session_date)
  const day = d ? d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }) : 'No date yet'
  const time = s?.start_time ? `${formatClock(s.start_time)}${s.end_time ? ` to ${formatClock(s.end_time)}` : ''}` : ''
  return [day, time].filter(Boolean).join(' \u00b7 ')
}

// Who wrote the last message in a conversation, and what it said:
// { who, text }. who is the studio's name, "You", or null when unknown.
export function lastMessageLine(conv) {
  if (!conv) return { who: null, text: '' }
  const from = conv.last_message_from_photographer
  const who = from === true ? (conv.last_message_author || 'Your photographer') : from === false ? 'You' : null
  return { who, text: conv.last_message_preview || '' }
}
