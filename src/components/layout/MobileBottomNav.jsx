import { NavLink } from 'react-router-dom'
import { BOTTOM_INSET } from '../../utils/bottomInset.js'

// Phone bottom menu. Used by the app (Sidebar), the microsite editor and,
// from v1.7.0, the client shot list page. The optional props only exist for
// pages outside the app's own theme (the shot list page uses the
// photographer's branding colors); everything defaults to the app's look.
//   navStyle      -- merged into the bar's style (e.g. background, border)
//   activeColor / inactiveColor -- label colors
//   item.color    -- one item in its own color (e.g. a red "Add photo")
//   item.badge    -- a small count on the icon (hidden when 0 / empty)
export default function MobileBottomNav({ items, breakpoint = 'md', navStyle, activeColor = 'var(--text)', inactiveColor = 'var(--text-muted)' }) {
  const hiddenClass = breakpoint === 'lg' ? 'lg:hidden' : 'md:hidden'

  return (
    <nav
      className={`${hiddenClass} fixed bottom-0 left-0 right-0 z-40 flex items-center justify-evenly`}
      style={{
        background: 'var(--surface)',
        borderTop: '1px solid var(--border)',
        // 60px of bar plus the device's bottom inset (see utils/bottomInset.js).
        // With a plain height of 60 the inset ate into the bar (border-box),
        // squeezing the icons and labels out of line.
        height: `calc(60px + ${BOTTOM_INSET})`,
        paddingBottom: BOTTOM_INSET,
        ...navStyle,
      }}
    >
      {items.map(({ to, onClick, label, icon: Icon, end, active, testId, color, badge }) => {
        const content = (
          <>
            <span style={{ position: 'relative', display: 'inline-flex' }}>
              <Icon size={18} />
              {!!badge && (
                <span data-testid={testId ? `${testId}-badge` : undefined}
                  style={{ position: 'absolute', top: -6, left: 11, minWidth: 16, height: 16, padding: '0 4px', boxSizing: 'border-box', borderRadius: 999, background: '#dc2626', color: '#fff', fontSize: 10, fontWeight: 700, lineHeight: '16px', textAlign: 'center' }}>
                  {badge}
                </span>
              )}
            </span>
            <span style={{ fontSize: 10 }}>{label}</span>
          </>
        )
        if (to) {
          return (
            <NavLink
              key={to}
              to={to}
              end={end}
              data-testid={testId}
              className="flex flex-col items-center justify-center flex-1 h-full transition-colors"
              style={({ isActive }) => ({
                color: color || (isActive ? activeColor : inactiveColor),
                fontWeight: isActive ? '500' : '400',
                gap: 3,
              })}
            >
              {content}
            </NavLink>
          )
        }
        return (
          <button
            key={label}
            onClick={onClick}
            data-testid={testId}
            aria-pressed={active ? 'true' : undefined}
            className="flex flex-col items-center justify-center flex-1 h-full transition-colors"
            style={{
              color: color || (active ? activeColor : inactiveColor),
              fontWeight: active || color ? '500' : '400',
              gap: 3,
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            {content}
          </button>
        )
      })}
    </nav>
  )
}
