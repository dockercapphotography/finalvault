import { supabase } from '../supabaseClient.js'
import { getStoredPortalPassword } from './clientApi.js'

// -- Client portal Messages (v1.7.2) ----------------------------------------
// Portal clients have no table access. They call the portal_* functions from
// sql/157 with their portal token and (if they have one) the portal password
// that PortalPasswordGate already cached for this tab. Every function answers
// { ok: true, ... } or { ok: false, error }; a refusal is thrown here as an
// Error with a friendly message and a .code the page can act on.

export const PORTAL_MESSAGES_CHANGED = 'fv-portal-messages-changed'

// The General conversation (no session) has no id in the database; the page
// and the web address call it 'general', and the functions get null.
export const GENERAL = 'general'
const sid = id => (id === GENERAL ? null : id)

// The "Stop these emails" link in a reply email (sql/162). Returns { ok, session_name }.
export async function stopMessageReplyEmails(unsubscribeToken) {
  const { data, error } = await supabase.rpc('stop_message_reply_emails', { p_unsubscribe: unsubscribeToken })
  if (error) throw error
  return data || { ok: false }
}

const FRIENDLY = {
  invalid_link: 'This link is not valid any more. Ask your photographer for a new one.',
  password_required: 'Please reload the page and enter your portal password.',
  invalid_password: 'Please reload the page and enter your portal password.',
  locked: 'Too many password tries. Please wait a while and try again.',
  not_available: 'Messages are not available for this session.',
  closed: 'This chat is locked, so you can\'t reply.',
  rate_limited: 'You are sending messages very quickly. Wait a moment and try again.',
  empty: 'Write a message first.',
  too_long: 'That message is too long (2000 characters at most).',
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

// The client's sessions that have chat on, with where each conversation stands.
export async function listPortalConversations(token) {
  const data = await call('portal_get_conversations', token)
  return (data.conversations || []).map(c => ({ ...c, session_id: c.session_id ?? GENERAL }))
}

// One session's messages (an empty list when nobody has written yet).
export async function getPortalMessages(token, sessionId) {
  return call('portal_get_messages', token, { p_session_id: sid(sessionId) })
}

// clientMsgId makes a repeated send (double tap, retry) add one message.
export async function sendPortalMessage(token, sessionId, body, clientMsgId = crypto.randomUUID()) {
  const data = await call('portal_send_message', token, {
    p_session_id: sid(sessionId), p_body: body, p_client_msg_id: clientMsgId,
  })
  announcePortalMessagesChanged()
  return data
}

export async function markPortalRead(token, sessionId) {
  await call('portal_mark_read', token, { p_session_id: sid(sessionId) })
  announcePortalMessagesChanged()
}

// Tells the sidebar dot to look again.
export function announcePortalMessagesChanged() {
  try { window.dispatchEvent(new Event(PORTAL_MESSAGES_CHANGED)) } catch { /* no window */ }
}

export function unreadConversationCount(conversations) {
  return (conversations || []).filter(c => c.unread).length
}
