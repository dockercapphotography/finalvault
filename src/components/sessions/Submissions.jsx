import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Check, ChevronRight, Download, Inbox, Send, Users } from 'lucide-react'
import * as XLSX from 'xlsx'
import Button from '../ui/Button.jsx'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import { getSubmissions } from '../../utils/sessionApi.js'
import BoothCard from './BoothCard.jsx'
import { PickStrip, UnfinishedPicks, useBoothPicks } from './BoothPicks.jsx'
import SendPhotos from './SendPhotos.jsx'
import SessionSection from './SessionSection.jsx'
import SubmissionPanel from './SubmissionPanel.jsx'
import { contact, searchText, toRows } from './formText.js'

// Who filled out the session's forms, with what they picked at the booth, their
// order and whether they got their photos. Above it the way of those photos.

const PAGE = 50
const muted = { color: 'var(--text-secondary)' }
const when = at => new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const chip = (background, text, color = 'var(--text)') => <span className="text-xs font-medium px-1.5 py-0.5 rounded shrink-0" style={{ background, color }}>{text}</span>

export default function Submissions({ session, questionnaires = [], clients = [], galleries = [] }) {
  const booth = useBoothPicks(session.id)
  const phone = useMediaQuery('(max-width: 767px)')
  const [params, setParams] = useSearchParams()
  const [list, setList] = useState(null) // false: could not load
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [openId, setOpenId] = useState(null)
  const [sending, setSending] = useState(false)
  const load = () => getSubmissions(session.id).then(setList, () => setList(false))
  useEffect(() => { load() }, [session.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const forms = list || []
  const walkup = session.mode !== 'private'
  const card = !booth.loading && (booth.any || booth.sent.length > 0)
  // From the booth's menu: choose the gallery, if there is none yet.
  const asked = params.get('send') === '1' && !booth.loading
  useEffect(() => {
    if (!asked) return
    setParams(p => { p.delete('send'); return p }, { replace: true })
    if (!booth.sent.length) setSending(true)
  }, [asked]) // eslint-disable-line react-hooks/exhaustive-deps

  const nameOf = id => questionnaires.find(q => q.questionnaire_id === id)?.questionnaire_templates?.name
  const names = [...new Set(forms.map(s => nameOf(s.questionnaire_id) || 'Other'))]
  // Several questionnaires: one after the other, in the session's order.
  const place = s => { const i = questionnaires.findIndex(q => q.questionnaire_id === s.questionnaire_id); return i < 0 ? questionnaires.length : i }
  const q = query.trim().toLowerCase()
  const found = forms.filter(s => !q || searchText(s).includes(q))
  if (names.length > 1) found.sort((a, b) => place(a) - place(b))
  const pages = Math.ceil(found.length / PAGE), at = Math.min(page, Math.max(0, pages - 1)), shown = found.slice(at * PAGE, (at + 1) * PAGE)
  const openAt = found.findIndex(s => s.id === openId), open = openAt >= 0 ? found[openAt] : null
  const step = i => { const s = found[i]; return s && (() => { setOpenId(s.id); setPage(Math.floor(i / PAGE)) }) }

  const people = new Map(booth.sent.flatMap(d => d.people.map(p => [p.submission_id, p])))
  const cols = { picked: booth.any, order: booth.all.some(b => b.order_number), email: people.size > 0 }
  const grid = { display: 'grid', gridTemplateColumns: ['minmax(0, 1.5fr)', cols.picked && '200px', cols.order && '140px', cols.email && '120px', '150px', '18px'].filter(Boolean).join(' '), columnGap: 16, alignItems: 'center' }
  const mail = s => { const p = people.get(s.id); return !p || (!p.sent_at && !p.images.length) ? null : p.sent_at ? <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--success)' }}><Check size={15} />Sent</span> : p.send_error ? <span style={{ color: 'var(--danger)' }}>Couldn&rsquo;t be sent</span> : <span style={muted}>Not yet</span> }
  const order = s => { const b = booth.of(s.id), t = b && booth.totals.get(b.invoice_id); return b?.order_number ? `Order ${b.order_number}${t ? (t.paid ? ', paid' : ', not paid') : ''}` : null }

  const search = <input value={query} onChange={e => { setQuery(e.target.value); setPage(0) }} placeholder="Search names and answers" aria-label="Search submissions" className="text-sm rounded-lg px-3 py-2" style={{ width: phone ? '100%' : 220, background: 'var(--surface)', border: '1px solid var(--border-strong)', color: 'var(--text)' }} />

  function save() {
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(toRows(forms)), 'Submissions')
    XLSX.writeFile(book, `${session.name} Submissions.xlsx`)
  }

  function row(s, i) {
    const c = contact(s), head = names.length > 1 && (i === 0 || place(shown[i - 1]) !== place(s))
    const who = (
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2"><span className="text-sm font-semibold truncate">{c.name || c.email || c.other}</span>{s.under_18 && chip('rgba(245,158,11,0.15)', 'Under 18')}{s.client_id && chip('rgba(var(--tint-green, 16,185,129),0.12)', 'Client', 'var(--ink-green, #047857)')}</span>
        {c.name && c.email && <span className="block text-sm truncate" style={muted}>{c.email}</span>}
      </span>
    )
    return (
      <div key={s.id} style={{ borderTop: '1px solid var(--border)' }}>
        {head && <div className="px-5 py-2 text-sm font-semibold" style={{ background: 'var(--surface-raised)', borderBottom: '1px solid var(--border)' }}>{nameOf(s.questionnaire_id) || 'Other'}</div>}
        <button type="button" onClick={() => setOpenId(s.id)} data-testid="submission-row" className="fv-submission w-full text-left text-sm px-5" style={{ ...(phone ? { display: 'flex', gap: 12, alignItems: 'center' } : grid), minHeight: 56, paddingTop: 9, paddingBottom: 9, border: 'none', color: 'var(--text)' }}>
          {phone ? <><span className="flex-1 min-w-0 flex flex-col gap-1">{who}<span className="flex flex-wrap items-center gap-x-3 gap-y-1" style={muted}>{when(s.submitted_at)}{order(s) && <span>{order(s)}</span>}{mail(s)}</span></span><PickStrip pick={booth.of(s.id)} copies={booth.copies} /></>
            : <>{who}{cols.picked && <span>{booth.of(s.id) ? <PickStrip pick={booth.of(s.id)} copies={booth.copies} /> : <span style={muted}>None picked</span>}</span>}{cols.order && <span>{order(s) || <span style={muted}>No order</span>}</span>}{cols.email && <span>{mail(s) || <span style={muted}>No photos yet</span>}</span>}<span style={muted}>{when(s.submitted_at)}</span></>}
          <ChevronRight size={16} style={muted} />
        </button>
      </div>
    )
  }

  return (
    <>
      <style>{'.fv-submission { background: none } .fv-submission:hover { background: var(--surface-raised) }'}</style>
      {card && <BoothCard booth={booth} forms={forms} onChoose={() => setSending(true)} />}
      <UnfinishedPicks open={booth.open} copies={booth.copies} />
      <SessionSection id="session-submissions" icon={Inbox} title={`Submissions${forms.length ? ` (${forms.length})` : ''}`} summary="Who filled out a form" testId="session-submissions" startOpen
        action={forms.length > 0 && (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {!phone && search}
            {walkup && !card && <Button variant="secondary" onClick={() => setSending(true)}><Send size={14} /><span data-testid="submissions-send">Send photos</span></Button>}
            <Button variant="secondary" onClick={save}><Download size={14} /><span data-testid="submissions-export">Export to Excel</span></Button>
          </div>
        )}>
        {list === null ? <div className="flex items-center justify-center py-8"><div className="w-4 h-4 border-2 rounded-full animate-spin" style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} /></div>
          : list === false ? <div role="alert" className="px-5 py-5 text-sm flex items-center gap-3" style={{ color: 'var(--danger)' }}>The submissions couldn&rsquo;t be loaded.<Button size="sm" variant="secondary" onClick={() => { setList(null); load() }}>Try again</Button></div>
            : !forms.length ? <div className="px-5 py-6 text-center text-sm" style={muted}><Users size={24} className="mx-auto mb-2" /><p style={{ margin: 0 }}>No submissions yet.</p><p style={{ margin: '4px 0 0' }}>Share the form link to start collecting responses.</p></div>
              : <>
                {phone && <div className="px-5 py-3">{search}</div>}
                {!phone && shown.length > 0 && <div className="px-5 py-2 text-[13px] font-medium" style={{ ...grid, ...muted }}><span>Name</span>{cols.picked && <span>Picked</span>}{cols.order && <span>Order</span>}{cols.email && <span>Email</span>}<span>Filled out</span></div>}
                {shown.length ? shown.map(row) : <p className="px-5 py-5 text-sm text-center" style={{ ...muted, margin: 0 }}>No submissions match your search.</p>}
                {pages > 1 && <div className="flex items-center justify-between gap-3 px-5 py-3 text-sm" style={{ borderTop: '1px solid var(--border)' }}><span style={muted}>{at * PAGE + 1} to {Math.min((at + 1) * PAGE, found.length)} of {found.length}</span><span className="flex gap-2"><Button size="sm" variant="secondary" disabled={at === 0} onClick={() => setPage(at - 1)}>Back</Button><Button size="sm" variant="secondary" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>Next</Button></span></div>}
              </>}
        {open && <SubmissionPanel submission={open} booth={booth} session={session} clients={clients} formName={names.length > 1 ? nameOf(open.questionnaire_id) : null}
          onStep={[step(openAt - 1), step(openAt + 1)]} onClose={() => setOpenId(null)}
          onLinked={(id, client) => setList(l => l.map(s => (s.id === id ? { ...s, client_id: client } : s)))} onDeleted={id => { setList(l => l.filter(s => s.id !== id)); setOpenId(null) }} />}
      </SessionSection>
      {sending && <SendPhotos session={{ id: session.id, linked: galleries }} onClose={() => setSending(false)} />}
    </>
  )
}
