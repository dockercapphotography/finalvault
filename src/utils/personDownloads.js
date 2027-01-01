// Downloads on a person's own photo page (/photos/:token).

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL
const wait = ms => new Promise(r => setTimeout(r, ms))

// An iPhone saves pictures to Photos from its share sheet; a normal download
// would put them in Files.
export const isApplePhone = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

async function fetchPhoto(token, photo, full) {
  for (let attempt = 0; ; attempt++) {
    const resp = await fetch(`${WORKER_URL}/download/${encodeURIComponent(photo.file)}?size=${full ? 'hires' : 'web'}`, { headers: { 'X-Person-Token': token }, credentials: 'omit' })
    if (resp.status === 429 && attempt < 4) { await wait((Number(resp.headers.get('Retry-After')) || 15) * 1000); continue }
    if (!resp.ok) throw new Error('download')
    const blob = await resp.blob()
    const name = photo.name || photo.file.split('/').pop(), ext = full ? photo.file.split('.').pop() : 'jpg'
    return new File([blob], `${name.replace(/\.[^.]+$/, '')}.${ext}`, { type: blob.type || 'image/jpeg' })
  }
}

export async function fetchPhotos(token, photos, full, onProgress) {
  const files = [], used = new Set()
  for (const p of photos) {
    let f = await fetchPhoto(token, p, full)
    for (let n = 2; used.has(f.name.toLowerCase()); n++) f = new File([f], f.name.replace(/(-\d+)?(\.[^.]+)$/, `-${n}$2`), { type: f.type })
    used.add(f.name.toLowerCase())
    files.push(f)
    onProgress?.(files.length)
  }
  return files
}

function drop(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

// Hands the files over. 'tap': the phone wants a fresh tap first, so ask for
// one and call this again with the same files.
export async function handOver(files, zipName) {
  if (isApplePhone() && navigator.canShare?.({ files })) {
    try { await navigator.share({ files }); return 'done' }
    catch (err) {
      if (err.name === 'AbortError') return 'done'
      if (err.name === 'NotAllowedError') return 'tap'
    }
  }
  if (files.length === 1) drop(files[0], files[0].name)
  else {
    const zip = new (await import('jszip')).default()
    for (const f of files) zip.file(f.name, f)
    drop(await zip.generateAsync({ type: 'blob', compression: 'STORE' }), zipName)
  }
  return 'done'
}
