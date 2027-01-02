import { useEffect, useMemo, useState } from 'react'
import { QrCode } from 'lucide-react'
import Button from '../ui/Button.jsx'
import Modal from '../ui/Modal.jsx'
import { picksUrl } from '../../utils/boothApi.js'
import { codeImage } from '../booth/codes.js'
import { getOrderTotals, getPickCopies, getSessionDeliveries, getSessionPicks } from '../../utils/photoPeopleApi.js'
import '../booth/booth.css'

// What people picked at the booth (sql/197), next to their form on the session page.

const SHORT_CODE_MS = 24 * 3600 * 1000
const small = { background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)' }
const wanted = b => b.photos.filter(p => !b.kept || b.kept.includes(p.id))
const photos = n => `${n} photo${n === 1 ? '' : 's'}`
const bare = name => String(name || '').replace(/\.[^.]+$/, '')

// { of(submissionId), all, open: picks without a form, copies, totals: invoice id ->
// { total, paid }, sent: gallery deliveries, any, loading }
export function useBoothPicks(sessionId) {
  const [data, setData] = useState({ picks: [], copies: new Map(), totals: new Map(), sent: [], loading: true })
  useEffect(() => {
    let gone = false
    const put = patch => { if (!gone) setData(d => ({ ...d, ...patch })) }
    // The forms are what matters here, so none of this stops the page.
    const a = getSessionPicks(sessionId).then(picks => {
      put({ picks })
      getPickCopies(picks.map(b => b.id)).then(copies => put({ copies }), () => {})
      return getOrderTotals(picks.map(b => b.invoice_id).filter(Boolean)).then(totals => put({ totals }))
    }).catch(() => {})
    const b = getSessionDeliveries(sessionId).then(sent => put({ sent })).catch(() => {})
    Promise.all([a, b]).then(() => put({ loading: false }))
    return () => { gone = true }
  }, [sessionId])
  return useMemo(() => {
    const by = new Map(data.picks.filter(b => b.submission_id).map(b => [b.submission_id, b]))
    return { ...data, all: data.picks, of: id => by.get(id), open: data.picks.filter(b => !b.done_at), any: data.picks.length > 0 }
  }, [data])
}

const Copy = ({ src, w, h }) => <img src={src} alt="" className="object-cover rounded shrink-0" style={{ width: w, height: h, objectPosition: '50% 20%' }} />

// In the list
export function PickStrip({ pick, copies }) {
  if (!pick) return null
  const has = copies.get(pick.id) || {}, list = wanted(pick), seen = list.filter(p => has[p.id])
  return (
    <span className="flex items-center gap-1" title={`${list.length} picked`}>
      {seen.slice(0, 4).map(p => <Copy key={p.id} src={has[p.id]} w={28} h={37} />)}
      {(list.length > 4 || !seen.length) && <span className="text-sm ml-1" style={{ color: 'var(--text-secondary)' }}>{list.length > 4 && seen.length ? `+${list.length - 4}` : photos(list.length)}</span>}
    </span>
  )
}

// In the panel of one person
export function PickDetails({ pick, copies }) {
  const has = copies.get(pick.id) || {}, list = wanted(pick)
  return (
    <div data-testid="submission-picks">
      <h3 className="text-[15px] font-semibold" style={{ margin: '0 0 10px' }}>Picked {photos(list.length)}</h3>
      {list.some(p => has[p.id]) && <div className="grid grid-cols-5 gap-1.5 mb-2">{list.map(p => has[p.id] && <img key={p.id} src={has[p.id]} alt="" className="w-full object-cover block rounded-lg" style={{ aspectRatio: '3 / 4', objectPosition: '50% 20%' }} />)}</div>}
      <p className="text-sm" style={{ margin: 0, color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{list.map(p => bare(p.name)).join(', ')}</p>
    </div>
  )
}

// People who picked and never filled out the form
export function UnfinishedPicks({ open, copies }) {
  const [show, setShow] = useState(null) // { pick, svg, short }
  const [list, setList] = useState(false)
  if (!open.length) return null
  return (
    <div className="rounded-xl pl-5 pr-4 py-2.5 flex flex-col gap-2.5" data-testid="picks-unfinished" style={{ background: 'var(--warning-subtle)', border: '1px solid var(--line-amber, var(--warning))' }}>
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm flex-1" style={{ margin: 0, minWidth: 220, color: 'var(--text)' }}><b className="font-semibold">{open.length === 1 ? '1 person picked but didn’t fill out the form.' : `${open.length} people picked but didn’t fill out the form.`}</b> Their picks are kept for 7 days.</p>
        <Button variant="secondary" onClick={() => setList(!list)}><QrCode size={15} /><span data-testid="picks-unfinished-show">{list ? 'Hide' : open.length === 1 ? 'Show their code' : 'Show their codes'}</span></Button>
      </div>
      {list && open.map(b => {
        const has = copies.get(b.id) || {}
        return (
          <div key={b.id} className="flex flex-wrap items-center gap-2.5 text-sm" style={{ color: 'var(--text)' }}>
            <span className="flex gap-1">{b.photos.slice(0, 4).map(p => has[p.id] && <Copy key={p.id} src={has[p.id]} w={26} h={34} />)}</span>
            <span className="flex-1" style={{ minWidth: 150 }}>{new Date(b.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}, {b.photos.length} photo{b.photos.length === 1 ? '' : 's'}</span>
            <button type="button" onClick={() => codeImage(b.token).then(svg => setShow({ pick: b, svg, short: Date.now() - new Date(b.created_at) < SHORT_CODE_MS }))} className="flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-lg font-medium" style={small}>Show the code</button>
          </div>
        )
      })}
      {show && (
        <Modal title="Their code" size="sm" onClose={() => setShow(null)}>
          <div className="flex flex-col items-center gap-4 text-center" data-testid="picks-code">
            <div role="img" aria-label="Code to scan" className="fv-booth-code" style={{ width: 230, height: 230, padding: 14, boxSizing: 'border-box', background: '#fff' }} dangerouslySetInnerHTML={{ __html: show.svg }} />
            {show.short && <p style={{ margin: 0, fontSize: 30, fontWeight: 800, letterSpacing: '0.08em', color: 'var(--text)' }}>{show.pick.code}</p>}
            <p className="text-sm" style={{ margin: 0, color: 'var(--text-secondary)' }}>They scan it with their phone, or you <a href={picksUrl(show.pick.token)} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-ink, var(--accent))' }}>open it here</a>. It works for 7 days after picking.</p>
          </div>
        </Modal>
      )}
    </div>
  )
}
