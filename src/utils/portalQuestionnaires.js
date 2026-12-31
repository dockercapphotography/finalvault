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
