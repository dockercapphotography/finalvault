// Where a logo is loaded from. A logo that came as an SVG is stored twice under
// one name: `….svg.png`, whose name is the one in the database, for emails and
// PDFs, and `….svg`, for browsers, which stays sharp at any size.

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL

export const svgTwin = key => (key?.endsWith('.svg.png') ? key.slice(0, -4) : null)
export const logoAddress = key => (key ? `${WORKER_URL}/logo/${encodeURIComponent(svgTwin(key) || key)}` : null)
