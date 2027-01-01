// How the printed sign may look. A saved style holds only what was changed.

// Four that stay readable from a few feet away. wide: Archivo's expanded cut,
// for the headline, prices and "Scan to order".
export const SIGN_FONTS = {
  wide: { label: 'Wide', family: 'Archivo', wide: true, query: 'Archivo:wdth,wght@100..125,400..900' },
  condensed: { label: 'Tall', family: 'Barlow Condensed', query: 'Barlow+Condensed:wght@400;700;800;900' },
  round: { label: 'Round', family: 'Montserrat', query: 'Montserrat:wght@400;700;800;900' },
  slab: { label: 'Slab', family: 'Roboto Slab', query: 'Roboto+Slab:wght@400;700;800;900' },
}
export const SIGN_SIZES = { s: 0.86, m: 1, l: 1.15 }

// The logo takes the color of the text, unless told otherwise. logo_file says
// which one from Account is used first.
export const LOGO_COLORS = [['text', 'Same as the text'], ['original', 'Original'], ['white', 'All white'], ['black', 'All black']]

export const SIGN_SETS = [
  { name: 'Black', bg: '#ffffff', ink: '#000000', block: '#000000', block_ink: '#ffffff' },
  { name: 'Blue', bg: '#ffffff', ink: '#000000', block: '#0a2fd6', block_ink: '#ffffff' },
  { name: 'Purple', bg: '#ffffff', ink: '#1e0a4a', block: '#5b21b6', block_ink: '#ffffff' },
  { name: 'Teal', bg: '#ffffff', ink: '#042f2e', block: '#0f6b66', block_ink: '#ffffff' },
  { name: 'Yellow', bg: '#ffffff', ink: '#000000', block: '#ffd60a', block_ink: '#000000' },
  { name: 'Dark', bg: '#0b0f19', ink: '#ffffff', block: '#ffffff', block_ink: '#0b0f19' },
]
const DEFAULTS = { font: 'wide', size: 'm', bg: '#ffffff', ink: '#000000', block: '#000000', block_ink: '#ffffff', logo: true, logo_color: 'text', logo_file: 'dark', blurbs: true, pay: true }

export function signStyle(saved) {
  const s = { ...DEFAULTS, ...saved }
  if (!SIGN_FONTS[s.font]) s.font = DEFAULTS.font
  if (!SIGN_SIZES[s.size]) s.size = DEFAULTS.size
  if (!LOGO_COLORS.some(([id]) => id === s.logo_color)) s.logo_color = DEFAULTS.logo_color
  for (const k of ['bg', 'ink', 'block', 'block_ink']) if (!/^#[0-9a-f]{6}$/i.test(s[k])) s[k] = DEFAULTS[k]
  return s
}

// Only what differs from the standard sign.
export const styleToSave = style => Object.fromEntries(Object.entries(style).filter(([k, v]) => k in DEFAULTS && DEFAULTS[k] !== v))

function light(hex) {
  const [r, g, b] = [1, 3, 5].map(i => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function readable(a, b) {
  const [x, y] = [light(a), light(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05) >= 4.5
}
