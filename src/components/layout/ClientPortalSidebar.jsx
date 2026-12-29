import { NavLink, useLocation } from 'react-router-dom'
import { House, CalendarDays, Images, MessageSquare, FileText, Receipt, ClipboardList, ListChecks, MoreHorizontal } from 'lucide-react'
import PortalLogo from './PortalLogo.jsx'
import PortalThemeToggle from './PortalThemeToggle.jsx'

// The Client Portal's navigation: a sidebar on a computer, a top bar and a
// bottom bar on a phone. Each link can carry a count of what is waiting
// there (contracts to sign, invoices to pay, ...). Pages pass those counts in
// as numbers; zero shows nothing.
//
// v1.7.2: the studio's logo sits at the top (see PortalLogo for how a logo of
// any colour stays readable), the badges are numbers instead of dots, the
// phone bar keeps its busiest sections and puts the rest under "More", and
// there is an Auto / Light / Dark switch (Auto follows the device).

export function CountBadge({ n }) {
  if (!n || n < 1) return null
  return (
    <span
      data-testid="nav-count"
      className="flex items-center justify-center"
      style={{
        minWidth: 20, height: 20, boxSizing: 'border-box', padding: '0 6px', borderRadius: 10,
        background: 'var(--accent)', color: 'var(--accent-fg)',
        fontSize: 11, fontWeight: 700, lineHeight: 1, flexShrink: 0,
      }}
    >
      {n > 9 ? '9+' : n}
    </span>
  )
}

export default function ClientPortalSidebar({
  token,
  branding,
  pendingContracts = 0,
  pendingQuestionnaires = 0,
  pendingInvoices = 0,
  pendingShotLists = 0,
  pendingMessages = 0,
  pendingGalleries = 0,
}) {
  const { pathname } = useLocation()

  const navItems = [
    { to: `/client/${token}/home`, label: 'Home', icon: House, count: 0 },
    { to: `/client/${token}/sessions`, label: 'Sessions', icon: CalendarDays, count: 0 },
    { to: `/client/${token}/galleries`, label: 'Galleries', icon: Images, count: pendingGalleries },
    { to: `/client/${token}/messages`, label: 'Messages', icon: MessageSquare, count: pendingMessages },
    { to: `/client/${token}/contracts`, label: 'Contracts', icon: FileText, count: pendingContracts },
    { to: `/client/${token}/invoices`, label: 'Invoices', icon: Receipt, count: pendingInvoices },
    { to: `/client/${token}/questionnaires`, label: 'Questionnaires', icon: ClipboardList, count: pendingQuestionnaires },
    { to: `/client/${token}/shot-lists`, label: 'Shot lists', icon: ListChecks, count: pendingShotLists },
  ]

  // The phone bar has room for a few sections. Everything else is behind
  // "More", whose badge adds up what is waiting inside it.
  const moreCount = pendingContracts + pendingInvoices + pendingQuestionnaires + pendingShotLists
  const moreActive = /\/(more|contracts|invoices|questionnaires|shot-lists)(\/|$)/.test(pathname)

  const phoneItems = [
    { to: `/client/${token}/home`, label: 'Home', icon: House, count: 0 },
    { to: `/client/${token}/sessions`, label: 'Sessions', icon: CalendarDays, count: 0 },
    { to: `/client/${token}/galleries`, label: 'Galleries', icon: Images, count: pendingGalleries },
    { to: `/client/${token}/messages`, label: 'Messages', icon: MessageSquare, count: pendingMessages },
  ]

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden md:flex w-[232px] flex-col py-6 px-3.5 shrink-0" style={{
        background: 'var(--surface)',
        borderRight: '1px solid var(--border)',
      }}>
        <div className="px-1 pb-4 mb-4" style={{ borderBottom: '1px solid var(--border)', minHeight: 44 }}>
          <PortalLogo branding={branding} height={44} />
        </div>
        <nav className="flex flex-col gap-0.5">
          {navItems.map(({ to, label, icon: Icon, count }) => (
            <NavLink
              key={to}
              to={to}
              className="flex items-center gap-3 px-3 py-2.5 rounded-[10px] text-sm transition-colors"
              style={({ isActive }) => ({
                background: isActive ? 'var(--accent-soft)' : 'transparent',
                color: isActive ? 'var(--link)' : 'var(--text-secondary)',
                fontWeight: isActive ? 600 : 500,
              })}
            >
              <Icon size={18} />
              <span className="flex-1">{label}</span>
              <CountBadge n={count} />
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto pt-6">
          <p className="text-xs font-semibold mb-1.5 px-1" style={{ color: 'var(--text-secondary)' }}>Appearance</p>
          <PortalThemeToggle />
        </div>
      </aside>

      {/* Mobile top header */}
      {/* ClientPortalLayout adds matching top padding to its <main> so page
          content does not render underneath this fixed bar. */}
      {branding && (
        <div
          className="md:hidden fixed top-0 left-0 right-0 z-40 flex items-center px-4"
          style={{
            background: 'var(--surface)',
            borderBottom: '1px solid var(--border)',
            height: 56,
            paddingTop: 'env(safe-area-inset-top)',
          }}
        >
          <PortalLogo branding={branding} height={34} width={132} />
        </div>
      )}

      {/* Mobile bottom nav */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 flex items-center justify-evenly"
        style={{
          background: 'var(--surface)',
          borderTop: '1px solid var(--border)',
          height: 72,
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}
      >
        {phoneItems.map(({ to, label, icon: Icon, count }) => (
          <NavLink
            key={to}
            to={to}
            className="flex flex-col items-center justify-center flex-1 min-w-0 px-0.5 h-full"
            style={({ isActive }) => ({
              color: isActive ? 'var(--link)' : 'var(--text-secondary)',
              fontWeight: isActive ? 600 : 500,
              gap: 4,
            })}
          >
            {({ isActive }) => (
              <>
                <span className="relative flex items-center justify-center"
                  style={{ width: 48, height: 28, borderRadius: 14, background: isActive ? 'var(--accent-soft)' : 'transparent' }}>
                  <Icon size={20} />
                  {count > 0 && <span className="absolute" style={{ top: -4, left: '50%', marginLeft: 4 }}><CountBadge n={count} /></span>}
                </span>
                <span style={{ fontSize: 11 }}>{label}</span>
              </>
            )}
          </NavLink>
        ))}
        <NavLink
          to={`/client/${token}/more`}
          className="flex flex-col items-center justify-center flex-1 min-w-0 px-0.5 h-full"
          style={{ color: moreActive ? 'var(--link)' : 'var(--text-secondary)', fontWeight: moreActive ? 600 : 500, gap: 4 }}
        >
          <span className="relative flex items-center justify-center"
            style={{ width: 48, height: 28, borderRadius: 14, background: moreActive ? 'var(--accent-soft)' : 'transparent' }}>
            <MoreHorizontal size={20} />
            {moreCount > 0 && <span className="absolute" style={{ top: -4, left: '50%', marginLeft: 4 }}><CountBadge n={moreCount} /></span>}
          </span>
          <span style={{ fontSize: 11 }}>More</span>
        </NavLink>
      </nav>
    </>
  )
}
