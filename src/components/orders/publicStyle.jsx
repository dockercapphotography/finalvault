import { ArrowLeft } from 'lucide-react'
import { framingStyle } from './framing.js'
import { orderImage } from '../../utils/orderApi.js'
import { BOTTOM_INSET } from '../../utils/bottomInset.js'

// Look of the pages customers see: the order page, picked photos, their order and
// the questionnaire. FinalVault's own font and buttons, always light. A
// photographer's website can bring its own colors and fonts (brandVars), so the
// colors here are CSS variables with FinalVault's as the standard.

const v = (name, standard) => `var(--pc-${name}, ${standard})`
export const ACCENT = v('accent', '#6366f1')
const ON_ACCENT = v('on-accent', '#fff')
export const TEXT = v('text', '#111827')
export const BODY = v('body', '#374151') // longer text
export const LINE = v('line', '#e5e7eb')
export const EDGE = v('edge', '#d1d5db') // around fields and choices
export const MUTED = v('muted', '#6b7280')
export const TINT = v('tint', '#eef2ff')
export const PAPER = v('paper', '#fff')
export const BAD = '#b91c1c'

// What useBookingBranding made of a website, for Screen's brand.
export const brandVars = (bk, theme) => ({
  '--pc-accent': bk['--bk-accent'], '--pc-on-accent': bk['--bk-accent-button-text'], '--pc-tint': `rgba(${bk['--bk-accent-rgb']}, 0.1)`,
  '--pc-text': bk['--bk-ink'], '--pc-body': bk['--bk-ink'], '--pc-muted': bk['--bk-muted'], '--pc-line': bk['--bk-border'], '--pc-edge': `color-mix(in srgb, ${bk['--bk-muted']} 45%, ${bk['--bk-surface']})`,
  '--pc-paper': bk['--bk-surface'], '--pc-around': bk['--bk-bg'], '--pc-display': bk['--bk-font-display'], fontFamily: bk['--bk-font-body'], colorScheme: theme?.dark ? 'dark' : 'light',
})

// The bar at the bottom with the main button.
export const footer = { position: 'sticky', bottom: 0, zIndex: 2, background: PAPER, borderTop: `1px solid ${LINE}`, padding: `14px 20px calc(18px + ${BOTTOM_INSET})` }

export const label = { display: 'block', fontSize: 15, lineHeight: 1.35, fontWeight: 600 }
export const field = bad => ({ display: 'block', width: '100%', boxSizing: 'border-box', height: 48, marginTop: 6, padding: '0 14px', border: `1px solid ${bad ? BAD : EDGE}`, borderRadius: 10, background: PAPER, color: TEXT, fontFamily: 'inherit', fontSize: 16, fontWeight: 400 })
// inset: the line gets thicker without moving what is next to it
export const chosen = on => ({ border: `1px solid ${on ? ACCENT : EDGE}`, boxShadow: on ? `inset 0 0 0 1px ${ACCENT}` : 'none', background: on ? TINT : PAPER })
export const choice = on => ({ flex: 1, minHeight: 48, padding: '0 6px', borderRadius: 10, fontFamily: 'inherit', fontSize: 16, fontWeight: on ? 600 : 500, cursor: 'pointer', color: TEXT, ...chosen(on) })
export const textButton = { minHeight: 44, padding: 0, background: 'none', border: 'none', color: ACCENT, fontFamily: 'inherit', fontSize: 15, fontWeight: 500, cursor: 'pointer' }

// On a computer the page is a column with some gray around it.
export function Screen({ children, width = 520, brand }) {
  // Scrolls by itself: the app's root hides sideways overflow, which would stop
  // the bar with the total from staying in view.
  return (
    <div className="fv-order" style={{ height: '100dvh', overflowY: 'auto', color: TEXT, colorScheme: 'light', ...brand, background: v('around', '#f3f4f6') }}>
      {brand && <style>{'.fv-order * { font-family: inherit } .fv-order h1 { font-family: var(--pc-display) }'}</style>}
      <div className="mx-auto flex flex-col" style={{ maxWidth: width, minHeight: '100dvh', background: PAPER }}>{children}</div>
    </div>
  )
}

export function StudioLogo({ page, height = 28 }) {
  const src = page.logo_url || orderImage(page.logo_key)
  if (src) return <img src={src} alt={page.studio} style={{ height, maxWidth: 200, objectFit: 'contain', objectPosition: 'left', display: 'block' }} />
  return <span style={{ fontSize: 17, fontWeight: 600 }}>{page.studio}</span>
}

// The same top on every step: the order page's photo, the logo and a title.
//   page   : studio, logo_key and, when there is a photo, cover_*. logo_url and
//            cover_url are for pictures from elsewhere.
//   badge  : something at the right of the title
//   onBack : shows a back button, which reads out as backLabel
export function Top({ page, title, sub, badge, onBack, backLabel = 'Back', size = 28, testId, className = '' }) {
  const photo = page.cover_url || orderImage(page.cover_key)
  return (
    <header className={`relative flex flex-col justify-between shrink-0 overflow-hidden ${className}`} style={{ minHeight: photo ? 170 : 0, gap: 22, padding: '18px 20px 16px', background: '#111', color: '#fff' }}>
      {photo && <>
        <img src={photo} alt="" data-testid="page-photo" className="absolute inset-0 w-full h-full" style={framingStyle({ x: page.cover_x, y: page.cover_y, zoom: page.cover_zoom })} />
        <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(0,0,0,0.45), rgba(0,0,0,0.1) 45%, rgba(0,0,0,0.78))' }} />
      </>}
      <div className="relative flex items-center gap-1" style={{ minHeight: 28 }}>
        {onBack && <button type="button" aria-label={backLabel} onClick={onBack} className="flex items-center justify-center" style={{ width: 44, height: 44, margin: '-8px 0 -8px -12px', background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}><ArrowLeft size={22} /></button>}
        <StudioLogo page={page} />
      </div>
      <div className="relative flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 data-testid={testId} style={{ margin: 0, fontSize: size, lineHeight: 1.14, fontWeight: 700, letterSpacing: '-0.02em', overflowWrap: 'anywhere' }}>{title}</h1>
          {sub && <p style={{ margin: '3px 0 0', fontSize: 15, lineHeight: 1.4 }}>{sub}</p>}
        </div>
        {badge}
      </div>
    </header>
  )
}

export function BigButton({ children, plain, href, ...rest }) {
  const style = {
    display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', minHeight: 52, padding: '8px 14px', boxSizing: 'border-box', borderRadius: 12,
    fontFamily: 'inherit', fontSize: 16, fontWeight: 600, textDecoration: 'none', cursor: rest.disabled ? 'default' : 'pointer', opacity: rest.disabled ? 0.45 : 1,
    background: plain ? PAPER : ACCENT, color: plain ? TEXT : ON_ACCENT, border: `1px solid ${plain ? EDGE : ACCENT}`,
  }
  return href ? <a href={href} target="_blank" rel="noopener noreferrer" style={style} {...rest}>{children}</a> : <button type="button" style={style} {...rest}>{children}</button>
}

export const Total = ({ amount, testId }) => <div className="flex items-baseline justify-between" style={{ marginBottom: 10 }}><span style={{ fontSize: 16 }}>Total</span><b data-testid={testId} style={{ fontSize: 26, lineHeight: 1.2, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{amount}</b></div>

// Ways to pay, one under the other. about: what it says below each one.
export function Methods({ methods, value, onChange, name, about }) {
  return (
    <fieldset style={{ margin: 0, padding: 0, border: 'none' }}>
      <legend style={{ ...label, padding: 0, marginBottom: 10 }}>How do you want to pay?</legend>
      <div className="flex flex-col gap-2.5">{methods.map(m => (
        <label key={m.id} className="flex items-center gap-3.5" style={{ minHeight: 60, padding: '8px 16px', boxSizing: 'border-box', borderRadius: 12, cursor: 'pointer', ...chosen(value === m.id) }}>
          <input type="radio" name="method" checked={value === m.id} onChange={() => onChange(m.id)} style={{ width: 20, height: 20, margin: 0, accentColor: ACCENT }} />
          <span><b style={{ display: 'block', fontSize: 16, fontWeight: 600 }}>{name(m.id)}</b><span style={{ fontSize: 14, color: MUTED }}>{about(m)}</span></span>
        </label>
      ))}</div>
    </fieldset>
  )
}

export function Notice({ title, children }) {
  return (
    <Screen>
      <div className="flex-1 flex flex-col justify-center px-6 pb-20">
        <h1 style={{ margin: '0 0 10px', fontSize: 28, lineHeight: 1.15, fontWeight: 700, letterSpacing: '-0.02em' }}>{title}</h1>
        <div style={{ fontSize: 16, lineHeight: 1.5 }}>{children}</div>
      </div>
    </Screen>
  )
}
