import { supabase } from '../supabaseClient.js'
import { uploadToR2, deleteFromR2 } from './r2.js'
import { poseUnlockHeaders } from './poseUnlockStore.js'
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
    .select('id, r2_key, file_size, width, height, title, notes, tags, suggested_tags, suggested_new_tags, suggested_new_tag_groups, suggested_title, suggested_description, ai_description, tagged_at, archived_at, created_at, updated_at, pose_folder_items(folder_id)')
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data || []).map(({ pose_folder_items, ...p }) => ({
    ...p,
    folderIds: (pose_folder_items || []).map(r => r.folder_id),
  }))
}

// A folder may have a cover (sql/150): one of its own poses (cover_pose_id)
// or a photo uploaded for it (cover_r2_key), never both, with a focus point.
const FOLDER_FIELDS = 'id, name, sort_order, created_at, cover_pose_id, cover_r2_key, cover_focus_x, cover_focus_y, is_locked'

export async function getPoseFolders() {
  const { data, error } = await supabase
    .from('pose_folders')
    .select(FOLDER_FIELDS)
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
    .select('id, title, ai_description, tags, suggested_tags, suggested_new_tags, suggested_new_tag_groups, suggested_title, suggested_description, archived_at, updated_at, tagged_at')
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
    if (error.code === '23503') {
      const blocked = new Error('This pose is on a shot list, so it can only be archived.')
      blocked.onShotList = true
      throw blocked
    }
    throw error
  }
  const session = await currentSession()
  try { await deleteFromR2({ key: pose.r2_key, token: session.access_token }) }
  catch (err) { console.warn('Pose file delete failed:', err) }
}

// v1.7.3: delete many poses. Each goes on its own, so a pose that is on a
// shot list (the database refuses it) doesn't stop the rest. Returns
// { deleted, onShotList, failed }: lists of the poses in each outcome.
export async function deletePoses(poses, onProgress) {
  const result = { deleted: [], onShotList: [], failed: [] }
  let done = 0
  for (let i = 0; i < poses.length; i += 4) {
    const chunk = poses.slice(i, i + 4)
    const settled = await Promise.allSettled(chunk.map(p => deletePose(p)))
    settled.forEach((s, j) => {
      if (s.status === 'fulfilled') result.deleted.push(chunk[j])
      else if (s.reason?.onShotList) result.onShotList.push(chunk[j])
      else result.failed.push(chunk[j])
    })
    done += chunk.length
    onProgress?.(done, poses.length)
  }
  return result
}

// ── Rotate ───────────────────────────────────────────────────────────────
// Re-saves the pose image turned by quarterTurns × 90° clockwise: draws the
// current image (imageUrl, the preview already on screen) rotated, uploads
// it as a new file, points the pose at it, then deletes the old file. The
// worker adds the new file's size to storage on upload and takes the old
// one's off on delete. A new key, because previews are cached by key.
export async function rotatePose(pose, quarterTurns, imageUrl) {
  const turns = ((quarterTurns % 4) + 4) % 4
  if (!turns) return null
  const session = await currentSession()

  let blob, width, height
  try {
    const source = await (await fetch(imageUrl)).blob()
    const bitmap = await createImageBitmap(source)
    const sideways = turns % 2 === 1
    width = sideways ? bitmap.height : bitmap.width
    height = sideways ? bitmap.width : bitmap.height
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d')
    ctx.translate(width / 2, height / 2)
    ctx.rotate(turns * Math.PI / 2)
    ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2)
    bitmap.close()
    blob = await canvas.convertToBlob({ type: 'image/webp', quality: POSE_QUALITY })
    // A browser that can't write WebP hands back PNG; the worker takes JPEG.
    if (blob.type !== 'image/webp') blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
  } catch {
    throw new Error('Couldn’t rotate this image. Try again.')
  }
  if (blob.size > POSE_MAX_BYTES) throw new Error('The rotated image is over 5 MB.')

  const ext = blob.type === 'image/webp' ? 'webp' : 'jpg'
  const fileId = crypto.randomUUID()
  const key = `photographers/${session.user.id}/poses/library/${fileId}.${ext}`
  await uploadToR2({ file: new File([blob], `${fileId}.${ext}`, { type: blob.type }), key, token: session.access_token })

  const fields = { r2_key: key, file_size: blob.size, width, height }
  const { error } = await supabase.from('pose_library_images').update(fields).eq('id', pose.id)
  if (error) {
    try { await deleteFromR2({ key, token: session.access_token }) } catch { /* best effort */ }
    throw new Error('Couldn’t save the rotated image. Please try again.')
  }
  try { await deleteFromR2({ key: pose.r2_key, token: session.access_token }) }
  catch (err) { console.warn('Old pose file delete failed:', err) }
  return fields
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
    .select(FOLDER_FIELDS)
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

// coverKey: the folder's uploaded cover, if it has one, so its file goes too.
export async function deletePoseFolder(id, coverKey = null) {
  const { error } = await supabase.from('pose_folders').delete().eq('id', id)
  if (error) throw error
  await removeUploadedCover(coverKey)
}

// An uploaded folder cover lives under photographers/{id}/folders/pose-{folder}/.
// A cover picked from the folder's poses is the pose's own file and is never
// removed with the cover.
function isUploadedCoverKey(key) {
  return !!key && key.includes('/folders/pose-')
}

async function removeUploadedCover(key) {
  if (!isUploadedCoverKey(key)) return
  try {
    const session = await currentSession()
    await deleteFromR2({ key, token: session.access_token })
  } catch { /* best effort: the folder no longer points at it */ }
}

// Sets a folder's cover to one of its poses ({ poseId }) or to a photo
// chosen on this device ({ file }). Returns the cover fields to store on the
// folder. The old uploaded cover, if any, is removed once the new one is saved.
export async function setPoseFolderCover(folder, { poseId = null, file = null, focusX = 0.5, focusY = 0.5 }) {
  const session = await currentSession()
  let coverKey = null
  if (file) {
    let blob
    try {
      blob = await compressForUpload(file, POSE_MAX_LONG_EDGE, POSE_QUALITY)
    } catch {
      throw new Error("Couldn't read this file. Try a JPEG, PNG or WebP.")
    }
    // A new name every time, so a replaced cover is never served from cache.
    coverKey = `photographers/${session.user.id}/folders/pose-${folder.id}/cover-${Date.now()}.webp`
    await uploadToR2({ file: new File([blob], 'cover.webp', { type: 'image/webp' }), key: coverKey, token: session.access_token })
  } else if (!poseId) {
    throw new Error('Choose a pose or a photo for the cover.')
  }
  const fields = { cover_pose_id: file ? null : poseId, cover_r2_key: coverKey, cover_focus_x: focusX, cover_focus_y: focusY }
  const { error } = await supabase.from('pose_folders').update(fields).eq('id', folder.id)
  if (error) {
    if (coverKey) await removeUploadedCover(coverKey)
    throw error
  }
  if (folder.cover_r2_key && folder.cover_r2_key !== coverKey) await removeUploadedCover(folder.cover_r2_key)
  return fields
}

export async function removePoseFolderCover(folder) {
  const fields = { cover_pose_id: null, cover_r2_key: null, cover_focus_x: 0.5, cover_focus_y: 0.5 }
  const { error } = await supabase.from('pose_folders').update(fields).eq('id', folder.id)
  if (error) throw error
  await removeUploadedCover(folder.cover_r2_key)
  return fields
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
    ...row, notes: null, suggested_tags: [], suggested_new_tags: [], suggested_new_tag_groups: {}, suggested_title: null, suggested_description: null,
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
// the pose (suggested tags, name and description) and
// returns them. Errors carry the HTTP status: 403 = not allowed or the
// daily limit is reached, 409 = the tag list is empty.
export async function suggestPoseTags(imageId) {
  const session = await currentSession()
  const resp = await fetch(`${import.meta.env.VITE_R2_WORKER_URL}/poses/suggest-tags`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json', ...poseUnlockHeaders() },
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
    suggested_new_tag_groups: data.suggested_new_tag_groups || {},
    suggested_title: data.suggested_title || null,
    suggested_description: data.suggested_description ?? data.description ?? null,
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

// ── Tag tidy-up (v1.7.1) ─────────────────────────────────────────────────
// "Not duplicates" answers are kept on the account (sql/149), so they follow
// the photographer to every device.

export async function getPoseTagDismissals() {
  const { data, error } = await supabase.from('pose_tag_dismissals').select('signature')
  if (error) throw error
  return new Set((data || []).map(r => r.signature))
}

export async function addPoseTagDismissal(signature) {
  const session = await currentSession()
  const { error } = await supabase
    .from('pose_tag_dismissals')
    .upsert({ photographer_id: session.user.id, signature }, { onConflict: 'photographer_id,signature' })
  if (error) throw error
}

// Moves a tag to another group, last in that group.
export async function movePoseTagToGroup(tagRow, group) {
  const sortOrder = Math.max(0, ...(group.tags || []).map(t => t.sort_order)) + 1
  await updatePoseTag(tagRow.id, { group_id: group.id, sort_order: sortOrder })
}

// Asks the worker's AI for tags that mean the same thing and a group for
// each tag in "Other". Only tag names are sent. Returns
// { duplicates: [[tag, tag], ...], groups: { tag: group name } }. Errors
// carry the HTTP status: 403 = not allowed or daily limit reached.
export async function tidyPoseTagsWithAi() {
  const session = await currentSession()
  const resp = await fetch(`${import.meta.env.VITE_R2_WORKER_URL}/poses/tidy-tags`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}` },
  })
  const data = await resp.json().catch(() => null)
  if (!resp.ok || !data?.ok) {
    const err = new Error(data?.error || 'Could not get suggestions. Try again.')
    err.status = resp.status
    throw err
  }
  return { duplicates: data.duplicates || [], groups: data.groups || {} }
}

