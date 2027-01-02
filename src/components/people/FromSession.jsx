import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CalendarDays, Send, Users } from 'lucide-react'
import Button from '../ui/Button.jsx'
import { dayName, getGalleryDelivery } from '../../utils/photoPeopleApi.js'
import { sendLabel } from '../sessions/words.js'
import { count, people } from './words.js'

// On a gallery whose photos go to the people in them: which session they came
// from, how far the emails are, and the next step.
export default function FromSession({ galleryId }) {
  const navigate = useNavigate()
  const [d, setD] = useState(null)
  useEffect(() => {
    let gone = false
    setD(null)
    getGalleryDelivery(galleryId).then(x => { if (!gone) setD(x) }, () => {}) // without it, the gallery is just a gallery
    return () => { gone = true }
  }, [galleryId])
  if (!d) return null
  const sent = d.ready.length - d.due.length
  const path = `/galleries/${galleryId}/people`
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl text-sm px-4 py-2.5" data-testid="gallery-from" style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' }}>
      <CalendarDays size={17} className="shrink-0" />
      <span className="flex-1" style={{ minWidth: 220 }}><b className="font-semibold">From {d.session?.name || 'a deleted session'}{d.day && `, ${dayName(d.day, true)}`}.</b>{' '}
        <span style={{ color: 'var(--text-secondary)' }}>{count(d.matched)} matched to {people(d.ready.length)}. {!sent ? 'Nothing sent yet.' : d.due.length ? `Sent to ${sent} of them.` : 'Everyone has theirs.'}</span></span>
      {d.session && <Link to={`/sessions/${d.session.id}`} className="font-medium" style={{ color: 'var(--accent-ink, var(--accent))', textDecoration: 'none' }}>Open the session</Link>}
      {d.open > 0 && !sent ? <Button variant="secondary" onClick={() => navigate(path)}><Users size={14} />{d.open} without a match</Button>
        : d.due.length > 0 && <Button variant="secondary" onClick={() => navigate(`${path}?step=send`)}><Send size={14} /><span data-testid="gallery-from-send">{sendLabel(d)}</span></Button>}
    </div>
  )
}
