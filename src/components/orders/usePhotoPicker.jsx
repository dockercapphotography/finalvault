import { useState } from 'react'
import GalleryPhotoPicker from '../tools/GalleryPhotoPicker.jsx'
import { loadGalleryPhoto, openUpload, PHOTO_ACCEPT } from '../collage/photos.js'

// Pick photos from a gallery or the computer. onPhotos gets a canvas for each.
export function usePhotoPicker(onPhotos, max = 1) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function use(list, load) {
    setOpen(false)
    if (!list.length) return
    setBusy(true)
    setError('')
    const canvases = []
    let failed = 0
    for (const one of list.slice(0, max)) {
      try { canvases.push((await load(one)).cv) } catch { failed++ }
    }
    const notes = [failed && (failed === 1 ? "One photo couldn't be opened. Try another one." : `${failed} photos couldn't be opened.`), list.length > max && max > 1 && `There was only room for ${max}.`]
    setError(notes.filter(Boolean).join(' '))
    try { if (canvases.length) await onPhotos(canvases) } catch (err) { setError(err.message) }
    setBusy(false)
  }
  const picker = open && <GalleryPhotoPicker many={max > 1} accept={PHOTO_ACCEPT} onClose={() => setOpen(false)} onAdd={rows => use(rows, loadGalleryPhoto)} onUpload={files => use([...files], openUpload)} />
  return { pick: () => setOpen(true), busy, error, picker }
}
