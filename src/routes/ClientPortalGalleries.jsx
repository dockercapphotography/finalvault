import { useState, useEffect, useRef } from 'react'
import { useParams, Link } from 'react-router-dom'
import { Images, Search, SlidersHorizontal } from 'lucide-react'
import { usePortalData } from '../hooks/usePortalData.js'
import { PortalScreens, InvoicePortalLayout } from '../components/invoices/PortalInvoiceParts.jsx'
import ClientPortalFilterSheet from '../components/layout/ClientPortalFilterSheet.jsx'
import OpenGalleryLink from '../components/portal/OpenGalleryLink.jsx'
import CopyCode from '../components/portal/CopyCode.jsx'

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL

// -- Client Portal Galleries (v1.7.2) ----------------------------------------
// A grid of tiles, grouped by session. Each tile is the gallery's cover; its
// password and download PIN sit on the bottom of the photo as small copyable
// tags. Tapping a tile opens the gallery already unlocked (see
// utils/portalGalleryAccess.js).

function isExpiredGallery(g) {
  return !g.is_active || !!(g.expires_at && new Date(g.expires_at) < new Date())
}

function Tile({ gallery, client }) {
  const expired = isExpiredGallery(gallery)
  const isNew = gallery.viewed === false && !expired
  const showPw = !expired && gallery.require_password && gallery.plain_password
  const showPin = !expired && gallery.require_download_pin && gallery.plain_download_pin
  const date = gallery.event_date
    ? new Date(gallery.event_date + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : ''

  const cover = (
    <div style={{ position: 'relative', aspectRatio: '3 / 2', background: 'var(--surface-raised)', overflow: 'hidden' }}>
      {gallery.cover_r2_key && (
        <img
          src={`${WORKER_URL}/preview/${encodeURIComponent(gallery.cover_r2_key)}?share_token=${gallery.share_token}${expired ? '&allow_expired=1' : ''}`}
          alt=""
          style={{
            display: 'block', width: '100%', height: '100%', objectFit: 'cover',
            objectPosition: `${(gallery.cover_focus_x ?? 0.5) * 100}% ${(gallery.cover_focus_y ?? 0.5) * 100}%`,
            filter: expired ? 'grayscale(1) brightness(0.85)' : 'none',
          }}
          onError={e => { e.currentTarget.style.display = 'none' }}
        />
      )}
      {isNew && (
        <span data-testid="gallery-new" style={{ position: 'absolute', top: 10, right: 10, background: 'var(--accent)', color: 'var(--accent-fg)', fontSize: 11, fontWeight: 700, padding: '3px 9px', borderRadius: 999 }}>
          New
        </span>
      )}
      {(showPw || showPin) && <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 72, background: 'linear-gradient(to top, rgba(11,14,20,.75), rgba(11,14,20,0))' }} />}
    </div>
  )
  const text = (
    <div style={{ padding: '12px 14px 14px' }}>
      <p style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--text)', overflowWrap: 'anywhere' }}>{gallery.title}</p>
      <p style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--text-muted)' }}>{expired ? 'Expired' : date}</p>
    </div>
  )
  const link = { display: 'block', textDecoration: 'none' }

  return (
    <div data-testid="gallery-tile" data-expired={expired ? '1' : '0'}
      style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, overflow: 'hidden', opacity: expired ? 0.6 : 1 }}>
      <div style={{ position: 'relative' }}>
        {expired ? cover : <OpenGalleryLink gallery={gallery} client={client} data-testid="gallery-link" style={link}>{cover}</OpenGalleryLink>}
        {(showPw || showPin) && (
          <div className="flex flex-wrap gap-1.5" style={{ position: 'absolute', left: 10, right: 10, bottom: 10 }}>
            {showPw && <CopyCode label="Password" value={gallery.plain_password} dark />}
            {showPin && <CopyCode label="Download PIN" value={gallery.plain_download_pin} dark />}
          </div>
        )}
      </div>
      {expired ? text : <OpenGalleryLink gallery={gallery} client={client} style={link}>{text}</OpenGalleryLink>}
    </div>
  )
}

// Lightweight desktop equivalent of the mobile bottom sheet -- a bottom
// sheet sliding up from the screen edge isn't a desktop pattern, so this
// is a small anchored dropdown panel instead, with the same three
// controls (Event date / Show / Sort) as plain selects rather than a
// drill-down flow, since there's room to show them all at once without
// the mobile-width constraint that motivated drill-down sub-screens.
function DesktopFilterPanel({ eventDate, setEventDate, show, setShow, sort, setSort }) {
  const selectStyle = {
    width: '100%', background: 'var(--surface-raised)', border: '1px solid var(--border)',
    color: 'var(--text)', borderRadius: 8, padding: '7px 10px', fontSize: 13, outline: 'none', cursor: 'pointer',
  }

  return (
    <div className="absolute right-0 top-full mt-2 rounded-xl shadow-lg z-30 p-3 space-y-3"
      style={{ background: 'var(--surface)', border: '1px solid var(--border)', width: 220 }}>
      <div>
        <label className="text-xs font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>Event date</label>
        <select
          value={eventDate.type === 'preset' ? eventDate.value : 'custom'}
          onChange={e => {
            const v = e.target.value
            setEventDate(v === 'custom' ? { type: 'range', from: null, to: null } : { type: 'preset', value: v })
          }}
          style={selectStyle}>
          <option value="all">All time</option>
          <option value="last_month">Last month</option>
          <option value="last_3_months">Last 3 months</option>
          <option value="last_6_months">Last 6 months</option>
          <option value="last_year">Last year</option>
          <option value="last_2_years">Last 2 years</option>
          <option value="custom">Custom range...</option>
        </select>
        {eventDate.type === 'range' && (
          <div className="space-y-1.5 mt-2">
            <div>
              <label style={{ fontSize: 11, color: 'var(--text-muted)', display: 'block', marginBottom: 2 }}>From</label>
              <input type="date" value={eventDate.from || ''}
                onChange={e => setEventDate(prev => ({ ...prev, from: e.target.value || null }))}
                style={{ ...selectStyle, fontSize: 12, padding: '6px 8px' }} />
            </div>
            <div>
              <label style={{ fontSize: 11, color: 'var(--text-muted)', display: 'block', marginBottom: 2 }}>To</label>
              <input type="date" value={eventDate.to || ''}
                onChange={e => setEventDate(prev => ({ ...prev, to: e.target.value || null }))}
                style={{ ...selectStyle, fontSize: 12, padding: '6px 8px' }} />
            </div>
          </div>
        )}
      </div>
      <div>
        <label className="text-xs font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>Show</label>
        <select value={show} onChange={e => setShow(e.target.value)} style={selectStyle}>
          <option value="all">Any</option>
          <option value="active">Active only</option>
          <option value="expired">Expired only</option>
        </select>
      </div>
      <div>
        <label className="text-xs font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>Sort by</label>
        <select value={sort} onChange={e => setSort(e.target.value)} style={selectStyle}>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
        </select>
      </div>
    </div>
  )
}

function matchesEventDateFilter(dateStr, filter) {
  if (filter.type === 'preset') {
    if (filter.value === 'all') return true
    if (!dateStr) return false
    const d = new Date(dateStr)
    const now = new Date()
    const ms = 86400000
    if (filter.value === 'last_month') return d >= new Date(now - 30 * ms)
    if (filter.value === 'last_3_months') return d >= new Date(now - 91 * ms)
    if (filter.value === 'last_6_months') return d >= new Date(now - 182 * ms)
    if (filter.value === 'last_year') return d >= new Date(now - 365 * ms)
    if (filter.value === 'last_2_years') return d >= new Date(now - 730 * ms)
    return true
  }
  // type === 'range'
  if (!dateStr) return false
  const d = new Date(dateStr)
  if (filter.from && d < new Date(filter.from)) return false
  if (filter.to && d > new Date(filter.to)) return false
  return true
}

function isEventDateFilterActive(filter) {
  if (filter.type === 'preset') return filter.value !== 'all'
  return !!(filter.from || filter.to)
}

function eventDateFilterLabel(filter) {
  if (filter.type === 'preset') {
    const labels = { all: 'All time', last_month: 'Last month', last_3_months: 'Last 3 months', last_6_months: 'Last 6 months', last_year: 'Last year', last_2_years: 'Last 2 years' }
    return labels[filter.value] || 'All time'
  }
  const fmt = d => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : null
  const from = fmt(filter.from)
  const to = fmt(filter.to)
  if (from && to) return `${from} – ${to}`
  if (from) return `From ${from}`
  if (to) return `Until ${to}`
  return 'Custom range'
}

function GalleriesBody({ token, data }) {
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('newest')
  const [eventDate, setEventDate] = useState({ type: 'preset', value: 'all' })
  const [show, setShow] = useState('all')
  const [sheetOpen, setSheetOpen] = useState(false)
  const [desktopPanelOpen, setDesktopPanelOpen] = useState(false)
  const desktopPanelRef = useRef(null)

  useEffect(() => {
    if (!desktopPanelOpen) return
    function handler(e) {
      if (!desktopPanelRef.current?.contains(e.target)) setDesktopPanelOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [desktopPanelOpen])

  const allGalleries = data.galleries || []

  const filtered = allGalleries.filter(g => {
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      const matchesText = g.title?.toLowerCase().includes(q) || g.event_name?.toLowerCase().includes(q)
      if (!matchesText) return false
    }
    if (!matchesEventDateFilter(g.event_date, eventDate)) return false
    const expired = isExpiredGallery(g)
    if (show === 'active' && expired) return false
    if (show === 'expired' && !expired) return false
    return true
  })

  const sorted = [...filtered].sort((a, b) => {
    const ad = a.event_date ? new Date(a.event_date) : null
    const bd = b.event_date ? new Date(b.event_date) : null
    if (!ad && !bd) return 0
    if (!ad) return 1
    if (!bd) return -1
    return sort === 'newest' ? bd - ad : ad - bd
  })

  // Group by session, with a "General" bucket for galleries shared directly.
  const groups = []
  const groupIndex = {}
  for (const g of sorted) {
    const key = g.session_name || 'General'
    if (!(key in groupIndex)) {
      groupIndex[key] = groups.length
      groups.push({ label: key, sessionId: g.session_id || null, galleries: [] })
    }
    groups[groupIndex[key]].galleries.push(g)
  }

  const hasActiveFilters = isEventDateFilterActive(eventDate) || show !== 'all'
  const filterButton = {
    background: hasActiveFilters ? 'var(--accent-soft)' : 'var(--surface)',
    border: `1px solid ${hasActiveFilters ? 'var(--accent)' : 'var(--border)'}`,
    color: hasActiveFilters ? 'var(--link)' : 'var(--text)', cursor: 'pointer',
  }

  return (
    <div className="space-y-5" style={{ maxWidth: 1080 }} data-testid="portal-galleries">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 style={{ margin: 0, fontSize: 30, fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)' }}>Galleries</h1>
          <p style={{ margin: '6px 0 0', fontSize: 15, color: 'var(--text-muted)' }}>Tap a gallery to open it. Tap a code to copy it.</p>
        </div>

        {allGalleries.length > 1 && (
          <>
            <button onClick={() => setSheetOpen(true)}
              className="md:hidden flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg flex-shrink-0" style={filterButton}>
              <SlidersHorizontal size={13} />Filters &amp; sort
            </button>
            <div className="hidden md:block relative" ref={desktopPanelRef}>
              <button onClick={() => setDesktopPanelOpen(o => !o)}
                className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg flex-shrink-0" style={filterButton}>
                <SlidersHorizontal size={13} />Filters &amp; sort
              </button>
              {desktopPanelOpen && (
                <DesktopFilterPanel
                  eventDate={eventDate} setEventDate={setEventDate}
                  show={show} setShow={setShow}
                  sort={sort} setSort={setSort}
                />
              )}
            </div>
          </>
        )}
      </div>

      {allGalleries.length > 4 && (
        <div className="relative" style={{ maxWidth: 360 }}>
          <Search size={14} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
          <input
            value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Search galleries..."
            className="w-full text-sm rounded-lg outline-none"
            style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', padding: '8px 12px 8px 34px' }}
          />
        </div>
      )}

      {allGalleries.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <Images size={28} style={{ color: 'var(--text-muted)', marginBottom: 10 }} />
          <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>Nothing here yet</p>
          <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
            Galleries will show up here once they're ready.
          </p>
        </div>
      ) : sorted.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>No matches</p>
          <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
            Try adjusting your search or filters.
          </p>
        </div>
      ) : (
        groups.map(group => (
          <section key={group.label} data-testid="gallery-group">
            <h2 style={{ margin: '0 0 10px', fontSize: 14, fontWeight: 700, color: 'var(--text-secondary)' }}>
              {group.sessionId
                ? <Link to={`/client/${token}/sessions/${group.sessionId}`} style={{ color: 'inherit', textDecoration: 'none' }}>{group.label}</Link>
                : group.label}
            </h2>
            <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
              {group.galleries.map(g => <Tile key={g.id} gallery={g} client={data.client} />)}
            </div>
          </section>
        ))
      )}

      <ClientPortalFilterSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        eventDate={eventDate} setEventDate={setEventDate}
        show={show} setShow={setShow}
        sort={sort} setSort={setSort}
      />
    </div>
  )
}

export default function ClientPortalGalleries() {
  const { token } = useParams()
  const portal = usePortalData(token)
  return (
    <PortalScreens token={token} portal={portal}>
      {data => (
        <InvoicePortalLayout token={token} data={data}>
          <GalleriesBody token={token} data={data} />
        </InvoicePortalLayout>
      )}
    </PortalScreens>
  )
}
