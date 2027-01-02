import { useEffect, useMemo, useRef, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import Button from '../ui/Button.jsx'
import Toggle from '../ui/Toggle.jsx'
import TemplatePicker from '../ui/TemplatePicker.jsx'
import TemplateManager from '../galleries/EmailTemplates.jsx'
import { useEmailTemplates } from '../../hooks/useEmailTemplates.js'
import { fieldStyle } from '../tools/controls.jsx'
import { saveDelivery, sendLinks } from '../../utils/photoPeopleApi.js'
import Thumb from './Thumb.jsx'
import { count, personName } from './words.js'

const AT_ONCE = 15 // as in the email function
const SUBJECT = 'Your photos from {{gallery_name}} are ready'
const MESSAGE = 'Hi {{client_name}},\n\nThanks for stopping by the booth! Your photos are ready to download.'
const LOOK = ' Feel free to look around at everyone else too.'
const when = at => new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const muted = { color: 'var(--text-secondary)' }

// One message, and a link of their own for everyone.
export default function PeopleSend({ gallery, delivery, people, images, open, token, setPeople, setDelivery, onBusy }) {
  const [form, setForm] = useState(() => ({
    subject: delivery.subject ?? SUBJECT, message: delivery.message ?? MESSAGE + (delivery.show_others ? LOOK : ''),
    full_size: delivery.full_size, show_others: delivery.show_others,
  }))
  const [state, setState] = useState(null) // { done, total } while sending
  const [note, setNote] = useState(null) // { text, bad }
  const [asking, setAsking] = useState(false)
  const [query, setQuery] = useState('')
  const [templates, loadTemplates] = useEmailTemplates()
  const [managing, setManaging] = useState(false)
  const [used, setUsed] = useState(null) // the template just put in
  const [expiry, setExpiry] = useState(false)
  const byId = useMemo(() => new Map(images.map(i => [i.id, i])), [images])

  // Typing is saved by itself; the emails use what is saved.
  const saved = useRef(JSON.stringify({ subject: delivery.subject, message: delivery.message, full_size: delivery.full_size, show_others: delivery.show_others }))
  const save = async () => {
    const now = JSON.stringify(form)
    if (now === saved.current) return
    await saveDelivery(gallery.id, form)
    saved.current = now
    setDelivery(d => ({ ...d, ...form }))
  }
  const latest = useRef(save)
  useEffect(() => { latest.current = save })
  useEffect(() => {
    const t = setTimeout(() => latest.current().catch(() => {}), 700)
    return () => clearTimeout(t)
  }, [form])
  useEffect(() => () => { latest.current().catch(() => {}) }, [])
  const change = patch => setForm(f => {
    const next = { ...f, ...patch }
    if ('show_others' in patch && [MESSAGE, MESSAGE + LOOK].includes(f.message)) next.message = MESSAGE + (patch.show_others ? LOOK : '')
    return next
  })

  useEffect(() => {
    onBusy(!!state)
    if (!state) return undefined
    const stay = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', stay)
    return () => window.removeEventListener('beforeunload', stay)
  }, [state, onBusy])

  const photosOf = p => p.images.filter(id => byId.has(id))
  const ready = people.filter(p => photosOf(p).length && p.email)
  const due = ready.filter(p => !p.sent_at)
  const sent = ready.length - due.length
  const closed = !gallery.is_active || (gallery.expires_at && new Date(gallery.expires_at) < new Date())

  async function send(list, again) {
    setAsking(false)
    setNote(null)
    setState({ done: 0, total: list.length })
    let ok = 0, bad = 0, limit = false
    try {
      await save()
      for (let i = 0; i < list.length && !limit; i += AT_ONCE) {
        const ids = list.slice(i, i + AT_ONCE).map(p => p.id)
        const { results, stopped } = await sendLinks(gallery.id, { people: ids, again, expiry })
        const at = new Date().toISOString(), answers = new Map(results.map(r => [r.id, r]))
        ok += results.filter(r => r.ok).length
        bad += results.filter(r => !r.ok).length
        limit = stopped === 'limit'
        setPeople(ps => ps.map(p => { const r = answers.get(p.id); return !r ? p : r.ok ? { ...p, sent_at: at, send_error: null } : { ...p, send_error: r.error } }))
        setState({ done: Math.min(list.length, i + AT_ONCE), total: list.length })
      }
      const left = list.length - ok - bad
      setNote(limit ? { bad: true, text: `Today’s emails are used up. ${count(ok, 'email')} went out, ${left + bad} didn’t. Come back tomorrow and press Send again. Nobody gets it twice.` }
        : bad ? { bad: true, text: `${count(ok, 'email')} went out. ${bad} couldn’t be sent, see the list.` }
          : left ? { text: `${count(ok, 'email')} went out. ${left} ${left === 1 ? 'was' : 'were'} just being sent from another window.` }
            : { text: `${count(ok, 'email')} sent.` })
    } catch (err) {
      setNote({ bad: true, text: err.message === 'closed' ? 'This gallery is off or expired, so the links wouldn’t work. Change that in its settings first.' : `That stopped after ${count(ok, 'email')}. Check your connection and press Send again. Nobody gets it twice.` })
    }
    setState(null)
  }
  async function test() {
    setNote(null)
    setState({ test: true })
    try {
      await save()
      const r = await sendLinks(gallery.id, { test: true, expiry })
      setNote(r.results[0]?.ok ? { text: `Sent to ${r.to}, with the first person’s photos.` } : { bad: true, text: r.stopped ? 'Today’s emails are used up. Try again tomorrow.' : 'The test couldn’t be sent.' })
    } catch { setNote({ bad: true, text: 'The test couldn’t be sent. Check your connection and try again.' }) }
    setState(null)
  }

  const q = query.trim().toLowerCase()
  const rank = p => (p.send_error ? 0 : !photosOf(p).length ? 3 : p.sent_at ? 2 : 1)
  const list = people.filter(p => !q || `${p.name} ${p.email}`.toLowerCase().includes(q)).sort((a, b) => rank(a) - rank(b) || personName(a).localeCompare(personName(b)))
  const label = { display: 'block', marginBottom: 4, color: 'var(--text-secondary)' }
  // The same fields as Share by Email.
  const field = { background: 'var(--bg-subtle)', border: '1px solid var(--border)', color: 'var(--text)' }

  return (
    <div className="fv-tool grid gap-6 items-start grid-cols-1 lg:grid-cols-2" style={{ color: 'var(--text)' }} data-testid="people-send">
      <section className="rounded-2xl min-w-0 flex flex-col" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
        <h2 className="text-sm font-semibold px-5 sm:px-6 py-4" style={{ margin: 0, borderBottom: '1px solid var(--border)' }}>{managing ? 'Email templates' : 'Email'}</h2>
        {managing ? <TemplateManager templates={templates} onClose={() => { setManaging(false); setUsed(null); loadTemplates() }} /> : (
          <>
            <div className="flex flex-col gap-4 p-5 sm:p-6">
              <div><label htmlFor="people-subject" className="text-xs font-medium" style={label}>Subject</label>
                <input id="people-subject" value={form.subject} maxLength={200} onChange={e => change({ subject: e.target.value })} className="w-full text-sm rounded-xl px-3 py-2.5" style={field} data-testid="people-subject" /></div>
              <div>
                <div className="flex items-center justify-between gap-3"><label htmlFor="people-message" className="text-xs font-medium" style={label}>Message</label>
                  <button type="button" onClick={() => setManaging(true)} className="text-xs font-medium" style={{ marginBottom: 4, padding: 0, color: 'var(--accent-ink, var(--accent))', background: 'none', border: 'none' }}>Manage templates</button></div>
                {templates.length > 0 && <div className="mb-2"><TemplatePicker templates={templates} value={used} placeholder="Insert template..." onChange={t => { setUsed(t.id); change({ subject: t.subject, message: t.body || '' }) }} /></div>}
                <textarea id="people-message" value={form.message} maxLength={5000} rows={7} onChange={e => change({ message: e.target.value })} className="w-full text-sm rounded-xl px-3 py-2.5 block" style={{ ...field, lineHeight: 1.5, resize: 'vertical' }} data-testid="people-message" />
                <p className="text-xs" style={{ margin: '6px 0 0', lineHeight: 1.5, ...muted }}>{'{{client_name}} becomes each person’s first name and {{gallery_name}} the gallery’s title. The button to their photos is added below.'}</p>
              </div>
              <div><label htmlFor="people-size" className="text-xs font-medium" style={label}>They download</label>
                <select id="people-size" value={form.full_size ? 'full' : 'web'} onChange={e => change({ full_size: e.target.value === 'full' })} className="w-full text-sm rounded-xl px-3 py-2.5" style={field} data-testid="people-size"><option value="full">The full-size photo</option><option value="web">The web size, with the gallery&rsquo;s watermark if it has one</option></select></div>
              <Toggle checked={form.show_others} onChange={show_others => change({ show_others })} label="They can look at everyone else’s photos" description="Without downloading them. Photos with someone under 18 never show." testId="people-others" />
              {gallery.expires_at && <Toggle checked={expiry} onChange={setExpiry} label="Say when the gallery expires" testId="people-expiry" />}
              {open > 0 && <p className="text-sm rounded-lg px-3 py-2.5" style={{ margin: 0, background: 'var(--warning-subtle)', border: '1px solid var(--line-amber, var(--warning))' }}>{open === 1 ? '1 photo still has no person. It stays' : `${open} photos still have no person. They stay`} hidden.</p>}
              {note && <p role={note.bad ? 'alert' : 'status'} className="text-sm rounded-xl px-4 py-3" data-testid="people-note" style={{ margin: 0, lineHeight: 1.5, background: note.bad ? 'var(--danger-subtle)' : 'var(--success-subtle)', color: note.bad ? 'var(--danger)' : 'var(--success)' }}>{note.text}</p>}
              {closed && <p className="text-sm" role="alert" style={{ margin: 0, color: 'var(--danger)' }}>This gallery is {gallery.is_active ? 'expired' : 'off'}, so the links wouldn&rsquo;t work. Change that in its settings first.</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2 px-5 sm:px-6 py-4" style={{ borderTop: '1px solid var(--border)' }}>
              {asking ? (
                <><span className="text-sm font-medium flex-1" style={{ minWidth: 160 }}>Send {count(due.length, 'email')} now?</span>
                  <Button variant="secondary" onClick={() => setAsking(false)}>Cancel</Button><Button onClick={() => send(due, false)}><span data-testid="people-send-yes">Yes, send</span></Button></>
              ) : (
                <><span className="text-xs flex-1" style={{ minWidth: 120, ...muted }} data-testid="people-who">{state?.total ? `Sending, ${state.done} of ${state.total}` : due.length ? `Sending to ${sent ? 'the other ' : ''}${due.length === 1 ? '1 person' : `${due.length} people`}` : ready.length ? 'Everyone has theirs' : 'Nobody has photos yet'}</span>
                  <Button variant="secondary" onClick={test} disabled={!!state || !ready.length || closed}>{state?.test ? 'Sending…' : 'Send me a test'}</Button>
                  <Button onClick={() => setAsking(true)} disabled={!!state || !due.length || closed}><span data-testid="people-send-all">{state?.total ? 'Sending…' : 'Send'}</span></Button></>
              )}
            </div>
          </>
        )}
      </section>

      <div className="rounded-2xl overflow-hidden min-w-0" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
        <div className="flex items-center gap-3 px-4 py-3" style={{ borderBottom: '1px solid var(--border)' }}>
          <h2 className="text-sm font-semibold flex-1" style={{ margin: 0 }}>{people.length === 1 ? '1 person' : `${people.length} people`}{sent > 0 && <span className="font-normal" style={muted}>, {sent} sent</span>}</h2>
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search" aria-label="Search people" style={{ ...fieldStyle, width: 160 }} />
        </div>
        <ul style={{ margin: 0, padding: 0, listStyle: 'none', maxHeight: 620, overflowY: 'auto' }}>
          {list.map(p => {
            const mine = photosOf(p)
            return (
              <li key={p.id} className="flex items-center gap-3 px-4 py-2.5" style={{ borderBottom: '1px solid var(--border)' }} data-testid="people-row">
                <Thumb image={byId.get(mine[0])} token={token} style={{ width: 36, height: 48 }} />
                <div className="flex-1 min-w-0 text-sm">
                  <b className="block font-medium truncate">{personName(p)}</b>
                  <span className="block text-xs truncate" style={muted}>{p.email || 'No email address'}</span>
                  <span className="block text-xs" style={{ color: p.send_error ? 'var(--danger)' : 'var(--text-secondary)' }}>
                    {[p.send_error ? `Not sent: ${p.send_error}` : !mine.length ? 'No photos yet' : count(mine.length), p.minor && 'under 18', p.sent_at && `sent ${when(p.sent_at)}`, p.opened_at && 'opened'].filter(Boolean).join(', ')}
                  </span>
                </div>
                {mine.length > 0 && !closed && <a href={`/photos/${p.token}?look=1`} target="_blank" rel="noopener noreferrer" aria-label={`See ${personName(p)}’s page`} title="See their page" className="fv-ghost flex items-center justify-center rounded-lg shrink-0" style={{ width: 36, height: 36, color: 'var(--text)' }}><ExternalLink size={16} /></a>}
                {p.sent_at && mine.length > 0 && p.email && <Button size="sm" variant="secondary" disabled={!!state || closed} onClick={() => send([p], true)}>Send again</Button>}
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
