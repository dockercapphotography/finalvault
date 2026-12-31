import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ExternalLink, Receipt } from 'lucide-react'
import { supabase } from '../supabaseClient.js'
import PageBreadcrumb from '../components/ui/PageBreadcrumb.jsx'
import Button from '../components/ui/Button.jsx'
import Tabs from '../components/ui/Tabs.jsx'
import Toggle from '../components/ui/Toggle.jsx'
import OrderItems from '../components/orders/OrderItems.jsx'
import OrderCode from '../components/orders/OrderCode.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { deleteFiles } from '../utils/fileCleanup.js'
import { getOrderEvents, getOrderItems, openOrderPage, orderUrl, renameOrderEvent, startOrderEvent, updateOrderPage } from '../utils/orderApi.js'

// Tools -> Order page: what to sell, the event, the code and the sign. The
// orders themselves are invoices, in Financials.

const FAILED = "That couldn't be saved. Check your connection and try again."

export default function OrderSetup({ session }) {
  const userId = session.user.id
  const navigate = useNavigate()
  const [search, setSearch] = useSearchParams()
  const tab = search.get('tab') === 'page' ? 'page' : 'items'
  const [data, setData] = useState(null) // { page, events, profile }
  const [rows, setRows] = useState([])
  const [error, setError] = useState('')
  const later = useRef({ timer: null, fields: {} })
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

  const page = data?.page
  const canOpen = page?.tips_on || rows.some(r => r.visible && r.item.active)
  return (
    <div className="space-y-5">
      <PageBreadcrumb crumbs={[{ label: 'Tools', to: '/tools' }, { label: 'Order page' }]} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <h1 className="text-xl font-semibold mr-auto" style={{ margin: '0 auto 0 0', color: 'var(--text)' }}>Order page</h1>
        {page && <>
          <Toggle checked={page.is_open} disabled={!page.is_open && !canOpen} onChange={is_open => savePage({ is_open })} label="Taking orders" testId="setup-open" />
          <Button variant="secondary" onClick={() => navigate('/financials?view=orders')}><Receipt size={15} />See orders</Button>
          <Button variant="secondary" onClick={() => window.open(orderUrl(page.slug), '_blank', 'noopener')}><ExternalLink size={15} />Open the page</Button>
        </>}
      </div>
      {error && <p role="alert" className="text-sm" style={{ margin: 0, color: 'var(--danger)' }}>{error}</p>}
      {page && <>
        <Tabs active={tab} onChange={id => setSearch(id === 'page' ? { tab: 'page' } : {}, { replace: true })} tabs={[{ id: 'items', label: 'Items' }, { id: 'page', label: 'Page and code' }]} />
        {tab === 'items' ? <OrderItems rows={rows} setRows={setRows} reload={reload} userId={userId} onOldPhotos={deleteFiles} onError={setError} />
          : <OrderCode page={page} event={data.events.find(e => e.id === page.event_id)} rows={rows} profile={data.profile} userId={userId} onPage={savePage} onOldPhoto={key => deleteFiles([key])}
            onRenameEvent={name => event(() => renameOrderEvent(page.event_id, name))} onNewEvent={name => event(() => startOrderEvent(name))} />}
      </>}
    </div>
  )
}
