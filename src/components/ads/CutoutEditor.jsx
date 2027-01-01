import { useEffect, useRef, useState } from 'react'
import { RefreshCw, Undo2 } from 'lucide-react'
import Button from '../ui/Button.jsx'
import Modal from '../ui/Modal.jsx'
import { RangeRow, Segmented } from '../tools/controls.jsx'
import { makeCanvas } from './engine.js'
import { removeBackground } from './cutout.js'

// Repairing a cutout by hand: paint over what should go, or come back.
export default function CutoutEditor({ editor, photo, onClose }) {
  const view = useRef(null)
  const mask = useRef(null)
  const back = useRef([])
  const last = useRef(null)
  const [tool, setTool] = useState('erase')
  const [size, setSize] = useState(60)
  const [steps, setSteps] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const W = photo.mask.width, H = photo.mask.height

  function paint() {
    const c = view.current
    if (!c) return
    const g = c.getContext('2d')
    g.globalCompositeOperation = 'source-over'
    g.clearRect(0, 0, W, H)
    g.drawImage(mask.current, 0, 0)
    g.globalCompositeOperation = 'source-in'
    g.drawImage(photo.cv, 0, 0, W, H)
    // What is cut away stays faintly visible, to bring parts of it back.
    g.globalCompositeOperation = 'destination-over'
    g.globalAlpha = 0.22
    g.drawImage(photo.cv, 0, 0, W, H)
    g.globalAlpha = 1
  }
  const draw = useRef(paint)
  useEffect(() => { draw.current = paint })
  useEffect(() => {
    mask.current = makeCanvas(W, H)
    mask.current.getContext('2d').drawImage(photo.mask, 0, 0)
    draw.current()
  }, [photo, W, H])

  const at = e => { const r = view.current.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H, W / r.width] }
  function stroke(e) {
    const [x, y, k] = at(e), g = mask.current.getContext('2d')
    g.globalCompositeOperation = tool === 'erase' ? 'destination-out' : 'source-over'
    g.strokeStyle = '#fff'
    g.lineCap = 'round'
    g.lineWidth = size * k
    g.beginPath(); g.moveTo(...(last.current || [x - 0.01, y])); g.lineTo(x, y); g.stroke()
    last.current = [x, y]
    draw.current()
  }
  function down(e) {
    if (busy) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const copy = makeCanvas(W, H)
    copy.getContext('2d').drawImage(mask.current, 0, 0)
    back.current = [...back.current.slice(-11), copy]
    setSteps(back.current.length)
    last.current = null
    stroke(e)
  }
  function undo() {
    const c = back.current.pop(), g = mask.current.getContext('2d')
    setSteps(back.current.length)
    if (!c) return
    g.globalCompositeOperation = 'copy'
    g.drawImage(c, 0, 0)
    draw.current()
  }
  async function again() {
    setBusy(true); setError('')
    try {
      const fresh = await removeBackground(photo), g = mask.current.getContext('2d')
      g.globalCompositeOperation = 'copy'
      g.drawImage(fresh, 0, 0, W, H)
      draw.current()
    } catch (err) { setError(err.message) }
    setBusy(false)
  }
  async function save() {
    setBusy(true)
    try { await editor.keepMask(photo, mask.current); onClose() } catch { setError('That didn’t work. Try again.'); setBusy(false) }
  }

  return (
    <Modal title="Fix the cutout" onClose={onClose}>
      <div className="fv-tool flex flex-col gap-4">
        <div className="flex justify-center rounded-xl overflow-hidden" style={{ background: 'repeating-conic-gradient(var(--surface-raised) 0 25%, var(--surface) 0 50%) 0 0 / 22px 22px' }}>
          <canvas ref={view} width={W} height={H} data-testid="ad-cutout-canvas" onPointerDown={down} onPointerMove={e => { if (e.buttons && last.current) stroke(e) }} onPointerUp={() => { last.current = null }}
            style={{ maxWidth: '100%', maxHeight: '52vh', touchAction: 'none', cursor: 'crosshair', display: 'block' }} />
        </div>
        <Segmented label="Brush" options={[['erase', 'Erase'], ['keep', 'Bring back']]} value={tool} onChange={setTool} />
        <RangeRow label="Brush" id="ad-brush" min={6} max={140} value={size} onChange={setSize} format={v => `${Math.round(v)} px`} />
        {error && <p role="alert" className="text-sm" style={{ margin: 0, color: 'var(--danger)' }}>{error}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" disabled={!steps || busy} onClick={undo}><Undo2 size={15} />Undo</Button>
          <Button variant="secondary" disabled={busy} onClick={again}><RefreshCw size={15} />Start over</Button>
          <span className="flex-1" />
          <Button disabled={busy} onClick={save}>{busy ? 'Working…' : 'Save'}</Button>
        </div>
      </div>
    </Modal>
  )
}
