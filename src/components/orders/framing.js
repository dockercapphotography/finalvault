// How a photo sits in its frame: { x, y, zoom }.
//   zoom 1 fills the frame. x, y: 0-100, how far along the part that sticks out
//   (0 = left or top edge showing), so the same numbers work at any size.
//   Along a side where the photo is smaller than the frame it is centered.
// sizes: { W, H } the frame, { w, h } the photo, whole = may zoom out to fit.

export const MAX_ZOOM = 5
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const round = v => Math.round(v * 100) / 100

export function photoRect({ x, y, zoom }, { W, H, w, h, whole }) {
  const fill = Math.max(W / w, H / h)
  const low = whole ? Math.min(W / w, H / h) / fill : 1
  const k = fill * clamp(zoom, low, MAX_ZOOM)
  const pw = w * k, ph = h * k
  return { w: pw, h: ph, low, left: pw > W ? ((W - pw) * x) / 100 : (W - pw) / 2, top: ph > H ? ((H - ph) * y) / 100 : (H - ph) / 2 }
}

export function clampFraming({ x, y, zoom }, sizes) {
  const { low } = photoRect({ x, y, zoom }, sizes)
  return { x: round(clamp(x, 0, 100)), y: round(clamp(y, 0, 100)), zoom: Math.min(MAX_ZOOM, Math.max(low, zoom)) }
}

export function moveFraming(f, sizes, dx, dy) {
  const r = photoRect(f, sizes)
  return {
    ...f,
    x: r.w > sizes.W + 0.5 ? clamp((100 * (r.left + dx)) / (sizes.W - r.w), 0, 100) : f.x,
    y: r.h > sizes.H + 0.5 ? clamp((100 * (r.top + dy)) / (sizes.H - r.h), 0, 100) : f.y,
  }
}

// Zooms while the point (px, py) of the frame keeps showing the same spot.
export function zoomFraming(f, sizes, zoom, px = sizes.W / 2, py = sizes.H / 2) {
  const a = photoRect(f, sizes), next = { ...f, zoom: clamp(zoom, a.low, MAX_ZOOM) }, b = photoRect(next, sizes)
  const left = px - ((px - a.left) * b.w) / a.w, top = py - ((py - a.top) * b.h) / a.h
  return {
    zoom: next.zoom,
    x: b.w > sizes.W + 0.5 ? clamp((100 * left) / (sizes.W - b.w), 0, 100) : f.x,
    y: b.h > sizes.H + 0.5 ? clamp((100 * top) / (sizes.H - b.h), 0, 100) : f.y,
  }
}

// The same framing in CSS, for an <img> that fills a frame of any shape.
// Only for zoom 1 and up.
export const framingStyle = ({ x, y, zoom }) => ({
  objectFit: 'cover', objectPosition: `${x}% ${y}%`, transform: zoom > 1 ? `scale(${zoom})` : undefined, transformOrigin: `${x}% ${y}%`,
})

// The framed part as a square picture of its own.
export function drawFramed(source, framing, edge) {
  const cv = document.createElement('canvas')
  cv.width = cv.height = edge
  const g = cv.getContext('2d')
  g.fillStyle = '#fff'
  g.fillRect(0, 0, edge, edge)
  g.imageSmoothingQuality = 'high'
  const r = photoRect(framing, { W: edge, H: edge, w: source.width, h: source.height, whole: true })
  g.drawImage(source, r.left, r.top, r.w, r.h)
  return cv
}
