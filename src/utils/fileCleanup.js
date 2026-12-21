import { supabase } from '../supabaseClient.js'
import { deleteFromR2 } from './r2.js'

// v1.7.1: one place that knows which stored files belong to a photo, a
// gallery or a folder, so deleting any of them removes the files too.
//
// Order everywhere: collect the file names, delete the rows, then delete the
// files. A failed row delete then leaves the files alone.

const PAGE = 1000
const CHUNK = 100
const PARALLEL = 6

// Original, preview and web-size copy. Removing an original also removes the
// preview that shares its name, so that one isn't asked for twice.
export function photoFileKeys(image) {
  const { original_r2_key: original, preview_r2_key: preview, web_r2_key: web } = image
  const covered = original
    ? original.replace('/original/', '/preview/').replace(/\.[^.]+$/, '.webp')
    : null
  return [original, preview !== covered ? preview : null, web].filter(Boolean)
}

// Removes files a few at a time. Never throws: returns how many failed.
export async function deleteFiles(keys) {
  const queue = [...new Set(keys.filter(Boolean))]
  if (queue.length === 0) return 0
  const { data: { session } } = await supabase.auth.getSession()
  const token = session?.access_token
  let failed = 0
  async function worker() {
    while (queue.length > 0) {
      const key = queue.pop()
      try {
        await deleteFromR2({ key, token })
      } catch (err) {
        failed++
        console.warn('Could not delete file', key, err)
      }
    }
  }
  await Promise.all(Array.from({ length: PARALLEL }, worker))
  return failed
}

async function allRows(makeQuery) {
  const rows = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await makeQuery().order('id').range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...data)
    if (data.length < PAGE) return rows
  }
}

// Every file of these galleries: their photos (including ones deleted earlier,
// whose web-size copy may still be there) and uploaded cover pictures.
export async function galleryFileKeys(galleryIds) {
  const keys = []
  for (let i = 0; i < galleryIds.length; i += CHUNK) {
    const ids = galleryIds.slice(i, i + CHUNK)
    const images = await allRows(() => supabase
      .from('gallery_images')
      .select('id, original_r2_key, preview_r2_key, web_r2_key')
      .in('gallery_id', ids))
    keys.push(...images.flatMap(photoFileKeys))

    const galleries = await allRows(() => supabase
      .from('galleries')
      .select('id, cover_r2_key')
      .in('id', ids))
    // Only covers uploaded for that gallery, never another photo's preview.
    keys.push(...galleries
      .filter(g => g.cover_r2_key?.includes(`/galleries/${g.id}/preview/cover-`))
      .map(g => g.cover_r2_key))
  }
  return keys
}

// Every file under a folder: its subfolders' covers and all their galleries.
export async function folderTreeFileKeys(rootId) {
  const folders = await allRows(() => supabase
    .from('gallery_folders')
    .select('id, parent_id, cover_r2_key'))

  const inTree = new Set([rootId])
  let grew = true
  while (grew) {
    grew = false
    for (const f of folders) {
      if (!inTree.has(f.id) && inTree.has(f.parent_id)) {
        inTree.add(f.id)
        grew = true
      }
    }
  }

  const covers = folders
    .filter(f => inTree.has(f.id) && f.cover_r2_key?.includes(`/folders/${f.id}/`))
    .map(f => f.cover_r2_key)

  const folderIds = [...inTree]
  const galleryIds = []
  for (let i = 0; i < folderIds.length; i += CHUNK) {
    const rows = await allRows(() => supabase
      .from('galleries')
      .select('id')
      .in('folder_id', folderIds.slice(i, i + CHUNK)))
    galleryIds.push(...rows.map(g => g.id))
  }

  return [...covers, ...await galleryFileKeys(galleryIds)]
}
