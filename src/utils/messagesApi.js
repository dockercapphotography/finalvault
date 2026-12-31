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
  if (c.source === 'shot_list') return c.visitor_name || 'Shot list guest'
  if (c.source === 'gallery') return c.visitor_name || 'Gallery guest'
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
  const [{ data, error }, counts, shotLists, galleries] = await Promise.all([
    supabase
      .from('conversations')
      .select(CONVERSATION_FIELDS)
      .order('last_message_at', { ascending: false })
      .limit(300),
    getUnreadCounts(),
    listShotListThreads(),
    listGalleryThreads(),
  ])
  if (error) throw error
  return [...(data || []).map(c => withUnreadCount(c, counts)), ...shotLists, ...galleries]
    .sort((a, b) => new Date(b.last_message_at || 0) - new Date(a.last_message_at || 0))
}

// Shot list comments as inbox rows (sql/163), shaped like conversations so the
// list treats them alike. Their id is "shot-list:<list id>": they open the
// session's shot list, not a thread. A database without migration 163 just
// has none.
async function listShotListThreads() {
  try {
    const { data, error } = await supabase.rpc('photographer_shot_list_threads')
    if (error) return []
    return (data || []).map(t => ({
      id: `shot-list:${t.shot_list_id}`,
      source: 'shot_list',
      shot_list_id: t.shot_list_id,
      session_id: t.session_id,
      client: (t.first_name || t.last_name)
        ? { first_name: t.first_name, last_name: t.last_name, email: null, avatar_r2_key: t.avatar_r2_key }
        : null,
      visitor_name: t.commenter_name || null,
      visitor_email: null,
      last_message_at: t.last_comment_at,
      last_message_preview: t.last_comment_preview,
      last_message_from_photographer: !!t.last_comment_from_photographer,
      // Hidden comments can leave nothing to read: only call it unread when the count says so.
      last_client_message_at: t.unread > 0 ? t.last_client_comment_at : null,
      photographer_read_at: t.read_at,
      closed_at: null,
      session: { name: t.session_name, session_date: t.session_date },
      unread_count: t.unread,
    }))
  } catch {
    return []
  }
}

// Gallery comments as inbox rows (sql/180), shaped like conversations. Their id
// is "gallery:<gallery id>": they open the gallery's Activity page, where you
// reply. A database without migration 180 just has none.
async function listGalleryThreads() {
  try {
    const { data, error } = await supabase.rpc('photographer_gallery_threads')
    if (error) return []
    // Each gallery's cover photo, for the round picture. Best effort: with no
    // cover (or if this lookup fails) the row just shows the initials.
    const covers = {}
    try {
      const ids = [...new Set((data || []).map(t => t.gallery_id).filter(Boolean))]
      if (ids.length) {
        const { data: gs } = await supabase.from('galleries')
          .select('id, cover_r2_key, gallery_images!cover_image_id (preview_r2_key)')
          .in('id', ids)
        for (const g of gs || []) covers[g.id] = g.cover_r2_key || g.gallery_images?.preview_r2_key || null
      }
    } catch { /* initials it is */ }
    return (data || []).map(t => ({
      id: `gallery:${t.gallery_id}`,
      source: 'gallery',
      gallery_id: t.gallery_id,
      cover_r2_key: covers[t.gallery_id] || null,
      client: (t.first_name || t.last_name)
        ? { first_name: t.first_name, last_name: t.last_name, email: null, avatar_r2_key: t.avatar_r2_key }
        : null,
      visitor_name: t.commenter_name || t.client_name || null,
      visitor_email: null,
      last_message_at: t.last_comment_at,
      last_message_preview: t.last_comment_preview,
      last_message_from_photographer: !!t.last_comment_from_photographer,
      last_client_message_at: t.unread > 0 ? t.last_client_comment_at : null,
      photographer_read_at: t.read_at,
      closed_at: null,
      session: { name: t.title, session_date: null },
      unread_count: t.unread,
    }))
  } catch {
    return []
  }
}

// Reading a gallery's comments (opening its inbox row).
export async function markGalleryRead(galleryId) {
  const { error } = await supabase.rpc('photographer_mark_gallery_read', { p_gallery_id: galleryId })
  if (error) throw error
  announceMessagesChanged()
}

// Reading a shot list's comments (opening its inbox row or its card).
export async function markShotListRead(shotListId) {
  const { error } = await supabase.rpc('photographer_mark_shot_list_read', { p_shot_list_id: shotListId })
  if (error) throw error
  announceMessagesChanged()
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

// A client's General conversation (portal, no session). Null until someone writes or you start it.
export async function getGeneralConversation(clientId) {
  const { data, error } = await supabase
    .from('conversations')
    .select(CONVERSATION_FIELDS)
    .eq('client_id', clientId)
    .eq('source', 'portal')
    .is('session_id', null)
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

// Opens (or finds) a client's General conversation, to write first.
export async function startGeneralConversation(clientId) {
  const { data, error } = await supabase.rpc('photographer_start_general_conversation', { p_client_id: clientId })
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

async function getShotListUnreadCount() {
  try {
    const { data, error } = await supabase.rpc('photographer_shot_list_unread_count')
    return error ? 0 : (data || 0)
  } catch {
    return 0
  }
}

async function getGalleryUnreadCount() {
  try {
    const { data, error } = await supabase.rpc('photographer_gallery_unread_count')
    return error ? 0 : (data || 0)
  } catch {
    return 0
  }
}

export async function getUnreadCount() {
  const [messages, shotLists, galleries] = await Promise.all([getMessagesUnreadCount(), getShotListUnreadCount(), getGalleryUnreadCount()])
  return messages + shotLists + galleries
}

async function getMessagesUnreadCount() {
  if (viewingConversation && document.visibilityState === 'visible') {
    const counts = await getUnreadCounts()
    if (counts) return Object.entries(counts).reduce((n, [id, c]) => (id === viewingConversation ? n : n + c), 0)
  }
  const { data, error } = await supabase.rpc('photographer_unread_count')
  if (error) throw error
  return data || 0
}
