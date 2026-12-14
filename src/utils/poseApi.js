import { supabase } from '../supabaseClient.js'
import { uploadToR2, deleteFromR2 } from './r2.js'
import { compressForUpload } from './imageProcessor.js'

// ── Pose Library data (v1.7.0) ───────────────────────────────────────────
// Tables: pose_library_images (122), pose_tag_groups / pose_tag_vocabulary
// (122), pose_folders / pose_folder_items (126). All owner-only by RLS, so
// every query here only ever sees the signed-in photographer's rows.

// Pose images are stored once, at 1200px on the long edge, as WebP made in
// the browser. The worker accepts WebP or JPEG up to 5 MB under
// photographers/{id}/poses/library/.
export const POSE_MAX_LONG_EDGE = 1200
const POSE_QUALITY = 0.85
const POSE_MAX_BYTES = 5 * 1024 * 1024

async function currentSession() {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Not signed in')
  return session
}

export function poseKey(photographerId, poseId) {
  return `photographers/${photographerId}/poses/library/${poseId}.webp`
}

// Every pose (archived ones too; the page splits them into tabs), with the
// ids of the folders each one is in.
export async function getPoses() {
  const { data, error } = await supabase
    .from('pose_library_images')
    .select('id, r2_key, file_size, width, height, title, notes, tags, suggested_tags, suggested_new_tags, suggested_title, ai_description, tagged_at, archived_at, created_at, updated_at, pose_folder_items(folder_id)')
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data || []).map(({ pose_folder_items, ...p }) => ({
    ...p,
    folderIds: (pose_folder_items || []).map(r => r.folder_id),
  }))
}

export async function getPoseFolders() {
  const { data, error } = await supabase
    .from('pose_folders')
    .select('id, name, sort_order, created_at')
    .order('name', { ascending: true })
  if (error) throw error
  return data || []
}

// The photographer's tag list, grouped. Fills in the starter list the first
// time (seed_pose_tag_vocabulary only adds tags when the list is empty).
export async function getPoseVocabulary() {
  const { error: seedError } = await supabase.rpc('seed_pose_tag_vocabulary')
  if (seedError) console.warn('Tag list seed failed:', seedError.message)
  const [{ data: groups, error: gErr }, { data: tags, error: tErr }] = await Promise.all([
    supabase.from('pose_tag_groups').select('id, name, single_choice, sort_order').order('sort_order'),
    supabase.from('pose_tag_vocabulary').select('id, group_id, tag, definition, manual_only, sort_order').order('sort_order'),
  ])
  if (gErr) throw gErr
  if (tErr) throw tErr
  return (groups || []).map(g => ({ ...g, tags: (tags || []).filter(t => t.group_id === g.id) }))
}

// ── Single pose ──────────────────────────────────────────────────────────

export async function updatePose(id, fields) {
  const { data, error } = await supabase
    .from('pose_library_images')
    .update(fields)
    .eq('id', id)
    .select('id, title, ai_description, tags, suggested_tags, suggested_new_tags, suggested_title, archived_at, updated_at, tagged_at')
    .single()
  if (error) throw error
  return data
}

export function setPoseTags(id, tags) {
  return updatePose(id, { tags, tagged_at: new Date().toISOString() })
}

export function setPoseArchived(id, archived) {
  return updatePose(id, { archived_at: archived ? new Date().toISOString() : null })
}

// Deleting the row first: a pose that's on a shot list can't be deleted
// (shot_list_items references it), and then the file is left alone.
export async function deletePose(pose) {
  const { error } = await supabase.from('pose_library_images').delete().eq('id', pose.id)
  if (error) {
    if (error.code === '23503') throw new Error('This pose is on a shot list, so it can only be archived.')
    throw error
  }
  const session = await currentSession()
  try { await deleteFromR2({ key: pose.r2_key, token: session.access_token }) }
  catch (err) { console.warn('Pose file delete failed:', err) }
}

// ── Many poses at once ───────────────────────────────────────────────────

export async function addTagsToPoses(poses, tagsToAdd) {
  const now = new Date().toISOString()
  const changed = poses.filter(p => tagsToAdd.some(t => !p.tags.includes(t)))
  await Promise.all(changed.map(p => {
    const tags = [...p.tags, ...tagsToAdd.filter(t => !p.tags.includes(t))]
    return updatePose(p.id, { tags, tagged_at: now })
  }))
  return changed.length
}

export async function setPosesArchived(ids, archived) {
  const { error } = await supabase
    .from('pose_library_images')
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .in('id', ids)
  if (error) throw error
}

// ── Folders ──────────────────────────────────────────────────────────────

export async function createPoseFolder(name) {
  const session = await currentSession()
  const { data, error } = await supabase
    .from('pose_folders')
    .insert({ photographer_id: session.user.id, name: name.trim() })
    .select('id, name, sort_order, created_at')
    .single()
  if (error) {
    if (error.code === '23505') throw new Error(`You already have a folder called “${name.trim()}”.`)
    throw error
  }
  return data
}

export async function renamePoseFolder(id, name) {
  const { error } = await supabase.from('pose_folders').update({ name: name.trim() }).eq('id', id)
  if (error) {
    if (error.code === '23505') throw new Error(`You already have a folder called “${name.trim()}”.`)
    throw error
  }
}

export async function deletePoseFolder(id) {
  const { error } = await supabase.from('pose_folders').delete().eq('id', id)
  if (error) throw error
}

export async function addPosesToFolder(folderId, poseIds) {
  const { data, error } = await supabase.rpc('add_poses_to_folder', { p_folder_id: folderId, p_image_ids: poseIds })
  if (error) throw error
  return data
}

export async function removePosesFromFolder(folderId, poseIds) {
  const { data, error } = await supabase.rpc('remove_poses_from_folder', { p_folder_id: folderId, p_image_ids: poseIds })
  if (error) throw error
  return data
}

// ── Upload ───────────────────────────────────────────────────────────────
// Resize in the browser, store the file, then record it. If recording
// fails the file is removed again so nothing is left behind uncounted.
export async function uploadPose(file, { folderIds = [], tags = [] } = {}) {
  const session = await currentSession()
  let blob
  try {
    blob = await compressForUpload(file, POSE_MAX_LONG_EDGE, POSE_QUALITY)
  } catch {
    throw new Error("Couldn't read this file. Try a JPEG, PNG or WebP.")
  }
  if (blob.size > POSE_MAX_BYTES) throw new Error('Still over 5 MB after resizing.')

  let width = null
  let height = null
  try {
    const bitmap = await createImageBitmap(blob)
    width = bitmap.width
    height = bitmap.height
    bitmap.close()
  } catch { /* dimensions are optional */ }

  const id = crypto.randomUUID()
  const key = poseKey(session.user.id, id)
  const webp = new File([blob], `${id}.webp`, { type: 'image/webp' })
  await uploadToR2({ file: webp, key, token: session.access_token })

  // The pose keeps the uploaded file's name (without the extension).
  const title = file.name ? file.name.replace(/\.[^.]+$/, '').trim().slice(0, 120) || null : null
  const row = {
    id, photographer_id: session.user.id, r2_key: key, file_size: blob.size,
    width, height, tags, title,
    ...(tags.length ? { tagged_at: new Date().toISOString() } : {}),
  }
  const { error } = await supabase.from('pose_library_images').insert(row)
  if (error) {
    try { await deleteFromR2({ key, token: session.access_token }) } catch { /* best effort */ }
    throw new Error('Saved the file but couldn’t record it. Please try again.')
  }
  for (const folderId of folderIds) {
    try { await addPosesToFolder(folderId, [id]) }
    catch (err) { console.warn('Adding new pose to folder failed:', err) }
  }
  return {
    ...row, notes: null, suggested_tags: [], suggested_new_tags: [], suggested_title: null,
    ai_description: null, archived_at: null, created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(), folderIds: [...folderIds],
  }
}

// ── AI tag suggestions (v1.7.0 step 4) ───────────────────────────────────
// Allowed = premium plan AND the admin switch (sql/128). The worker checks
// again (and the daily cap) on every call.

export async function getAiTaggingAccess() {
  const { data, error } = await supabase.rpc('get_my_ai_tagging_access')
  if (error) throw error
  return data // { switched_on, premium, allowed }
}

// Asks the worker for suggestions for one pose. The worker saves them on
// the pose (suggested_tags, suggested_new_tags, ai_description) and
// returns them. Errors carry the HTTP status: 403 = not allowed or the
// daily limit is reached, 409 = the tag list is empty.
export async function suggestPoseTags(imageId) {
  const session = await currentSession()
  const resp = await fetch(`${import.meta.env.VITE_R2_WORKER_URL}/poses/suggest-tags`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ image_id: imageId }),
  })
  const data = await resp.json().catch(() => null)
  if (!resp.ok || !data?.ok) {
    const err = new Error(data?.error || 'Could not get suggestions. Try again.')
    err.status = resp.status
    throw err
  }
  return {
    suggested_tags: data.suggested_tags || [],
    suggested_new_tags: data.suggested_new_tags || [],
    suggested_title: data.suggested_title || null,
    // The worker only fills in a description when the pose has none.
    ai_description: 'ai_description' in data ? data.ai_description : (data.description || null),
  }
}

// ── Tag list (v1.7.0 step 3d) ────────────────────────────────────────────
// Groups and tags are plain rows under owner-only policies. Renames and
// deletes that touch poses go through rename_pose_tag / delete_pose_tag
// (122) and delete_pose_tag_group (129). Tags typed on a pose that aren't
// on the list join it automatically, in "Other" (129).

const GROUP_FIELDS = 'id, name, single_choice, sort_order'
const TAG_FIELDS = 'id, group_id, tag, definition, manual_only, sort_order'

// Tags are stored lower-case and trimmed, 1-60 characters.
export function normalizeTag(value) {
  return (value || '').trim().toLowerCase().replace(/\s+/g, ' ')
}

function checkTag(tag) {
  if (!tag) throw new Error('Type a tag first.')
  if (tag.length > 60) throw new Error('Tags can be up to 60 characters.')
}

export async function createPoseTagGroup(name, sortOrder) {
  const session = await currentSession()
  const { data, error } = await supabase
    .from('pose_tag_groups')
    .insert({ photographer_id: session.user.id, name: name.trim(), sort_order: sortOrder })
    .select(GROUP_FIELDS)
    .single()
  if (error) {
    if (error.code === '23505') throw new Error(`You already have a group called “${name.trim()}”.`)
    throw error
  }
  return { ...data, tags: [] }
}

export async function updatePoseTagGroup(id, fields) {
  const { error } = await supabase.from('pose_tag_groups').update(fields).eq('id', id)
  if (error) {
    if (error.code === '23505') throw new Error(`You already have a group called “${(fields.name || '').trim()}”.`)
    throw error
  }
}

// moveTo: another group's id to keep the tags, or null to remove them from
// every pose. Returns how many tags were moved or removed.
export async function deletePoseTagGroup(id, moveTo = null) {
  const { data, error } = await supabase.rpc('delete_pose_tag_group', { p_group_id: id, p_move_to: moveTo })
  if (error) throw error
  return data
}

export async function createPoseTag({ tag, groupId, sortOrder }) {
  const session = await currentSession()
  const clean = normalizeTag(tag)
  checkTag(clean)
  const { data, error } = await supabase
    .from('pose_tag_vocabulary')
    .insert({ photographer_id: session.user.id, group_id: groupId, tag: clean, sort_order: sortOrder })
    .select(TAG_FIELDS)
    .single()
  if (error) {
    if (error.code === '23505') throw new Error(`“${clean}” is already on your tag list.`)
    throw error
  }
  return data
}

// definition, manual_only, group_id, sort_order
export async function updatePoseTag(id, fields) {
  const { error } = await supabase.from('pose_tag_vocabulary').update(fields).eq('id', id)
  if (error) throw error
}

// Renaming onto a tag that already exists merges the two, on the list and
// on every pose.
export async function renamePoseTag(oldTag, newTag) {
  const clean = normalizeTag(newTag)
  checkTag(clean)
  const { error } = await supabase.rpc('rename_pose_tag', { p_old: oldTag, p_new: clean })
  if (error) throw error
  return clean
}

// Removes the tag from the list and from every pose and suggestion.
export async function deletePoseTag(tag) {
  const { error } = await supabase.rpc('delete_pose_tag', { p_tag: tag })
  if (error) throw error
}
