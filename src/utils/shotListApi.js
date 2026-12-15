import { supabase } from '../supabaseClient.js'

// ── Session shot lists (v1.7.0) ──────────────────────────────────────────
// Tables from sql/123: session_shot_lists (one per session), shot_list_sections,
// shot_list_items. The photographer manages them directly under RLS
// ("Photographers manage own shot lists / sections / items"). Clients reach
// them only through the token RPCs in sql/124.
//
// Library items point at the pose (no copy). A pose can be on a list once
// (shot_list_items_library_once), and can't be deleted while it's on one.

const LIST_FIELDS = 'id, session_id, share_token, intro_note, is_active, allow_favorites, allow_comments, allow_uploads, require_upload_approval, max_uploads_per_viewer, is_locked, created_at, updated_at'
// Comments shown on the card: not hidden ones (deleted_at), oldest first.
const COMMENT_FIELDS = 'id, item_id, body, created_at, deleted_at, photographer_id, viewer:shot_list_viewers(display_name)'
const ITEM_FIELDS = 'id, section_id, source, library_image_id, r2_key, width, height, status, note, sort_order, created_at, pose:pose_library_images(id, r2_key, title, tags, width, height, archived_at)'

function byOrder(a, b) {
  return (a.sort_order - b.sort_order) || String(a.created_at).localeCompare(String(b.created_at))
}

// The session's shot list with its sections and items, or null if it has none.
export async function getShotList(sessionId) {
  const { data, error } = await supabase
    .from('session_shot_lists')
    .select(`${LIST_FIELDS}, sections:shot_list_sections(id, title, sort_order, created_at), items:shot_list_items(${ITEM_FIELDS}), comments:shot_list_comments(${COMMENT_FIELDS}), favorites:shot_list_favorites(item_id, created_at, viewer:shot_list_viewers(display_name))`)
    .eq('session_id', sessionId)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  return {
    ...data,
    sections: (data.sections || []).sort(byOrder),
    items: (data.items || []).sort(byOrder),
    comments: (data.comments || []).filter(c => !c.deleted_at)
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))),
    favorites: (data.favorites || [])
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))),
  }
}

// photographer_id is filled in from the session by a trigger (sql/123).
export async function createShotList(sessionId) {
  const { data, error } = await supabase
    .from('session_shot_lists')
    .insert({ session_id: sessionId })
    .select(LIST_FIELDS)
    .single()
  if (error) {
    if (error.code === '23505') throw new Error('This session already has a shot list.')
    throw error
  }
  return { ...data, sections: [], items: [], comments: [], favorites: [] }
}

export async function updateShotList(id, fields) {
  const { data, error } = await supabase
    .from('session_shot_lists')
    .update(fields)
    .eq('id', id)
    .select(LIST_FIELDS)
    .single()
  if (error) throw error
  return data
}

// Removes the list, its sections, items, favorites and comments. Poses stay
// in the library.
export async function deleteShotList(id) {
  const { error } = await supabase.from('session_shot_lists').delete().eq('id', id)
  if (error) throw error
}

// ── Sections ─────────────────────────────────────────────────────────────

export async function createShotListSection(listId, title, sortOrder) {
  const { data, error } = await supabase
    .from('shot_list_sections')
    .insert({ shot_list_id: listId, title: title.trim(), sort_order: sortOrder })
    .select('id, title, sort_order, created_at')
    .single()
  if (error) throw error
  return data
}

export async function updateShotListSection(id, fields) {
  const { error } = await supabase.from('shot_list_sections').update(fields).eq('id', id)
  if (error) throw error
}

// Poses in a deleted section move to the top of the list (section_id is set
// to null by the foreign key), they aren't removed.
export async function deleteShotListSection(id) {
  const { error } = await supabase.from('shot_list_sections').delete().eq('id', id)
  if (error) throw error
}

// ── Items ────────────────────────────────────────────────────────────────

// Adds library poses to the end of a section (or the top group when
// sectionId is null). Poses already on the list are skipped. Returns the
// new items.
export async function addPosesToShotList(list, poseIds, sectionId = null) {
  const onList = new Set(list.items.map(i => i.library_image_id).filter(Boolean))
  const ids = [...new Set(poseIds)].filter(id => !onList.has(id))
  if (!ids.length) return []
  const inGroup = list.items.filter(i => (i.section_id || null) === (sectionId || null))
  const start = inGroup.reduce((max, i) => Math.max(max, i.sort_order), -1) + 1
  const rows = ids.map((id, n) => ({
    shot_list_id: list.id,
    section_id: sectionId || null,
    source: 'library',
    library_image_id: id,
    sort_order: start + n,
  }))
  const { data, error } = await supabase.from('shot_list_items').insert(rows).select(ITEM_FIELDS)
  if (error) {
    if (error.code === '23505') throw new Error('Some of these poses are already on the list. Refresh and try again.')
    throw error
  }
  return (data || []).sort(byOrder)
}

export async function updateShotListItem(id, fields) {
  const { error } = await supabase.from('shot_list_items').update(fields).eq('id', id)
  if (error) throw error
}

export async function removeShotListItem(id) {
  const { error } = await supabase.from('shot_list_items').delete().eq('id', id)
  if (error) throw error
}

// Saves a new order: rows is [{ id, sort_order }]; only the changed ones
// need to be passed.
export async function saveShotListOrder(table, rows) {
  const results = await Promise.all(rows.map(r =>
    supabase.from(table).update({ sort_order: r.sort_order }).eq('id', r.id)
  ))
  const failed = results.find(r => r.error)
  if (failed) throw failed.error
}

// ── Comments ─────────────────────────────────────────────────────────────

// The photographer's reply, on one pose (itemId) or on the whole list.
// Clients see it under the studio name.
export async function replyOnShotList(listId, itemId, body) {
  const { data: { session } } = await supabase.auth.getSession()
  const { data, error } = await supabase
    .from('shot_list_comments')
    .insert({ shot_list_id: listId, item_id: itemId || null, photographer_id: session.user.id, body: body.trim() })
    .select(COMMENT_FIELDS)
    .single()
  if (error) throw error
  return data
}

// Hides a comment from everyone (it is kept, with deleted_at set).
export async function hideShotListComment(id) {
  const { error } = await supabase.from('shot_list_comments').update({ deleted_at: new Date().toISOString() }).eq('id', id)
  if (error) throw error
}
