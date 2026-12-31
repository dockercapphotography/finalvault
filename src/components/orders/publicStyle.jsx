import { useEffect } from 'react'
import { orderImage } from '../../utils/orderApi.js'

// Look of the two pages customers see. Always light, whatever the app does.

export const FONT_LINK = 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@100..125,400..900&display=swap'
export const BLUE = '#0a2fd6'
export const LINE = '#d9dfe6'
export const MUTED = '#4b5563'
export const HEAVY = { fontWeight: 900, fontStretch: '118%', letterSpacing: '-0.03em' }

export function useOrderFont() {
  useEffect(() => {
    if (document.querySelector(`link[href="${FONT_LINK}"]`)) return
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = FONT_LINK
    document.head.appendChild(link)
  }, [])
}

export function Screen({ children }) {
  useOrderFont()
  // Scrolls by itself: the app's root hides sideways overflow, which would stop
  // the bar with the total from staying in view.
  return (
    <div className="fv-order" style={{ height: '100dvh', overflowY: 'auto', background: '#fff', color: '#000', colorScheme: 'light', fontFamily: 'Archivo, Arial, sans-serif' }}>
      <style>{'.fv-order, .fv-order * { font-family: Archivo, Arial, sans-serif }'}</style>
      <div className="mx-auto flex flex-col" style={{ maxWidth: 520, minHeight: '100dvh' }}>{children}</div>
    </div>
  )
}

export function StudioLogo({ page, height = 28 }) {
  if (page.logo_key) return <img src={orderImage(page.logo_key)} alt={page.studio} style={{ height, maxWidth: 200, objectFit: 'contain', objectPosition: 'left', display: 'block' }} />
  return <span style={{ fontSize: 18, fontWeight: 700 }}>{page.studio}</span>
}

export function BigButton({ children, plain, href, ...rest }) {
  const style = {
    display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', minHeight: 54, padding: '8px 14px', boxSizing: 'border-box', borderRadius: 8,
    fontFamily: 'inherit', fontSize: 18, fontWeight: 700, textDecoration: 'none', cursor: 'pointer', opacity: rest.disabled ? 0.45 : 1,
    background: plain ? '#fff' : '#000', color: plain ? '#000' : '#fff', border: '2px solid #000',
  }
  return href ? <a href={href} target="_blank" rel="noopener noreferrer" style={style} {...rest}>{children}</a> : <button type="button" style={style} {...rest}>{children}</button>
}

export function Notice({ title, children }) {
  return (
    <Screen>
      <div className="flex-1 flex flex-col justify-center px-6 pb-20">
        <h1 style={{ margin: '0 0 10px', fontSize: 34, lineHeight: 1.05, ...HEAVY }}>{title}</h1>
        <div style={{ fontSize: 18, lineHeight: 1.45 }}>{children}</div>
      </div>
    </Screen>
  )
}
