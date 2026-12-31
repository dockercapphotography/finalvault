import { createClient } from '@supabase/supabase-js'

/**
 * v1.7.2: seed helpers for the Messages specs (portal Messages, the
 * photographer's inbox and thread, the Session Detail card).
 *
 * Conversations and messages are written with the service key. The app's own
 * functions mark the sender's side read as they send, so seedConversation
 * does the same: pass who has read what and it sets the read markers to match.
 * Everything is tagged PW_MSG so cleanup sweeps it, even after a crashed run.
 */

export const PW_MSG = 'pw-msg-v172'
export const PW_MSG_CLIENT = 'PWMsgV172'

export function sb() {
  return createClient(
    process.env.PLAYWRIGHT_SUPABASE_URL,
    process.env.PLAYWRIGHT_SUPABASE_SERVICE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

export async function getPhotographerId() {
  const { data: { users } } = await sb().auth.admin.listUsers({ perPage: 1000 })
  const user = users.find(u => u.email === process.env.PLAYWRIGHT_TEST_EMAIL)
  if (!user) throw new Error('Test photographer not found')
  return user.id
}

const uid = () => crypto.randomUUID().slice(0, 8)

export async function messagesCleanup(pid) {
  const db = sb()
  await db.from('sessions').delete().eq('photographer_id', pid).like('name', `${PW_MSG}%`)
  await db.from('conversations').delete().eq('photographer_id', pid).like('visitor_key', `${PW_MSG}%`)
  await db.from('clients').delete().eq('photographer_id', pid).eq('first_name', PW_MSG_CLIENT)
  // Bell entries made by test messages (sql/162): their body is "Messages (middle dot) <session name>".
  await db.from('notifications').delete().eq('photographer_id', pid).eq('type', 'message').like('body', `Messages \u00b7 ${PW_MSG}%`)
}

export async function createMsgClient(pid, overrides = {}) {
  const id = uid()
  const { data, error } = await sb().from('clients').insert({
    photographer_id: pid, first_name: PW_MSG_CLIENT, last_name: `Client ${id}`, email: `pw-msg-v172-${id}@example.com`,
    portal_token: crypto.randomUUID().replace(/-/g, ''), updated_at: new Date().toISOString(),
    // The General conversation (v1.7.3) is off for these test clients so the session specs keep their lists;
    // the General specs turn it on with { chat_enabled: true }.
    chat_enabled: false, ...overrides,
  }).select().single()
  if (error) throw new Error(error.message)
  return { ...data, fullName: `${data.first_name} ${data.last_name}` }
}

export async function createMsgSession(pid, clientId, name, overrides = {}) {
  const { data, error } = await sb().from('sessions').insert({
    photographer_id: pid, client_id: clientId, name: `${PW_MSG} ${name}`, type: 'Portrait', mode: 'private', status: 'booked',
    submit_token: crypto.randomUUID().replace(/-/g, ''), ...overrides,
  }).select('id, name').single()
  if (error) throw new Error(error.message)
  return data
}

/**
 * A portal conversation with messages in order, oldest first.
 *   messages  [{ by: 'client' | 'studio', body, hidden?: true }]
 *   studioRead   the photographer has read everything (default true)
 *   clientRead   the client has read everything (default true)
 *   closed       the chat is locked
 *   endedAgo     minutes since the last message (default 1); a bigger number sorts it lower
 * Without studioRead / clientRead false, nothing is unread, which is how the
 * app leaves a conversation after a reply.
 */
export async function seedConversation(pid, client, session, messages, { studioRead = true, clientRead = true, closed = false, endedAgo = 1 } = {}) {
  const db = sb()
  const { data: conv, error } = await db.from('conversations').insert({
    photographer_id: pid, source: 'portal', session_id: session.id, client_id: client.id,
  }).select('id').single()
  if (error) throw new Error(error.message)

  const lastAt = Date.now() - endedAgo * 60000
  let last = null, lastClient = null, lastStudio = null
  for (const [i, m] of messages.entries()) {
    const at = new Date(lastAt - (messages.length - 1 - i) * 60000).toISOString()
    const { error: me } = await db.from('messages').insert({
      conversation_id: conv.id, from_photographer: m.by === 'studio', body: m.body, created_at: at,
      deleted_at: m.hidden ? at : null,
    })
    if (me) throw new Error(me.message)
    if (m.hidden) continue
    last = { at, m }
    if (m.by === 'studio') lastStudio = at; else lastClient = at
  }
  const now = new Date().toISOString()
  const { error: ue } = await db.from('conversations').update({
    last_message_at: last?.at ?? now,
    last_message_preview: last ? last.m.body.slice(0, 140) : null,
    last_message_from_photographer: last ? last.m.by === 'studio' : null,
    last_client_message_at: lastClient,
    last_photographer_message_at: lastStudio,
    photographer_read_at: studioRead ? now : null,
    client_read_at: clientRead ? now : null,
    closed_at: closed ? now : null,
  }).eq('id', conv.id)
  if (ue) throw new Error(ue.message)
  return conv
}

// A website message from a visitor (no session, no client).
export async function seedWebsiteConversation(pid, { name = 'PW Visitor', email = 'pw-visitor@example.com', body = 'Do you shoot weddings?' } = {}) {
  const db = sb()
  const { data: conv, error } = await db.from('conversations').insert({
    photographer_id: pid, source: 'website', visitor_key: `${PW_MSG}-${uid()}`, visitor_name: name, visitor_email: email,
    last_message_preview: body, last_message_from_photographer: false, last_client_message_at: new Date().toISOString(),
  }).select('id').single()
  if (error) throw new Error(error.message)
  const { error: me } = await db.from('messages').insert({ conversation_id: conv.id, from_photographer: false, body })
  if (me) throw new Error(me.message)
  return { ...conv, name, body }
}

export async function conversationRow(id) {
  const { data } = await sb().from('conversations').select('*').eq('id', id).single()
  return data
}

export async function messagesOf(conversationId) {
  const { data } = await sb().from('messages').select('*').eq('conversation_id', conversationId).order('created_at')
  return data || []
}

// The General conversation (no session) for a client.
export async function generalConversationFor(clientId) {
  const { data } = await sb().from('conversations').select('*').is('session_id', null).eq('client_id', clientId).eq('source', 'portal').maybeSingle()
  return data
}

export async function portalConversationFor(sessionId, clientId) {
  const { data } = await sb().from('conversations').select('*').eq('session_id', sessionId).eq('client_id', clientId).eq('source', 'portal').maybeSingle()
  return data
}
