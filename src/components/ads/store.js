import { supabase } from '../../supabaseClient.js'
import { getLockedGalleries } from '../../utils/galleryApi.js'
import { projectStore } from '../tools/projects.js'

// Ad maker: saved ads, saved looks and event logos, in tool_projects (sql/190).
// Saving itself and the uploaded files are shared with the other tools.

const TOOL = 'ad'
const table = () => supabase.from('tool_projects')
const checked = ({ data, error }) => { if (error) throw error; return data }

// Hidden when it shows a photo from a gallery that is locked, also when that
// gallery was locked after the last save.
export async function listProjects() {
  const [rows, lockedList] = await Promise.all([
    table().select('id, name, thumb, uses_locked, revision, updated_at, photos:content->photos').eq('tool', TOOL).eq('kind', 'project').order('updated_at', { ascending: false }).then(checked),
    getLockedGalleries(),
  ])
  const lockedIds = new Set(lockedList.map(g => g.id))
  return rows.map(r => {
    const locked = r.uses_locked || (r.photos || []).some(p => lockedIds.has(p.galleryId))
    return { id: r.id, name: r.name, revision: r.revision, updatedAt: r.updated_at, locked, thumb: locked ? null : r.thumb }
  })
}

export const { getProject, saveProject, renameProject, duplicateProject, deleteProject } = projectStore(TOOL, 'ad')

// Saved under a name; saving again under that name replaces it.
async function put(name, content) {
  const row = { tool: TOOL, kind: 'layout', name }
  const done = checked(await table().update({ content }).match(row).select('id'))
  if (!done.length) checked(await table().insert({ ...row, content }).select('id'))
}

// ── Saved looks: a style with its own colors and fonts ────────────────────

const LOOK = 'Look: '
export async function listLooks() {
  const rows = checked(await table().select('name, look:content->look').eq('tool', TOOL).eq('kind', 'layout').like('name', `${LOOK}%`).order('name'))
  return rows.map(r => ({ name: r.name.slice(LOOK.length), ...r.look }))
}
export const saveLook = (name, look) => put(LOOK + name.slice(0, 50), { look })
export async function deleteLook(name) {
  checked(await table().delete().match({ tool: TOOL, kind: 'layout', name: LOOK + name }).select('id'))
}

// ── Event logos, one per signup page ──────────────────────────────────────

const LOGOS = 'Event logos'
export async function getEventLogos() {
  const [row] = checked(await table().select('logos:content->logos').match({ tool: TOOL, kind: 'layout', name: LOGOS }))
  return row?.logos || {}
}
export async function saveEventLogo(pageId, logo) {
  const logos = { ...await getEventLogos(), [pageId]: logo }
  await put(LOGOS, { logos, files: Object.values(logos).map(({ id, key }) => ({ id, key })) })
}
