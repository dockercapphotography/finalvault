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
      title: q.questionnaire_name ? `Fill in ${q.questionnaire_name}` : 'Fill in your questionnaire', detail: '',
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
