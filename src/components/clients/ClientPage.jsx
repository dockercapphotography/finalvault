import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Check, ChevronRight, Copy, FolderPlus, Image, Images, Link2, Mail, MapPin, MessageCircle, MoreHorizontal, Pencil, Phone, Plus, Trash2, UserCheck, X } from 'lucide-react'
import Button from '../ui/Button.jsx'
import PageBreadcrumb from '../ui/PageBreadcrumb.jsx'
import PortalMenu from '../ui/PortalMenu.jsx'
import SidePanel from '../ui/SidePanel.jsx'
import { IconButton } from '../tools/controls.jsx'
import { GeneralMessages, useGeneralConversation } from '../messages/ClientMessagesCard.jsx'
import { PickDetails } from '../sessions/BoothPicks.jsx'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import { getClientEvents, getClientInvoices, isBoothBuyer, longDay, monthOf, moveToClients } from '../../utils/clientPageApi.js'
import { financialStatus } from '../../utils/financialsApi.js'
import { formatPhone } from '../../utils/formatters.js'
import { price } from '../../utils/orderApi.js'
import { getPickCopies } from '../../utils/photoPeopleApi.js'
import { REVIEW_PILLS, reviewState } from '../../utils/reviewApi.js'
import { getStatusConfig } from '../../utils/sessionApi.js'
import SocialLinks from './SocialLinks.jsx'
import SocialIcon from '../ui/SocialIcon.jsx'
import { updateClient } from '../../utils/crmApi.js'
import { platformOf, shownName } from '../../utils/socials.js'
import { copyText, usePortalUrl } from './portal.js'
import './clients.css'

// One client in the New UI: the work on the left, who they are on the right.
// On a phone it is one column, with the contact details last.

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL
const muted = { color: 'var(--text-secondary)' }
const line = '1px solid var(--border)'
const TONES = { good: ['var(--ink-green, #047857)', 'rgba(var(--tint-green, 16,185,129),0.12)'], wait: ['var(--ink-amber, #92400e)', 'rgba(245,158,11,0.18)'], bad: ['var(--ink-red, #b91c1c)', 'rgba(239,68,68,0.12)'], plain: ['var(--text)', 'var(--surface-raised)'], accent: ['var(--ink-indigo, #4338ca)', 'rgba(var(--tint, 99,102,241),0.12)'] }
const Tag = ({ tone = 'plain', children }) => <span className="text-[13px] font-medium px-2 py-0.5 rounded-md whitespace-nowrap" style={{ color: TONES[tone][0], background: TONES[tone][1] }}>{children}</span>
const when = s => (!s.session_date ? 'No date yet' : longDay(s.session_date) + (s.start_time ? `, ${new Date(`2000-01-01T${s.start_time}`).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : ''))
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const CONTRACTS = { draft: ['Draft'], sent: [null, 'wait'], pending_photographer: ['Waiting for you', 'wait'], signed: ['Signed', 'good'], void: ['Void'] }
const SESSION_TONES = { booked: 'accent', completed: 'good', delivered: 'good' }
const MONEY_TONES = { overdue: 'bad', unpaid: 'wait', partial: 'wait', paid: 'good' }

function Card({ id, title, count: n, action, children }) {
  return (
    <section data-testid={`client-${id}`} className="rounded-2xl overflow-hidden" style={{ border: line, background: 'var(--surface)', color: 'var(--text)' }}>
      <div className="flex items-center gap-2 pl-4 md:pl-5 pr-2 py-2.5" style={{ minHeight: 56 }}>
        <h2 className="text-[15px] font-semibold flex-1" style={{ margin: 0 }}>{title}{n != null && n !== '' && <> <span className="font-normal whitespace-nowrap" style={muted}>{n}</span></>}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}
const linkStyle = { minHeight: 40, color: 'var(--accent-ink, var(--accent))', background: 'none', border: 'none', textDecoration: 'none', cursor: 'pointer' }
const linkClass = 'inline-flex items-center gap-1.5 px-3 text-sm font-medium rounded-lg'
const Action = ({ icon: Icon, children, ...rest }) => <button type="button" className={linkClass} style={linkStyle} {...rest}><Icon size={15} />{children}</button>
const Empty = ({ children }) => <p className="px-4 md:px-5 pb-4 text-sm" style={{ ...muted, margin: 0 }}>{children}</p>

function Row({ to, title, sub, children }) {
  return (
    <Link to={to} className="fv-client flex items-center gap-3 px-4 md:px-5 py-2.5 text-sm" style={{ textDecoration: 'none', minHeight: 62 }}>
      <span className="flex-1 min-w-0"><b className="block font-semibold truncate">{title}</b><span className="block" style={muted}>{sub}</span></span>
      <span className="flex flex-col items-end md:flex-row md:items-center gap-1 md:gap-2 shrink-0">{children}</span>
      <ChevronRight size={16} className="shrink-0" style={{ color: 'var(--text-muted)' }} />
    </Link>
  )
}

function Gallery({ gallery: g, onRemove }) {
  const key = g.cover_r2_key || g.gallery_images?.preview_r2_key
  const off = !g.is_active ? 'Inactive' : g.expires_at && new Date(g.expires_at) < new Date() ? 'Expired' : null
  return (
    <div className="relative min-w-0" data-testid="client-gallery">
      <Link to={`/galleries/${g.id}`} className="block text-sm" style={{ textDecoration: 'none', color: 'var(--text)' }}>
        <span className="flex items-center justify-center rounded-xl overflow-hidden" style={{ height: 118, background: 'var(--surface-raised)' }}>
          {key ? <img src={`${WORKER_URL}/preview/${encodeURIComponent(key)}?share_token=${g.share_token}${off ? '&allow_expired=1' : ''}`} alt="" className="w-full h-full object-cover block" style={{ objectPosition: '50% 20%', filter: off ? 'grayscale(1)' : undefined }} /> : <Image size={22} style={{ color: 'var(--text-muted)' }} />}
        </span>
        <b className="block font-semibold truncate mt-2">{g.title}</b>
        <span className="block" style={muted}>{[longDay(g.event_date || g.created_at), off].filter(Boolean).join(', ')}</span>
      </Link>
      <span className="absolute top-1.5 right-1.5">
        <PortalMenu mobileList width={210} triggerLabel={`More for ${g.title}`} triggerClassName="flex items-center justify-center rounded-lg" triggerStyle={{ width: 32, height: 32, background: 'rgba(0,0,0,0.55)', color: '#fff', cursor: 'pointer' }} trigger={<MoreHorizontal size={16} />}
          items={[{ label: 'Remove from client', icon: <X size={14} />, onClick: () => onRemove(g.id) }]} />
      </span>
    </div>
  )
}

// A booth buyer's event: what they picked, bought and got.
function EventCard({ event, orders, copies }) {
  const p = event.photos
  return (
    <Card id="event" title={event.name} count={longDay(event.sessions?.session_date || event.submitted_at)} action={<Link to={`/sessions/${event.session_id}`} className={linkClass} style={linkStyle}>Open the session</Link>}>
      {event.pick && <div className="px-4 md:px-5 pb-4"><PickDetails pick={event.pick} copies={copies} /></div>}
      {orders.map(i => <InvoiceRow key={i.id} invoice={i} />)}
      {p && p.count > 0 && (
        <div className="flex items-center gap-3 px-4 md:px-5 py-2.5 text-sm" style={{ borderTop: line, minHeight: 62 }}>
          <span className="flex-1"><b className="block font-semibold">Edited photos</b><span style={muted}>{p.sent_at ? `${count(p.count, 'photo')} emailed ${longDay(p.sent_at)}` : `${count(p.count, 'photo')} in the gallery`}</span></span>
          {p.opened_at ? <Tag tone="good">Opened</Tag> : p.sent_at ? <Tag>Not opened yet</Tag> : <Tag tone="wait">Not sent</Tag>}
        </div>
      )}
    </Card>
  )
}

function InvoiceRow({ invoice: i }) {
  const s = financialStatus(i), due = i.status === 'sent' && i.balance_due > 0
  const sub = [i.order?.event || i.session_name, due && i.next_due_date ? `due ${longDay(i.next_due_date)}` : longDay(i.created_at)].filter(Boolean).join(', ')
  return <Row to={`/invoices/${i.id}`} title={i.title} sub={sub.charAt(0).toUpperCase() + sub.slice(1)}><Tag tone={MONEY_TONES[s.key]}>{s.label}</Tag><b className="font-semibold order-first md:order-none text-right" style={{ minWidth: 56 }}>{price(i.total)}</b></Row>
}

// An email or phone number stays on one line: the copy button has all of it.
function Detail({ icon: Icon, value, href, copy }) {
  const [done, setDone] = useState(false)
  return (
    <div className="flex items-center gap-3 text-sm" style={{ minHeight: 40 }}>
      <Icon size={16} className="shrink-0" style={{ color: 'var(--text-muted)' }} />
      {href ? <a href={href} title={value} className="flex-1 min-w-0 py-2.5 truncate" style={{ color: 'var(--text)', textDecoration: 'none' }}>{value}</a> : <span className="flex-1 min-w-0" style={{ overflowWrap: 'anywhere' }}>{value}</span>}
      <IconButton icon={done ? Check : Copy} iconSize={15} label={`Copy ${copy}`} style={{ color: done ? 'var(--success)' : 'var(--text-muted)' }} onClick={() => copyText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 2000) })} />
    </div>
  )
}

// A form gave another name than the one saved for that platform (sql/203).
function SocialAsk({ ask, onUse, onKeep }) {
  const label = platformOf(ask.platform)?.label || ask.platform
  return (
    <div className="px-4 md:px-5 py-3.5 text-sm" data-testid="social-ask" style={{ borderTop: line, background: 'var(--warning-subtle)' }}>
      <b className="block font-semibold">A different {label} on {ask.event ? `the ${ask.event} form` : 'a form'}</b>
      <span className="flex items-center gap-2 mt-1 mb-2.5 min-w-0"><SocialIcon platform={ask.platform} size={15} className="shrink-0" /><span className="truncate">{shownName(ask)}</span></span>
      <div className="flex flex-wrap gap-2"><Button variant="secondary" onClick={onUse}>Use this one</Button><Button variant="ghost" onClick={onKeep}>Keep the old one</Button></div>
    </div>
  )
}

// avatar, portal: drawn by the page, which has the parts for them
export default function ClientPage({ client, galleries, sessions, contracts, reviews, avatar, portal, onClient, onEdit, onDelete, onAttachGallery, onUnlinkGallery, onContract, onToast }) {
  const navigate = useNavigate()
  const phone = useMediaQuery('(max-width: 767px)')
  const [more, setMore] = useState(null) // { invoices, events }, null while loading
  const [failed, setFailed] = useState(false)
  const [copies, setCopies] = useState(new Map())
  const [chat, setChat] = useState(false)
  const general = useGeneralConversation(client)
  const link = usePortalUrl(client, onClient)
  const first = client.first_name || 'This client', name = `${client.first_name || ''} ${client.last_name || ''}`.trim()

  useEffect(() => {
    let gone = false
    setMore(null)
    setFailed(false)
    Promise.all([getClientInvoices(client.id), getClientEvents(client.id)]).then(([invoices, events]) => {
      if (gone) return
      setMore({ invoices, events })
      const picks = events.map(e => e.pick?.id).filter(Boolean)
      if (picks.length) getPickCopies(picks).then(m => { if (!gone) setCopies(m) }, () => {})
    }, err => { console.error(err); if (!gone) setFailed(true) })
    return () => { gone = true }
  }, [client.id])

  const invoices = more?.invoices || [], events = more?.events || []
  const buyer = !!more && isBoothBuyer({ client, invoices, sessions, galleries, contracts })
  const open = invoices.filter(i => i.status === 'sent' && i.balance_due > 0), owes = open.reduce((n, i) => n + i.balance_due, 0)
  const total = invoices.filter(i => i.status === 'sent').reduce((n, i) => n + i.total, 0)
  const soonest = [...open].filter(i => i.next_due_date).sort((a, b) => a.next_due_date.localeCompare(b.next_due_date))[0] || open[0]
  const toSign = new Set(contracts.filter(c => c.status === 'sent').map(c => c.session_id))
  const own = new Set(sessions.map(s => s.id))
  // Their own sessions and the events they came to, newest first.
  const visits = [
    ...sessions.map(s => ({ key: s.id, at: s.session_date || s.created_at, s })),
    ...events.filter(e => !own.has(e.session_id)).map(e => ({ key: e.id, at: e.sessions?.session_date || e.submitted_at, e })),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)))
  const address = [client.address, [client.city, [client.state, client.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join(', ')

  const socials = client.socials || [], asks = client.social_asks || []
  function answerAsk(ask, use) {
    const same = s => s.platform === ask.platform
    const fields = { social_asks: asks.filter(a => (use ? !same(a) : a !== ask)), ...(use && { socials: socials.some(same) ? socials.flatMap((s, i) => (!same(s) ? [s] : i === socials.findIndex(same) ? [{ platform: ask.platform, name: ask.name }] : [])) : [...socials, { platform: ask.platform, name: ask.name }] }) }
    updateClient(client.id, { socials: fields.socials, socialAsks: fields.social_asks }).then(() => onClient(fields), () => onToast({ message: 'That didn’t save. Try again.', type: 'error' }))
  }

  // On a phone the conversation has its own screen, made for typing there.
  const message = () => (phone && general.conv ? navigate(`/messages/${general.conv.id}`) : setChat(true))
  const newSession = () => navigate(`/sessions?new=${client.id}`)
  const copyPortal = () => link.copy().then(made => onToast({ message: made ? 'Portal link created and copied' : 'Portal link copied', type: 'success' }), e => onToast({ message: e.message || 'That didn’t work. Try again.', type: 'error' }))
  const move = () => moveToClients(client.id).then(() => { onClient({ moved_to_clients: true }); onToast({ message: `${first} is under Clients now`, type: 'success' }) }, () => onToast({ message: 'That didn’t save. Try again.', type: 'error' }))

  const menu = (
    <PortalMenu mobileList width={210} triggerLabel="More" triggerTestId="client-more" triggerClassName="flex items-center justify-center rounded-lg shrink-0" triggerStyle={{ width: phone ? 44 : 38, height: phone ? 44 : 38, background: 'var(--surface)', border: '1px solid var(--border-strong)', color: 'var(--text)', cursor: 'pointer' }} trigger={<MoreHorizontal size={17} />}
      items={[
        { label: 'Edit client', icon: <Pencil size={14} />, onClick: onEdit },
        ...(buyer ? [{ label: 'Move to Clients', icon: <UserCheck size={14} />, onClick: move }] : []),
        { type: 'divider' },
        { label: 'Delete client', icon: <Trash2 size={14} />, danger: true, confirm: { title: `Delete ${name || 'this client'}?`, message: 'This can’t be undone. Their galleries, invoices and contracts stay.', confirmLabel: 'Delete', onConfirm: onDelete } },
      ]} />
  )
  const unread = general.unread > 0 && <span className="text-[11px] font-bold rounded-full px-1.5" style={{ background: 'var(--fill-red, #fee2e2)', color: 'var(--ink-red, #b91c1c)' }}>{general.unread} new</span>
  const quick = (Icon, label, props) => {
    const T = props.href ? 'a' : 'button'
    return <T key={label} {...(props.href ? {} : { type: 'button' })} {...props} className="relative flex flex-col items-center justify-center gap-1 text-[13px] font-medium rounded-xl" style={{ flex: 1, height: 60, border: line, background: 'var(--surface)', color: 'var(--text)', textDecoration: 'none' }}><Icon size={18} />{label}{label === 'Message' && general.unread > 0 && <span className="absolute -top-1.5 -right-1">{unread}</span>}</T>
  }

  return (
    <div className="fv-clients space-y-4" data-testid="client-page">
      <PageBreadcrumb crumbs={[{ label: buyer ? 'Booth buyers' : 'Clients', to: buyer ? '/clients?tab=booth' : '/clients' }, { label: name }]} />

      <header className="flex items-center gap-3 md:gap-4">
        {avatar(phone ? 56 : 64)}
        <div className="flex-1 min-w-0" style={{ color: 'var(--text)' }}>
          <h1 className="text-xl md:text-[22px] font-semibold" style={{ margin: 0, lineHeight: 1.3, overflowWrap: 'anywhere' }}>{name}{client.pronouns && client.pronouns !== 'Prefer not to say' && <span className="text-sm font-normal ml-2" style={muted}>{client.pronouns}</span>}</h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-sm" style={muted}>
            {client.tags?.map(t => <Tag key={t}>{t}</Tag>)}
            {client.created_at && <span>{buyer ? `First bought ${longDay(client.created_at)}` : `Added ${monthOf(client.created_at)}`}</span>}
          </div>
        </div>
        {!phone && <><Button variant="secondary" onClick={message}><MessageCircle size={15} />Message{unread}</Button><Button variant={buyer ? 'secondary' : 'primary'} onClick={newSession}><Plus size={15} />New session</Button></>}
        {menu}
      </header>

      {phone && <div className="flex gap-2">
        {quick(MessageCircle, 'Message', { onClick: message })}
        {client.phone && quick(Phone, 'Call', { href: `tel:${client.phone}` })}
        {client.email && quick(Mail, 'Email', { href: `mailto:${client.email}` })}
        {quick(Link2, 'Portal link', { onClick: copyPortal })}
      </div>}

      {owes > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl text-sm pl-4 md:pl-5 pr-3 py-2.5" data-testid="client-owes" style={{ background: 'var(--warning-subtle)', border: '1px solid var(--line-amber, var(--warning))', color: 'var(--text)' }}>
          <span className="flex-1" style={{ minWidth: 180 }}><b className="font-semibold">{first} owes {price(owes)}.</b> {open.length > 1 ? `${open.length} invoices aren’t paid yet.` : `${soonest.title} ${soonest.is_overdue ? 'was' : 'is'} ${soonest.next_due_date ? `due ${longDay(soonest.next_due_date)}` : 'not paid yet'}.`.replace('was not paid', 'is not paid')}</span>
          <Button variant="secondary" onClick={() => (open.length > 1 ? document.querySelector('[data-testid=client-invoices]')?.scrollIntoView({ behavior: 'smooth' }) : navigate(`/invoices/${soonest.id}`))}>{open.length > 1 ? 'See them' : soonest.order ? 'Open the order' : 'Open the invoice'}</Button>
        </div>
      )}

      <div className="fv-client-cols">
        <div className="min-w-0 flex flex-col gap-4">
          {failed && <p role="alert" className="text-sm" style={{ margin: 0, color: 'var(--danger)' }}>Invoices and events couldn&rsquo;t be loaded. Check your connection and reload the page.</p>}
          {buyer ? <>
            {events.map((e, n) => <EventCard key={e.id} event={e} copies={copies} orders={invoices.filter(i => i.id === e.pick?.invoice_id || (!n && !events.some(x => x.pick?.invoice_id === i.id)))} />)}
            {!events.length && <Card id="invoices" title="Orders" count={invoices.length}>{invoices.map(i => <InvoiceRow key={i.id} invoice={i} />)}</Card>}
            <section className="rounded-2xl flex flex-wrap items-center gap-3 px-4 md:px-5 py-4 text-sm" style={{ border: line, background: 'var(--surface)', color: 'var(--text)' }} data-testid="client-nothing-yet">
              <span className="flex-1" style={{ minWidth: 220 }}><b className="block font-semibold">No sessions, galleries or contracts yet</b><span style={muted}>{first} is under Booth buyers until you add one.</span></span>
              <Button variant="secondary" onClick={move}>Move to Clients</Button>
              {phone && <Button onClick={newSession}><Plus size={15} />New session</Button>}
            </section>
          </> : <>
            <Card id="sessions" title="Sessions" count={visits.length || ''} action={phone || !visits.length ? <Action icon={Plus} onClick={newSession}>New session</Action> : null}>
              {visits.map(({ key, s, e }) => (s ? (
                <Row key={key} to={`/sessions/${s.id}`} title={s.name} sub={when(s)}>{toSign.has(s.id) && <Tag tone="wait">Contract not signed</Tag>}<Tag tone={SESSION_TONES[s.status]}>{getStatusConfig(s.status).label}</Tag></Row>
              ) : (
                <Row key={key} to={`/sessions/${e.session_id}`} title={e.name} sub={`${longDay(e.sessions?.session_date || e.submitted_at)}, ${e.pick ? `picked ${count((e.pick.kept || e.pick.photos).length, 'photo')}` : 'filled out the form'}`}>{e.photos?.count > 0 && (e.photos.sent_at ? <Tag tone="good">Photos sent</Tag> : <Tag tone="wait">Photos not sent</Tag>)}</Row>
              )))}
              {!visits.length && <Empty>No sessions yet.</Empty>}
            </Card>
            <Card id="galleries" title="Galleries" count={galleries.length || ''} action={
              <PortalMenu mobileList width={210} triggerLabel="Add a gallery" triggerClassName={linkClass} triggerStyle={linkStyle} trigger={<><Plus size={15} />Add a gallery</>}
                items={[{ label: 'Attach a gallery', icon: <Images size={14} />, onClick: onAttachGallery }, { label: 'Make a new gallery', icon: <FolderPlus size={14} />, onClick: () => navigate('/galleries/new') }]} />}>
              {galleries.length ? <div className="fv-client-shelf px-4 md:px-5 pt-1 pb-5">{galleries.map(g => <Gallery key={g.id} gallery={g} onRemove={onUnlinkGallery} />)}</div> : <Empty>No galleries yet.</Empty>}
            </Card>
            <Card id="invoices" title={invoices.some(i => i.order) ? 'Invoices and orders' : 'Invoices'} count={total > 0 && !phone ? `${price(total)} in total` : ''} action={<Action icon={Plus} onClick={() => navigate(`/invoices/new?client=${client.id}`)}>New invoice</Action>}>
              {invoices.map(i => <InvoiceRow key={i.id} invoice={i} />)}
              {!invoices.length && <Empty>{more ? 'No invoices yet.' : failed ? 'Couldn’t be loaded.' : 'Loading…'}</Empty>}
            </Card>
            <Card id="contracts" title="Contracts" count={contracts.length || ''} action={<Action icon={Plus} onClick={onContract}>Send a contract</Action>}>
              {contracts.map(c => {
                const [label, tone] = CONTRACTS[c.status] || CONTRACTS.draft, about = sessions.find(s => s.id === c.session_id)?.name || c.galleries?.title
                const when = c.status === 'signed' && c.signed_at ? `signed ${longDay(c.signed_at)}` : c.sent_at ? `sent ${longDay(c.sent_at)}` : `made ${longDay(c.created_at)}`
                const sub = [about, when].filter(Boolean).join(', ')
                return <Row key={c.id} to={`/contracts/${c.id}`} title={c.title} sub={sub.charAt(0).toUpperCase() + sub.slice(1)}><Tag tone={tone}>{label || `Waiting for ${first}`}</Tag></Row>
              })}
              {!contracts.length && <Empty>No contracts yet.</Empty>}
            </Card>
            {reviews.length > 0 && <Card id="reviews" title="Reviews" count={reviews.length}>
              {reviews.map(r => {
                const state = reviewState(r)
                return <Row key={r.request.id} to={`/sessions/${r.request.session_id}${state === 'pending' ? '#review' : ''}`} title={r.submission ? `“${r.submission.quote}”` : 'No review yet'} sub={[r.session?.name, r.submission ? longDay(r.submission.submitted_at) : `asked ${longDay(r.request.last_sent_at || r.request.created_at)}`].filter(Boolean).join(', ')}><Tag tone={state === 'published' ? 'good' : state === 'pending' ? 'wait' : 'plain'}>{REVIEW_PILLS[state].label}</Tag></Row>
              })}
            </Card>}
          </>}
        </div>

        <div className="min-w-0 flex flex-col gap-4">
          <Card id="contact" title="Contact" action={<Action icon={Pencil} onClick={onEdit}>Edit</Action>}>
            <div className="pl-4 md:pl-5 pr-2 pb-2">
              {client.email && <Detail icon={Mail} value={client.email} href={`mailto:${client.email}`} copy="email" />}
              {client.phone && <Detail icon={Phone} value={formatPhone(client.phone)} href={`tel:${client.phone}`} copy="phone" />}
              {address && <Detail icon={MapPin} value={address} copy="address" />}
              {!client.email && !client.phone && !address && <p className="text-sm pb-2" style={{ ...muted, margin: 0 }}>No email, phone number or address yet.</p>}
            </div>
            {socials.length > 0 && <div className="pl-4 md:pl-5 pr-2 py-1.5" style={{ borderTop: line }} data-testid="client-socials"><SocialLinks list={socials} /></div>}
            {asks.map(a => <SocialAsk key={`${a.platform}:${a.name}`} ask={a} onUse={() => answerAsk(a, true)} onKeep={() => answerAsk(a, false)} />)}
            {client.notes && <div className="px-4 md:px-5 py-3.5 text-sm" style={{ borderTop: line, lineHeight: 1.5 }}><p className="text-[13px] font-medium" style={{ ...muted, margin: '0 0 3px' }}>Notes, only you see these</p><p style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{client.notes}</p></div>}
          </Card>
          {portal(link, copyPortal)}
        </div>
      </div>

      {chat && (
        <SidePanel label={`Messages with ${first}`} testId="client-chat" onClose={() => setChat(false)}>
          {close => (
            <>
              <header className="sticky top-0 z-10 shrink-0 flex items-start gap-1 pl-5 md:pl-6 pr-3 py-4" style={{ background: 'var(--surface)', borderBottom: line, color: 'var(--text)' }}>
                <div className="flex-1 min-w-0"><h2 className="text-lg font-semibold" style={{ margin: 0 }}>Messages with {first}</h2><p className="text-sm" style={{ ...muted, margin: '2px 0 0' }}>{first} sees these in the client portal.</p></div>
                <IconButton icon={X} label="Close" onClick={close} />
              </header>
              <div className="flex-1 min-h-0 flex flex-col">
                <GeneralMessages client={client} general={general} onToast={onToast} panel onStarted={id => { if (phone) navigate(`/messages/${id}`) }}
                  noPortal={<Button onClick={copyPortal}><Link2 size={15} />Create the portal link</Button>} />
              </div>
            </>
          )}
        </SidePanel>
      )}
    </div>
  )
}
