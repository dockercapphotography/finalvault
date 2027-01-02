import { supabase } from '../supabaseClient.js'
import { poseUnlockHeaders } from './poseUnlockStore.js'

// Download photos from any of the photographer's galleries together: one
// photo as it is, several as a ZIP made in the browser. (A whole gallery has
// its own ZIP, made on the server.)

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL
const PACE_MS = 650 // the worker allows 100 downloads a minute
const MAX_BYTES = 600 * 1024 * 1024 // a browser has to hold all of it at once
const wait = ms => new Promise(r => { setTimeout(r, Math.max(0, ms)) })

export function save(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

// Two galleries can both have an IMG_0001.jpg.
export function uniqueNames(names) {
  const used = new Set()
  return names.map(name => {
    const dot = name.lastIndexOf('.'), stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : ''
    let free = name
    for (let n = 2; used.has(free.toLowerCase()); n++) free = `${stem} (${n})${ext}`
    used.add(free.toLowerCase())
    return free
  })
}

function address(p, originals) {
  if (originals) return `${WORKER_URL}/original/${encodeURIComponent(p.original_r2_key)}`
  const q = new URLSearchParams({ size: 'web' })
  if (p.watermark_id) q.set('watermark_id', p.watermark_id)
  if (p.web_r2_key) q.set('web_key', encodeURIComponent(p.web_r2_key))
  return `${WORKER_URL}/download/${encodeURIComponent(p.original_r2_key)}?${q}`
}

// photos: gallery_images rows. Returns how many couldn't be downloaded.
export async function downloadPhotos(photos, { originals = false, zipName = 'Photos', onProgress } = {}) {
  if (originals && photos.length > 1 && photos.reduce((n, p) => n + (p.file_size || 0), 0) > MAX_BYTES) {
    throw new Error('Those originals are too big to download together. Choose fewer photos, or take the web size.')
  }
  const names = uniqueNames(photos.map(p => (originals ? p.file_name : p.file_name.replace(/\.[^.]+$/, '') + '.jpg')))
  const files = []
  let last = 0
  for (const [i, p] of photos.entries()) {
    onProgress?.(i, photos.length)
    try {
      let resp
      for (let tries = 0; tries < 4; tries++) {
        await wait(last + PACE_MS - Date.now())
        last = Date.now()
        const { data: { session } } = await supabase.auth.getSession()
        resp = await fetch(address(p, originals), { headers: { Authorization: `Bearer ${session?.access_token}`, ...poseUnlockHeaders() } })
        if (resp.status !== 429) break
        await wait((parseInt(resp.headers.get('Retry-After'), 10) || 5) * 1000)
      }
      if (!resp.ok) throw new Error(`Download failed (${resp.status})`)
      files.push([names[i], await resp.blob()])
    } catch (err) {
      console.error(err)
    }
  }
  onProgress?.(photos.length, photos.length)
  if (!files.length) throw new Error(photos.length === 1 ? 'The photo couldn’t be downloaded. Check your connection.' : 'The photos couldn’t be downloaded. Check your connection.')
  if (photos.length === 1) save(files[0][1], files[0][0])
  else {
    const { default: JSZip } = await import('jszip')
    const zip = new JSZip()
    files.forEach(([name, blob]) => zip.file(name, blob))
    save(await zip.generateAsync({ type: 'blob', compression: 'STORE' }), `${zipName}.zip`)
  }
  return photos.length - files.length
}
