import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Check, ChevronRight, Plus, User } from 'lucide-react'
import Button from '../ui/Button.jsx'
import ClientAvatarCircle from '../ui/ClientAvatarCircle.jsx'
import PageHeader from '../ui/PageHeader.jsx'
import UnderlineTabs from '../ui/UnderlineTabs.jsx'
import { PickStrip } from '../sessions/BoothPicks.jsx'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import { longDay, monthOf } from '../../utils/clientPageApi.js'
import { price } from '../../utils/orderApi.js'
import { getPickCopies } from '../../utils/photoPeopleApi.js'
import './clients.css'

// The Clients list in the New UI: what is coming up with each client and what
// they owe. People who only ever ordered at a booth have their own tab.

const PAGE = 50
const muted = { color: 'var(--text-secondary)' }
const NONE = { galleries: 0, owes: 0, spent: 0 }
const nameOf = c => `${c.first_name || ''} ${c.last_name || ''}`.trim() || c.email || 'No name'
const byName = (a, b) => `${a.last_name || ''} ${a.first_name || ''}`.localeCompare(`${b.last_name || ''} ${b.first_name || ''}`)
const byNew = (a, b) => new Date(b.created_at) - new Date(a.created_at)
const SORTS = {
  name_asc: ['Name: A → Z', byName], name_desc: ['Name: Z → A', (a, b) => byName(b, a)],
  next: ['Next session', (a, b) => (a.d.next?.date || '9999').localeCompare(b.d.next?.date || '9999') || byName(a, b)],
  owes: ['Owes most', (a, b) => b.d.owes - a.d.owes || byName(a, b)],
  created_desc: ['Recently added', byNew], created_asc: ['Oldest added', (a, b) => byNew(b, a)],
}
const BOOTH_SORTS = {
  latest: ['Latest order', (a, b) => (b.d.event_at || '').localeCompare(a.d.event_at || '')],
  spent: ['Spent most', (a, b) => b.d.spent - a.d.spent || byName(a, b)],
  name_asc: SORTS.name_asc, name_desc: SORTS.name_desc,
}
const options = sorts => Object.entries(sorts).map(([value, [label]]) => ({ value, label }))

const Sent = () => <span className="inline-flex items-center gap-1.5 shrink-0" style={{ color: 'var(--success)' }}><Check size={15} />Sent</span>

// loading, error and the list itself come from the page, which also keeps them fresh.
// details: null while they load or when they couldn't be loaded
export default function ClientList({ clients, details, detailsFailed, loading, error, onRetry, onNew }) {
  const navigate = useNavigate()
  const phone = useMediaQuery('(max-width: 767px)')
  const [params, setParams] = useSearchParams()
  const booth = params.get('tab') === 'booth'
  const [query, setQuery] = useState('')
  const [tags, setTags] = useState([])
  const [owing, setOwing] = useState(null)
  const [sort, setSort] = useState('name_asc')
  const [boothSort, setBoothSort] = useState('latest')
  const [page, setPage] = useState(0)
  const [copies, setCopies] = useState(new Map())

  const all = clients.map(c => ({ ...c, d: details?.get(c.id) || NONE }))
  const groups = [all.filter(c => !c.d.booth), all.filter(c => c.d.booth)]
  const list = groups[booth ? 1 : 0]
  const allTags = [...new Set(groups[0].flatMap(c => c.tags || []))].sort()
  const q = query.trim().toLowerCase().replace(/^@/, ''), digits = q.replace(/\D/g, '')
  const found = list.filter(c => {
    if (q && ![nameOf(c), c.email, c.d.event, ...(c.tags || []), ...(c.socials || []).map(s => s.name)].some(t => t?.toLowerCase().includes(q)) && !(digits.length > 2 && c.phone?.replace(/\D/g, '').includes(digits))) return false
    return booth || (tags.every(t => c.tags?.includes(t)) && (!owing || c.d.owes > 0))
  }).sort((booth ? BOOTH_SORTS[boothSort] : SORTS[sort])[1])
  const pages = Math.ceil(found.length / PAGE), at = Math.min(page, Math.max(0, pages - 1)), shown = found.slice(at * PAGE, (at + 1) * PAGE)

  // The small copies of their picks, for the people on screen.
  const wanted = booth ? shown.map(c => c.d.pick?.id).filter(Boolean).join() : ''
  useEffect(() => {
    if (!wanted) return undefined
    let gone = false
    getPickCopies(wanted.split(',')).then(m => { if (!gone) setCopies(m) }, () => {})
    return () => { gone = true }
  }, [wanted])

  const clear = () => { setQuery(''); setTags([]); setOwing(null); setPage(0) }
  const open = tab => { clear(); setParams(tab === 'booth' ? { tab } : {}, { replace: true }) }
  const change = set => v => { set(v); setPage(0) }
  const debtors = groups[0].filter(c => c.d.owes > 0), owed = debtors.reduce((n, c) => n + Number(c.d.owes), 0)
  const subtitle = loading ? undefined : booth ? 'People who only ordered at an event'
    : debtors.length ? `${debtors.length === 1 ? '1 client owes' : `${debtors.length} clients owe`} ${price(owed)}${debtors.length > 1 ? ' together' : ''}`
      : `${groups[0].length} ${groups[0].length === 1 ? 'client' : 'clients'}`
  const tabs = groups[1].length > 0 || booth ? (
    <UnderlineTabs label="Clients" active={booth ? 'booth' : 'clients'} onChange={open} tabs={[{ id: 'clients', label: `Clients ${groups[0].length}` }, { id: 'booth', label: `Booth buyers ${groups[1].length}` }]} />
  ) : undefined

  const who = c => (
    <span className="flex items-center gap-3 min-w-0">
      <ClientAvatarCircle client={c} size={40} soft />
      <span className="min-w-0">
        <span className="flex items-baseline gap-2 min-w-0"><b className="font-semibold truncate">{nameOf(c)}</b>{!phone && c.pronouns && c.pronouns !== 'Prefer not to say' && <span className="hidden lg:inline shrink-0" style={muted}>{c.pronouns}</span>}</span>
        {!phone && c.email && <span className="block truncate" style={muted}>{c.email}</span>}
      </span>
    </span>
  )
  const session = d => (d.next ? [d.next.name, longDay(d.next.date)] : d.last ? [d.last.name, d.last.date ? `Last one, ${monthOf(d.last.date)}` : 'No date'] : null)
  const owes = d => <b className="font-semibold shrink-0" style={{ color: d.overdue ? 'var(--danger)' : 'var(--cl-owes)' }}>{price(d.owes)}</b>
  const picked = d => (d.pick ? <PickStrip pick={d.pick} copies={copies} /> : <span style={muted}>None picked</span>)

  function cells(c) {
    const { d } = c, s = session(d)
    if (phone) {
      const line = booth ? [d.event, d.spent > 0 && price(d.spent)].filter(Boolean).join(', ') : s ? (d.next ? `${s[1]}, ${s[0]}` : d.last.date ? `Last session ${monthOf(d.last.date)}` : s[0]) : details ? 'No session yet' : c.email
      return (
        <>
          <ClientAvatarCircle client={c} size={44} soft />
          <span className="flex-1 min-w-0"><b className="block text-base font-semibold truncate" style={{ lineHeight: 1.4 }}>{nameOf(c)}</b><span className="block truncate" style={muted}>{line}</span></span>
          {booth && !(d.owes > 0) ? (d.sent_at ? <Sent /> : d.in_gallery && <span className="shrink-0" style={muted}>Not sent</span>) : d.owes > 0 && <b className="font-semibold shrink-0" style={{ color: d.overdue ? 'var(--danger)' : 'var(--cl-owes)' }}>Owes {price(d.owes)}</b>}
        </>
      )
    }
    if (booth) return <>{who(c)}<span className="truncate">{d.event}</span><span>{picked(d)}</span><span>{d.owes > 0 ? <span style={{ color: 'var(--cl-owes)', fontWeight: 600 }}>Owes {price(d.owes)}</span> : price(d.spent)}</span><span>{d.sent_at ? <Sent /> : <span style={muted}>{d.in_gallery ? 'Not yet' : 'No photos yet'}</span>}</span></>
    return (
      <>
        {who(c)}
        <span className="min-w-0">{s ? <><span className="block truncate">{s[0]}</span><span className="block truncate" style={muted}>{s[1]}</span></> : details && <span style={muted}>None yet</span>}</span>
        <span>{d.galleries || (details && <span style={muted}>None</span>)}</span>
        <span>{d.owes > 0 ? owes(d) : details && <span style={muted}>Nothing</span>}</span>
        <span className="flex flex-wrap gap-1.5">{(c.tags || []).slice(0, 3).map(t => <span key={t} className="text-[13px] px-2 py-0.5 rounded-md" style={{ background: 'var(--surface-raised)' }}>{t}</span>)}{c.tags?.length > 3 && <span style={muted}>+{c.tags.length - 3}</span>}</span>
      </>
    )
  }

  const some = loading || clients.length > 0
  return (
    <div className="space-y-5 fv-clients" data-testid="client-list">
      <PageHeader title="Clients" subtitle={subtitle} tabs={tabs}
        search={some ? { value: query, onChange: change(setQuery), placeholder: booth ? 'Search names, emails and events' : 'Search names, emails, phone numbers and tags' } : undefined}
        filterSections={some ? (booth ? [{ key: 'sort', label: 'Sort by', type: 'sort', value: boothSort, onChange: change(setBoothSort), options: options(BOOTH_SORTS) }] : [
          ...(allTags.length ? [{ key: 'tags', label: 'Tags', type: 'multiSelect', value: tags, onChange: change(setTags), options: allTags.map(t => ({ value: t, label: t })) }] : []),
          { key: 'owes', label: 'Payment', type: 'select', value: owing, onChange: change(setOwing), options: [{ value: 'owes', label: 'Owes you money' }] },
          { key: 'sort', label: 'Sort by', type: 'sort', value: sort, onChange: change(setSort), options: options(SORTS) },
        ]) : undefined}
        onClearAllFilters={clear}
        primaryAction={{ label: 'New client', icon: Plus, onClick: onNew }} />

      {loading ? <div className="flex justify-center py-24"><div className="w-5 h-5 border-2 rounded-full animate-spin" style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} /></div>
        : error ? <div role="alert" className="flex flex-wrap items-center gap-3 px-4 py-3 rounded-xl text-sm" style={{ background: 'var(--danger-subtle)', color: 'var(--danger)' }}>Your clients couldn&rsquo;t be loaded. Check your connection.<Button size="sm" variant="secondary" onClick={onRetry}>Try again</Button></div>
          : !clients.length ? (
            <div className="flex flex-col items-center py-24 text-center">
              <User size={26} style={{ color: 'var(--text-muted)' }} />
              <h2 className="font-medium mt-4 mb-1" style={{ color: 'var(--text)' }}>No clients yet</h2>
              <p className="text-sm mb-6" style={muted}>Add your first client to get started</p>
              <Button onClick={onNew}><Plus size={15} />New client</Button>
            </div>
          ) : (
            <>
              {detailsFailed && !details && <p role="alert" className="text-sm" style={{ margin: 0, color: 'var(--danger)' }}>Sessions and payments couldn&rsquo;t be loaded, so this shows names only.</p>}
              {shown.length ? (
                <section className="rounded-2xl overflow-hidden" style={{ border: '1px solid var(--border)', background: 'var(--surface)' }}>
                  {!phone && <div className={`fv-client-row ${booth ? 'booth' : ''} text-[13px] font-medium px-5 py-2`} style={muted}>{(booth ? ['Name', 'Event', 'Picked', 'Spent', 'Photos'] : ['Name', 'Session', 'Galleries', 'Owes', 'Tags']).map(h => <span key={h}>{h}</span>)}</div>}
                  {shown.map((c, i) => (
                    <button key={c.id} type="button" data-testid="client-row" onClick={() => navigate(`/clients/${c.id}`)}
                      className={`${phone ? 'flex items-center gap-3 px-4' : `fv-client-row ${booth ? 'booth' : ''} px-5`} fv-client w-full text-left text-sm`}
                      style={{ minHeight: phone ? 68 : 62, paddingTop: 10, paddingBottom: 10, borderTop: phone && !i ? 'none' : undefined }}>
                      {cells(c)}
                      <ChevronRight size={16} className="shrink-0" style={{ color: 'var(--text-muted)' }} />
                    </button>
                  ))}
                  {pages > 1 && <div className="flex items-center justify-between gap-3 px-5 py-3 text-sm" style={{ borderTop: '1px solid var(--border)' }}><span style={muted}>{at * PAGE + 1} to {Math.min((at + 1) * PAGE, found.length)} of {found.length}</span><span className="flex gap-2"><Button size="sm" variant="secondary" disabled={at === 0} onClick={() => setPage(at - 1)}>Back</Button><Button size="sm" variant="secondary" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>Next</Button></span></div>}
                </section>
              ) : (
                <div className="py-12 text-center text-sm" style={muted}>
                  <p style={{ margin: '0 0 8px' }}>{list.length ? 'No one matches your search.' : booth ? 'No booth buyers.' : 'Everyone here is a booth buyer so far.'}</p>
                  {list.length > 0 && <button type="button" onClick={clear} className="font-medium" style={{ color: 'var(--accent-ink, var(--accent))', background: 'none', border: 'none' }}>Clear filters</button>}
                </div>
              )}
              {booth && shown.length > 0 && <p className="text-sm" style={{ ...muted, margin: 0 }}>People move to Clients automatically once you book a session with them, share a gallery or send an invoice. You can also move them from their page.</p>}
            </>
          )}
    </div>
  )
}
