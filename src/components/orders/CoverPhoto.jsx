import { ImagePlus, Trash2 } from 'lucide-react'
import Button from '../ui/Button.jsx'
import PhotoFrame from './PhotoFrame.jsx'
import { usePhotoPicker } from './usePhotoPicker.jsx'
import { orderImage, uploadOrderPhoto } from '../../utils/orderApi.js'

// The photo at the top of the order page, framed in the shape it has there.
export default function CoverPhoto({ page, userId, onPage, onOldPhoto }) {
  const replace = async fields => {
    const old = page.cover_key
    if (await onPage(fields) && old) onOldPhoto(old)
  }
  const { pick, busy, error, picker } = usePhotoPicker(async ([canvas]) => replace({ cover_key: await uploadOrderPhoto(userId, canvas), cover_x: 50, cover_y: 25, cover_zoom: 1 }))
  return (
    <div className="flex flex-col gap-3">
      {page.cover_key && <PhotoFrame src={orderImage(page.cover_key)} value={{ x: Number(page.cover_x), y: Number(page.cover_y), zoom: Number(page.cover_zoom) }} label="Photo at the top"
        shape={{ width: '100%', maxWidth: 390, aspectRatio: '390 / 170' }} testId="cover-photo" onChange={v => onPage({ cover_x: v.x, cover_y: v.y, cover_zoom: Math.round(v.zoom * 100) / 100 }, true)} />}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={busy} onClick={pick}><ImagePlus size={15} />{busy ? 'Uploading…' : page.cover_key ? 'Change photo' : 'Add a photo'}</Button>
        {page.cover_key && !busy && <Button size="sm" variant="ghost" onClick={() => replace({ cover_key: null })}><Trash2 size={15} />Remove</Button>}
      </div>
      {error && <p role="alert" className="text-sm" style={{ margin: 0, color: 'var(--danger)' }}>{error}</p>}
      {picker}
    </div>
  )
}
