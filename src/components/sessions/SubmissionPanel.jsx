import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronLeft, ChevronRight, Copy, Trash2, UserPlus, X } from 'lucide-react'
import Button from '../ui/Button.jsx'
import SidePanel from '../ui/SidePanel.jsx'
import { IconButton } from '../tools/controls.jsx'
import { supabase } from '../../supabaseClient.js'
import { createClient } from '../../utils/crmApi.js'
import { deleteSubmission } from '../../utils/sessionApi.js'
import { price } from '../../utils/orderApi.js'
import { BOTTOM_INSET } from '../../utils/bottomInset.js'
import { PickDetails } from './BoothPicks.jsx'
import SocialLinks from '../clients/SocialLinks.jsx'
import { fromAnswer } from '../../utils/socials.js'
import { answerText, clientFields, contact } from './formText.js'

// One person's form: their photos and order, then every question with its answer.

const muted = { color: 'var(--text-secondary)' }
const input = { background: 'var(--surface)', border: '1px solid var(--border-strong)', color: 'var(--text)', borderRadius: 8, padding: '8px 11px', fontSize: 14, width: '100%', boxSizing: 'border-box' }

function Answer({ label, children }) {
  return (
    <div className="py-3" style={{ borderTop: '1px solid var(--border)' }} data-testid="submission-answer">
      <dt className="text-sm" style={muted}>{label}</dt>
      <dd className="text-[15px]" style={{ margin: '2px 0 0', lineHeight: 1.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: children ? 'var(--text)' : 'var(--text-muted)' }}>{children || 'No answer'}</dd>
    </div>
  )
}

// Turns a submission into a client, or links the one with the same email.
function ClientForm({ submission, session, clients, onLinked, onCancel }) {
  const [form, setForm] = useState(() => clientFields(submission))
  const [match, setMatch] = useState(() => { const e = form.email.trim().toLowerCase(); return (e && clients.find(c => (c.email || '').trim().toLowerCase() === e)) || null })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  async function link(make) {
    setBusy(true)
    setError(false)
    try {
      const client = await make()
      const { error: failed } = await supabase.from('session_submissions').update({ client_id: client.id }).eq('id', submission.id)
      if (failed) throw failed
      onLinked(client.id)
    } catch (err) { console.error(err); setError(true); setBusy(false) }
  }
  const create = () => createClient({
    firstName: form.firstName.trim() || 'Unknown', lastName: form.lastName.trim(), email: form.email.trim() || null,
    phone: null, address: null, city: null, state: null, zip: null, notes: `Created from walk-up submission for ${session.name}`, tags: null, pronouns: null,
  })
  const set = key => e => setForm(f => ({ ...f, [key]: e.target.value }))
  return (
    <div className="flex flex-col gap-3 w-full">
      {match ? <p className="text-sm" style={{ margin: 0 }}>Found an existing client with this email: <b className="font-semibold">{match.first_name} {match.last_name}</b></p> : (
        <>
          <p className="text-sm font-semibold" style={{ margin: 0 }}>Review before creating client</p>
          <div className="flex gap-2"><input aria-label="First name" placeholder="First name" value={form.firstName} onChange={set('firstName')} style={input} /><input aria-label="Last name" placeholder="Last name" value={form.lastName} onChange={set('lastName')} style={input} /></div>
          <input aria-label="Email" placeholder="Email" value={form.email} onChange={set('email')} style={input} />
        </>
      )}
      {error && <p role="alert" className="text-sm" style={{ margin: 0, color: 'var(--danger)' }}>That didn&rsquo;t save. Check your connection and try again.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>Cancel</Button>
        {match ? <><Button variant="secondary" className="ml-auto" disabled={busy} onClick={() => setMatch(null)}>Create new anyway</Button><Button disabled={busy} onClick={() => link(async () => match)}>{busy ? 'Linking…' : `Link to ${match.first_name}`}</Button></>
          : <Button className="ml-auto" disabled={busy} onClick={() => link(create)}>{busy ? 'Creating…' : 'Confirm & create'}</Button>}
      </div>
    </div>
  )
}

export default function SubmissionPanel({ submission, booth, session, clients, formName, onStep, onClose, onLinked, onDeleted }) {
  const [making, setMaking] = useState(null) // the submission a client is being made for
  const [sure, setSure] = useState(null) // the submission that may be deleted
  const [deleting, setDeleting] = useState(false)
  const [failed, setFailed] = useState(false)
  const [copied, setCopied] = useState(null)
  const s = submission, { name, email, other } = contact(s), pick = booth.of(s.id), order = pick?.order_number && booth.totals.get(pick.invoice_id)
  const questions = s.questions || [], answers = s.answers || {}
  useEffect(() => { document.querySelector('[data-submission-scroll]')?.scrollTo(0, 0); setFailed(false) }, [s.id])
  useEffect(() => {
    const key = e => { if (!e.target.closest?.('input, textarea, select') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) onStep[e.key === 'ArrowLeft' ? 0 : 1]?.() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onStep])
  async function remove(close) {
    setDeleting(true)
    try { await deleteSubmission(s.id); close(); onDeleted(s.id) } catch (err) { console.error(err); setFailed(true) }
    setDeleting(false)
  }
  const copy = () => navigator.clipboard.writeText(email).then(() => { setCopied(s.id); setTimeout(() => setCopied(null), 2000) }, () => window.prompt('Copy this email:', email))
  return (
    <SidePanel label={name || email || 'Submission'} onClose={onClose} testId="submission-panel">
      {close => (
        <>
          <header className="sticky top-0 z-10 shrink-0 flex items-start gap-1 pl-6 pr-3 py-4" style={{ background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
            <div className="flex-1 min-w-0">
              <h2 className="text-lg font-semibold" style={{ margin: 0, lineHeight: 1.35, overflowWrap: 'anywhere' }}>{name || email || other}</h2>
              {email && <p className="text-sm flex items-center gap-1" style={{ ...muted, margin: '2px 0 0' }}>{name && <span className="truncate">{email}</span>}<button type="button" onClick={copy} aria-label="Copy the email" className="flex items-center gap-1 shrink-0" style={{ background: 'none', border: 'none', padding: 5, margin: '-5px 0', color: copied === s.id ? 'var(--success)' : 'inherit' }}>{copied === s.id ? <><Check size={14} />Copied</> : <Copy size={14} />}</button></p>}
              <p className="text-sm" style={{ ...muted, margin: '2px 0 0' }}>Filled out {new Date(s.submitted_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })} at {new Date(s.submitted_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</p>
            </div>
            <IconButton icon={ChevronLeft} label="Previous person" disabled={!onStep[0]} onClick={onStep[0]} />
            <IconButton icon={ChevronRight} label="Next person" disabled={!onStep[1]} onClick={onStep[1]} />
            <IconButton icon={X} label="Close" onClick={close} />
          </header>
          <div data-submission-scroll className="flex-1 min-h-0 overflow-y-auto px-6 py-5">
            {pick && <div className="mb-6">
              <PickDetails pick={pick} copies={booth.copies} />
              {pick.invoice_id && <div className="flex items-center gap-3 text-[15px] py-3 mt-3" style={{ borderTop: '1px solid var(--border)' }}><span className="flex-1">{[pick.order_number ? `Order ${pick.order_number}` : 'Tip', order && price(order.total), order && (order.paid ? 'paid' : 'not paid')].filter(Boolean).join(', ')}</span><Link to={`/invoices/${pick.invoice_id}`} className="text-sm font-medium" style={{ color: 'var(--accent-ink, var(--accent))', textDecoration: 'none' }}>See the order</Link></div>}
            </div>}
            <div className="flex items-baseline gap-3 mb-2.5"><h3 className="text-[15px] font-semibold flex-1" style={{ margin: 0 }}>Their answers</h3>{formName && <span className="text-sm truncate" style={muted}>{formName}</span>}</div>
            <dl style={{ margin: 0 }}>
              {typeof s.under_18 === 'boolean' && <Answer label="Is anyone in these photos under 18?">{s.under_18 ? 'Yes. The name and email are a parent or guardian’s.' : 'No'}</Answer>}
              {questions.map(q => <Answer key={q.id} label={q.label}>{q.type === 'socials' && answers[q.id]?.length ? <SocialLinks list={fromAnswer(answers[q.id])} /> : answerText(answers[q.id])}</Answer>)}
              {s.agreed_to_terms && <Answer label="Terms">Agreed</Answer>}
            </dl>
            {!questions.length && typeof s.under_18 !== 'boolean' && !s.agreed_to_terms && <p className="text-sm" style={{ ...muted, margin: 0 }}>This form had no questions.</p>}
          </div>
          <footer className="sticky bottom-0 shrink-0 flex flex-wrap items-center gap-2 px-6" style={{ padding: `14px 24px calc(14px + ${BOTTOM_INSET})`, background: 'var(--surface)', borderTop: '1px solid var(--border)' }}>
            {making === s.id ? <ClientForm key={s.id} submission={s} session={session} clients={clients} onCancel={() => setMaking(null)} onLinked={id => { setMaking(null); onLinked(s.id, id) }} />
              : sure === s.id ? <><span className="text-sm flex-1">{failed ? 'That didn’t work. Try again?' : 'Delete this submission?'}</span><Button variant="secondary" onClick={() => setSure(null)}>Cancel</Button><Button variant="danger" disabled={deleting} onClick={() => remove(close)}>{deleting ? 'Deleting…' : 'Confirm'}</Button></>
                : <>
                  <button type="button" onClick={() => setSure(s.id)} className="inline-flex items-center gap-2 text-sm font-medium py-2 pr-3" style={{ background: 'none', border: 'none', color: 'var(--danger)' }}><Trash2 size={15} />Delete</button>
                  {s.client_id ? <Link to={`/clients/${s.client_id}`} className="ml-auto text-sm font-medium py-2" style={{ color: 'var(--accent-ink, var(--accent))', textDecoration: 'none' }}>See the client</Link>
                    : <Button className="ml-auto" onClick={() => setMaking(s.id)}><UserPlus size={15} />Create client</Button>}
                </>}
          </footer>
        </>
      )}
    </SidePanel>
  )
}
