import { useState } from 'react'
import { usePortalTheme } from '../../hooks/usePortalTheme.js'

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL

// The studio's logo for the top of the Client Portal.
//
// Logos come in every colour: white-on-transparent, black, a coloured
// wordmark. Earlier versions of this header tried to guess a background and
// ended up showing initials instead. This one measures the logo itself: it
// averages the brightness of the logo's visible pixels and sits it on a dark
// tile when the logo is light, and a white tile otherwise. The tile keeps its
// own colours in both themes, so the logo reads the same on every device.
// If the logo cannot be measured or loaded, the studio's photo or initials
// and name are shown instead, exactly as before.

function studioInitials(name) {
  if (!name) return '?'
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return (words[0][0] + words[1][0]).toUpperCase()
}

// 0 (black) to 1 (white), or null if the image cannot be read.
function brightnessOf(img) {
  try {
    const w = 32
    const h = Math.max(1, Math.round((w * img.naturalHeight) / Math.max(1, img.naturalWidth)))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(img, 0, 0, w, h)
    const px = ctx.getImageData(0, 0, w, h).data
    let sum = 0
    let n = 0
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 40) continue // see-through pixels are not the logo
      sum += (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255
      n++
    }
    return n ? sum / n : null
  } catch {
    return null
  }
}

function Fallback({ branding }) {
  const initials = studioInitials(branding?.name)
  return (
    <div className="flex items-center gap-2.5 min-w-0" data-testid="portal-logo-fallback">
      {branding?.avatarR2Key ? (
        <img
          src={`${WORKER_URL}/avatar/${encodeURIComponent(branding.avatarR2Key)}`}
          alt=""
          className="w-8 h-8 rounded-lg flex-shrink-0"
          style={{ objectFit: 'cover' }}
          onError={e => { e.currentTarget.style.display = 'none' }}
        />
      ) : (
        <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: '#1a1a1a' }}>
          <span style={{ color: '#fff', fontSize: 11, fontWeight: 700 }}>{initials}</span>
        </div>
      )}
      <p className="text-sm font-semibold truncate" style={{ color: 'var(--text)' }}>
        {branding?.name || ''}
      </p>
    </div>
  )
}

// height: tile height in px. width: CSS width of the tile.
export default function PortalLogo({ branding, height = 44, width = '100%' }) {
  const [failed, setFailed] = useState(false)
  const [tile, setTile] = useState('#ffffff')
  const { resolved } = usePortalTheme()

  if (!branding) return <div style={{ height }} />
  if (!branding.logoUrl || failed) return <Fallback branding={branding} />

  // With both logos on the Profile, show the one that suits the theme
  // straight on the page: the dark-colored logo on light, the light-colored
  // logo (the main one) on dark. No tile needed.
  if (branding.logoDarkUrl) {
    const src = resolved === 'dark' ? branding.logoUrl : branding.logoDarkUrl
    return (
      <div
        data-testid="portal-logo"
        data-logo-variant={resolved === 'dark' ? 'main' : 'dark'}
        className="flex items-center justify-start overflow-hidden"
        style={{ width, height, boxSizing: 'border-box', padding: '2px 2px' }}
      >
        <img
          key={src}
          src={src}
          alt={branding.name || 'Studio logo'}
          onError={() => setFailed(true)}
          style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', display: 'block' }}
        />
      </div>
    )
  }

  return (
    <div
      data-testid="portal-logo"
      className="flex items-center justify-center overflow-hidden"
      style={{
        width, height, boxSizing: 'border-box', borderRadius: 10, padding: '6px 10px',
        background: tile, border: '1px solid var(--border)',
      }}
    >
      <img
        src={branding.logoUrl}
        alt={branding.name || 'Studio logo'}
        crossOrigin="anonymous"
        onLoad={e => {
          const b = brightnessOf(e.currentTarget)
          if (b !== null && b > 0.62) setTile('#1b2030')
        }}
        onError={() => setFailed(true)}
        style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', display: 'block' }}
      />
    </div>
  )
}
