import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { MoreHorizontal, Pencil, Plus, Star, Trash2, Upload } from 'lucide-react'
import Button from '../ui/Button.jsx'
import ConfirmDialog from '../ui/ConfirmDialog.jsx'
import PortalMenu from '../ui/PortalMenu.jsx'
import WatermarkCanvas from './WatermarkCanvas.jsx'
import WatermarkEditor from './WatermarkEditor.jsx'
import { supabase } from '../../supabaseClient.js'
import { openStored, readArt, recolor, retireLogos, saveVersions, suits, versionOf } from '../../utils/brandFiles.js'
import { logoAddress, svgTwin } from '../../utils/logoFile.js'
import { getSamples } from '../../utils/samplePhotos.js'
import { deleteWatermark, getWatermarks, setActiveWatermark } from '../../utils/watermarkApi.js'

// Account, Logos and watermarks (New UI). One logo file gives the versions for
// dark and for light backgrounds; a watermark is tried on your own photos.

const ACCEPT = 'image/svg+xml,image/png,image/jpeg,image/webp,.svg'
const gray = { color: 'var(--text-secondary)' }
const card = { background: 'var(--surface)', border: '1px solid var(--border)' }
const SIDES = [
  { id: 'dark', column: 'logo_r2_key', title: 'On dark', text: 'Galleries, emails, booth', bg: '#111111' },
  { id: 'light', column: 'logo_dark_r2_key', title: 'On light', text: 'Website, invoices, client portal', bg: '#ffffff' },
]

function LogoCard({ user, onSaveState, onLogo }) {
  const [me, setMe] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [asking, setAsking] = useState(false)
  const input = useRef(null)
  const side = useRef(null) // the background a file is being chosen for, null: both

  useEffect(() => {
    let gone = false
    supabase.from('photographers').select('logo_r2_key, logo_dark_r2_key, invoice_logo_r2_key').eq('id', user.id).single()
      .then(({ data }) => { if (!gone && data) { setMe(data); onLogo(data.logo_r2_key || data.logo_dark_r2_key) } })
    return () => { gone = true }
  }, [user.id]) // eslint-disable-line react-hooks/exhaustive-deps -- onLogo only reports

  // Invoices are white paper: they follow the light one, unless they were given
  // a logo of their own.
  async function store(patch) {
    const next = { ...patch }
    if ('logo_dark_r2_key' in patch && (!me.invoice_logo_r2_key || me.invoice_logo_r2_key === me.logo_dark_r2_key)) next.invoice_logo_r2_key = patch.logo_dark_r2_key
    const { error: err } = await supabase.from('photographers').update({ ...next, updated_at: new Date().toISOString() }).eq('id', user.id)
    if (err) throw new Error('That couldn’t be saved. Check your connection.')
    const before = me
    setMe({ ...me, ...next })
    onLogo(next.logo_r2_key ?? (me.logo_r2_key || null))
    onSaveState('saved')
    retireLogos(user.id, Object.keys(next).filter(c => before[c] !== next[c]).map(c => before[c])).catch(() => {})
  }
  async function run(what, fn) {
    setBusy(what)
    setError('')
    setNote('')
    try { await fn() } catch (err) { setError(err.message) } finally { setBusy('') }
  }

  const upload = file => run('Saving your logo…', async () => {
    const art = await readArt(file, file.name), only = side.current
    const names = Object.fromEntries(SIDES.filter(s => !only || s.id === only).map(s => [s.column, only ? 'original' : suits(art, s.id)]))
    const keys = await saveVersions(user.id, 'logo', art, Object.values(names))
    await store(Object.fromEntries(Object.entries(names).map(([column, name]) => [column, keys[name]])))
    if (art.text) setNote('This SVG has live text in it. If the letters look different here, export it again with the text turned into outlines.')
    else if (!art.clear) setNote('This logo has a solid background, so it can’t be recolored. One with a see-through background can.')
  })
  const change = (s, value) => {
    if (value === 'file') { side.current = s.id; input.current.click(); return }
    // No logo for this background yet: start from the other one.
    run('Changing the color…', async () => store({ [s.column]: await recolor(user.id, 'logo', me[s.column] || me.logo_r2_key || me.logo_dark_r2_key, value) }))
  }

  if (!me) return null
  const any = me.logo_r2_key || me.logo_dark_r2_key, isSvg = SIDES.some(s => svgTwin(me[s.column]))
  return (
    <section className="rounded-2xl" style={card} data-testid="logo-card">
      <input ref={input} type="file" accept={ACCEPT} className="hidden" data-testid="logo-file" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f) }} />
      <div className="flex flex-wrap items-center gap-3 px-5 py-4">
        <span className="flex-1 text-sm" style={{ minWidth: 200 }}><b className="block font-semibold" style={{ fontSize: 15, color: 'var(--text)' }}>Your logo</b><span style={gray}>{!any ? 'One file is enough. FinalVault makes the versions for dark and light backgrounds.' : isSvg ? 'Shown as SVG, so it stays sharp at any size.' : 'Do you have it as an SVG? That stays sharp at any size.'}</span></span>
        <span className="flex gap-2">
          {any && <Button variant="ghost" disabled={!!busy} onClick={() => setAsking(true)}>Remove</Button>}
          <Button variant={any ? 'secondary' : 'primary'} disabled={!!busy} onClick={() => { side.current = null; input.current.click() }}><Upload size={15} />{any ? 'Replace' : 'Upload a logo'}</Button>
        </span>
      </div>
      {any && (
        <div className="grid sm:grid-cols-2 gap-5 px-5 pb-5">
          {SIDES.map(s => (
            <div key={s.id} className="min-w-0">
              <div className="flex items-center justify-center rounded-xl p-5" style={{ height: 150, background: s.bg, border: s.id === 'light' ? '1px solid var(--line-gray, #e5e7eb)' : 'none' }}>
                {me[s.column] ? <img src={logoAddress(me[s.column])} alt={`Your logo ${s.title.toLowerCase()}`} data-testid={`logo-on-${s.id}`} className="max-w-full max-h-full object-contain" style={{ width: svgTwin(me[s.column]) ? '100%' : undefined, height: svgTwin(me[s.column]) ? '100%' : undefined, maxWidth: 260, maxHeight: 84 }} /> : <span className="text-sm" style={{ color: '#6b7280' }}>None yet</span>}
              </div>
              <div className="flex items-center gap-3 mt-3 text-sm">
                <span className="flex-1 min-w-0"><b className="block font-semibold" style={{ color: 'var(--text)' }}>{s.title}</b><span style={gray}>{s.text}</span></span>
                <select aria-label={`Logo ${s.title.toLowerCase()}`} data-testid={`logo-color-${s.id}`} disabled={!!busy} value={me[s.column] ? versionOf(me[s.column]) : ''} onChange={e => change(s, e.target.value)} className="rounded-lg px-2.5 text-sm shrink-0" style={{ width: 138, height: 40, border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text)' }}>
                  {!me[s.column] && <option value="" disabled>Choose</option>}
                  <option value="original">Original</option><option value="white">All white</option><option value="black">All black</option><option value="file">Another file…</option>
                </select>
              </div>
            </div>
          ))}
        </div>
      )}
      {(busy || error || note) && <p role={error ? 'alert' : 'status'} className="text-sm px-5 pb-4" style={{ margin: 0, color: error ? 'var(--danger)' : 'var(--text-secondary)' }}>{busy || error || note}</p>}
      {asking && <ConfirmDialog title="Remove your logo?" message="Galleries, emails and your website show your business name instead." confirmLabel="Remove" busyLabel="Removing…" onClose={() => setAsking(false)} onConfirm={() => run('', () => store({ logo_r2_key: null, logo_dark_r2_key: null }))} />}
    </section>
  )
}

export default function LogosPage({ user, onSaveState }) {
  const [params, setParams] = useSearchParams()
  const [marks, setMarks] = useState(null)
  const [active, setActive] = useState(null)
  const [samples, setSamples] = useState(null)
  const [logo, setLogo] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [asking, setAsking] = useState(null)
  const input = useRef(null)

  useEffect(() => {
    let gone = false
    Promise.all([getWatermarks(), supabase.from('photographers').select('active_watermark_id').eq('id', user.id).single()])
      .then(([list, { data }]) => { if (!gone) { setMarks(list); setActive(data?.active_watermark_id || null) } }, () => { if (!gone) { setMarks([]); setError('Your watermarks couldn’t be loaded. Reload the page.') } })
    getSamples().then(s => { if (!gone) setSamples(s) })
    return () => { gone = true }
  }, [user.id])

  const open = id => setParams(id ? { tab: 'logos', wm: id } : { tab: 'logos' })
  async function activate(id) {
    try { await setActiveWatermark(id); setActive(id); onSaveState('saved') } catch { onSaveState('error') }
  }
  async function create(getArt, label) {
    setBusy(true)
    setError('')
    try {
      const art = await getArt(), color = art.clear ? 'auto' : 'original'
      const keys = await saveVersions(user.id, 'watermark', art, [color])
      const { data, error: err } = await supabase.from('watermarks').insert({ photographer_id: user.id, label, r2_key: keys[color], opacity: 0.7, position: 'bottom-right', scale: 0.25 }).select().single()
      if (err) throw new Error('The watermark couldn’t be saved. Try again.')
      setMarks(list => [data, ...list])
      if (!marks.length) await activate(data.id)
      open(data.id)
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  async function remove(w) {
    try {
      if (active === w.id) { await setActiveWatermark(null); setActive(null) }
      await deleteWatermark(w.id)
      setMarks(list => list.filter(x => x.id !== w.id))
      onSaveState('saved')
    } catch { onSaveState('error') }
  }

  const editing = marks?.find(w => w.id === params.get('wm'))
  if (editing && samples) return <WatermarkEditor key={editing.id} userId={user.id} watermark={editing} active={editing.id === active} samples={samples} onBack={() => open(null)} onUse={() => activate(editing.id)} onSaveState={onSaveState} onChange={saved => setMarks(list => list.map(w => (w.id === saved.id ? saved : w)))} />

  const fresh = [
    ...(logo ? [{ label: 'From my logo', icon: <Star size={13} />, onClick: () => create(async () => (await openStored(logo, 'logo')).art, 'My logo') }] : []),
    { label: 'Upload a file', icon: <Upload size={13} />, onClick: () => input.current.click() },
  ]
  return (
    <>
      <LogoCard user={user} onSaveState={onSaveState} onLogo={setLogo} />
      <section className="rounded-2xl" style={card} data-testid="watermark-list">
        <input ref={input} type="file" accept={ACCEPT} className="hidden" data-testid="watermark-file" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) create(() => readArt(f, f.name), f.name.replace(/\.[^.]+$/, '').slice(0, 60)) }} />
        <div className="flex items-center gap-3 pl-5 pr-3 py-3">
          <span className="flex-1 min-w-0 text-sm"><b className="block font-semibold" style={{ fontSize: 15, color: 'var(--text)' }}>Watermarks</b><span style={gray}>New uploads get the one in use, on the copies your clients see.</span></span>
          <PortalMenu trigger={<><Plus size={16} />New</>} triggerLabel="New watermark" triggerClassName="flex items-center gap-1.5 h-10 px-3 rounded-lg text-sm font-medium shrink-0" triggerStyle={{ background: 'none', color: 'var(--accent-ink, var(--accent))', cursor: 'pointer' }} items={fresh} />
        </div>
        {busy && <p role="status" className="text-sm px-5 pb-4" style={{ ...gray, margin: 0 }}>Making your watermark…</p>}
        {error && <p role="alert" className="text-sm px-5 pb-4" style={{ margin: 0, color: 'var(--danger)' }}>{error}</p>}
        {marks && !marks.length && !busy && <p className="text-sm px-5 py-4" style={{ ...gray, margin: 0, borderTop: '1px solid var(--border)' }}>No watermark yet, so your photos go up without one.</p>}
        {marks?.length > 0 && samples && (
          <div className="grid gap-5 px-5 pb-5 pt-1" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))' }}>
            {marks.map(w => (
              <div key={w.id} className="min-w-0" data-testid="watermark-item">
                <button type="button" onClick={() => open(w.id)} aria-label={`Edit ${w.label}`} className="block w-full rounded-xl" style={{ padding: 0, border: 'none', background: 'none', cursor: 'pointer', boxShadow: w.id === active ? '0 0 0 2px var(--surface), 0 0 0 4px var(--accent)' : undefined }}>
                  <WatermarkCanvas photo={samples[0]} watermark={w} className="rounded-xl" style={{ height: 170 }} />
                </button>
                <div className="flex items-center mt-2 text-sm">
                  <b className="flex-1 min-w-0 truncate font-semibold" style={{ color: 'var(--text)' }}>{w.label}</b>
                  {w.id === active && <span className="shrink-0 text-[13px] font-medium px-2 py-0.5 rounded-md" style={{ background: 'rgba(var(--tint, 99,102,241),0.1)', color: 'var(--ink-indigo, #4f46e5)' }}>In use</span>}
                  <PortalMenu trigger={<MoreHorizontal size={17} />} triggerLabel={`Options for ${w.label}`} triggerClassName="w-10 h-10 rounded-lg flex items-center justify-center shrink-0" triggerStyle={{ background: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }} items={[
                    { label: 'Edit', icon: <Pencil size={13} />, onClick: () => open(w.id) },
                    w.id === active ? { label: 'Stop using it', icon: <Star size={13} />, onClick: () => activate(null) } : { label: 'Use it', icon: <Star size={13} />, onClick: () => activate(w.id) },
                    { label: 'Delete', icon: <Trash2 size={13} />, danger: true, onClick: () => setAsking(w) },
                  ]} />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      {asking && <ConfirmDialog title={`Delete “${asking.label}”?`} message={`Photos that already have it keep it.${asking.id === active ? ' New uploads get no watermark until you choose another.' : ''}`} confirmLabel="Delete" busyLabel="Deleting…" onClose={() => setAsking(null)} onConfirm={() => remove(asking)} />}
    </>
  )
}
