import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ImagePlus } from 'lucide-react'
import Button from '../ui/Button.jsx'
import GalleryPhotoPicker from '../tools/GalleryPhotoPicker.jsx'
import WatermarkCanvas from './WatermarkCanvas.jsx'
import { deleteFiles, parseName, recolor, versionOf } from '../../utils/brandFiles.js'
import { pickedSample } from '../../utils/samplePhotos.js'
import { updateWatermark } from '../../utils/watermarkApi.js'

const PLACES = [['top-left', 'Top left', 1, 1], ['top-right', 'Top right', 3, 1], ['center', 'Center', 2, 2], ['bottom-left', 'Bottom left', 1, 3], ['bottom-right', 'Bottom right', 3, 3]]
const field = { height: 42, border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text)' }

function Slider({ id, label, value, min, max, onChange }) {
  return (
    <div>
      <div className="flex justify-between text-sm font-medium"><label htmlFor={id}>{label}</label><span style={{ color: 'var(--text-secondary)' }}>{value}%</span></div>
      <input id={id} type="range" min={min} max={max} value={value} onChange={e => onChange(Number(e.target.value))} className="w-full mt-2" style={{ height: 24, accentColor: 'var(--accent)' }} />
    </div>
  )
}

// One watermark, tried on the photographer's own photos. Everything is saved as
// it changes, and used for photos uploaded from then on.
export default function WatermarkEditor({ userId, watermark, active, samples, onBack, onChange, onUse, onSaveState }) {
  const [w, setW] = useState(watermark)
  const [photos, setPhotos] = useState(samples)
  const [at, setAt] = useState(0)
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const waiting = useRef({ patch: {}, timer: null })

  async function flush() {
    const { patch, timer } = waiting.current
    clearTimeout(timer)
    if (!Object.keys(patch).length) return
    waiting.current = { patch: {}, timer: null }
    try { onChange(await updateWatermark(watermark.id, patch)); onSaveState('saved') } catch { onSaveState('error') }
  }
  const save = useRef(flush)
  useEffect(() => { save.current = flush })
  useEffect(() => () => { save.current() }, [])
  function set(patch) {
    setW(x => ({ ...x, ...patch }))
    clearTimeout(waiting.current.timer)
    waiting.current = { patch: { ...waiting.current.patch, ...patch }, timer: setTimeout(() => save.current(), 500) }
  }

  async function color(name) {
    setBusy(true)
    setError('')
    try {
      const key = await recolor(userId, 'watermark', w.r2_key, name)
      const saved = await updateWatermark(watermark.id, { r2_key: key })
      if (parseName(w.r2_key)?.base !== parseName(key)?.base) deleteFiles([w.r2_key])
      setW(x => ({ ...x, r2_key: key }))
      onChange(saved)
      onSaveState('saved')
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  async function choose([row]) {
    setPicking(false)
    try { const mine = await pickedSample(row); setPhotos(list => { const next = [...list.slice(0, 3), mine]; setAt(next.length - 1); return next }) } catch { setError('That photo couldn’t be loaded.') }
  }

  const thumb = on => ({ width: 72, height: 58, padding: 0, borderRadius: 9, overflow: 'hidden', border: 'none', background: 'var(--surface-raised)', cursor: 'pointer', boxShadow: on ? '0 0 0 2px var(--bg), 0 0 0 4px var(--accent)' : undefined })
  return (
    <div className="space-y-4" data-testid="watermark-editor" style={{ color: 'var(--text)' }}>
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => { flush(); onBack() }} aria-label="Back to logos and watermarks" className="w-10 h-10 -ml-2 flex items-center justify-center shrink-0" style={{ background: 'none', border: 'none', color: 'var(--text)', cursor: 'pointer' }}><ChevronLeft size={20} /></button>
        <input aria-label="Name" value={w.label} maxLength={60} onChange={e => set({ label: e.target.value })} className="flex-1 min-w-0 rounded-lg px-3 font-semibold text-base" style={{ ...field, maxWidth: 340 }} />
        <span className="flex-1" />
        {active ? <span className="text-sm shrink-0" style={{ color: 'var(--text-secondary)' }}>In use</span> : <Button onClick={onUse}>Use it</Button>}
      </div>
      <div className="fv-wm-body">
        <div className="min-w-0">
          <WatermarkCanvas photo={photos[at]} watermark={w} label={`${w.label} on a photo`} className="fv-wm-photo rounded-2xl" />
          <div className="flex flex-wrap gap-4 mt-4">
            {photos.map((p, i) => (
              <button key={p.id} type="button" onClick={() => setAt(i)} aria-pressed={i === at} className="text-[13px] text-center" style={{ background: 'none', border: 'none', padding: 0, color: i === at ? 'var(--text)' : 'var(--text-secondary)', fontWeight: i === at ? 600 : 400, cursor: 'pointer' }}>
                <span className="block mb-1.5" style={thumb(i === at)}><Thumb cv={p.thumb} /></span>{p.label}
              </button>
            ))}
            <button type="button" onClick={() => setPicking(true)} className="text-[13px] text-center" style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-secondary)', cursor: 'pointer' }}>
              <span className="flex items-center justify-center mb-1.5" style={{ ...thumb(false), background: 'none', border: '1px dashed var(--border-strong)', color: 'var(--text)' }}><ImagePlus size={18} /></span>Choose
            </button>
          </div>
        </div>
        <div className="space-y-5">
          <div>
            <label htmlFor="wm-color" className="block text-sm font-medium mb-2">Color</label>
            <select id="wm-color" value={versionOf(w.r2_key)} disabled={busy} onChange={e => color(e.target.value)} className="w-full rounded-lg px-3 text-sm" style={field}>
              <option value="auto">Auto, white or black by photo</option><option value="original">Original</option><option value="white">All white</option><option value="black">All black</option>
            </select>
            {busy && <p role="status" className="text-sm" style={{ margin: '6px 0 0', color: 'var(--text-secondary)' }}>Changing the color…</p>}
            {error && <p role="alert" className="text-sm" style={{ margin: '6px 0 0', color: 'var(--danger)' }}>{error}</p>}
          </div>
          <div>
            <p className="text-sm font-medium" style={{ margin: '0 0 8px' }}>Position</p>
            <div role="group" aria-label="Position" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 48px)', gridAutoRows: 40, gap: 6 }}>
              {PLACES.map(([id, name, c, r]) => {
                const on = w.position === id
                return <button key={id} type="button" aria-label={name} title={name} aria-pressed={on} onClick={() => set({ position: id })} className="flex items-center justify-center rounded-lg" style={{ gridColumn: c, gridRow: r, border: on ? '2px solid var(--accent)' : '1px solid var(--border-strong)', background: on ? 'rgba(var(--tint, 99,102,241),0.1)' : 'var(--surface)', cursor: 'pointer' }}><span style={{ width: 8, height: 8, borderRadius: '50%', background: on ? 'var(--accent)' : 'var(--text-muted)' }} /></button>
              })}
            </div>
          </div>
          <Slider id="wm-size" label="Size" min={5} max={100} value={Math.round((w.scale ?? 0.15) * 100)} onChange={n => set({ scale: n / 100 })} />
          <Slider id="wm-opacity" label="Opacity" min={5} max={100} value={Math.round(w.opacity * 100)} onChange={n => set({ opacity: n / 100 })} />
          <p className="text-sm" style={{ margin: 0, color: 'var(--text-secondary)' }}>Changes are saved and used for new uploads. To change photos you already uploaded, select them in their gallery and choose Watermark.</p>
        </div>
      </div>
      {picking && <GalleryPhotoPicker many={false} onClose={() => setPicking(false)} onAdd={choose} />}
    </div>
  )
}

function Thumb({ cv }) {
  const ref = useRef(null)
  useEffect(() => {
    const c = ref.current, k = Math.max(144 / cv.width, 116 / cv.height)
    c.width = 144; c.height = 116
    c.getContext('2d').drawImage(cv, (144 - cv.width * k) / 2, (116 - cv.height * k) * 0.3, cv.width * k, cv.height * k)
  }, [cv])
  return <canvas ref={ref} aria-hidden="true" className="w-full h-full block" />
}
