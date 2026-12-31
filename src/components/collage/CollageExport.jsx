import { useEffect, useState } from 'react'
import { Download, Images } from 'lucide-react'
import Modal from '../ui/Modal.jsx'
import Button from '../ui/Button.jsx'
import { Disclosure, RangeRow, SelectRow, Segmented, fieldStyle } from '../tools/controls.jsx'
import { getGalleries } from '../../utils/galleryApi.js'
import { SOCIAL_SIZES, sizeKey } from './engine.js'
import { downloadFiles, renderAll, renderSlide, saveToGallery } from './exportCollage.js'

const fileSize = n => (n < 1e6 ? `${Math.round(n / 1e3)} KB` : `${(n / 1e6).toFixed(1)} MB`)
const FORMAT = { jpeg: 'JPG', webp: 'WEBP', png: 'PNG' }

function Choice({ icon: Icon, title, text, on, onClick, testId }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} data-testid={testId} className="flex flex-col gap-1.5 text-left rounded-xl"
      style={{ padding: 14, background: on ? 'rgba(99,102,241,0.08)' : 'var(--surface)', border: `1px solid ${on ? 'var(--accent)' : 'var(--border-strong)'}`, boxShadow: on ? '0 0 0 1px var(--accent)' : 'none' }}>
      <Icon size={18} style={{ color: on ? 'var(--accent)' : 'var(--text-secondary)' }} />
      <span className="text-sm font-semibold" style={{ color: 'var(--text)' }}>{title}</span>
      <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>{text}</span>
    </button>
  )
}

export default function CollageExport({ editor, version, onClose }) {
  const { S, collage } = editor
  const [target, setTarget] = useState('download')
  const [galleries, setGalleries] = useState(null)
  const firstGallery = [...editor.pics.values()].find(p => p.galleryId)?.galleryId || ''
  const [galleryId, setGalleryId] = useState(firstGallery)
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const [estimate, setEstimate] = useState('')

  useEffect(() => {
    if (target !== 'gallery' || galleries) return
    getGalleries().then(setGalleries).catch(() => setError('Your galleries could not be loaded.'))
  }, [target, galleries])

  // Size of this collage's files, measured on the smaller working copies.
  useEffect(() => {
    let cancelled = false
    const t = setTimeout(async () => {
      try {
        const at = collage.atSize()
        let total = 0
        for (let i = 0; i < at.S.slides && !cancelled; i++) total += (await renderSlide(at, i, false)).size
        if (!cancelled) setEstimate(`About ${fileSize(total)}${S.set.length > 1 ? ' at the current size' : S.slides > 1 ? ' for all slides' : ''}`)
      } catch (err) {
        if (!cancelled) setEstimate(err.message)
      }
    }, 500)
    return () => { cancelled = true; clearTimeout(t) }
  }, [collage, version, S.set.length, S.slides])

  const count = Math.max(1, S.set.length) * S.slides
  const gallery = galleries?.find(g => g.id === galleryId)
  const missing = collage.placed().filter(id => editor.pics.get(id).status === 'missing').length
  const current = `${collage.slideW}x${S.H}`

  function toggleSize(key) {
    editor.edit(s => {
      const set = new Set(s.set)
      if (set.has(key)) set.delete(key)
      else {
        if (!set.size && SOCIAL_SIZES.some(z => sizeKey(z) === current)) set.add(current)
        set.add(key)
      }
      s.set = SOCIAL_SIZES.map(sizeKey).filter(k => set.has(k))
    })
  }

  async function run() {
    setError(null)
    try {
      setBusy('Preparing…')
      const files = await renderAll(collage, editor.name === 'Untitled collage' ? 'collage' : editor.name, (i, n) => setBusy(n > 1 ? `Making ${i + 1} of ${n}…` : 'Making your image…'))
      const what = files.length === 1 ? '1 image' : `${files.length} images`
      if (target === 'gallery') {
        await saveToGallery(files, galleryId, (i, n) => setBusy(n > 1 ? `Saving ${i + 1} of ${n}…` : 'Saving…'))
        editor.say(`Saved ${what} to ${gallery?.title || 'your gallery'}.`)
      } else {
        setBusy('Downloading…')
        await downloadFiles(files, editor.name)
        editor.say(`Exported ${what}, ${fileSize(files.reduce((a, f) => a + f.size, 0))}.`)
      }
      onClose()
    } catch (err) {
      console.error('Collage export failed:', err)
      setError(err.message || 'Export failed. Please try again.')
    } finally {
      setBusy(null)
    }
  }

  const label = busy || (target === 'gallery'
    ? `Save ${count === 1 ? 'image' : `${count} images`}${gallery ? ` to ${gallery.title}` : ''}`
    : count === 1 ? 'Download' : `Download ${count} images (zip)`)

  return (
    <Modal title="Export" onClose={() => { if (!busy) onClose() }} closable={!busy}>
      <div className="fv-tool flex flex-col gap-5" data-testid="collage-export">
        <div className="grid grid-cols-2 gap-2.5">
          <Choice icon={Download} title="Download" text="A file on this device" on={target === 'download'} onClick={() => setTarget('download')} testId="export-download" />
          <Choice icon={Images} title="Save to a gallery" text="As a new photo" on={target === 'gallery'} onClick={() => setTarget('gallery')} testId="export-gallery" />
        </div>
        {target === 'gallery' && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="export-gallery-pick" className="text-sm font-medium" style={{ color: 'var(--text)' }}>Gallery</label>
            <select id="export-gallery-pick" value={gallery ? galleryId : ''} onChange={e => setGalleryId(e.target.value)} style={fieldStyle}>
              <option value="">{galleries ? 'Choose a gallery' : 'Loading…'}</option>
              {(galleries || []).map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
            </select>
            <p className="text-xs" style={{ margin: 0, color: 'var(--text-secondary)' }}>Anyone who can open this gallery will see it right away. No email is sent.</p>
          </div>
        )}
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium" style={{ margin: 0, color: 'var(--text)' }}>Export several sizes together</p>
          <div className="grid grid-cols-2 gap-x-3">
            {SOCIAL_SIZES.map(z => (
              <label key={z.name} className="flex items-center gap-2.5 text-sm" style={{ height: 34, color: 'var(--text)', cursor: 'pointer' }}>
                <input type="checkbox" checked={S.set.includes(sizeKey(z))} onChange={() => toggleSize(sizeKey(z))} style={{ width: 16, height: 16, accentColor: 'var(--accent)' }} />{z.name}
              </label>
            ))}
          </div>
          <p className="text-xs" style={{ margin: 0, color: 'var(--text-secondary)' }}>
            {S.set.length ? 'Close this window to check each size with the buttons above the collage. Each one keeps its own framing.' : 'Leave these off to export only the current size.'}
          </p>
        </div>
        <Disclosure label={`${FORMAT[S.fmt]}${S.fmt === 'png' ? '' : `, quality ${S.q}`}, ${collage.slideW * S.scale} px wide`} testId="export-format">
          <Segmented label="File type" options={Object.entries(FORMAT)} value={S.fmt} onChange={v => editor.edit(s => { s.fmt = v })} />
          <RangeRow label="Quality" id="x-q" min={10} max={100} value={S.q} disabled={S.fmt === 'png'} onChange={v => editor.edit(s => { s.q = Math.round(v) }, 'q')} />
          <SelectRow label="Resolution" id="x-scale" value={S.scale} options={[1, 2, 3].map(n => [n, `${collage.slideW * n} × ${S.H * n}`])} onChange={v => editor.edit(s => { s.scale = Number(v) })} />
        </Disclosure>
        {missing > 0 && <p className="text-sm" style={{ margin: 0, color: 'var(--danger)' }}>{missing === 1 ? "1 photo can't be shown, so its" : `${missing} photos can't be shown, so their`} space will be empty.</p>}
        {error && <p role="alert" className="text-sm" style={{ margin: 0, color: 'var(--danger)' }}>{error}</p>}
        <div className="flex flex-col gap-2">
          <Button size="lg" onClick={run} disabled={!!busy || (target === 'gallery' && !gallery)}><span className="truncate" data-testid="export-run">{label}</span></Button>
          <p className="text-xs text-center" style={{ margin: 0, minHeight: 16, color: 'var(--text-secondary)' }}>{estimate}</p>
        </div>
      </div>
    </Modal>
  )
}
