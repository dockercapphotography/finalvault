import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { X } from 'lucide-react'
import Button from '../ui/Button.jsx'
import { fieldStyle, IconButton, Row } from '../tools/controls.jsx'
import Stepper from './Stepper.jsx'
import { getSessions } from '../../utils/sessionApi.js'
import { getQuestionnaireTemplates } from '../../utils/questionnaireApi.js'
import { price } from '../../utils/orderApi.js'

// Set up once before an event: which session and form the customers' codes lead
// to, and what photos cost. Saved with the booth's other settings.

const muted = { margin: 0, color: 'var(--text-secondary)' }

// What the codes use, from the settings and the order page.
export function pickSetup(settings, info) {
  if (!settings) return null
  const items = info?.extras || []
  const extra = settings.pickExtra === undefined ? (items.find(i => i.bundled) || null)?.id || null : settings.pickExtra
  return {
    session: settings.pickSession?.id || null, name: settings.pickSession?.name || '', form: settings.pickForm?.id || null,
    free: settings.pickFree ?? 1, extra: items.some(i => i.id === extra) ? extra : null,
    studio: info?.studio || '', typed: !!info?.open && !!info?.slug,
  }
}

export default function PickEvent({ booth, setup, onClose }) {
  const [lists, setLists] = useState(null) // false: could not load
  const { settings, info, change } = booth
  const load = () => { setLists(null); Promise.all([getSessions(), getQuestionnaireTemplates()]).then(([sessions, forms]) => setLists({ sessions, forms }), () => setLists(false)) }
  useEffect(load, [])
  const extras = info?.extras || []
  const pick = (key, list, id) => { const x = list.find(i => i.id === id); change({ [key]: x ? { id: x.id, name: x.name } : null }) }
  const withSaved = (list, saved) => (saved && !list.some(x => x.id === saved.id) ? [saved, ...list] : list)
  const sessions = withSaved((lists?.sessions || []).filter(s => !['cancelled', 'archived'].includes(s.status)).slice(0, 60), settings?.pickSession)
  const forms = withSaved(lists?.forms || [], settings?.pickForm)
  const day = s => (s.session_date ? `, ${new Date(`${s.session_date}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' })}` : '')
  return (
    <div className="flex flex-col gap-5 px-5 pt-3 pb-5" data-testid="pick-event">
      <div className="flex items-center justify-between"><h2 className="text-base font-semibold" style={{ margin: 0, color: 'var(--text)' }}>Set up codes</h2><IconButton icon={X} label="Close" onClick={onClose} /></div>
      <p className="text-sm" style={muted}>After picking, the monitor shows a code. On their phone, customers fill out your form and pay for extra photos.</p>
      {lists === false && <div className="text-sm flex items-center justify-between gap-3" role="alert" style={{ color: 'var(--danger)' }}><span>Your sessions couldn&rsquo;t be loaded.</span><Button size="sm" variant="secondary" onClick={load}>Try again</Button></div>}
      <label className="flex flex-col gap-1.5 text-sm font-medium" style={{ color: 'var(--text)' }}>Session
        <select value={setup?.session || ''} disabled={!settings} onChange={e => pick('pickSession', sessions, e.target.value)} style={fieldStyle} data-testid="pick-session">
          <option value="">No codes</option>{sessions.map(s => <option key={s.id} value={s.id}>{s.name}{day(s)}</option>)}
        </select>
        <span className="text-sm font-normal" style={muted}>The forms arrive in this session&rsquo;s submissions. <Link to="/sessions" style={{ color: 'var(--accent-ink, var(--accent))' }}>Make a new session</Link></span>
      </label>
      {setup?.session && (
        <>
          <label className="flex flex-col gap-1.5 text-sm font-medium" style={{ color: 'var(--text)' }}>Form and terms
            <select value={setup.form || ''} onChange={e => pick('pickForm', forms, e.target.value)} style={fieldStyle} data-testid="pick-form"><option value="">Only name and email</option>{forms.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select>
          </label>
          <Row label="Free photos per person"><Stepper value={setup.free} min={0} max={50} onChange={pickFree => change({ pickFree })} label="free photos" testId="pick-free" /></Row>
          <label className="flex flex-col gap-1.5 text-sm font-medium" style={{ color: 'var(--text)' }}>One more photo is sold as
            <select value={setup.extra || ''} onChange={e => change({ pickExtra: e.target.value || null })} style={fieldStyle} data-testid="pick-extra"><option value="">Not sold, all their picks are free</option>{extras.map(i => <option key={i.id} value={i.id}>{i.name}, {price(i.price)}</option>)}</select>
            <span className="text-sm font-normal" style={muted}>{extras.length ? 'From your order page. A bundle of this item is used when that is cheaper.' : <>Add it to your <Link to="/tools/orders" style={{ color: 'var(--accent-ink, var(--accent))' }}>order page</Link> first.</>}</span>
          </label>
          {setup.extra && info && !info.open && <p className="text-sm rounded-lg px-3 py-2.5" role="status" style={{ margin: 0, background: 'var(--warning-subtle)', border: '1px solid var(--warning)', color: 'var(--text)' }}>Your <Link to="/tools/orders" style={{ color: 'var(--accent-ink, var(--accent))' }}>order page</Link> is off, so extra photos can&rsquo;t be bought.</p>}
        </>
      )}
    </div>
  )
}
