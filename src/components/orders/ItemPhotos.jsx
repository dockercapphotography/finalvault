import { useState } from 'react'
import { Check, ImagePlus, Trash2 } from 'lucide-react'
import Button from '../ui/Button.jsx'
import PhotoFrame from './PhotoFrame.jsx'
import { usePhotoPicker } from './usePhotoPicker.jsx'
import { orderImage } from '../../utils/orderApi.js'

// The photos of one item: pick several, then frame each. EditItem uploads them
// (see saveItemPhotos in orderApi.js).
//
//   photos: [{ id, x, y, zoom, src, key }] once stored, { id, x, y, zoom,
//   source: canvas, url } when just picked, changed: framed again
//   choices: [{ key, name, photoId }], one photo can stand for several

export const MAX_PHOTOS = 6

export default function ItemPhotos({ photos, onChange, choices, onChoices }) {
  const [picked, setPicked] = useState(null)
  const { pick, busy, error, picker } = usePhotoPicker(canvases => {
    const added = canvases.map(source => ({ id: crypto.randomUUID(), source, url: source.toDataURL('image/jpeg', 0.85), x: 50, y: 30, zoom: 1 }))
    onChange(list => [...list, ...added])
    setPicked(added[0].id)
  }, MAX_PHOTOS - photos.length)
  const current = photos.find(p => p.id === picked) || photos[0]
  const url = p => p.url || orderImage(p.src)
  const first = current && photos[0].id === current.id

  return (
    <div className="flex flex-col gap-3">
      {current && <PhotoFrame key={current.id} src={url(current)} value={current} whole label="Photo" shape={{ width: 240, height: 240 }} testId="item-photo"
        onChange={v => onChange(list => list.map(p => (p.id === current.id ? { ...p, ...v, changed: true } : p)))} />}
      {photos.length > 1 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Photos of this item">
          {photos.map((p, i) => (
            <button key={p.id} type="button" aria-label={`Photo ${i + 1}`} aria-pressed={p.id === current.id} onClick={() => setPicked(p.id)} className="rounded-lg overflow-hidden"
              style={{ width: 48, height: 48, padding: 0, background: '#fff', border: 'none', cursor: 'pointer', boxShadow: p.id === current.id ? '0 0 0 2px var(--accent)' : '0 0 0 1px var(--border)' }}>
              <img src={p.changed || !p.key ? url(p) : orderImage(p.key)} alt="" className="block w-full h-full object-cover" />
            </button>
          ))}
        </div>
      )}
      {current && photos.length > 1 && choices.length > 0 && (
        <div role="group" aria-label="Show this photo for">
          <p className="text-sm font-medium" style={{ margin: '0 0 6px', color: 'var(--text)' }}>Show this photo for</p>
          <div className="flex flex-wrap gap-2">
            {choices.map(c => {
              const on = c.photoId === current.id
              return (
                <button key={c.key} type="button" aria-pressed={on} onClick={() => onChoices(list => list.map(x => (x.key === c.key ? { ...x, photoId: on ? undefined : current.id } : x)))}
                  className="inline-flex items-center gap-1.5 px-3 rounded-full text-sm font-medium"
                  style={{ height: 34, cursor: 'pointer', background: on ? 'var(--accent)' : 'var(--surface)', color: on ? 'var(--accent-fg)' : 'var(--text)', border: `1px solid ${on ? 'var(--accent)' : 'var(--border-strong)'}` }}>{on && <Check size={14} />}{c.name}</button>
              )
            })}
          </div>
          <p className="text-xs" style={{ margin: '6px 0 0', color: 'var(--text-secondary)' }}>It comes to the front when a customer picks that choice.</p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {photos.length < MAX_PHOTOS && <Button size="sm" variant="secondary" disabled={busy} onClick={pick}><ImagePlus size={15} />{busy ? 'Opening…' : 'Add photos'}</Button>}
        {current && !first && <Button size="sm" variant="secondary" onClick={() => onChange(list => [current, ...list.filter(p => p.id !== current.id)])}>Put in front</Button>}
        {current && <Button size="sm" variant="ghost" onClick={() => onChange(list => list.filter(p => p.id !== current.id))}><Trash2 size={15} />Remove</Button>}
      </div>
      {photos.length > 1 && <p className="text-xs" style={{ margin: 0, color: 'var(--text-secondary)' }}>Customers see them as a stack, and can tap it to look through them.</p>}
      {error && <p role="alert" className="text-sm" style={{ margin: 0, color: 'var(--danger)' }}>{error}</p>}
      {picker}
    </div>
  )
}
