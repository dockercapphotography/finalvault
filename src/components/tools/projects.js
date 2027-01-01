import { supabase } from '../../supabaseClient.js'
import { releaseUploads } from './uploads.js'

// Saved projects of one tool, in tool_projects (sql/190).
//   tool  'collage' or 'ad'
//   what  what one is called in messages
//
// Gallery photos are saved by id only: the gallery stays the one place the
// file lives. Photos uploaded straight into a project are stored in R2 (see
// uploads.js), and the project keeps the file's name. A copy of a project
// shares those files, so a file is only deleted once no project uses it.

const table = () => supabase.from('tool_projects')
const checked = ({ data, error }) => { if (error) throw error; return data }

export const copyName = name => `${name.slice(0, 55)} copy`

export function projectStore(tool, what) {
  const conflict = kind => Object.assign(new Error(`This ${what} was changed somewhere else.`), { conflict: kind })

  // { id, name, revision, state, photos, gone, draft }, or null.
  async function getProject(id) {
    const [row] = checked(await table().select('id, name, revision, content').eq('id', id).eq('tool', tool).eq('kind', 'project'))
    return row ? { id: row.id, name: row.name, revision: row.revision, ...row.content } : null
  }

  // Saves over the revision that was opened (0 = never saved) and returns the
  // new one. Throws an error with .conflict 'newer' or 'deleted' when another
  // tab or device got there first. by: who is saving, so a save whose answer
  // got lost isn't mistaken for someone else's.
  async function saveProject({ id, name, revision, by, thumb, locked, ...content }) {
    const row = { name, thumb: thumb || null, uses_locked: !!locked, revision: revision + 1, content: { by, ...content } }
    const { data, error } = revision
      ? await table().update(row).eq('id', id).eq('revision', revision).select('revision')
      : await table().insert({ id, tool, ...row }).select('revision')
    if (error && error.code !== '23505') throw error
    if (data?.length) return row.revision
    const [now] = checked(await table().select('revision, by:content->>by').eq('id', id))
    if (!now) throw conflict('deleted')
    if (now.by !== by) throw conflict('newer')
    return saveProject({ id, name, revision: now.revision, by, thumb, locked, ...content })
  }

  async function renameProject({ id, revision }, name) {
    const done = checked(await table().update({ name, revision: revision + 1 }).eq('id', id).eq('revision', revision).select('id'))
    if (!done.length) throw new Error(`This ${what} was just changed somewhere else. Close this and try again.`)
  }

  async function duplicateProject(id) {
    const [row] = checked(await table().select('name, content, thumb, uses_locked').eq('id', id))
    if (!row) throw new Error(`This ${what} was deleted.`)
    const copy = { ...row, id: crypto.randomUUID(), tool, name: copyName(row.name), content: { ...row.content, by: null, gone: [] } }
    checked(await table().insert(copy).select('id'))
    return copy.id
  }

  // uploads: files the open editor knows about that may not be saved yet.
  async function deleteProject(id, uploads = []) {
    const [row] = checked(await table().delete().eq('id', id).select('content'))
    const saved = row ? [...(row.content.photos || []).filter(p => p.key), ...(row.content.files || []), ...(row.content.gone || [])] : []
    releaseUploads([...saved, ...uploads]).catch(() => {}) // on the side: may have to wait for an upload to end
  }

  return { getProject, saveProject, renameProject, duplicateProject, deleteProject }
}
