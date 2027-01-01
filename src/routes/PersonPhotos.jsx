import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react'
import { BigButton, HEAVY, LINE, MUTED, Notice, StudioLogo, useOrderFont } from '../components/orders/publicStyle.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useScrollLock } from '../hooks/useScrollLock.js'
import { BOTTOM_INSET } from '../utils/bottomInset.js'
import { getPersonPhotos, personPreview } from '../utils/photoPeopleApi.js'
import { fetchPhotos, handOver } from '../utils/personDownloads.js'

// What someone sees from the email's link (/photos/:token): their own photos to
// download, and everyone else's to look at. No sign-in; the link is the key.

const day = d => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
const wrap = { maxWidth: 1080, margin: '0 auto', width: '100%', boxSizing: 'border-box' }

function Viewer({ list, at, setAt, src, onSave, saving, onClose }) {
  const p = list[at], from = useRef(null)
  useScrollLock(true)
  const step = useCallback(n => setAt(i => Math.max(0, Math.min(list.length - 1, i + n))), [list.length, setAt])
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); else if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose, step])
  const btn = { width: 48, height: 48, display: 'flex', alignItems: 'center', justifyContent: 'center', border: 'none', borderRadius: 24, background: 'rgba(0,0,0,0.55)', color: '#fff', cursor: 'pointer' }
  return (
    <div role="dialog" aria-modal="true" aria-label="Photo" data-testid="photo-viewer" className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: '#000', touchAction: 'pan-y pinch-zoom' }}
      onTouchStart={e => { from.current = e.touches.length === 1 ? e.touches[0].clientX : null }}
      onTouchEnd={e => { const d = from.current === null ? 0 : e.changedTouches[0].clientX - from.current; if (Math.abs(d) > 50 && !(window.visualViewport?.scale > 1.05)) step(d < 0 ? 1 : -1) }}>
      <img key={p.id} src={src(p)} alt="" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
      <button type="button" aria-label="Close" onClick={onClose} className="absolute" style={{ ...btn, top: 12, right: 12 }}><X size={24} /></button>
      {at > 0 && <button type="button" aria-label="Previous photo" onClick={() => step(-1)} className="absolute" style={{ ...btn, left: 12, top: '50%', marginTop: -24 }}><ChevronLeft size={26} /></button>}
      {at < list.length - 1 && <button type="button" aria-label="Next photo" onClick={() => step(1)} className="absolute" style={{ ...btn, right: 12, top: '50%', marginTop: -24 }}><ChevronRight size={26} /></button>}
      {p.file && <div className="absolute left-0 right-0 bottom-0 flex justify-center" style={{ padding: `0 16px calc(18px + ${BOTTOM_INSET})` }}>
        <button type="button" onClick={() => onSave([p])} disabled={!!saving} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 50, padding: '0 24px', borderRadius: 8, border: 'none', background: '#fff', color: '#000', fontFamily: 'inherit', fontSize: 17, fontWeight: 700, cursor: 'pointer' }}><Download size={19} />{saving?.label || 'Download'}</button>
      </div>}
    </div>
  )
}

export default function PersonPhotos() {
  const { token } = useParams()
  const [params] = useSearchParams()
  const look = params.get('look') === '1' // the photographer, checking
  const [data, setData] = useState(undefined) // null = no such link, false = could not load
  const [view, setView] = useState(null) // { mine, at }
  const [saving, setSaving] = useState(null) // { label, files? }
  const [error, setError] = useState(false)
  useOrderFont()
  useDocumentTitle(data?.title ? `Your photos, ${data.title}` : 'Your photos')
  const load = useCallback(() => getPersonPhotos(token, look).then(setData, () => setData(false)), [token, look])
  useEffect(() => { load() }, [load])

  if (data === undefined) return <div style={{ minHeight: '100dvh', background: '#fff' }} />
  if (data === false) return <Notice title="Your photos couldn’t be loaded"><p style={{ margin: '0 0 20px' }}>Check your connection and try again.</p><BigButton onClick={() => { setData(undefined); load() }}>Try again</BigButton></Notice>
  if (data === null) return <Notice title="These photos can’t be found">Check that you opened the whole link from the email, or ask your photographer.</Notice>
  if (data.closed) return <Notice title="These photos aren’t online any more">Ask {data.studio || 'your photographer'} if you still need them.</Notice>

  const src = p => personPreview(token, p)
  const mine = data.mine, files = mine.filter(p => p.file)
  const zip = `${data.title.replace(/[^\p{L}\p{N}]+/gu, '_') || 'photos'}.zip`

  async function save(list) {
    if (saving && !saving.files) return
    setError(false)
    try {
      const n = list.length
      let ready = saving?.files && saving.list === list ? saving.files : null
      if (!ready) {
        setSaving({ label: n > 1 ? `Getting 1 of ${n}` : 'Getting it…' })
        ready = await fetchPhotos(token, list, data.full_size, k => k < n && setSaving({ label: `Getting ${k + 1} of ${n}` }))
      }
      if (await handOver(ready, zip) === 'tap') { setSaving({ label: n > 1 ? `Save ${n} photos` : 'Save photo', files: ready, list }); return }
    } catch { setError(true) }
    setSaving(null)
  }
  const ready = saving?.files // waits for one more tap
  const onSave = list => save(ready && (list === files ? saving.list === files : saving.list[0]?.id === list[0].id && saving.list.length === 1) ? saving.list : list)

  return (
    <div className="fv-order" style={{ height: '100dvh', overflowY: 'auto', background: '#fff', color: '#000', colorScheme: 'light', fontFamily: 'Archivo, Arial, sans-serif' }} data-testid="person-photos">
      <style>{'.fv-order, .fv-order * { font-family: Archivo, Arial, sans-serif } .fv-order button:focus-visible { outline: 3px solid #0a2fd6; outline-offset: 2px }'}</style>
      <header style={{ background: '#000', color: '#fff' }}>
        <div style={{ ...wrap, padding: '24px 20px 22px' }}>
          <StudioLogo page={data} height={34} />
          <h1 style={{ margin: '28px 0 0', fontSize: 'clamp(32px, 6vw, 48px)', lineHeight: 1.03, overflowWrap: 'anywhere', ...HEAVY }}>{data.title}</h1>
          {data.date && <p style={{ margin: '8px 0 0', fontSize: 17 }}>{day(data.date)}</p>}
        </div>
      </header>
      <main style={{ ...wrap, padding: '20px 20px 0' }}>
        <div className="flex items-baseline justify-between gap-4" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>{mine.length === 1 ? 'Your photo' : 'Your photos'}</h2>
          {mine.length > 1 && <span style={{ fontSize: 16, color: MUTED }}>{mine.length} photos</span>}
        </div>
        {mine.length === 0 && <p style={{ margin: '0 0 8px', fontSize: 17, lineHeight: 1.45 }}>There are no photos here right now. Ask {data.studio || 'your photographer'}.</p>}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4" style={{ gap: 10 }}>
          {mine.map((p, i) => (
            <div key={p.id} className="relative" data-testid="own-photo">
              <button type="button" aria-label={`Open photo ${i + 1}`} onClick={() => setView({ mine: true, at: i })} className="block w-full overflow-hidden" style={{ aspectRatio: '3 / 4', padding: 0, border: 'none', borderRadius: 8, background: '#e5e9ee', cursor: 'pointer' }}><img src={src(p)} alt={`Your photo ${i + 1}`} className="w-full h-full object-cover block" style={{ objectPosition: '50% 25%' }} /></button>
              {p.file && mine.length > 1 && <button type="button" aria-label={`Download photo ${i + 1}`} disabled={!!saving && !ready} onClick={() => onSave([p])} className="absolute flex items-center justify-center" style={{ right: 8, bottom: 8, width: 46, height: 46, border: 'none', borderRadius: 23, background: '#fff', color: '#000', cursor: 'pointer' }}><Download size={20} /></button>}
            </div>
          ))}
        </div>
        {error && <p role="alert" style={{ margin: '14px 0 0', fontSize: 16, fontWeight: 600, color: '#b91c1c' }}>That download didn&rsquo;t work. Check your connection and try again.</p>}
        {files.length > 0
          ? <div style={{ margin: '14px 0 0', maxWidth: 420 }}><BigButton disabled={!!saving && !ready} onClick={() => onSave(ready ? saving.list : files)} data-testid="download-all"><Download size={19} style={{ marginRight: 10 }} />{saving?.label || (files.length === 1 ? 'Download' : `Download all ${files.length}`)}</BigButton></div>
          : mine.length > 0 && <p style={{ margin: '14px 0 0', fontSize: 16, color: MUTED }}>Downloads are off for {mine.length === 1 ? 'this photo' : 'these photos'}. Ask {data.studio || 'your photographer'}.</p>}
      </main>
      {data.others.length > 0 && (
        <section style={{ ...wrap, marginTop: 30, paddingTop: 20, borderTop: `1px solid ${LINE}` }}>
          <div style={{ padding: '0 20px' }}><h2 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>Everyone else</h2><p style={{ margin: '4px 0 14px', fontSize: 16, color: MUTED }}>These are just for looking.</p></div>
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6" style={{ gap: 3 }}>
            {data.others.map((p, i) => <button key={p.id} type="button" aria-label={`Look at photo ${i + 1}`} data-testid="other-photo" onClick={() => setView({ mine: false, at: i })} className="block overflow-hidden" style={{ aspectRatio: '3 / 4', padding: 0, border: 'none', background: '#e5e9ee', cursor: 'pointer' }}><img src={src(p)} alt="" loading="lazy" className="w-full h-full object-cover block" style={{ objectPosition: '50% 25%' }} /></button>)}
          </div>
        </section>
      )}
      <div style={{ height: `calc(36px + ${BOTTOM_INSET})` }} />
      {view && <Viewer list={view.mine ? mine : data.others} at={view.at} setAt={fn => setView(v => ({ ...v, at: fn(v.at) }))} src={src} onSave={onSave} saving={view.mine ? (ready && !(saving.list.length === 1 && saving.list[0].id === mine[view.at].id) ? null : saving) : null} onClose={() => setView(null)} />}
    </div>
  )
}
