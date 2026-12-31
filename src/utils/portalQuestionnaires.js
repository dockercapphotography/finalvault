import { supabase } from '../supabaseClient.js'
import { getStoredPortalPassword } from './clientApi.js'

// -- Client portal: submitted questionnaires (v1.7.3) ---------------------------
// Read-only. Portal clients have no table access, so these call the portal_*
// functions from sql/186 with the portal token and (if there is one) the
// portal password that PortalPasswordGate already cached for this tab.

const FRIENDLY = {
  invalid_link: 'This link is not valid any more. Ask your photographer for a new one.',
  password_required: 'Please reload the page and enter your portal password.',
  invalid_password: 'Please reload the page and enter your portal password.',
  locked: 'Too many password tries. Please wait a while and try again.',
  not_found: 'These answers could not be found.',
}

async function call(fn, token, args = {}) {
  const { data, error } = await supabase.rpc(fn, {
    p_token: token,
    p_password: getStoredPortalPassword(token) || null,
    ...args,
  })
  if (error) throw error
  if (!data?.ok) {
    const err = new Error(FRIENDLY[data?.error] || 'Something went wrong. Please try again.')
    err.code = data?.error || 'unknown'
    throw err
  }
  return data
}

// The questionnaires this client has submitted, newest first.
export async function listSubmittedQuestionnaires(token) {
  const data = await call('portal_get_submitted_questionnaires', token)
  return data.submitted || []
}

// One submission: { id, session_name, questionnaire_name, submitted_at, questions, answers }.
export async function getQuestionnaireAnswers(token, submissionId) {
  const data = await call('portal_get_questionnaire_answers', token, { p_submission_id: submissionId })
  return data.submission
}

// An answer as text: a list becomes "a, b", nothing becomes null.
export function answerText(value) {
  if (Array.isArray(value)) return value.length ? value.join(', ') : null
  if (value === null || value === undefined) return null
  const text = String(value).trim()
  return text === '' ? null : text
}

// -- Prefill the questionnaire form from the portal (v1.7.3) --------------------
// The /submit link is public (anyone with it can open it), so the client's
// name and email are never looked up from the session there. Instead, when a
// client taps Start inside their own portal, the portal hands them over to
// the form through this tab's sessionStorage: nothing goes in the URL and
// nothing leaves the browser. A link opened from an email or anywhere else
// has nothing stored, so the form starts empty as before.
const PREFILL_KEY = 'fv_submit_prefill:'

export function savePortalPrefill(submitToken, client) {
  try {
    if (!submitToken || !client) return
    const name = [client.first_name, client.last_name].filter(Boolean).join(' ').trim()
    const email = (client.email || '').trim()
    if (!name && !email) return
    sessionStorage.setItem(PREFILL_KEY + submitToken, JSON.stringify({ name, email }))
  } catch { /* private mode or storage off: the form just starts empty */ }
}

export function readPortalPrefill(submitToken) {
  try {
    const raw = sessionStorage.getItem(PREFILL_KEY + submitToken)
    if (!raw) return { name: '', email: '' }
    const v = JSON.parse(raw)
    return { name: String(v?.name || ''), email: String(v?.email || '') }
  } catch { return { name: '', email: '' } }
}
