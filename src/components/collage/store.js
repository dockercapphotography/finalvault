import { supabase } from '../../supabaseClient.js'
import { getLockedGalleries } from '../../utils/galleryApi.js'
import { projectStore } from '../tools/projects.js'

// Collage maker: saved collages and layouts, in tool_projects (sql/190).
// Saving and the uploaded photos are shared with the other tools.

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

export const { getProject, saveProject, renameProject, duplicateProject, deleteProject } = projectStore(TOOL, 'collage')
export { copyName } from '../tools/projects.js'
export { uploadKey, saveUpload, getUpload, releaseUploads } from '../tools/uploads.js'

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
