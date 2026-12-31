import { supabase } from '../../supabaseClient.js'
import { deleteFiles } from '../../utils/fileCleanup.js'
import { getLockedGalleries } from '../../utils/galleryApi.js'
import { uploadToR2 } from '../../utils/r2.js'
import { workerFetch } from './photos.js'

// Collage maker: saved collages and layouts, in tool_projects (sql/190).
//
// Gallery photos are saved by id only: the gallery stays the one place the
// file lives. Photos uploaded straight into a collage are stored in R2 under
// photographers/<id>/tools/original/, and the collage keeps the file's name.
// A copy of a collage shares those files, so a file is only deleted once no
// collage uses it.

const TOOL = 'collage'
const table = () => supabase.from('tool_projects')
const checked = ({ data, error }) => { if (error) throw error; return data }

// ── Collages ──────────────────────────────────────────────────────────────

// For the Tools page. The picture is hidden when it shows a photo from a
// gallery that is locked, also when it was locked after the last save.
export async function listProjects() {
  const [rows, lockedList] = await Promise.all([
    table().select('id, name, thumb, uses_locked, revision, updated_at, photos:content->photos, cells:content->state->cells')
      .eq('tool', TOOL).eq('kind', 'project').order('updated_at', { ascending: false }).then(checked),
    getLockedGalleries(),
  ])
  const lockedIds = new Set(lockedList.map(g => g.id))
  return rows.map(r => {
    const placed = new Set((r.cells || []).map(c => c.p))
    const locked = r.uses_locked || (r.photos || []).some(p => placed.has(p.id) && lockedIds.has(p.galleryId))
    return { id: r.id, name: r.name, revision: r.revision, updatedAt: r.updated_at, locked, thumb: locked ? null : r.thumb }
  })
}

// { id, name, revision, state, photos, gone, draft }, or null.
export async function getProject(id) {
  const [row] = checked(await table().select('id, name, revision, content').eq('id', id).eq('tool', TOOL).eq('kind', 'project'))
  return row ? { id: row.id, name: row.name, revision: row.revision, ...row.content } : null
}

function conflict(kind) {
  return Object.assign(new Error('This collage was changed somewhere else.'), { conflict: kind })
}

// Saves over the revision that was opened (0 = never saved) and returns the
// new one. Throws an error with .conflict 'newer' or 'deleted' when another
// tab or device got there first. by: who is saving, so a save whose answer
// got lost isn't mistaken for someone else's.
export async function saveProject({ id, name, revision, by, thumb, locked, state, photos, gone, draft }) {
  const row = { name, thumb: thumb || null, uses_locked: !!locked, revision: revision + 1, content: { by, state, photos, gone, draft } }
  const { data, error } = revision
    ? await table().update(row).eq('id', id).eq('revision', revision).select('revision')
    : await table().insert({ id, tool: TOOL, ...row }).select('revision')
  if (error && error.code !== '23505') throw error
  if (data?.length) return row.revision
  const [now] = checked(await table().select('revision, by:content->>by').eq('id', id))
  if (!now) throw conflict('deleted')
  if (now.by !== by) throw conflict('newer')
  return saveProject({ id, name, revision: now.revision, by, thumb, locked, state, photos, gone, draft })
}

export async function renameProject({ id, revision }, name) {
  const done = checked(await table().update({ name, revision: revision + 1 }).eq('id', id).eq('revision', revision).select('id'))
  if (!done.length) throw new Error('This collage was just changed somewhere else. Close this and try again.')
}

export const copyName = name => `${name.slice(0, 55)} copy`

export async function duplicateProject(id) {
  const [row] = checked(await table().select('name, content, thumb, uses_locked').eq('id', id))
  if (!row) throw new Error('This collage was deleted.')
  const copy = { ...row, id: crypto.randomUUID(), tool: TOOL, name: copyName(row.name), content: { ...row.content, by: null, gone: [] } }
  checked(await table().insert(copy).select('id'))
  return copy.id
}

// uploads: photos the open editor knows about that may not be saved yet.
export async function deleteProject(id, uploads = []) {
  const [row] = checked(await table().delete().eq('id', id).select('content'))
  const saved = row ? [...(row.content.photos || []).filter(p => p.kind === 'upload'), ...(row.content.gone || [])] : []
  releaseUploads([...saved, ...uploads]).catch(() => {}) // on the side: may have to wait for an upload to end
}

// ── Uploaded photos ───────────────────────────────────────────────────────

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
export const uploadKey = (userId, id, blob) => `photographers/${userId}/tools/original/${id}.${EXT[blob.type] || 'jpg'}`

const TRIES = 3
const PARALLEL = 3
const sending = new Map() // photo id -> { blob, done }
const queue = []
let running = 0

// Uploads go on after leaving the editor, so ask before the tab closes too.
window.addEventListener('beforeunload', e => { if (sending.size) e.preventDefault() })

function next() {
  while (running < PARALLEL && queue.length) {
    running++
    queue.shift()().finally(() => { running--; next() })
  }
}

async function send(key, blob) {
  for (let i = 1; ; i++) {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) throw new Error('Please sign in again.')
      await uploadToR2({ file: blob, key, token: session.access_token })
      return
    } catch (err) {
      if (i === TRIES) throw err
      await new Promise(r => setTimeout(r, i * 1500))
    }
  }
}

// Resolves once the photo is stored. Goes on after the editor is closed.
export function saveUpload({ id, key, blob }) {
  if (!sending.has(id)) {
    const done = new Promise((resolve, reject) => {
      queue.push(() => send(key, blob).then(resolve, reject))
    })
    sending.set(id, { blob, done })
    const forget = () => sending.delete(id)
    done.then(forget, forget)
    next()
  }
  return sending.get(id).done
}

export const getUpload = ({ id, key }) => sending.get(id)?.blob ?? workerFetch('original', key)

// Deletes uploaded photos that no collage uses any more. When that can't be
// checked, the file stays.
export async function releaseUploads(photos) {
  const free = []
  for (const { id, key } of new Map(photos.map(p => [p.id, p])).values()) {
    await sending.get(id)?.done.catch(() => {})
    const { data, error } = await table().select('id').contains('content', { photos: [{ id }] }).limit(1)
    if (!error && !data.length) free.push(key)
  }
  if (free.length) await deleteFiles(free)
}

// ── Saved layouts ─────────────────────────────────────────────────────────

export async function listLayouts() {
  return checked(await table().select('name, state:content->state').eq('tool', TOOL).eq('kind', 'layout').order('name'))
}

// Saving under a name that exists replaces that layout.
export async function saveLayout(name, state) {
  const layout = { tool: TOOL, kind: 'layout', name }
  const done = checked(await table().update({ content: { state } }).match(layout).select('id'))
  if (!done.length) checked(await table().insert({ ...layout, content: { state } }).select('id'))
}

export async function deleteLayout(name) {
  checked(await table().delete().match({ tool: TOOL, kind: 'layout', name }).select('id'))
}
