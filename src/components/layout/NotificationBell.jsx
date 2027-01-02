import { useNavigate } from 'react-router-dom'
import BottomSheet from './BottomSheet.jsx'
import { useScrollLock } from '../../hooks/useScrollLock.js'
import { useState, useEffect, useRef } from 'react'
import { Bell, Eye, Download, Package, Heart, HeartOff, MessageCircle, FileText, CalendarCheck, MessageSquareQuote, ListChecks, MessageSquare, ShoppingBag } from 'lucide-react'
import { supabase } from '../../supabaseClient.js'
import { formatDate } from '../../utils/formatters.js'
import { getBellNotificationPreferences } from '../../utils/push.js'

const ACTION_CONFIG = {
  view:            { Icon: Eye,           color: 'var(--ink-accent, #6366f1)', bg: '#6366f115' },
  download_single: { Icon: Download,      color: 'var(--ink-blue, #0ea5e9)', bg: '#0ea5e915' },
  download_all:    { Icon: Package,       color: 'var(--ink-blue, #0ea5e9)', bg: '#0ea5e915' },
  favorite:        { Icon: Heart,         color: 'var(--ink-rose, #f43f5e)', bg: '#f43f5e15' },
  unfavorite:      { Icon: HeartOff,      color: 'var(--ink-faint, #94a3b8)', bg: '#94a3b815' },
  comment:         { Icon: MessageCircle, color: 'var(--ink-green, #10b981)', bg: '#10b98115' },
  slot_claimed:    { Icon: CalendarCheck,  color: 'var(--ink-accent, #6366f1)', bg: '#6366f115' },
  testimonial_submitted: { Icon: MessageSquareQuote, color: 'var(--ink-amber, #d97706)', bg: '#d9770615' },
  shot_list_activity: { Icon: ListChecks, color: 'var(--ink-accent, #6366f1)', bg: '#6366f115' },
  order_placed:    { Icon: ShoppingBag,   color: 'var(--ink-accent, #6366f1)', bg: '#6366f115' },
  message:         { Icon: MessageSquare, color: 'var(--ink-accent, #6366f1)', bg: '#6366f115' },
}

// notifications.type -> bell_notification_preferences column.
const TYPE_TO_BELL_PREF = {
  slot_claimed: 'claim',
  contract_signed: 'contract_signed',
  questionnaire_response: 'questionnaire_response',
  inquiry_submitted: 'inquiry',
  testimonial_submitted: 'testimonial',
  shot_list_activity: 'shot_list',
  message: 'messages',
  order_placed: 'orders',
}

// gallery_activity_log.action -> bell_notification_preferences column.
// favorite/unfavorite share one toggle, as do both download actions --
// same grouping the push-batching trigger already uses.
const ACTION_TO_BELL_PREF = {
  view: 'view',
  favorite: 'favorite',
  unfavorite: 'favorite',
  comment: 'comment',
  download_single: 'download',
  download_all: 'download',
}

// Fail-open: no prefs loaded yet, or an action/type with no entry in
// the map above, both mean "show it" -- a lookup gap should never
// silently hide an event type.
//
// visible_since[key] (set whenever a preference is turned back on --
// see updateBellNotificationPreference) means "only show this type
// from this moment forward" -- otherwise re-enabling a long-off
// toggle would flood the bell with everything that piled up while it
// was off. Checked for both the master switch and the specific type.
function isBellItemAllowed(actionOrType, occurredAt, prefs, map) {
  if (!prefs) return true
  if (prefs.enabled === false) return false

  const masterCutoff = prefs.visible_since?.enabled
  if (masterCutoff && new Date(occurredAt) < new Date(masterCutoff)) return false

  const key = map[actionOrType]
  if (!key) return true
  if (prefs[key] === false) return false

  const typeCutoff = prefs.visible_since?.[key]
  if (typeCutoff && new Date(occurredAt) < new Date(typeCutoff)) return false

  return true
}

function getActionLabel(item) {
  switch (item.action) {
    case 'view':            return 'viewed the gallery'
    case 'download_single': return item.fileName ? `downloaded "${item.fileName}"` : 'downloaded an image'
    case 'download_all':    return item.metadata?.count ? `downloaded ${item.metadata.count} images` : 'downloaded all images'
    case 'favorite':        return 'favorited an image'
    case 'unfavorite':      return 'unfavorited an image'
    case 'comment':         return 'left a comment'
    default:                return item.action
  }
}

function timeAgo(dateStr) {
  const diff = Date.now() - new Date(dateStr).getTime()
  const mins = Math.floor(diff / 60000)
  const hours = Math.floor(diff / 3600000)
  const days = Math.floor(diff / 86400000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  if (hours < 24) return `${hours}h ago`
  return `${days}d ago`
}

function groupByDay(items) {
  const groups = {}
  const now = new Date()
  items.forEach(item => {
    const d = new Date(item.occurred_at)
    const diffDays = Math.floor((now - d) / 86400000)
    const key = diffDays === 0 ? 'Today' : diffDays === 1 ? 'Yesterday' : formatDate(item.occurred_at)
    if (!groups[key]) groups[key] = []
    groups[key].push(item)
  })
  return groups
}

export default function NotificationBell({ mobile = false }) {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [lastRead, setLastRead] = useState(null)
  const [userId, setUserId] = useState(null)
  const [loading, setLoading] = useState(false)
  const [pendingContracts, setPendingContracts] = useState([])
  const panelRef = useRef(null)
  const bellPrefsRef = useRef(null)


  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return
      setUserId(user.id)
      getBellNotificationPreferences(user.id)
        .then(prefs => { bellPrefsRef.current = prefs; return prefs })
        .catch(() => null)
        .then(prefs => {
          loadLastRead(user.id).then(ts => loadActivity(user.id, ts, prefs))
        })
      loadPendingContracts(user.id)
    })
  }, [])

  // Live updates (v1.5.17). Realtime events trigger a debounced reload of
  // the whole bell instead of appending the one payload, so every source
  // stays in sync the same way:
  //   * notifications INSERT  -- bookings, inquiries, contracts, reviews...
  //     and UPDATE -- a shot list entry is updated in place as the same
  //     person keeps favoriting or commenting (sql/141)
  //   * gallery_activity_log INSERT -- views, favorites, comments, downloads
  //     (RLS limits these to the photographer's own galleries)
  //   * contracts UPDATE -- the "Needs your signature" section
  // Realtime alone isn't enough: a backgrounded tab or a sleeping laptop
  // drops the socket, and events missed while disconnected are never
  // replayed. So the bell also reloads whenever the channel (re)connects,
  // when the tab becomes visible or the window regains focus, and every
  // 30s as a fallback -- same safety net Sessions.jsx uses for its board.
  const refreshTimerRef = useRef(null)

  useEffect(() => {
    if (!userId) return
    let disposed = false

    async function refresh() {
      if (disposed) return
      const ts = await loadLastRead(userId)
      if (disposed) return
      await loadActivity(userId, ts, bellPrefsRef.current, { silent: true })
      loadPendingContracts(userId)
    }
    function scheduleRefresh() {
      clearTimeout(refreshTimerRef.current)
      refreshTimerRef.current = setTimeout(refresh, 400)
    }

    // One channel per table: if Realtime rejects a subscription (e.g. a
    // table missing from the supabase_realtime publication), only that
    // channel fails -- one shared channel let gallery_activity_log take
    // notifications down with it. Errors are logged; the fallback below
    // still keeps the bell current.
    const suffix = `${userId}-${mobile ? 'mobile' : 'desktop'}`
    const sources = [
      { name: 'notifications', event: '*', filter: `photographer_id=eq.${userId}` },
      { name: 'gallery_activity_log', event: 'INSERT' },
      { name: 'contracts', event: 'UPDATE', filter: `photographer_id=eq.${userId}` },
    ]
    const channels = sources.map(src =>
      supabase
        .channel(`bell-${src.name}-${suffix}`)
        .on('postgres_changes', {
          event: src.event, schema: 'public', table: src.name,
          ...(src.filter ? { filter: src.filter } : {}),
        }, scheduleRefresh)
        .subscribe((status, err) => {
          // SUBSCRIBED fires on the first connect AND after every
          // reconnect -- catch up on anything missed while it was down.
          if (status === 'SUBSCRIBED') scheduleRefresh()
          else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            console.warn(`[bell] realtime ${src.name}: ${status}`, err?.message || '')
          }
        })
    )

    function onVisible() {
      if (document.visibilityState === 'visible') scheduleRefresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    const fallbackInterval = setInterval(scheduleRefresh, 30_000)

    return () => {
      disposed = true
      clearTimeout(refreshTimerRef.current)
      clearInterval(fallbackInterval)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
      channels.forEach(ch => supabase.removeChannel(ch))
    }
  }, [userId, mobile])

  // Listen for the global "notifications read" event fired by the other bell instance
  useEffect(() => {
    function handleNotificationsRead() {
      setUnreadCount(0)
      setLastRead(new Date().toISOString())
    }
    window.addEventListener('fv-notifications-read', handleNotificationsRead)
    return () => window.removeEventListener('fv-notifications-read', handleNotificationsRead)
  }, [])

  useEffect(() => {
    if (!open || mobile) return
    const handler = (e) => {
      if (!panelRef.current?.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open, mobile])

  async function loadLastRead(uid) {
    const { data } = await supabase
      .from('photographers')
      .select('notifications_last_read_at')
      .eq('id', uid)
      .single()
    const ts = data?.notifications_last_read_at || null
    setLastRead(ts)
    return ts
  }

  async function loadPendingContracts(uid) {
    const { data } = await supabase
      .from('contracts')
      .select('id, title, signed_at, signed_name, clients(first_name, last_name)')
      .eq('photographer_id', uid)
      .eq('status', 'pending_photographer')
      .order('signed_at', { ascending: false })
    setPendingContracts(data ?? [])
  }

  // silent: background refreshes (realtime / fallback) skip the spinner
  // so an open panel doesn't flicker.
  async function loadActivity(uid, knownLastRead, bellPrefs, { silent = false } = {}) {
    if (!silent) setLoading(true)
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()

    const [{ data: galleries }, { data: notifRows }] = await Promise.all([
      supabase.from('galleries').select('id, title').eq('photographer_id', uid),
      supabase.from('notifications')
        .select('id, type, title, body, url, read_at, created_at')
        .eq('photographer_id', uid)
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(50),
    ])

    const notifItems = (notifRows ?? []).map(n => ({
      id: `notif-${n.id}`,
      action: n.type,
      occurred_at: n.created_at,
      notifTitle: n.title,
      notifBody: n.body,
      url: n.url,
      readAt: n.read_at,
    }))

    let enrichedGalleryItems = []
    if (galleries?.length) {
      const galleryIds = galleries.map(g => g.id)
      const galleryMap = Object.fromEntries(galleries.map(g => [g.id, g.title]))

      const { data: logs } = await supabase
        .from('gallery_activity_log')
        .select(`
          id, gallery_id, action, occurred_at, metadata, image_id,
          gallery_viewers (email, display_name)
        `)
        .in('gallery_id', galleryIds)
        .gte('occurred_at', since)
        .order('occurred_at', { ascending: false })
        .limit(100)

      if (logs) {
        const imageIds = [...new Set(logs.filter(l => l.image_id).map(l => l.image_id))]
        let fileNameMap = {}
        if (imageIds.length) {
          const { data: imgs } = await supabase
            .from('gallery_images')
            .select('id, file_name')
            .in('id', imageIds)
          if (imgs) fileNameMap = Object.fromEntries(imgs.map(i => [i.id, i.file_name]))
        }

        enrichedGalleryItems = logs.map(log => ({
          ...log,
          galleryTitle: galleryMap[log.gallery_id] || 'Unknown gallery',
          viewerName: log.gallery_viewers?.email ? log.gallery_viewers.email : log.gallery_viewers?.display_name || 'Someone',
          fileName: log.image_id ? fileNameMap[log.image_id] : null,
        }))
      }
    }

    const filteredNotifItems = notifItems.filter(item => isBellItemAllowed(item.action, item.occurred_at, bellPrefs, TYPE_TO_BELL_PREF))
    const filteredGalleryItems = enrichedGalleryItems.filter(item => isBellItemAllowed(item.action, item.occurred_at, bellPrefs, ACTION_TO_BELL_PREF))

    const combined = [...filteredGalleryItems, ...filteredNotifItems]
      .sort((a, b) => new Date(b.occurred_at) - new Date(a.occurred_at))

    setItems(combined)

    // A message entry you have already read (or answered) doesn't count.
    const countsAsNew = i => !(i.action === 'message' && i.readAt)
    const activityUnread = knownLastRead
      ? combined.filter(i => countsAsNew(i) && new Date(i.occurred_at) > new Date(knownLastRead)).length
      : combined.filter(countsAsNew).length
    setUnreadCount(activityUnread)

    setLoading(false)
  }

  async function handleOpen() {
    setOpen(prev => !prev)
    if (!open && userId) {
      // Refresh pending contracts on open so badge is always current
      loadPendingContracts(userId)
      const now = new Date().toISOString()
      await supabase
        .from('photographers')
        .update({ notifications_last_read_at: now })
        .eq('id', userId)
      setLastRead(now)
      setUnreadCount(0)
      window.dispatchEvent(new CustomEvent('fv-notifications-read'))
    }
  }

  useScrollLock(open && mobile)

  const groups = groupByDay(items)
  const totalUnread = unreadCount + pendingContracts.length

  if (mobile) {
    return (
      <div className="relative">
        <button onClick={handleOpen} aria-label="Notifications"
          className="relative p-2 rounded-lg transition-colors"
          style={{ color: 'var(--text-muted)', background: 'none', border: 'none', cursor: 'pointer' }}
          onMouseEnter={e => e.currentTarget.style.color = 'var(--text)'}
          onMouseLeave={e => e.currentTarget.style.color = 'var(--text-muted)'}>
          <Bell size={18} />
          {totalUnread > 0 && (
            <span className="absolute top-1 right-1 w-4 h-4 rounded-full text-white flex items-center justify-center"
              style={{ background: '#6366f1', fontSize: 9, fontWeight: 700 }}>
              {totalUnread > 9 ? '9+' : totalUnread}
            </span>
          )}
        </button>

        <BottomSheet open={open} onClose={() => setOpen(false)} maxHeight="75vh">
          <NotificationPanel groups={groups} loading={loading} items={items} onClose={() => setOpen(false)} pendingContracts={pendingContracts} onNavigate={navigate} />
        </BottomSheet>
      </div>
    )
  }

  return (
    <div className="relative" ref={panelRef}>
      <button onClick={handleOpen} aria-label="Notifications"
        className="relative p-1 rounded-lg transition-colors"
        style={{ color: 'var(--text-muted)', background: 'none', border: 'none', cursor: 'pointer' }}
        onMouseEnter={e => e.currentTarget.style.color = 'var(--text)'}
        onMouseLeave={e => e.currentTarget.style.color = 'var(--text-muted)'}>
        <Bell size={16} />
        {totalUnread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full text-white flex items-center justify-center"
            style={{ background: '#6366f1', fontSize: 9, fontWeight: 700 }}>
            {totalUnread > 9 ? '9+' : totalUnread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute top-full left-0 mt-2 rounded-2xl shadow-2xl z-50 overflow-hidden"
          style={{ background: 'var(--surface)', border: '1px solid var(--border)', width: 320, maxHeight: '70vh' }}>
          <NotificationPanel groups={groups} loading={loading} items={items} pendingContracts={pendingContracts} onClose={() => setOpen(false)} onNavigate={navigate} />
        </div>
      )}
    </div>
  )
}

function NotificationPanel({ groups, loading, items, onClose, onNavigate, pendingContracts = [] }) {
  return (
    <div className="flex flex-col" style={{ maxHeight: '70vh' }}>
      <div className="px-4 py-3 flex items-center justify-between shrink-0"
        style={{ borderBottom: '1px solid var(--border)' }}>
        <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Activity</h3>
        <div className="flex items-center gap-3">
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Last 7 days</span>
          {onClose && (
            <button onClick={onClose}
              className="text-xs px-2.5 py-1 rounded-lg font-medium"
              style={{ background: 'var(--surface-raised)', color: 'var(--text-muted)', border: 'none', cursor: 'pointer' }}>
              Close
            </button>
          )}
        </div>
      </div>

      <div className="overflow-y-auto">
        {loading && (
          <div className="flex items-center justify-center py-8">
            <div className="w-4 h-4 border-2 border-t-transparent rounded-full animate-spin"
              style={{ borderColor: '#6366f1', borderTopColor: 'transparent' }} />
          </div>
        )}

        {pendingContracts.length > 0 && (
          <div>
            <div className="px-4 py-2 text-xs font-semibold sticky top-0"
              style={{ color: 'var(--ink-accent, #6366f1)', background: 'rgba(var(--tint, 99,102,241),0.06)', borderBottom: '1px solid var(--border)' }}>
              Needs your signature
            </div>
            {pendingContracts.map(c => (
              <button key={c.id} onClick={() => { window.location.href = `/contracts/${c.id}` }}
                className="px-4 py-3 flex items-start gap-3 w-full text-left"
                style={{ borderBottom: '1px solid var(--border)', textDecoration: 'none', display: 'flex', background: 'transparent', border: 'none', cursor: 'pointer' }}
                onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-raised)'}
                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                <div className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center"
                  style={{ background: 'rgba(var(--tint, 99,102,241),0.12)' }}>
                  <FileText size={14} style={{ color: 'var(--ink-accent, #6366f1)' }} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm leading-snug" style={{ color: 'var(--text)' }}>
                    <span className="font-medium">
                      {c.clients ? `${c.clients.first_name} ${c.clients.last_name}` : 'Client'}
                    </span>
                    {' '}signed a contract
                  </p>
                  <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>
                    {c.title} · {c.signed_at ? new Date(c.signed_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''}
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}

        {!loading && items.length === 0 && pendingContracts.length === 0 && (
          <div className="py-10 text-center">
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No activity in the last 7 days</p>
          </div>
        )}

        {!loading && Object.entries(groups).map(([day, dayItems]) => (
          <div key={day}>
            <div className="px-4 py-2 text-xs font-semibold sticky top-0"
              style={{ color: 'var(--text-muted)', background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
              {day}
            </div>
            {dayItems.map(item => {
              const action = ACTION_CONFIG[item.action] || { Icon: Bell, color: 'var(--text-muted)', bg: 'var(--surface-raised)' }

              if (item.notifTitle) {
                return (
                  <button key={item.id} onClick={() => { if (item.url) window.location.href = item.url }}
                    className="px-4 py-3 flex items-start gap-3 w-full text-left"
                    style={{ borderBottom: '1px solid var(--border)', background: 'transparent', border: 'none', cursor: item.url ? 'pointer' : 'default' }}
                    onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-raised)'}
                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                    <div className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center"
                      style={{ background: action.bg }}>
                      <action.Icon size={14} style={{ color: action.color }} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm leading-snug font-medium" style={{ color: 'var(--text)' }}>{item.notifTitle}</p>
                      {item.notifBody && (
                        <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>{item.notifBody}</p>
                      )}
                      <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>{timeAgo(item.occurred_at)}</p>
                    </div>
                  </button>
                )
              }

              return (
                <button key={item.id}
                  onClick={() => {
                    if (!item.gallery_id) return
                    onClose?.()
                    onNavigate?.(`/galleries/${item.gallery_id}`)
                  }}
                  className="px-4 py-3 flex items-start gap-3 w-full text-left"
                  style={{ borderBottom: '1px solid var(--border)', background: 'transparent', border: 'none', cursor: item.gallery_id ? 'pointer' : 'default' }}
                  onMouseEnter={e => { if (item.gallery_id) e.currentTarget.style.background = 'var(--surface-raised)' }}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                  <div className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center"
                    style={{ background: action.bg }}>
                    <action.Icon size={14} style={{ color: action.color }} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm leading-snug" style={{ color: 'var(--text)' }}>
                      <span className="font-medium">{item.viewerName}</span>
                      {' '}{getActionLabel(item)}
                    </p>
                    {item.metadata?.comment_body && (
                      <p className="text-xs mt-0.5 italic truncate" style={{ color: 'var(--text-muted)' }}>
                        "{item.metadata.comment_body}"
                      </p>
                    )}
                    <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                      {item.galleryTitle} · {timeAgo(item.occurred_at)}
                    </p>
                  </div>
                </button>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
