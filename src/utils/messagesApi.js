import { supabase } from '../supabaseClient.js'

// ── Messages (v1.7.2) ────────────────────────────────────────────────────
// Tables from sql/157: conversations and messages. The photographer READS
// their own rows under RLS and WRITES only through the photographer_*
// functions, which check ownership. Clients use the portal_* functions
// (see portalMessages.js) -- never these.

const CONVERSATION_FIELDS = 'id, source, session_id, client_id, visitor_name, visitor_email, last_message_at, last_message_preview, last_message_from_photographer, last_client_message_at, photographer_read_at, closed_at, client:clients(first_name, last_name, email, avatar_r2_key), session:sessions!conversations_session_fk(name, session_date)'

// Tells the sidebar badge (useMessagesUnread) to look again.
export const MESSAGES_CHANGED = 'fv-messages-changed'
export function announceMessagesChanged() {
  try { window.dispatchEvent(new Event(MESSAGES_CHANGED)) } catch { /* no window */ }
}

// Who a conversation is with, as one display name.
export function conversationName(c) {
  if (c.client) return `${c.client.first_name || ''} ${c.client.last_name || ''}`.trim() || 'Client'
  return c.visitor_name || c.visitor_email || 'Visitor'
}

// True when the client wrote after the photographer last read.
export function isUnread(c) {
  if (!c.last_client_message_at) return false
  if (!c.photographer_read_at) return true
  return new Date(c.last_client_message_at) > new Date(c.photographer_read_at)
}

// Newest first. Conversations that were started but never written in are
// included; the page leaves them out of the list.
export async function listConversations() {
  const [{ data, error }, counts] = await Promise.all([
    supabase
      .from('conversations')
      .select(CONVERSATION_FIELDS)
      .order('last_message_at', { ascending: false })
      .limit(300),
    getUnreadCounts(),
  ])
  if (error) throw error
  return (data || []).map(c => withUnreadCount(c, counts))
}

// Unread messages per conversation ({ conversationId: n }), or null if the
// database does not have it yet (migration 160).
async function getUnreadCounts() {
  try {
    const { data, error } = await supabase.rpc('photographer_unread_counts')
    if (error) return null
    const out = {}
    for (const r of data || []) out[r.conversation_id] = r.unread
    return out
  } catch {
    return null
  }
}

function withUnreadCount(c, counts) {
  return { ...c, unread_count: counts ? (counts[c.id] || 0) : (isUnread(c) ? 1 : 0) }
}

export async function getConversation(id) {
  const { data, error } = await supabase
    .from('conversations')
    .select(CONVERSATION_FIELDS)
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  return data ? withUnreadCount(data, await getUnreadCounts()) : data
}

// The portal conversation for one session (null until someone writes or you start it).
export async function getSessionConversation(sessionId) {
  const { data, error } = await supabase
    .from('conversations')
    .select(CONVERSATION_FIELDS)
    .eq('session_id', sessionId)
    .eq('source', 'portal')
    .maybeSingle()
  if (error) throw error
  return data ? withUnreadCount(data, await getUnreadCounts()) : null
}

// The messages in the shape the Chat component wants (mine = the studio's).
export async function getMessages(conversationId) {
  const { data, error } = await supabase.rpc('photographer_get_messages', { p_conversation_id: conversationId })
  if (error) throw error
  return data || []
}

// clientMsgId makes a repeated send harmless (a double tap, a retry).
export async function sendMessage(conversationId, body, clientMsgId = crypto.randomUUID()) {
  const { error } = await supabase.rpc('photographer_send_message', {
    p_conversation_id: conversationId, p_body: body, p_client_msg_id: clientMsgId,
  })
  if (error) throw error
  announceMessagesChanged()
}

export async function markRead(conversationId) {
  const { error } = await supabase.rpc('photographer_mark_read', { p_conversation_id: conversationId })
  if (error) throw error
  announceMessagesChanged()
}

export async function setClosed(conversationId, closed) {
  const { error } = await supabase.rpc('photographer_set_closed', { p_conversation_id: conversationId, p_closed: closed })
  if (error) throw error
}

// Every message including hidden ones (each has hidden: true/false), for "Show hidden messages".
export async function getAllMessages(conversationId) {
  const { data, error } = await supabase.rpc('photographer_get_all_messages', { p_conversation_id: conversationId })
  if (error) throw error
  return data || []
}

export async function unhideMessage(messageId) {
  const { error } = await supabase.rpc('photographer_unhide_message', { p_message_id: messageId })
  if (error) throw error
}

export async function hideMessage(messageId) {
  const { error } = await supabase.rpc('photographer_hide_message', { p_message_id: messageId })
  if (error) throw error
}

// Opens (or finds) the conversation with a session's client, to write first.
export async function startConversation(sessionId) {
  const { data, error } = await supabase.rpc('photographer_start_conversation', { p_session_id: sessionId })
  if (error) throw error
  return data
}

// The conversation on screen right now (set by the Messages page and the Session
// card). It is left out of the badge count while the tab is visible, so a message
// that arrives in the chat you are reading does not flash as unread.
let viewingConversation = null
export function setViewingConversation(id) {
  viewingConversation = id || null
}

export async function getUnreadCount() {
  if (viewingConversation && document.visibilityState === 'visible') {
    const counts = await getUnreadCounts()
    if (counts) return Object.entries(counts).reduce((n, [id, c]) => (id === viewingConversation ? n : n + c), 0)
  }
  const { data, error } = await supabase.rpc('photographer_unread_count')
  if (error) throw error
  return data || 0
}
