import { supabase } from '../../supabaseClient.js'
import { deleteFiles } from '../../utils/fileCleanup.js'
import { uploadToR2 } from '../../utils/r2.js'
import { workerFetch } from '../collage/photos.js'

// Files uploaded straight into a collage or an ad, in R2 under
// photographers/<id>/tools/original/.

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

// Deletes uploaded files that no project uses any more: photos, and the other
// files an ad has (cutouts, event logos). When that can't be checked, the
// file stays.
export async function releaseUploads(photos) {
  const free = []
  for (const { id, key } of new Map(photos.map(p => [p.id, p])).values()) {
    await sending.get(id)?.done.catch(() => {})
    const used = await Promise.all(['photos', 'files'].map(list => supabase.from('tool_projects').select('id').contains('content', { [list]: [{ id }] }).limit(1)))
    if (used.every(r => !r.error && !r.data.length)) free.push(key)
  }
  if (free.length) await deleteFiles(free)
}
