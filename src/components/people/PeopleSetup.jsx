import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import Button from '../ui/Button.jsx'
import { fieldStyle } from '../tools/controls.jsx'
import { getSessions, getSubmissions } from '../../utils/sessionApi.js'
import { dayName, dayOf, dayRange, startDelivery } from '../../utils/photoPeopleApi.js'
import { count } from './words.js'

// Which session's people get this gallery's photos.
//   start : { session, day } to begin with; changing: it is set up already
export default function PeopleSetup({ gallery, photos, start, changing, onDone, onCancel }) {
  const [sessions, setSessions] = useState(null)
  const [session, setSession] = useState(start?.session || '')
  const [forms, setForms] = useState(null) // the chosen session's submissions
  const [day, setDay] = useState(start?.day ?? null) // null: not chosen yet, '': every day
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  useEffect(() => { getSessions().then(setSessions, () => setError('Your sessions couldn’t be loaded. Reload the page to try again.')) }, [])
  useEffect(() => {
    if (!session) { setForms(null); return undefined }
    let gone = false
    setForms(null)
    getSubmissions(session).then(list => { if (!gone) setForms(list) }, () => { if (!gone) setError('This session couldn’t be loaded.') })
    return () => { gone = true }
  }, [session])
  const days = useMemo(() => {
    const n = new Map()
    for (const f of forms || []) n.set(dayOf(f.submitted_at), (n.get(dayOf(f.submitted_at)) || 0) + 1)
    return [...n].sort()
  }, [forms])
  const event = gallery.event_date && days.some(([d]) => d === gallery.event_date) ? gallery.event_date : null
  const chosen = day !== null && (day === '' || days.some(([d]) => d === day)) ? day : event || (days.length === 1 ? days[0][0] : '')

  async function go() {
    setBusy(true)
    setError(null)
    try { await startDelivery(gallery.id, session, chosen ? dayRange(chosen) : null); await onDone() }
    catch (err) { setBusy(false); setError(/sent/.test(err.message) ? 'Emails were already sent, so this can’t change any more.' : 'That didn’t work. Check your connection and try again.') }
  }

  return (
    <div className="fv-tool rounded-xl flex flex-col gap-4 p-5 sm:p-6" data-testid="people-setup" style={{ maxWidth: 620, background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' }}>
      <p className="text-sm" style={{ margin: 0, lineHeight: 1.55 }}>Everyone who filled out a session&rsquo;s form gets a link to their own photos in this gallery. Photos picked at the booth are matched to their person by the time they were taken.</p>
      <label className="flex flex-col gap-1.5 text-sm font-medium">Session
        <select value={session} disabled={!sessions} onChange={e => { setSession(e.target.value); setDay(null); setError(null) }} style={fieldStyle} data-testid="people-session">
          <option value="">{sessions ? 'Choose a session' : 'Loading…'}</option>
          {(sessions || []).map(s => <option key={s.id} value={s.id}>{s.name}{s.session_date ? `, ${dayName(s.session_date)}` : ''}</option>)}
        </select>
      </label>
      {session && forms && (days.length === 0
        ? <p className="text-sm" style={{ margin: 0, color: 'var(--text-secondary)' }}>Nobody has filled out this session&rsquo;s form yet. <Link to={`/sessions/${session}`} style={{ color: 'var(--accent-ink, var(--accent))' }}>Open the session</Link></p>
        : <label className="flex flex-col gap-1.5 text-sm font-medium">Day
          <select value={chosen} onChange={e => setDay(e.target.value)} style={fieldStyle} data-testid="people-day">
            <option value="">{days.length > 1 ? 'Every day' : 'All of them'}, {count(forms.length, 'form')}</option>
            {days.map(([d, n]) => <option key={d} value={d}>{dayName(d, true)}, {count(n, 'form')}</option>)}
          </select>
        </label>)}
      {!changing && photos > 0 && <p className="text-sm rounded-lg px-3 py-2.5" style={{ margin: 0, lineHeight: 1.5, background: 'var(--warning-subtle)', border: '1px solid var(--line-amber, var(--warning))' }}><b>This changes what the gallery&rsquo;s normal link shows.</b> Photos without a person, and photos with someone under 18, are hidden there.</p>}
      {error && <p role="alert" className="text-sm" style={{ margin: 0, color: 'var(--danger)' }}>{error}</p>}
      <div className="flex gap-2">
        <Button onClick={go} disabled={busy || !forms?.length}><span data-testid="people-start">{busy ? 'Matching…' : changing ? 'Use this' : 'Match the photos'}</span></Button>
        {onCancel && <Button variant="secondary" onClick={onCancel}>Cancel</Button>}
      </div>
    </div>
  )
}
