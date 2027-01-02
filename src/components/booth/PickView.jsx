import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Eye, EyeOff, Flag, LoaderCircle, Monitor, QrCode, Send, Settings2, SquareArrowOutUpRight, Pencil, Plus, TriangleAlert, Undo2, UserPlus, X } from 'lucide-react'
import Button from '../ui/Button.jsx'
import Toggle from '../ui/Toggle.jsx'
import PortalMenu from '../ui/PortalMenu.jsx'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import { fieldStyle, PanelSection, Row, Segmented } from '../tools/controls.jsx'
import PickStage from './PickStage.jsx'
import PickSetup from './PickSetup.jsx'
import PickCheck from './PickCheck.jsx'
import PickEvent from './PickEvent.jsx'
import Stepper from './Stepper.jsx'
import { onlyHere, picksUrl } from '../../utils/boothApi.js'
import { called } from './people.js'
import { BOTTOM_INSET } from '../../utils/bottomInset.js'

// The photographer's side of picking photos with a customer.

const muted = { margin: 0, color: 'var(--text-secondary)' }
const clock = t => new Date(t * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const many = (n, word = 'photo') => `${n} ${word}${n === 1 ? '' : 's'}`
// The key that does the same as the button it is on.
const Key = ({ children, on }) => <kbd aria-hidden="true" className="fv-pick-key inline-flex items-center justify-center rounded text-xs font-semibold" style={{ minWidth: 22, height: 21, padding: '0 6px', boxSizing: 'border-box', background: on ? 'rgba(255,255,255,0.2)' : 'var(--surface-raised)', color: on ? 'inherit' : 'var(--text-secondary)', border: on ? 'none' : '1px solid var(--border-strong)' }}>{children}</kbd>
const withKey = (text, k) => <span className="inline-flex items-center gap-2">{text}<Key>{k}</Key></span>
const MOD = /Mac/.test(navigator.userAgent) ? 'Ctrl or Command' : 'Ctrl'
const numbersText = list => `${list.length === 1 ? 'Number' : 'Numbers'} ${list.join(', ')}`

// The event everyone here belongs to. The session opens in a tab of its own, so
// that the booth goes on.
function EventMenu({ setup, people, onSetup }) {
  const forms = people.filter(p => p.code?.done), orders = forms.filter(p => p.code.done.number).length
  const go = path => window.open(path, '_blank')
  return (
    <PortalMenu mobileList width={250} triggerClassName="min-w-0" heading={<><b className="block text-sm font-semibold" style={{ color: 'var(--text)' }}>{setup.name}</b><span className="block text-sm" style={muted}>{people.filter(p => p.picks).length} picked, {many(forms.length, 'form')}, {many(orders, 'order')}</span></>}
      trigger={<button type="button" className="fv-ghost w-full inline-flex items-center justify-center gap-2 font-medium rounded-lg text-sm px-4 py-2" style={{ background: 'var(--surface)', border: '1px solid var(--border-strong)', color: 'var(--text)' }} data-testid="pick-event-menu"><CalendarDays size={15} className="shrink-0" /><span className="truncate" style={{ maxWidth: 130 }}>{setup.name}</span><ChevronDown size={14} className="shrink-0" /></button>}
      items={[
        { label: 'Open the session', icon: <CalendarDays size={15} />, onClick: () => go(`/sessions/${setup.session}`), testId: 'event-session' },
        { label: 'Send the edited photos', icon: <Send size={15} />, onClick: () => go(`/sessions/${setup.session}?send=1`), testId: 'event-send' },
        { label: 'Set up codes', icon: <Settings2 size={15} />, onClick: onSetup, testId: 'pick-event-open' },
      ]} />
  )
}

function Person({ person, photos, on, state, first, onOpen, flat }) {
  const picking = state.draft?.person === person.id && !state.draft.look
  const text = picking ? 'Picking now' : person.code?.done ? (person.code.done.number ? `Order ${person.code.done.number}${person.code.done.paid ? ', paid' : ''}` : 'Form done') : person.picks ? `Picked ${person.picks.ids.length} of ${photos.length}${person.code ? ', no form' : ''}` : first ? `${many(photos.length, 'new photo')}` : 'Not picked yet'
  return (
    <button type="button" aria-pressed={on} onClick={onOpen} data-testid="pick-person" className={`flex items-center gap-3 rounded-xl text-left shrink-0 ${flat ? '' : 'w-full'}`} style={{ padding: flat ? '6px 14px 6px 6px' : 9, whiteSpace: 'nowrap', border: 'none', background: on ? 'var(--surface-raised)' : 'transparent', boxShadow: on ? 'inset 0 0 0 1px var(--border-strong)' : 'none' }}>
      <span className="rounded-md overflow-hidden shrink-0" style={{ width: 42, height: 54, background: 'var(--surface-raised)' }}>{photos[0]?.url && <img src={photos[0].url} alt="" className="w-full h-full object-cover block" />}</span>
      <span className="min-w-0"><span className="block text-sm truncate" style={{ color: 'var(--text)', maxWidth: 140, fontWeight: on ? 600 : 500 }}>{called(person)}</span>{person.code?.done && <Check size={13} className="inline mr-1" style={{ color: 'var(--success)' }} />}<span className="inline text-xs" style={{ color: !person.picks && !picking && first ? 'var(--accent)' : 'var(--text-secondary)' }}>{text}</span></span>
    </button>
  )
}

// On a Mac, Ctrl and a click is a right click. Some browsers send both.
function Tile({ cell, photo, n, off, current, selected, keys, note, onClick, onAdd, label }) {
  const ctrlAt = useRef(-1000)
  const shape = photo.w ? photo.w / photo.h : 2 / 3
  const w = Math.min(cell.w, cell.h * shape), h = w / shape
  const Icon = note?.[0]
  return (
    <div className="flex items-center justify-center" style={{ width: cell.w, height: cell.h }}>
      <button type="button" aria-label={label || `Photo ${n}`} aria-pressed={selected ?? !off} onClick={e => { if (!(e.ctrlKey && e.timeStamp - ctrlAt.current < 500)) onClick(e) }} onContextMenu={onAdd && (e => { if (e.ctrlKey) { e.preventDefault(); ctrlAt.current = e.timeStamp; onAdd() } })} data-testid="pick-tile" data-off={off || undefined} className="relative overflow-hidden rounded-md"
        style={{ width: w, height: h, padding: 0, border: 'none', background: 'var(--border)', boxShadow: selected || current ? '0 0 0 3px var(--surface), 0 0 0 6px var(--accent)' : 'none' }}>
        {photo.url ? <img src={photo.url} alt="" draggable={false} className="w-full h-full object-cover block" style={off ? { opacity: 0.35, filter: 'grayscale(1)' } : undefined} /> : <LoaderCircle size={20} className="animate-spin m-auto" style={{ color: 'var(--text-secondary)' }} />}
        <b className="absolute left-0 top-0" style={{ minWidth: 30, height: 30, padding: '0 5px', boxSizing: 'border-box', background: keys ? 'var(--accent)' : off ? '#4b5563' : '#fff', color: keys || off ? '#fff' : '#000', fontSize: 17, lineHeight: '30px', textAlign: 'center', borderBottomRightRadius: 6 }}>{n}</b>
        {note && <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1.5 text-xs font-semibold" style={{ height: 32, background: 'rgba(0,0,0,0.76)', color: '#fff' }}><Icon size={14} className={Icon === LoaderCircle ? 'animate-spin' : ''} />{note[1]}</span>}
      </button>
    </div>
  )
}

function OnMonitor({ pick, booth, gaps }) {
  const { picture, draft } = pick
  const urls = new Map(pick.draftPhotos.map(p => [p.id, p.url]))
  const shape = Math.min(2.4, Math.max(0.42, booth.shape)), w = shape < 1 ? Math.min(279, 290 * shape) : 279
  return (
    <PanelSection title="On the monitor" action={!booth.screen && <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Closed</span>}>
      <div className="relative rounded-lg overflow-hidden mx-auto" data-testid="pick-preview" style={{ width: w, height: w / shape, boxShadow: '0 2px 14px rgba(0,0,0,0.25)' }}>
        <PickStage pick={picture} info={booth.info} width={w} height={w / shape} src={p => urls.get(p.id)} onZoom={zoom => pick.edit(d => ({ ...d, zoom }))} />
      </div>
      {!booth.screen && <Button variant="secondary" onClick={booth.start}><Monitor size={15} />Open it on the monitor</Button>}
      <Toggle checked={!!draft.zoom} onChange={pick.zoom} label={withKey('Zoom in', 'Z')} testId="pick-zoom" />
      <Toggle checked={draft.hidden} disabled={picture?.view === 'some'} onChange={hidden => pick.edit(d => ({ ...d, hidden }))} label={withKey('Show turned-off photos', 'H')} testId="pick-hidden" />
      {draft.zoom && <p className="text-sm" style={muted}>Click the picture to move the zoom.</p>}
      {!draft.look && <div><Button size="sm" variant="secondary" disabled={!gaps} onClick={pick.closeGaps}><span data-testid="pick-gaps">{draft.view === 'some' ? 'Close the gaps' : withKey('Close the gaps', 'A')}</span></Button></div>}
    </PanelSection>
  )
}

function DraftPanel({ pick, booth, person, setup, gaps }) {
  const { draft, draftPhotos } = pick
  const was = person.picks?.ids
  const numbers = test => draftPhotos.flatMap((p, i) => (test(p.id) ? [i + 1] : []))
  const added = was && numbers(id => !was.includes(id) && !draft.off.includes(id)), dropped = was && numbers(id => was.includes(id) && draft.off.includes(id))
  return (
    <>
      <OnMonitor pick={pick} booth={booth} gaps={gaps} />
      {was && !draft.look && (
        <PanelSection title="What changes">
          <div className="flex flex-col gap-2" data-testid="pick-changes">
            <Row label="Added"><b className="font-semibold text-right">{added.length ? numbersText(added) : 'None'}</b></Row>
            <Row label="Turned off"><b className="font-semibold text-right">{dropped.length ? numbersText(dropped) : 'None'}</b></Row>
            <p className="text-sm" style={muted}>The flags in Lightroom change too when you save.</p>
          </div>
        </PanelSection>
      )}
      {setup?.session && setup.extra && !draft.look && !person.code?.done && (
        <PanelSection><Row label="Free photos"><Stepper value={draft.free ?? setup.free} min={0} max={50} label="free photos" testId="pick-draft-free" onChange={free => pick.edit(d => ({ ...d, free }))} /></Row></PanelSection>
      )}
    </>
  )
}

function CodePanel({ pick, booth, person, photos, setup }) {
  const { code } = person, showing = pick.showing?.id === person.id
  if (!code) return setup?.session ? <PanelSection title="Code"><p className="text-sm" style={muted}>These were picked before the codes were set up. Change the picks and save them to get one.</p></PanelSection> : null
  if (code.done) {
    const same = code.done.kept.length === person.picks.ids.length && code.done.kept.every(id => person.picks.ids.includes(id))
    const list = photos.flatMap((p, i) => (code.done.kept.includes(p.id) ? [i + 1] : []))
    return (
      <PanelSection title={code.done.number ? `Order ${code.done.number}${code.done.paid ? ', paid' : ''}` : 'Form done'}>
        <div data-testid="pick-code-done" className="flex flex-col gap-3">
          <Row label="Filled out"><span>{clock(code.done.at)}</span></Row>
          <Row label="They want"><b className="font-semibold text-right">{numbersText(list)}</b></Row>
          {!same && <p className="text-sm rounded-lg px-3 py-2.5" role="status" data-testid="pick-mismatch" style={{ margin: 0, background: 'var(--warning-subtle)', border: '1px solid var(--warning)', color: 'var(--text)' }}>You changed the picks after that. {code.done.number ? `Order ${code.done.number} stays as it was.` : 'Their form stays as it was.'}</p>}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">{code.done.number && <Link to="/financials?view=orders" style={{ color: 'var(--accent-ink, var(--accent))' }}>See the order</Link>}{setup?.session && <Link to={`/sessions/${setup.session}`} style={{ color: 'var(--accent-ink, var(--accent))' }}>See the form</Link>}</div>
        </div>
      </PanelSection>
    )
  }
  const ready = code.token && code.sent === code.want
  return (
    <PanelSection title="Their code">
      {ready ? <div className="flex items-center gap-4" data-testid="pick-code"><b style={{ fontSize: 30, lineHeight: 1.1, letterSpacing: '0.08em', color: 'var(--text)' }}>{code.code}</b><span className="text-sm" style={muted}>Form not done yet</span></div>
        : <p className="text-sm flex items-center gap-2" style={muted}><LoaderCircle size={15} className="animate-spin" />Making the code</p>}
      <div className="flex flex-wrap gap-2">
        {showing ? <Button onClick={pick.hideCode}><span data-testid="pick-code-hide">Back to the slideshow</span></Button>
          : <Button variant="secondary" disabled={!!pick.draft} onClick={() => { pick.showCode(person.id); if (!booth.screen) booth.start() }}><QrCode size={15} /><span data-testid="pick-code-show">Show their code</span></Button>}
        {ready && <a href={picksUrl(code.token)} target="_blank" rel="noopener noreferrer" data-testid="pick-code-open" className="inline-flex items-center gap-2 font-medium rounded-lg text-sm px-4 py-2" style={{ border: '1px solid var(--border-strong)', color: 'var(--text)', textDecoration: 'none' }}><SquareArrowOutUpRight size={14} />Fill it out here</a>}
      </div>
      {ready && onlyHere() && <p className="text-sm" style={muted}>You&rsquo;re running a test copy, so this code opens on this computer only.</p>}
    </PanelSection>
  )
}

function SavedPanel({ pick, booth, setup, person, photos }) {
  const ids = person.picks.ids, mine = photos.filter(p => ids.includes(p.id)), flagged = mine.filter(p => p.flag).length
  return (
    <>
      {person.picks.ids.length > 0 && <CodePanel {...{ pick, booth, setup, person, photos }} />}
      <PanelSection title="Saved picks">
        {mine.length > 0 && <div className="flex flex-wrap gap-1.5">{mine.map(p => <span key={p.id} className="rounded overflow-hidden" style={{ width: 52, height: 70, background: 'var(--surface-raised)' }}>{p.url && <img src={p.url} alt="" className="w-full h-full object-cover block" />}</span>)}</div>}
        <Row label="Picked"><span>{clock(person.picks.at)}</span></Row>
        <Row label="Flags in Lightroom"><span className="inline-flex items-center gap-1.5" data-testid="pick-flags" style={{ color: flagged === mine.length ? 'var(--success)' : 'var(--text-secondary)' }}>{flagged === mine.length ? <Check size={15} /> : <LoaderCircle size={14} className="animate-spin" />}{flagged} of {mine.length} set</span></Row>
      </PanelSection>
      <PanelSection last><p className="text-sm" style={muted}>You can still adjust these photos in Lightroom. New versions come in by themselves, and the picks stay as they are.</p></PanelSection>
    </>
  )
}

export default function PickView({ pick, booth, setup, checking, setChecking }) {
  const { state, draft, photos, problems, waiting } = pick
  const [chosen, setChosen] = useState(null)
  const [moving, setMoving] = useState(null) // photo ids
  const [event, setEvent] = useState(false) // the event panel is open
  const [target, setTarget] = useState('')
  const [closed, setClosed] = useState(() => new Set()) // notices that were closed
  const main = useRef(null)
  // Smaller windows: the people go in a row on top, and then the panel goes
  // under the photos.
  const flat = useMediaQuery('(max-width: 1239px)'), stacked = useMediaQuery('(max-width: 899px)'), tworows = useMediaQuery('(max-width: 1059px)')
  const cell = flat ? { w: 160, h: 208 } : { w: 186, h: 240 }
  const people = state?.people || []
  const person = people.find(p => p.id === chosen) || people.find(p => p.id === draft?.person) || people.at(-1)
  const mine = person ? pick.photosOf(person.id) : []
  const active = !!draft && draft.person === person?.id

  const { key } = pick
  useEffect(() => {
    if (!active) return undefined
    const on = e => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.target.matches?.('input:not([type=checkbox]), select, textarea') || e.target.closest?.('[role=dialog]')) return
      // Space on a button that was clicked before would press it again.
      if (key(e)) { e.preventDefault(); if (e.key === ' ') document.activeElement?.blur?.() }
    }
    window.addEventListener('keydown', on, true)
    return () => window.removeEventListener('keydown', on, true)
  }, [active, key])

  const fix = p => {
    if (p.action === 'again') pick.again(p.photo)
    else if (p.action === 'choose') pick.choose()
    else if (p.action === 'screen') booth.start()
    else if (p.action === 'event') { setChecking(false); setEvent(true) }
  }
  if (pick.link !== 'on' || !state) return <PickSetup pick={pick.link === 'on' ? { ...pick, link: 'loading' } : pick} />

  const open = id => { setEvent(false); setChosen(id); setMoving(null); main.current?.scrollTo(0, 0) }
  const begin = look => { setEvent(false); setChosen(person.id); setMoving(null); pick.begin(person.id, look) }
  const notice = problems.find(p => !closed.has(p.id))
  const late = new Set(waiting)
  const at = draft?.at, atNumber = mine.findIndex(p => p.id === at) + 1, atOff = active && draft.off.includes(at)
  const undo = active && draft.undo && mine.findIndex(p => p.id === draft.undo.id) + 1
  const gaps = active && (draft.view === 'all' ? draft.laid : draft.view === 'some' ? draft.set : [])?.some(id => draft.off.includes(id))
  const other = draft && !active && people.find(p => p.id === draft.person)

  const noteFor = (p, off) => {
    if (off) return [EyeOff, 'Off']
    if (p.error) return [TriangleAlert, p.file ? 'Older version' : 'Not copied']
    if (!p.url) return null
    if (active && !draft.look && person.picks && !person.picks.ids.includes(p.id)) return [Plus, 'Added']
    if (late.has(p.id) || p.quick) return [LoaderCircle, 'Updating']
    if (!active && person.picks) return [Flag, 'Picked']
    return null
  }
  const isOff = p => (active ? draft.off.includes(p.id) : !!person.picks && !person.picks.ids.includes(p.id))

  return (
    <div className={`relative flex-1 min-h-0 flex flex-col ${stacked ? 'overflow-y-auto' : ''}`}>
    <div className={`flex ${flat ? 'flex-col' : ''} ${stacked ? 'shrink-0' : 'flex-1 min-h-0'}`}>
      <nav aria-label="People" className={`shrink-0 flex ${flat ? 'items-center' : 'flex-col'}`} style={{ background: 'var(--surface)', ...(flat ? { borderBottom: '1px solid var(--border)' } : { width: 226, borderRight: '1px solid var(--border)' }) }}>
        {!flat && <h2 className="text-sm font-semibold" style={{ margin: 0, padding: '16px 19px 8px', color: 'var(--text)' }}>People</h2>}
        <div className={`flex-1 flex gap-0.5 ${flat ? 'min-w-0 overflow-x-auto p-1.5' : 'min-h-0 overflow-y-auto flex-col px-2.5'}`}>
          {[...people].reverse().map((p, i) => <Person key={p.id} person={p} photos={pick.photosOf(p.id)} on={p.id === person?.id} first={i === 0} state={state} flat={flat} onOpen={() => open(p.id)} />)}
        </div>
        <div className={`p-2.5 flex gap-2 ${flat ? 'shrink-0 items-center' : 'flex-col'}`}>
          {state.next && <p className="text-sm px-2" style={muted} data-testid="pick-next-note">The next photo starts a new person.</p>}
          {setup?.session ? <EventMenu setup={setup} people={people} onSetup={() => { setChecking(false); setEvent(true) }} />
            : <Button variant={booth.settings ? 'secondary' : 'ghost'} onClick={() => { setChecking(false); setEvent(!event) }}><Settings2 size={15} className="shrink-0" /><span data-testid="pick-event-open">Set up codes</span></Button>}
          <Button variant="secondary" onClick={pick.nextPerson} disabled={!people.length}>{state.next ? <X size={15} /> : <UserPlus size={15} />}<span data-testid="pick-next">{state.next ? 'Never mind' : 'Next person'}</span></Button>
        </div>
      </nav>

      <div className={`flex-1 min-w-0 flex ${stacked ? 'flex-col shrink-0' : 'min-h-0'}`}>
      <main className={`relative min-w-0 flex flex-col ${stacked ? 'shrink-0' : 'flex-1'}`} style={{ background: 'var(--surface-raised)' }}>
        {!person ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-2 p-6 text-center" data-testid="pick-empty"><h2 className="text-lg font-semibold" style={{ margin: 0, color: 'var(--text)' }}>Ready for photos</h2><p className="text-sm" style={{ ...muted, maxWidth: 400 }}>New photos show up here by themselves. For older ones, select them in Lightroom and choose File, Plug-in Extras, Send the selected photos.</p></div>
        ) : (
          <>
            <div className="shrink-0 flex flex-wrap items-center gap-x-4 gap-y-2 px-6" style={{ minHeight: 64, paddingTop: 10 }}>
              <div className="flex-1" style={{ minWidth: 110 }}><h2 className="text-lg font-semibold" style={{ margin: 0, color: 'var(--text)' }}data-testid="pick-title">{called(person)}</h2><p className="text-sm" style={muted} data-testid="pick-note">{moving ? 'Select the photos that belong to someone else' : active && draft.look ? 'The customer sees these now' : active ? <>{person.picks && 'Changing the picks. '}<span data-testid="pick-left">{mine.filter(p => !draft.off.includes(p.id)).length} of {mine.length} still in</span></> : person.picks ? `Picked ${person.picks.ids.length} of ${mine.length}. Locked, so nothing changes by accident.` : many(mine.length)}</p></div>
              {active && <div className="rounded-xl" style={{ width: 318, boxShadow: '0 0 0 1px var(--border)' }}><Segmented label="Monitor shows" value={draft.view} onChange={pick.view} options={[['all', withKey('All', 'A')], ['one', withKey('One', 'O')], ['some', withKey('Compare', 'C')]]} /></div>}
            </div>
            {active && (
              <p className="shrink-0 px-6 text-sm" style={{ ...muted, paddingTop: 6 }} data-testid="pick-hint">{draft.view === 'some'
                ? 'Click photos, or press their numbers, to put them side by side. Click a purple number once more to take it away.'
                : <>Click a photo, or press its number, to show it alone. <b className="font-semibold" style={{ color: 'var(--text)' }}>Hold {MOD}</b> and click to show several.</>}</p>
            )}
            {active && state.pending.length > 0 && (
              <div role="status" className="mx-6 mt-3 rounded-xl flex flex-wrap items-center gap-2 text-sm" style={{ padding: '9px 9px 9px 16px', background: 'var(--surface)', border: '1px solid var(--accent)', color: 'var(--text)' }} data-testid="pick-pending">
                <span className="flex-1"><b className="font-semibold">{many(state.pending.length, 'more photo')} came in.</b> Do they belong to this person?</span>
                <Button size="sm" variant="secondary" onClick={() => pick.move(state.pending, null)}>New person</Button>
                <Button size="sm" onClick={() => pick.move(state.pending, draft.person)}>Add them here</Button>
              </div>
            )}
            <div ref={main} className="flex-1 min-h-0 overflow-y-auto flex px-5 py-5">
              <div className="m-auto w-full grid justify-center" style={{ gap: '20px 14px', gridTemplateColumns: `repeat(auto-fit, ${cell.w}px)`, maxWidth: 6 * cell.w + 70 }}>
                {mine.map((p, i) => {
                  const off = isOff(p)
                  return moving
                    ? <Tile key={p.id} cell={cell} photo={p} n={i + 1} selected={moving.includes(p.id)} onClick={() => setMoving(m => (m.includes(p.id) ? m.filter(x => x !== p.id) : [...m, p.id]))} />
                    : <Tile key={p.id} cell={cell} photo={p} n={i + 1} off={off} note={noteFor(p, off)} current={active && (p.id === draft.at || (draft.view === 'some' && draft.set.includes(p.id)))} keys={active && draft.view === 'some' && p.id === draft.at} onClick={e => { if (active) (e.metaKey || e.ctrlKey ? pick.add : pick.show)(p.id) }} onAdd={active ? () => pick.add(p.id) : undefined} />
                })}
              </div>
            </div>
          </>
        )}
        {notice && !checking && (
          <div role="alert" data-testid="pick-notice" className="absolute z-20 flex items-center gap-3 rounded-xl text-sm shadow-lg" style={{ left: 24, bottom: 18, maxWidth: 'calc(100% - 48px)', padding: '5px 5px 5px 16px', background: '#111827', color: '#fff' }}>
            <TriangleAlert size={16} className="shrink-0" style={{ color: '#fbbf24' }} /><span style={{ padding: '6px 0' }}>{notice.title}</span>
            <button type="button" onClick={() => (notice.action ? fix(notice) : setChecking(true))} className="font-semibold shrink-0" style={{ background: 'none', border: 'none', padding: '8px 6px', color: '#c7d2fe', cursor: 'pointer' }}>{notice.label || 'What to do'}</button>
            <button type="button" aria-label="Close message" onClick={() => setClosed(s => new Set(s).add(notice.id))} className="flex items-center justify-center shrink-0" style={{ width: 34, height: 34, padding: 0, background: 'none', border: 'none', color: 'inherit', cursor: 'pointer' }}><X size={15} /></button>
          </div>
        )}
      </main>

      <aside aria-label="Details" className={`shrink-0 flex flex-col ${stacked ? '' : 'overflow-y-auto'}`} style={{ background: 'var(--surface)', ...(stacked ? { borderTop: '1px solid var(--border)' } : { width: flat ? 320 : 340, borderLeft: '1px solid var(--border)' }) }}>
        {checking ? <PickCheck pick={pick} onFix={fix} onClose={() => setChecking(false)} />
          : event ? <PickEvent booth={booth} setup={setup} onClose={() => setEvent(false)} />
          : active ? <DraftPanel pick={pick} booth={booth} setup={setup} person={person} gaps={gaps} />
            : person?.picks ? <SavedPanel pick={pick} booth={booth} setup={setup} person={person} photos={mine} />
              : person && <PanelSection last title="Not picked yet"><p className="text-sm" style={muted}>Start picking puts these photos on the monitor, with a number on each. Turn off what they don&rsquo;t like until only their favorites are left.</p></PanelSection>}
      </aside>
      </div>
    </div>
    {/* The main button is always at the bottom right, whatever is going on. */}
    {person && (
      <div className={`shrink-0 flex items-center gap-2.5 ${tworows ? 'flex-wrap' : ''}`} data-testid="pick-bar" style={{ padding: `12px 22px calc(12px + ${BOTTOM_INSET})`, background: 'var(--surface)', borderTop: '1px solid var(--border)', ...(stacked && { position: 'sticky', bottom: 0, zIndex: 5 }) }}>
        {moving ? (
          <>
            <Button size="lg" variant="ghost" onClick={() => setMoving(null)}>Cancel</Button>
            <label className="inline-flex items-center gap-2.5 text-sm mx-auto" style={{ color: 'var(--text)' }}>{moving.length ? `Move ${many(moving.length)} to` : 'Move to'}
              <select value={target} onChange={e => setTarget(e.target.value)} style={{ ...fieldStyle, width: 210, height: 42 }} data-testid="pick-target"><option value="">A new person</option>{[...people].reverse().filter(p => p.id !== person.id).map(p => <option key={p.id} value={p.id}>{called(p)}, {many(pick.photosOf(p.id).length)}</option>)}</select>
            </label>
            <Button size="lg" className="fv-pick-main" disabled={!moving.length || (!target && moving.length === mine.length)} onClick={() => { pick.move(mine.filter(p => moving.includes(p.id)).map(p => p.id), target || null); setChosen(moving.length === mine.length ? target : person.id); setMoving(null) }}><span data-testid="pick-move-go">Move</span></Button>
          </>
        ) : active ? (
          <>
            {/* On a small window this row comes first, and the two that end the picking go below it. */}
            <div className={`flex items-center justify-center gap-2.5 ${tworows ? 'w-full flex-wrap order-first' : 'flex-1 order-2'}`}>
              <Button size="lg" variant="secondary" onClick={() => pick.step(-1)}><ChevronLeft size={16} />Back<Key>&larr;</Key></Button>
              {!draft.look && atNumber > 0 && <Button size="lg" variant="secondary" className="fv-pick-flip" onClick={() => pick.flip(at)}>{atOff ? <Eye size={16} /> : <EyeOff size={16} />}<span data-testid="pick-flip">{atOff ? 'Bring back' : 'Turn off'} number {atNumber}</span><Key>Space</Key></Button>}
              <Button size="lg" variant="secondary" onClick={() => pick.step(1)}>Next<ChevronRight size={16} /><Key>&rarr;</Key></Button>
              {!draft.look && <Button size="lg" variant="secondary" disabled={!undo} onClick={pick.undo}><Undo2 size={15} /><span data-testid="pick-undo">Undo</span><Key>U</Key></Button>}
            </div>
            {!draft.look && <Button size="lg" variant="ghost" className="order-1" onClick={() => pick.finish(false)}><span data-testid="pick-cancel">{person.picks ? 'Keep the old picks' : 'Stop without saving'}</span></Button>}
            <Button size="lg" className="fv-pick-main order-3" onClick={() => pick.finish(!draft.look)}><Check size={16} /><span data-testid={draft.look ? 'pick-stop' : 'pick-done'}>{draft.look ? 'Stop showing' : person.picks ? 'Save the changes' : 'Done'}</span></Button>
          </>
        ) : (
          <>
            {person.picks?.ids.length > 0 && <Button size="lg" variant="secondary" disabled={!!other} onClick={() => begin(true)}><Monitor size={16} /><span data-testid="pick-look">Show on the monitor</span></Button>}
            <Button size="lg" variant="secondary" disabled={!mine.length} onClick={() => { setMoving([]); setTarget('') }}><span data-testid="pick-move">Move photos</span></Button>
            {other && <span className="text-sm ml-auto" style={muted}>Finish {called(other)} first.</span>}
            <Button size="lg" className="fv-pick-main" disabled={!!other || !mine.length} onClick={() => begin(false)}>{person.picks ? <Pencil size={15} /> : <Monitor size={16} />}<span data-testid="pick-begin">{person.picks ? 'Change the picks' : 'Start picking'}</span></Button>
          </>
        )}
      </div>
    )}
    </div>
  )
}
