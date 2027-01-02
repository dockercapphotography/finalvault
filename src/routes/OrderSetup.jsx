import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, CalendarPlus, Check, ChevronDown, ExternalLink, Eye, Pencil, Printer, Receipt, Smartphone, Tag, Trash2, X } from 'lucide-react'
import { supabase } from '../supabaseClient.js'
import Button from '../components/ui/Button.jsx'
import PortalMenu from '../components/ui/PortalMenu.jsx'
import RenameModal from '../components/ui/RenameModal.jsx'
import Toggle from '../components/ui/Toggle.jsx'
import { IconButton, PanelTabs, Segmented } from '../components/tools/controls.jsx'
import OrderItems from '../components/orders/OrderItems.jsx'
import OrderPreview from '../components/orders/OrderPreview.jsx'
import PagePanel from '../components/orders/PagePanel.jsx'
import SignPreview from '../components/orders/SignPreview.jsx'
import SignStyle from '../components/orders/SignStyle.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useMediaQuery } from '../hooks/useMediaQuery.js'
import { APP_HEIGHT, useAppHeight } from '../hooks/useAppHeight.js'
import { deleteFiles } from '../utils/fileCleanup.js'
import { BOTTOM_INSET } from '../utils/bottomInset.js'
import { deleteOrderEvent, getOrderEvents, getOrderItems, openOrderPage, orderUrl, renameOrderEvent, startOrderEvent, updateOrderPage } from '../utils/orderApi.js'

// Tools -> Order page: what to sell, the event, the code and the sign, with a
// preview of what customers get. The orders themselves are invoices, in
// Financials.

const FAILED = "That couldn't be saved. Check your connection and try again."
const TABS = [{ id: 'items', label: 'Items', icon: Tag }, { id: 'page', label: 'Page', icon: Smartphone }, { id: 'sign', label: 'Sign', icon: Printer }]

export default function OrderSetup({ session }) {
  const userId = session.user.id
  const navigate = useNavigate()
  const phone = useMediaQuery('(max-width: 899px)')
  const [search, setSearch] = useSearchParams()
  const tab = TABS.some(t => t.id === search.get('tab')) ? search.get('tab') : 'items'
  const [view, setView] = useState(tab === 'sign' ? 'sign' : 'phone')
  const [data, setData] = useState(null) // { page, events, profile }
  const [rows, setRows] = useState([])
  const [editing, setEditing] = useState(null) // the item that is open
  const [draft, setDraft] = useState(null) // that item as it looks now
  const [typing, setTyping] = useState(null) // page fields while typing
  const [naming, setNaming] = useState(null) // 'rename' or 'new'
  const [error, setError] = useState('')
  const later = useRef({ timer: null, fields: {} })
  useAppHeight()
  useDocumentTitle('Order page')

  const reload = useCallback(() => getOrderItems().then(setRows), [])
  useEffect(() => {
    // The page is made on the first visit; everything else reads from it.
    openOrderPage().then(page => Promise.all([
      getOrderEvents(),
      supabase.from('photographers').select('business_name, display_name, logo_r2_key, logo_dark_r2_key, payment_links').eq('id', userId).single().then(({ data: p, error: e }) => { if (e) throw e; return p }),
      reload(),
    ]).then(([events, profile]) => setData({ page, events, profile })))
      .catch(() => setError("Your order page couldn't be loaded. Check your connection and reload."))
  }, [reload, userId])

  const setPage = patch => setData(d => ({ ...d, page: { ...d.page, ...patch } }))

  // soon: while a slider moves, save once it rests.
  async function savePage(fields, soon) {
    const before = data.page
    setPage(fields)
    setError('')
    if (soon) {
      const l = later.current
      clearTimeout(l.timer)
      l.fields = { ...l.fields, ...fields }
      l.timer = setTimeout(() => { const f = l.fields; l.fields = {}; if (Object.keys(f).length) updateOrderPage(userId, f).catch(() => setError(FAILED)) }, 500)
      return true
    }
    // A slower save that is still waiting must not undo this one.
    for (const k of Object.keys(fields)) delete later.current.fields[k]
    try {
      await updateOrderPage(userId, fields)
      return true
    } catch {
      setPage(Object.fromEntries(Object.keys(fields).map(k => [k, before[k]])))
      setError(FAILED)
      return false
    }
  }
  async function event(run) {
    setError('')
    try {
      const id = await run()
      const events = await getOrderEvents()
      setData(d => ({ ...d, events, page: { ...d.page, event_id: id || d.page.event_id } }))
    } catch { setError(FAILED) }
  }
  const switchEvent = id => event(async () => { await updateOrderPage(userId, { event_id: id }); return id })
  const removeEvent = (id, next) => event(async () => {
    if (await deleteOrderEvent(id, next)) return next
    setError("This event has orders, so it can't be deleted.")
  })
  function openTab(id) {
    setEditing(null)
    if (id !== 'items') setView(id === 'sign' ? 'sign' : 'phone')
    setSearch(id === 'items' ? {} : { tab: id }, { replace: true })
  }

  const page = data?.page
  const canOpen = page?.tips_on || rows.some(r => r.visible && r.item.active)
  const shownPage = useMemo(() => ({ ...page, ...typing }), [page, typing])
  const shownRows = useMemo(() => (draft ? rows.map(r => (r.id === draft.id ? { ...r, ...draft } : r)) : rows), [rows, draft])
  const current = data?.events.find(e => e.id === page.event_id)
  const eventName = current?.name || 'No event'
  // Numbers start at 1, so a 1 here means no orders yet.
  const others = (data?.events || []).filter(e => e.id !== current?.id)
  const eventItems = [
    ...(others.length ? [
      ...data.events.map(e => ({
        key: e.id, label: e.name, selected: e.id === current?.id, testId: 'event-option',
        icon: phone ? undefined : <Check size={14} style={{ color: 'var(--accent-ink, var(--accent))', visibility: e.id === current?.id ? 'visible' : 'hidden' }} />,
        onClick: () => { if (e.id !== current?.id) switchEvent(e.id) },
      })),
      { type: 'divider' },
    ] : []),
    { label: 'Rename event', icon: <Pencil size={14} />, onClick: () => setNaming('rename') },
    { label: 'Start a new event', icon: <CalendarPlus size={14} />, onClick: () => setNaming('new') },
    ...(others.length && current?.next_number === 1 ? [{
      label: 'Delete event', icon: <Trash2 size={14} />, danger: true,
      confirm: { title: `Delete “${eventName}”?`, message: `It has no orders. New orders go to “${others[0].name}” instead.`, confirmLabel: 'Delete', onConfirm: () => removeEvent(current.id, others[0].id) },
    }] : []),
  ]
  const open = page && <Toggle checked={page.is_open} disabled={!page.is_open && !canOpen} onChange={is_open => savePage({ is_open })} label="Taking orders" testId="setup-open" />
  const seeOrders = () => navigate('/financials?view=orders')
  const seePage = () => window.open(orderUrl(page.slug), '_blank', 'noopener')

  const sign = page && <SignPreview page={shownPage} rows={shownRows} profile={data.profile} phone={phone} />
  const panel = page && (
    <>
      <PanelTabs tabs={TABS} active={tab} onChange={openTab} />
      {tab === 'items' && <OrderItems rows={rows} setRows={setRows} reload={reload} userId={userId} phone={phone} editing={editing} onEdit={setEditing} onDraft={setDraft} onOldPhotos={deleteFiles} onError={setError} />}
      {tab === 'page' && <PagePanel page={page} profile={data.profile} userId={userId} onPage={savePage} onTyping={setTyping} onOldPhoto={key => deleteFiles([key])} />}
      {tab === 'sign' && <>{phone && <div style={{ background: 'var(--surface-raised)' }}>{sign}</div>}<SignStyle page={page} profile={data.profile} onPage={savePage} /></>}
    </>
  )

  return (
    <div className="fv-tool flex flex-col" style={{ height: APP_HEIGHT, background: 'var(--bg)' }}>
      <header className="flex items-center gap-1 shrink-0" style={{ height: phone ? 56 : 64, padding: phone ? '0 8px 0 4px' : '0 24px 0 12px', background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
        <IconButton icon={ArrowLeft} iconSize={18} size={phone ? 44 : 36} label="Back to Tools" onClick={() => navigate('/tools')} />
        <h1 className={phone ? 'sr-only' : 'text-base font-semibold ml-1'} style={{ margin: phone ? undefined : 0, color: 'var(--text)' }}>Order page</h1>
        <div className="min-w-0 flex-1 flex">
          {page && <PortalMenu mobileList triggerLabel={`Event: ${eventName}`} triggerTestId="event-menu"
            triggerClassName="flex items-center gap-1.5 text-sm min-w-0 px-2 py-1.5 rounded-lg"
            triggerStyle={{ background: 'none', color: phone ? 'var(--text)' : 'var(--text-secondary)', fontWeight: phone ? 600 : 400, maxWidth: '100%', cursor: 'pointer' }}
            trigger={<><span className="truncate" style={{ maxWidth: phone ? 190 : 320 }} data-testid="event-name">{eventName}</span><ChevronDown size={14} className="shrink-0" /></>}
            width={260} items={eventItems} heading={others.length > 0 && <p className="text-xs" style={{ margin: 0, color: 'var(--text-secondary)' }}>New orders go to</p>} />}
        </div>
        {page && (phone ? <>
          <IconButton icon={Eye} iconSize={19} size={44} label="Open the page" onClick={seePage} />
          <IconButton icon={Receipt} iconSize={19} size={44} label="See orders" onClick={seeOrders} />
        </> : <>
          <span className="mr-4">{open}</span>
          <Button variant="secondary" onClick={seeOrders}><Receipt size={15} />See orders</Button>
          <Button variant="secondary" className="ml-1" onClick={seePage}><ExternalLink size={15} />Open the page</Button>
        </>)}
      </header>

      {!page ? !error && <div className="flex-1 flex items-center justify-center"><div className="w-6 h-6 border-2 rounded-full animate-spin" style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} /></div> : phone ? (
        <>
          <div className="shrink-0 px-4 py-3" style={{ background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>{open}</div>
          <div className="flex-1 min-h-0 overflow-y-auto flex flex-col" style={{ background: 'var(--surface)' }}>{panel}</div>
        </>
      ) : (
        <div className="flex-1 min-h-0 flex">
          <div className="flex-1 min-w-0 flex flex-col items-center gap-5 p-5" style={{ background: 'var(--fill-stage, var(--border-strong))' }}>
            <div className="shrink-0" style={{ width: 290 }}><Segmented label="Preview" value={view} onChange={setView} options={[['phone', 'Customer’s phone'], ['sign', 'Sign']]} /></div>
            {view === 'sign' ? sign : <OrderPreview page={shownPage} rows={shownRows} profile={data.profile} marked={editing} top={tab === 'page'} />}
            {view === 'phone' && !page.is_open && <p className="text-sm shrink-0" style={{ margin: 0, color: 'var(--text)' }}>Customers see this once you turn on Taking orders.</p>}
          </div>
          <aside aria-label="Settings" className="overflow-y-auto shrink-0" style={{ width: 340, background: 'var(--surface)', borderLeft: '1px solid var(--border)' }} data-testid="order-settings">{panel}</aside>
        </div>
      )}

      {error && (
        <div role="alert" className="fixed z-40 flex items-center gap-3 rounded-xl text-sm shadow-lg" data-testid="order-message"
          style={{ left: '50%', bottom: `calc(14px + ${BOTTOM_INSET})`, transform: 'translateX(-50%)', width: 'max-content', maxWidth: 'calc(100% - 24px)', padding: '4px 4px 4px 14px', background: '#92400e', color: '#fff' }}>
          <span style={{ padding: '6px 0' }}>{error}</span>
          <button type="button" aria-label="Close message" onClick={() => setError('')} className="flex items-center justify-center shrink-0" style={{ width: 32, height: 32, padding: 0, background: 'none', border: 'none', color: 'inherit', cursor: 'pointer' }}><X size={15} /></button>
        </div>
      )}
      <RenameModal open={!!naming} value={naming === 'rename' ? eventName : ''} title={naming === 'rename' ? 'Rename event' : 'Start a new event'} label="Event name"
        note={naming === 'new' ? 'Order numbers and totals start over. Your link, code, items and prices stay the same. You can switch back any time.' : undefined} saveLabel={naming === 'new' ? 'Start' : 'Save'} onClose={() => setNaming(null)}
        onSave={name => event(() => (naming === 'rename' ? renameOrderEvent(page.event_id, name) : startOrderEvent(name)))} />
    </div>
  )
}
