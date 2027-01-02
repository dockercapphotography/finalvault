import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Images, Monitor, Send } from 'lucide-react'
import Button from '../ui/Button.jsx'
import { fieldStyle } from '../tools/controls.jsx'
import { dayName, dayOf } from '../../utils/photoPeopleApi.js'
import { price } from '../../utils/orderApi.js'
import { count, people } from '../people/words.js'
import { sendLabel } from './words.js'

// The way of a day's photos on the session page: picked at the booth, edited into
// a gallery, emailed to the people in them. The next step has the main button.

const link = { color: 'var(--accent-ink, var(--accent))', textDecoration: 'none' }

function Step({ icon: Icon, title, big, text, children, testId }) {
  return (
    <div className="fv-booth-step flex flex-col gap-1.5 px-5 py-4 min-w-0" data-testid={testId}>
      <span className="flex items-center gap-2 text-sm font-semibold"><Icon size={16} />{title}</span>
      <span className="font-semibold" style={{ fontSize: 21, lineHeight: 1.35, overflowWrap: 'anywhere' }}>{big}</span>
      <span className="text-sm flex-1" style={{ color: 'var(--text-secondary)' }}>{text}</span>
      <span className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm font-medium mt-2" style={{ minHeight: 36 }}>{children}</span>
    </div>
  )
}

export default function BoothCard({ booth, forms, onChoose }) {
  const navigate = useNavigate()
  const [chosen, setChosen] = useState(null)
  const days = [...new Set([...booth.all.map(b => dayOf(b.created_at)), ...booth.sent.map(d => d.day).filter(Boolean)])].sort()
  const day = chosen ?? days.at(-1) ?? ''
  const picks = booth.all.filter(b => !day || dayOf(b.created_at) === day)
  const filled = booth.any ? picks.filter(b => b.done_at).length : forms.filter(f => !day || dayOf(f.submitted_at) === day).length
  const orders = picks.filter(b => b.order_number), money = orders.reduce((n, b) => n + (booth.totals.get(b.invoice_id)?.total || 0), 0)
  const mine = booth.sent.filter(d => !day || !d.day || d.day === day), d = mine[0]
  const first = d && d.ready.length > 0 && d.due.length === d.ready.length
  return (
    <section className="rounded-2xl overflow-hidden" data-testid="booth-card" style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' }}>
      <style>{'.fv-booth-step + .fv-booth-step { border-top: 1px solid var(--border) } @media (min-width: 900px) { .fv-booth-step + .fv-booth-step { border-top: none; border-left: 1px solid var(--border) } }'}</style>
      <div className="flex items-center gap-3 px-5 py-3" style={{ minHeight: 54, borderBottom: '1px solid var(--border)' }}>
        <h2 className="text-[15px] font-semibold flex-1" style={{ margin: 0 }}>Booth photos</h2>
        {days.length > 1
          ? <select aria-label="Day" value={day} onChange={e => setChosen(e.target.value)} style={{ ...fieldStyle, width: 200 }} data-testid="booth-day">{days.map(x => <option key={x} value={x}>{dayName(x, true)}</option>)}<option value="">Every day</option></select>
          : day && <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>{dayName(day, true)}</span>}
      </div>
      <div className="grid grid-cols-1 min-[900px]:grid-cols-3">
        <Step icon={Monitor} title="At the booth" testId="booth-step-picked" big={booth.any ? `${people(picks.length)} picked` : count(filled, 'form')}
          text={booth.any ? <>{filled} filled out the form{orders.length ? `, ${orders.length} ordered for ${price(money)}` : ''}.</> : 'Filled out on their phones.'}>
          <Link to="/tools/booth?tab=pick" style={link}>Open the booth screen</Link>{orders.length > 0 && <Link to="/financials?view=orders" style={link}>See the orders</Link>}
        </Step>
        {d ? (
          <Step icon={Images} title="Gallery" testId="booth-step-gallery" big={d.gallery.title} text={`${count(d.photos)}, ${d.matched} matched to ${people(d.ready.length)}.`}>
            <Link to={`/galleries/${d.gallery.id}`} style={link}>Open the gallery</Link>{d.open > 0 && <Link to={`/galleries/${d.gallery.id}/people`} style={link}>{d.open} without a match</Link>}
            {mine.slice(1).map(x => <Link key={x.gallery.id} to={`/galleries/${x.gallery.id}/people`} style={link}>{x.gallery.title}</Link>)}
          </Step>
        ) : (
          <Step icon={Images} title="Gallery" testId="booth-step-gallery" big="None yet" text="Put the edited photos in a gallery. Then each one is matched to its person.">
            <Button onClick={onChoose}><Images size={15} /><span data-testid="booth-choose">Choose the gallery</span></Button>
          </Step>
        )}
        <Step icon={Send} title="Email" testId="booth-step-email" big={!d ? 'Not sent' : !d.ready.length ? 'Nobody to send to' : first ? 'Not sent yet' : d.due.length ? `Sent to ${d.ready.length - d.due.length} of ${d.ready.length}` : `Sent to ${d.ready.length === 1 ? '1 person' : `all ${d.ready.length}`}`}
          text={!d ? 'Comes after the gallery.' : !d.ready.length ? 'No photo has a person yet.' : first ? `${people(d.ready.length)} will get a link to their own photos.` : d.due.length ? (d.due.length === 1 ? `${d.due[0].name || d.due[0].email} doesn’t have theirs yet.` : `${d.due.length} people don’t have theirs yet.`) : d.opened ? `${d.opened} opened theirs.` : 'Nobody opened theirs yet.'}>
          {d && d.due.length > 0 ? <Button onClick={() => navigate(`/galleries/${d.gallery.id}/people?step=send`)}><Send size={15} /><span data-testid="booth-send">{sendLabel(d)}</span></Button>
            : d && <Link to={`/galleries/${d.gallery.id}/people${d.ready.length ? '?step=send' : ''}`} style={link}>{d.ready.length ? 'See who got it' : 'Match the photos'}</Link>}
        </Step>
      </div>
    </section>
  )
}
