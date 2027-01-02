// What a session's forms say, as text.

export const answerText = value => (Array.isArray(value) ? value.join(', ') : value ? String(value) : '')

// other: something to call a form without a name or email
export function contact(s) {
  const name = (s.credit_handle || '').trim(), email = (s.email || '').trim()
  const first = !name && !email && Object.values(s.answers || {}).find(v => answerText(v).trim())
  return { name, email, other: first ? answerText(first) : 'No name' }
}

// For a new client. Older forms, and those that don't ask for a name or email,
// may still have them in a question of their own. That is a guess, so the
// photographer checks it before the client is made.
export function clientFields(s) {
  let { name, email } = contact(s)
  for (const q of s.questions || []) {
    const value = answerText(s.answers?.[q.id]), label = (q.label || '').toLowerCase()
    if (!email && label.includes('email')) email = value
    if (!name && label.includes('name')) name = value
  }
  const [firstName = email ? email.split('@')[0] : '', ...rest] = name.trim().split(/\s+/).filter(Boolean)
  return { firstName, lastName: rest.join(' '), email }
}

export const searchText = s => [s.credit_handle, s.email, ...Object.values(s.answers || {}).map(answerText)].filter(Boolean).join(' ').toLowerCase()

// Every question anyone answered: a session can have several questionnaires.
export function toRows(list) {
  const questions = [...new Map(list.flatMap(s => s.questions || []).map(q => [q.id, q])).values()]
  const minors = list.some(s => typeof s.under_18 === 'boolean')
  const yes = v => (v === true ? 'Yes' : v === false ? 'No' : '')
  return [
    ['Submitted At', 'Name', 'Email', 'Agreed to Terms', ...(minors ? ['Under 18'] : []), ...questions.map(q => q.label)],
    ...list.map(s => [new Date(s.submitted_at).toLocaleString('en-US'), s.credit_handle || '', s.email || '', s.agreed_to_terms ? 'Yes' : 'No', ...(minors ? [yes(s.under_18)] : []), ...questions.map(q => answerText(s.answers?.[q.id]))]),
  ]
}
