import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { QrCode } from 'lucide-react'
import Modal from '../ui/Modal.jsx'
import { picksUrl } from '../../utils/boothApi.js'
import { codeImage } from '../booth/codes.js'
import { getPickCopies, getSessionPicks } from '../../utils/photoPeopleApi.js'
import '../booth/booth.css'

// What people picked at the booth (sql/197), next to their form on the session page.

const SHORT_CODE_MS = 24 * 3600 * 1000
const small = { background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)' }
const wanted = b => b.photos.filter(p => !b.kept || b.kept.includes(p.id))
const bare = name => String(name || '').replace(/\.[^.]+$/, '')

// { of(submissionId), open: picks without a form, copies, any }
export function useBoothPicks(sessionId) {
  const [picks, setPicks] = useState([])
  const [copies, setCopies] = useState(() => new Map())
  useEffect(() => {
    let gone = false
    getSessionPicks(sessionId).then(async list => {
      if (gone) return
      setPicks(list)
      const got = await getPickCopies(list.map(b => b.id))
      if (!gone) setCopies(got)
    }).catch(() => {}) // the forms are what matters here
    return () => { gone = true }
  }, [sessionId])
  return useMemo(() => {
    const by = new Map(picks.filter(b => b.submission_id).map(b => [b.submission_id, b]))
    return { of: id => by.get(id), open: picks.filter(b => !b.done_at), copies, any: picks.length > 0 }
  }, [picks, copies])
}

const Copy = ({ src, w, h }) => <img src={src} alt="" className="object-cover rounded shrink-0" style={{ width: w, height: h, objectPosition: '50% 20%' }} />

// In the closed row
export function PickStrip({ pick, copies }) {
  if (!pick) return null
  const has = copies.get(pick.id) || {}, list = wanted(pick)
  return (
    <span className="hidden sm:flex items-center gap-1 shrink-0" title={`${list.length} picked`}>
      {list.slice(0, 4).map(p => has[p.id] && <Copy key={p.id} src={has[p.id]} w={26} h={34} />)}
      {(list.length > 4 || !list.some(p => has[p.id])) && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{list.length > 4 && list.some(p => has[p.id]) ? `+${list.length - 4}` : `${list.length} photo${list.length === 1 ? '' : 's'}`}</span>}
    </span>
  )
}

// In the open row
export function PickDetails({ pick, copies }) {
  if (!pick) return null
  const has = copies.get(pick.id) || {}, list = wanted(pick)
  return (
    <div data-testid="submission-picks">
      <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Picked photos</p>
      {list.some(p => has[p.id]) && <div className="flex flex-wrap gap-1.5 mt-1.5">{list.map(p => has[p.id] && <Copy key={p.id} src={has[p.id]} w={66} h={88} />)}</div>}
      <p className="text-sm mt-1" style={{ color: 'var(--text)' }}>{list.map(p => bare(p.name)).join(', ')}</p>
      {pick.invoice_id && <Link to={`/invoices/${pick.invoice_id}`} className="text-sm" style={{ color: 'var(--accent)' }}>{pick.order_number ? `See order ${pick.order_number}` : 'See the invoice'}</Link>}
    </div>
  )
}

// People who picked and never filled out the form
export function UnfinishedPicks({ open, copies }) {
  const [show, setShow] = useState(null) // { pick, svg, short }
  if (!open.length) return null
  return (
    <div className="px-5 py-4 flex flex-col gap-2.5" data-testid="picks-unfinished" style={{ background: 'var(--warning-subtle)', borderBottom: '1px solid var(--border)' }}>
      <p className="text-sm font-medium" style={{ margin: 0, color: 'var(--text)' }}>{open.length === 1 ? '1 person picked but didn’t fill out the form.' : `${open.length} people picked but didn’t fill out the form.`}</p>
      {open.map(b => {
        const has = copies.get(b.id) || {}
        return (
          <div key={b.id} className="flex flex-wrap items-center gap-2.5 text-sm" style={{ color: 'var(--text)' }}>
            <span className="flex gap-1">{b.photos.slice(0, 4).map(p => has[p.id] && <Copy key={p.id} src={has[p.id]} w={26} h={34} />)}</span>
            <span className="flex-1" style={{ minWidth: 150 }}>{new Date(b.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}, {b.photos.length} photo{b.photos.length === 1 ? '' : 's'}</span>
            <button type="button" onClick={() => codeImage(b.token).then(svg => setShow({ pick: b, svg, short: Date.now() - new Date(b.created_at) < SHORT_CODE_MS }))} className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg font-medium" style={small}><QrCode size={13} />Show their code again</button>
          </div>
        )
      })}
      {show && (
        <Modal title="Their code" size="sm" onClose={() => setShow(null)}>
          <div className="flex flex-col items-center gap-4 text-center" data-testid="picks-code">
            <div role="img" aria-label="Code to scan" className="fv-booth-code" style={{ width: 230, height: 230, padding: 14, boxSizing: 'border-box', background: '#fff' }} dangerouslySetInnerHTML={{ __html: show.svg }} />
            {show.short && <p style={{ margin: 0, fontSize: 30, fontWeight: 800, letterSpacing: '0.08em', color: 'var(--text)' }}>{show.pick.code}</p>}
            <p className="text-sm" style={{ margin: 0, color: 'var(--text-secondary)' }}>They scan it with their phone, or you <a href={picksUrl(show.pick.token)} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent)' }}>open it here</a>. It works for 7 days after picking.</p>
          </div>
        </Modal>
      )}
    </div>
  )
}
