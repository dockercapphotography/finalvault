import { createClient } from '@supabase/supabase-js'

/**
 * v1.7.2: seed helpers for the Client Portal refresh specs (shell, Sessions,
 * Session page, shot list card). Everything a test creates carries the
 * PW_PORTAL tag so cleanup can sweep it, even after a crashed run.
 */

export const PW_PORTAL = 'pw-portal-v172'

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

export async function portalCleanup(pid) {
  const db = sb()
  await db.from('sessions').delete().eq('photographer_id', pid).like('name', `${PW_PORTAL}%`)
  await db.from('pose_library_images').delete().eq('photographer_id', pid).like('title', `${PW_PORTAL}%`)
  await db.from('clients').delete().eq('photographer_id', pid).eq('first_name', 'PWPortalV172')
}

export async function createPortalClient(pid, overrides = {}) {
  const id = uid()
  const { data, error } = await sb().from('clients').insert({
    photographer_id: pid, first_name: 'PWPortalV172', last_name: `Client ${id}`, email: `pw-portal-v172-${id}@example.com`,
    portal_token: crypto.randomUUID().replace(/-/g, ''), updated_at: new Date().toISOString(), ...overrides,
  }).select().single()
  if (error) throw new Error(error.message)
  return data
}

// A session for the client. name is prefixed with the tag so cleanup finds it.
export async function createPortalSession(pid, clientId, name, overrides = {}) {
  const { data, error } = await sb().from('sessions').insert({
    photographer_id: pid, client_id: clientId, name: `${PW_PORTAL} ${name}`, type: 'Portrait', mode: 'private', status: 'booked',
    submit_token: crypto.randomUUID().replace(/-/g, ''), ...overrides,
  }).select('id, name').single()
  if (error) throw new Error(error.message)
  return data
}

/**
 * A shot list on a session, with library poses. poses is a list of
 * { title, note, section } (section is a key into the sections list).
 * Returns the list, the sections by key and the items in order.
 */
export async function createPortalShotList(pid, sessionId, { poses = [], sections = [], list = {} } = {}) {
  const db = sb()
  const { data: l, error } = await db.from('session_shot_lists').insert({ session_id: sessionId, ...list }).select('id, share_token, access_code').single()
  if (error) throw new Error(error.message)
  const sectionIds = {}
  for (const [i, title] of sections.entries()) {
    const { data: s } = await db.from('shot_list_sections').insert({ shot_list_id: l.id, title, sort_order: i + 1 }).select('id').single()
    sectionIds[title] = s.id
  }
  const items = []
  for (const [i, p] of poses.entries()) {
    const { data: img, error: ie } = await db.from('pose_library_images').insert({
      photographer_id: pid, title: `${PW_PORTAL} ${p.title}`,
      r2_key: `photographers/${pid}/poses/library/pw-${crypto.randomUUID()}.webp`, file_size: 1000, width: 40, height: 50,
    }).select('id').single()
    if (ie) throw new Error(ie.message)
    const { data: it, error: te } = await db.from('shot_list_items').insert({
      shot_list_id: l.id, source: 'library', library_image_id: img.id, note: p.note ?? null,
      section_id: p.section ? sectionIds[p.section] : null, sort_order: i + 1,
    }).select('id').single()
    if (te) throw new Error(te.message)
    items.push(it)
  }
  return { list: l, sectionIds, items }
}

// The client opens the list: a viewer row with the client's email, plus picks and comments.
export async function joinPortalShotList(listId, client, { picks = [], comments = [] } = {}) {
  const db = sb()
  const { data: viewer, error } = await db.from('shot_list_viewers').insert({
    shot_list_id: listId, session_id: crypto.randomUUID(), display_name: client.first_name, email: client.email,
  }).select('id').single()
  if (error) throw new Error(error.message)
  for (const itemId of picks) await db.from('shot_list_favorites').insert({ shot_list_id: listId, item_id: itemId, viewer_id: viewer.id })
  for (const c of comments) await db.from('shot_list_comments').insert({ shot_list_id: listId, item_id: c.itemId, viewer_id: viewer.id, body: c.body })
  return viewer
}
