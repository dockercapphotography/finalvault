import { freeSpot, freshPrints, scatter, tidyPrints, tidySpot } from './prints.js'

// Collage maker: the engine (geometry, drawing, layout changes).
//
// Plain JavaScript with no page elements in it, so the preview, the export
// and the Tools page thumbnail all share the same drawing code. A Collage
// holds:
//   S     what the photographer made: plain JSON, saved as is
//   pics  Map of photo id -> { id, name, w, h, cv, blob, low, status }
//         cv = working copy (up to 1600 px), blob = the full-size file,
//         low = a tiny blurred stand-in while the full file loads
//   logo  { cv, w, h, key } or null
//
// Every size in S is in output pixels, so nothing depends on the screen.

export const SIZES = [
  { name: 'Portrait 4:5', short: 'Portrait', w: 1080, h: 1350, social: true },
  { name: 'Square 1:1', short: 'Square', w: 1080, h: 1080, social: true },
  { name: 'Story 9:16', short: 'Story', w: 1080, h: 1920, social: true },
  { name: 'Landscape 16:9', short: 'Wide', w: 1920, h: 1080, social: true },
  { name: 'Print 6 × 4 in', short: '6 × 4', w: 1800, h: 1200 },
  { name: 'Print 10 × 8 in', short: '10 × 8', w: 3000, h: 2400 },
]
export const sizeKey = s => `${s.w}x${s.h}`
export const SOCIAL_SIZES = SIZES.filter(s => s.social)

export const FONTS = [
  ['Geist', 600], ['Bebas Neue', 400], ['Anton', 400], ['Montserrat', 700],
  ['Bangers', 400], ['Permanent Marker', 400], ['Playfair Display', 600], ['Courier Prime', 400],
]
const FONT_NAMES = FONTS.map(f => f[0])

// Starter layouts: columns, rows, cells as [column, row, width, height].
export const PRESETS = [
  ['Two side by side', 2, 1],
  ['Two stacked', 1, 2],
  ['Four equal', 2, 2],
  ['Six equal', 2, 3],
  ['Nine equal', 3, 3],
  ['Large left, two right', 3, 2, [[0, 0, 2, 2], [2, 0, 1, 1], [2, 1, 1, 1]]],
  ['Large top, two below', 2, 3, [[0, 0, 2, 2], [0, 2, 1, 1], [1, 2, 1, 1]]],
  ['Large top, three below', 3, 4, [[0, 0, 3, 3], [0, 3, 1, 1], [1, 3, 1, 1], [2, 3, 1, 1]]],
  ['One large, five small', 3, 3, [[0, 0, 2, 2], [2, 0, 1, 1], [2, 1, 1, 1], [0, 2, 1, 1], [1, 2, 1, 1], [2, 2, 1, 1]]],
  ['Wide middle', 2, 3, [[0, 0, 1, 1], [1, 0, 1, 1], [0, 1, 2, 1], [0, 2, 1, 1], [1, 2, 1, 1]]],
].map(([name, cols, rows, cells]) => ({
  name, cols, rows,
  cells: cells || Array.from({ length: cols * rows }, (_, i) => [i % cols, Math.floor(i / cols), 1, 1]),
}))

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
export const MAX_ZOOM = 6
export const MAX_COLS = 20
export const MAX_ROWS = 10
export const MAX_SLIDES = 10

const PRINTS_BG = '#dfe3e9'
const newCell = (c, r) => ({ c, r, w: 1, h: 1, p: null, z: 1, x: 0.5, y: 0.5, f: false })
const overlaps = (a, b) => a.c < b.c + b.w && b.c < a.c + a.w && a.r < b.r + b.h && b.r < a.r + a.h
const sum = list => list.reduce((a, b) => a + b, 0)

export function freshState() {
  return {
    cols: 2, rows: 2, W: 1080, H: 1350, gap: 16, pad: 16, rad: 0, bg: '#ffffff',
    fmt: 'jpeg', q: 90, scale: 1, cw: [1, 1], rh: [1, 1], slides: 1, set: [], ph: {},
    cap: { on: true, font: 'Geist', size: 34, color: '#ffffff', fx: 'shadow', pos: 'bl' },
    texts: [],
    wm: { on: true, size: 18, op: 75, x: 0.87, y: 0.95, tint: 'none', src: 'main' },
    cells: [0, 1, 2, 3].map(i => newCell(i % 2, i >> 1)),
    // kind 'prints': scattered prints instead of a grid, see prints.js.
    // at: their places at the other sizes, grid: the grid they came from.
    kind: 'grid', pr: freshPrints(), at: {}, grid: null,
  }
}

// Fills every empty spot in the grid with a single cell.
function plug(S) {
  for (let r = 0; r < S.rows; r++) {
    for (let c = 0; c < S.cols; c++) {
      const n = newCell(c, r)
      if (!S.cells.some(o => overlaps(o, n))) S.cells.push(n)
    }
  }
  S.cells.sort((a, b) => a.r - b.r || a.c - b.c)
}

// Saved collages and layouts are checked field by field before use, so an
// old or damaged one can never break the editor.
export function tidyState(input) {
  const o = input && typeof input === 'object' ? input : {}
  const d = freshState()
  const num = (v, a, b, e) => (v !== null && v !== '' && Number.isFinite(+v) ? clamp(+v, a, b) : e)
  const int = (v, a, b, e) => Math.round(num(v, a, b, e))
  const one = (v, list, e) => (list.includes(v) ? v : e)
  const hex = (v, e) => (/^#[0-9a-f]{6}$/i.test(v) ? v : e)
  const frame = v => ({ z: num(v?.z, 0, MAX_ZOOM, 1), x: num(v?.x, 0, 1, 0.5), y: num(v?.y, 0, 1, 0.5) })

  const S = {
    slides: int(o.slides, 1, MAX_SLIDES, 1),
    cols: int(o.cols, 1, MAX_COLS, 2), rows: int(o.rows, 1, MAX_ROWS, 2),
    H: int(o.H, 100, 8000, d.H),
    gap: int(o.gap, 0, 4000, 16), pad: int(o.pad, 0, 4000, 16), rad: int(o.rad, 0, 4000, 0),
    bg: hex(o.bg, d.bg),
    fmt: one(o.fmt, ['jpeg', 'webp', 'png'], 'jpeg'), q: int(o.q, 10, 100, 90), scale: int(o.scale, 1, 3, 1),
  }
  S.W = int(o.W / S.slides, 100, 8000, d.W) * S.slides
  S.set = SOCIAL_SIZES.map(sizeKey).filter(k => Array.isArray(o.set) && o.set.includes(k))

  const cap = o.cap || {}
  S.cap = {
    on: cap.on !== false, font: one(cap.font, FONT_NAMES, FONT_NAMES[0]), size: int(cap.size, 8, 300, 34),
    color: hex(cap.color, '#ffffff'), fx: one(cap.fx, ['none', 'shadow', 'outline'], 'shadow'),
    pos: one(cap.pos, ['bl', 'bc', 'br', 'tl', 'tc', 'tr'], 'bl'),
  }

  S.ph = {}
  for (const [id, v] of Object.entries(o.ph && typeof o.ph === 'object' ? o.ph : {})) {
    if (!/^[a-z0-9-]{6,40}$/i.test(id) || !v || typeof v !== 'object') continue
    const ws = {}
    for (const [k, f] of Object.entries(v.ws || {})) if (/^\d+x\d+$/.test(k)) ws[k] = frame(f)
    S.ph[id] = {
      f: !!v.f, w: frame(v.w), ws, k: String(v.k || ''), cap: String(v.cap ?? '').slice(0, 120),
      adj: { b: int(v.adj?.b, -100, 100, 0), c: int(v.adj?.c, -100, 100, 0), w: int(v.adj?.w, -100, 100, 0) },
    }
  }

  const tracks = (a, n) => Array.from({ length: n }, (_, i) => num(a?.[i], 0.01, 100, 1))
  S.cw = tracks(o.cw, S.cols)
  S.rh = tracks(o.rh, S.rows)

  S.texts = (Array.isArray(o.texts) ? o.texts : []).slice(0, 40).map(t => ({
    t: String(t?.t ?? '').slice(0, 300), font: one(t?.font, FONT_NAMES, FONT_NAMES[0]), size: int(t?.size, 8, 600, 80),
    color: hex(t?.color, '#ffffff'), fx: one(t?.fx, ['none', 'shadow', 'outline'], 'none'),
    al: one(t?.al, ['left', 'center', 'right'], 'center'), op: int(t?.op, 5, 100, 100),
    x: num(t?.x, 0, 1, 0.5), y: num(t?.y, 0, 1, 0.5),
  }))

  const wm = o.wm || {}
  S.wm = {
    on: wm.on !== false, size: num(wm.size, 2, 100, 18), op: int(wm.op, 5, 100, 75),
    x: num(wm.x, 0, 1, 0.87), y: num(wm.y, 0, 1, 0.95),
    tint: one(wm.tint, ['none', '#ffffff', '#000000'], 'none'), src: one(wm.src, ['main', 'dark'], 'main'),
  }

  S.kind = o.kind === 'prints' ? 'prints' : 'grid'
  S.pr = tidyPrints(o.pr, num, hex)
  S.grid = o.grid && typeof o.grid === 'object' ? o.grid : null
  S.at = {}
  if (S.kind === 'prints') {
    S.cells = (Array.isArray(o.cells) ? o.cells : []).slice(0, 300).map(c => ({ ...newCell(0, 0), p: typeof c?.p === 'string' ? c.p : null, ...frame(c), f: !!c?.f, d: tidySpot(c?.d, num) }))
    for (const [k, list] of Object.entries(o.at && typeof o.at === 'object' ? o.at : {})) {
      if (/^\d+x\d+$/.test(k) && Array.isArray(list)) S.at[k] = list.slice(0, 300).map(v => ({ id: String(v?.id || ''), d: tidySpot(v?.d, num) }))
    }
    return S
  }

  S.cells = []
  for (const c of Array.isArray(o.cells) ? o.cells : []) {
    const k = {
      c: int(c?.c, 0, MAX_COLS - 1, 0), r: int(c?.r, 0, MAX_ROWS - 1, 0),
      w: int(c?.w, 1, MAX_COLS, 1), h: int(c?.h, 1, MAX_ROWS, 1),
      p: typeof c?.p === 'string' ? c.p : null, ...frame(c), f: !!c?.f,
    }
    if (k.c + k.w <= S.cols && k.r + k.h <= S.rows && !S.cells.some(q => overlaps(q, k))) S.cells.push(k)
  }
  plug(S)
  return S
}

const measure = document.createElement('canvas').getContext('2d')
const fontCss = (t, px) => {
  const f = FONTS.find(x => x[0] === t.font) || FONTS[0]
  return `${f[1]} ${px}px "${f[0]}", sans-serif`
}
const isLight = c => parseInt(c.slice(1, 3), 16) * 0.3 + parseInt(c.slice(3, 5), 16) * 0.59 + parseInt(c.slice(5), 16) * 0.11 > 128

function makeCanvas(w, h) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  return c
}

export function tintImage(src, color) {
  if (color === 'none') return src
  const c = makeCanvas(src.width, src.height)
  const g = c.getContext('2d')
  g.drawImage(src, 0, 0)
  g.globalCompositeOperation = 'source-in'
  g.fillStyle = color
  g.fillRect(0, 0, c.width, c.height)
  return c
}

// Brightness, contrast and warmth. maxW: no point adjusting more pixels than
// will be drawn.
export function adjustImage(src, a, maxW) {
  if (!a || (!a.b && !a.c && !a.w)) return src
  const w = Math.max(1, Math.min(src.width, Math.ceil(maxW || src.width)))
  const c = makeCanvas(w, (src.height * w) / src.width)
  const g = c.getContext('2d', { willReadFrequently: true })
  g.imageSmoothingQuality = 'high'
  g.drawImage(src, 0, 0, c.width, c.height)
  const im = g.getImageData(0, 0, c.width, c.height)
  const d = im.data
  const table = m => Uint8ClampedArray.from({ length: 256 }, (_, v) => {
    let t = Math.pow(v / 255, Math.pow(2, -a.b / 100)) * m
    t = (t - 0.5) * (a.c < 0 ? 1 + a.c / 160 : 1 + a.c / 80) + 0.5
    return t * 255
  })
  const red = table(1 + a.w / 500), green = table(1), blue = table(1 - a.w / 500)
  for (let i = 0; i < d.length; i += 4) {
    d[i] = red[d[i]]
    d[i + 1] = green[d[i + 1]]
    d[i + 2] = blue[d[i + 2]]
  }
  g.putImageData(im, 0, 0)
  return c
}

function drawInk(g, line, x, y, size, t) {
  const light = isLight(t.color)
  if (t.fx === 'outline') {
    g.strokeStyle = light ? '#000' : '#fff'
    g.lineWidth = size * 0.12
    g.lineJoin = 'round'
    g.strokeText(line, x, y)
  }
  if (t.fx === 'shadow') {
    g.shadowColor = light ? '#000c' : '#fffc'
    g.shadowBlur = size * 0.18
    g.shadowOffsetY = size * 0.04
  }
  g.fillText(line, x, y)
}

const signature = (cols, rows, cells) => [cols, rows, ...cells.map(c => c.join('.')).sort()].join('|')

export class Collage {
  constructor(state, pics = new Map(), logo = null) {
    this.S = state
    this.pics = pics
    this.logo = logo
  }

  // ── Size and grid geometry ──────────────────────────────────────────────

  get slideW() { return this.S.W / this.S.slides }
  get sizeKey() { return `${this.S.W}x${this.S.H}` }
  get isPrints() { return this.S.kind === 'prints' }
  get hasPhotos() { return this.S.cells.some(c => c.p) }

  // In a carousel whose columns divide evenly into slides, every slide edge
  // falls in the middle of a gap.
  groups(isCol) {
    const { slides, cols } = this.S
    return isCol && slides > 1 && cols % slides === 0 ? slides : 1
  }

  axis(isCol) {
    const S = this.S
    const n = isCol ? S.cols : S.rows
    const weights = isCol ? S.cw : S.rh
    const G = this.groups(isCol)
    const per = n / G
    const len = (isCol ? S.W : S.H) / G
    const out = []
    for (let q = 0; q < G; q++) {
      const start = q * len + (q ? S.gap / 2 : S.pad)
      const end = (q + 1) * len - (q < G - 1 ? S.gap / 2 : S.pad)
      const part = weights.slice(q * per, (q + 1) * per)
      const total = sum(part)
      const room = Math.max(per, end - start - S.gap * (per - 1))
      let at = start
      for (const w of part) {
        const o = { a: at, b: at + (room * w) / total }
        at = o.b + S.gap
        out.push(o)
      }
    }
    return out
  }

  isSeam(isCol, i) { return this.groups(isCol) > 1 && (i + 1) % (this.S.cols / this.S.slides) === 0 }

  // ── Scattered prints ────────────────────────────────────────────────────

  // The whole print with its paper edge, before it is turned.
  paper(c) {
    const q = (this.slideW * this.S.pr.size) / 100, w = c.d.w * q, h = c.d.h * q
    const x = c.d.u * this.slideW - w / 2, y = c.d.v * this.S.H - h / 2
    const edge = (Math.min(w, h) * this.S.pr.edge) / 100
    return { x, y, w, h, edge, lip: this.S.pr.lip ? Math.max(edge, Math.min(w, h) * 0.02) * 2.6 : edge }
  }
  // In degrees.
  turn(c) { return c.d ? c.d.a * this.S.pr.tilt + (c.d.t || 0) : 0 }

  // The corners of a cell or print on the canvas.
  corners(c) {
    const b = c.d ? this.paper(c) : this.rect(c), a = (this.turn(c) * Math.PI) / 180
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2, cos = Math.cos(a), sin = Math.sin(a)
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => {
      const x = (i * b.w) / 2, y = (j * b.h) / 2
      return [cx + x * cos - y * sin, cy + x * sin + y * cos]
    })
  }
  bounds(c) {
    const p = this.corners(c), xs = p.map(q => q[0]), ys = p.map(q => q[1]), x = Math.min(...xs), y = Math.min(...ys)
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
  }
  // A point on the canvas as if the print weren't turned.
  unturn(c, pt) {
    if (!c.d) return pt
    const a = (-this.turn(c) * Math.PI) / 180, cx = c.d.u * this.slideW, cy = c.d.v * this.S.H, x = pt.x - cx, y = pt.y - cy
    return { x: cx + x * Math.cos(a) - y * Math.sin(a), y: cy + x * Math.sin(a) + y * Math.cos(a) }
  }

  get tall() { return this.S.H / this.slideW }
  shapes(ids) { return ids.map(id => { const p = this.pics.get(id); return { id, ar: p ? p.w / p.h : 0.75 } }) }

  newPrint(id, d) {
    const c = { ...newCell(0, 0), d }
    this.setPhoto(c, id)
    // Faces are mostly in the upper part of a photo.
    const p = this.pics.get(id), r = this.photo(id)
    if (p && r.w.z === 1 && r.w.x === 0.5 && r.w.y === 0.5) { r.w = { z: 1, x: 0.5, y: p.h > p.w ? 0.32 : 0.42 }; this.setPhoto(c, id) }
    return c
  }

  // Lays all photos out again. seed: another arrangement.
  spread(ids = [...this.placed(), ...this.spare()], seed = this.S.pr.seed) {
    const S = this.S
    Object.assign(S.pr, { seed, touched: false })
    S.at = {}
    S.cells = scatter(this.shapes(ids), S.slides, this.tall, seed).map(({ id, d }) => this.newPrint(id, d))
  }

  // Photos that were added. Nothing moved by hand yet: arrange all of them
  // again. Otherwise they go where there is room.
  addPrints(ids) {
    const S = this.S
    if (!ids.length) return
    if (!S.pr.touched) { this.spread([...this.placed(), ...ids]); return }
    for (const id of ids) S.cells.push(this.newPrint(id, freeSpot(S.cells.map(c => c.d), S.slides, this.tall)))
  }

  makePrints() {
    const S = this.S, ids = [...this.placed(), ...this.spare()]
    if (!this.isPrints) S.grid = { cols: S.cols, rows: S.rows, cw: S.cw, rh: S.rh, cells: S.cells.map(({ c, r, w, h }) => ({ c, r, w, h })), slides: S.slides }
    S.kind = 'prints'
    // White paper would disappear on a white background.
    if (S.bg === '#ffffff') S.bg = PRINTS_BG
    if (S.slides === 1 && ids.length > 9) { const w = S.W; S.slides = clamp(Math.round(ids.length / 6.5), 2, MAX_SLIDES); S.W = w * S.slides }
    this.spread(ids, 1 + Math.floor(Math.random() * 1e9))
  }

  // Back to the grid it came from, or one with room for all photos.
  makeGrid() {
    const S = this.S, ids = [...this.placed(), ...this.spare()], was = S.grid
    S.kind = 'grid'
    S.grid = null
    S.at = {}
    if (S.bg === PRINTS_BG) S.bg = '#ffffff'
    if (was && was.slides === S.slides) {
      Object.assign(S, { cols: was.cols, rows: was.rows, cw: was.cw, rh: was.rh, cells: was.cells.map(c => ({ ...newCell(c.c, c.r), w: c.w, h: c.h })) })
      plug(S)
      this.autofill(ids)
      return
    }
    const equal = PRESETS.filter(p => p.cells.length === p.cols * p.rows && p.cols * S.slides <= MAX_COLS).sort((a, b) => a.cells.length - b.cells.length)
    this.usePreset(equal.find(p => p.cells.length * S.slides >= ids.length) || equal[equal.length - 1])
  }

  // Another size. Prints are laid out for each size on its own.
  setSize(w, h) {
    const S = this.S
    if (this.isPrints) {
      const at = { ...S.at, [`${this.slideW}x${S.H}`]: S.cells.map(c => ({ id: c.p, d: c.d })) }
      const ids = this.placed(), { touched } = S.pr, known = at[`${w}x${h}`]
      Object.assign(S, { W: w * S.slides, H: h })
      if (known && known.length === ids.length && known.every(k => ids.includes(k.id))) {
        S.cells = known.map(k => this.newPrint(k.id, k.d))
      } else this.spread(ids)
      S.at = at
      S.pr.touched = touched
    } else Object.assign(S, { W: w * S.slides, H: h })
  }

  rect(c) {
    if (c.d) {
      const b = this.paper(c)
      return { x: b.x + b.edge, y: b.y + b.edge, w: Math.max(1, b.w - 2 * b.edge), h: Math.max(1, b.h - b.edge - b.lip) }
    }
    const X = this.axis(true), Y = this.axis(false)
    const x = X[c.c].a, y = Y[c.r].a
    return { x, y, w: X[c.c + c.w - 1].b - x, h: Y[c.r + c.h - 1].b - y }
  }

  // ── Framing ─────────────────────────────────────────────────────────────

  // The zoom at which the whole photo fits in its cell (1 = fills the cell).
  minZoom(c, box = this.rect(c), p = this.pics.get(c.p)) {
    const a = box.w / p.w, b = box.h / p.h
    return Math.min(a, b) / Math.max(a, b)
  }

  // Where the photo lands; also keeps the focus point legal.
  place(c) {
    const p = this.pics.get(c.p)
    const b = this.rect(c)
    c.z = clamp(c.z, this.minZoom(c, b, p), MAX_ZOOM)
    const s = Math.max(b.w / p.w, b.h / p.h) * c.z
    const w = p.w * s, h = p.h * s
    const hx = b.w / 2 / w, hy = b.h / 2 / h
    c.x = hx >= 0.5 ? 0.5 : clamp(c.x, hx, 1 - hx)
    c.y = hy >= 0.5 ? 0.5 : clamp(c.y, hy, 1 - hy)
    return { b, s, w, h, x: b.x + b.w / 2 - c.x * w, y: b.y + b.h / 2 - c.y * h }
  }

  // Keeps the point under the cursor still while zooming.
  zoomTo(c, z, pt) {
    const m = this.place(c)
    const p = this.pics.get(c.p)
    const b = m.b
    const fx = pt ? (pt.x - m.x) / m.w : c.x
    const fy = pt ? (pt.y - m.y) / m.h : c.y
    c.z = clamp(z, this.minZoom(c, b, p), MAX_ZOOM)
    if (pt) {
      const s = Math.max(b.w / p.w, b.h / p.h) * c.z
      c.x = fx + (b.x + b.w / 2 - pt.x) / (p.w * s)
      c.y = fy + (b.y + b.h / 2 - pt.y) / (p.h * s)
    }
    this.place(c)
  }

  // Everything that belongs to a photo rather than a cell. w: last framing
  // asked for, ws: framing per canvas size, k: what that became in its cell.
  photo(id) {
    return (this.S.ph[id] ??= {
      f: false, w: { z: 1, x: 0.5, y: 0.5 }, ws: {}, k: '', cap: '', adj: { b: 0, c: 0, w: 0 },
    })
  }

  frameKey(c) { return [c.p, c.z, c.x, c.y].join() }
  wantedFrame(r) { return r.ws[this.sizeKey] || r.w }

  setPhoto(c, id) {
    Object.assign(c, { p: id, z: 1, x: 0.5, y: 0.5, f: false })
    if (id) {
      const r = this.photo(id)
      Object.assign(c, this.wantedFrame(r), { f: r.f })
      this.place(c)
      r.k = this.frameKey(c)
    }
    return c
  }

  // Photos nobody touched go back to the framing asked for, whatever shape
  // their cell is now; changed ones are remembered.
  settle() {
    if (this.isPrints) this.S.cells = this.S.cells.filter(c => c.p && this.pics.has(c.p))
    for (const c of this.S.cells) {
      if (!c.p) continue
      if (!this.pics.has(c.p)) { c.p = null; continue }
      const r = this.photo(c.p)
      if (r.k === this.frameKey(c)) Object.assign(c, this.wantedFrame(r))
      else r.ws[this.sizeKey] = r.w = { z: c.z, x: c.x, y: c.y }
      r.f = c.f
      this.place(c)
      r.k = this.frameKey(c)
    }
  }

  spare() {
    const used = new Set(this.S.cells.map(c => c.p))
    return [...this.pics.keys()].filter(id => !used.has(id))
  }

  placed() { return this.S.cells.map(c => c.p).filter(Boolean) }

  autofill(ids) {
    if (this.isPrints) { this.addPrints(ids); return }
    const empty = this.S.cells.filter(c => !c.p).sort((a, b) => a.r - b.r || a.c - b.c)
    empty.forEach((c, i) => { if (ids[i]) this.setPhoto(c, ids[i]) })
  }

  trade(a, b) {
    const A = this.S.cells[a], B = this.S.cells[b]
    for (const k of ['p', 'z', 'x', 'y', 'f']) [A[k], B[k]] = [B[k], A[k]]
  }

  shuffle() {
    if (this.isPrints) { this.spread(undefined, 1 + Math.floor(Math.random() * 1e9)); return }
    const cells = this.S.cells.filter(c => c.p)
    if (cells.length < 2) return
    const ids = cells.map(c => c.p)
    const before = ids.join()
    do {
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [ids[i], ids[j]] = [ids[j], ids[i]]
      }
    } while (ids.join() === before)
    cells.forEach((c, i) => this.setPhoto(c, ids[i]))
  }

  // ── Changing the grid ───────────────────────────────────────────────────

  setGrid(key, v) {
    const S = this.S
    const track = S[key === 'cols' ? 'cw' : 'rh']
    const more = v > S[key]
    const out = []
    while (track.length < v) track.push(sum(track) / track.length)
    track.length = v
    S[key] = v
    S.cells = S.cells.filter(c => {
      if (c.c >= S.cols || c.r >= S.rows) {
        if (c.p) out.push(c.p)
        return false
      }
      c.w = Math.min(c.w, S.cols - c.c)
      c.h = Math.min(c.h, S.rows - c.r)
      return true
    })
    plug(S)
    this.autofill(more ? this.spare() : out)
  }

  // How many slides show all of a photo with the least cut off.
  slidesFor(id) {
    const p = this.pics.get(id)
    return clamp(Math.round(p.w / p.h / (this.slideW / this.S.H)), 2, MAX_SLIDES)
  }

  // One photo that runs on from slide to slide, edge to edge.
  get isSplit() { return !this.isPrints && this.S.slides > 1 && this.S.cells.length === 1 && !!this.S.cells[0].p }

  splitPhoto(id) {
    const S = this.S, w = this.slideW
    S.slides = this.slidesFor(id)
    Object.assign(S, { kind: 'grid', at: {}, grid: null, W: w * S.slides, cols: 1, rows: 1, cw: [1], rh: [1], pad: 0, rad: 0, cells: [newCell(0, 0)] })
    Object.assign(this.setPhoto(S.cells[0], id), { z: 1, x: 0.5, y: 0.5 })
  }

  // Each slide keeps its size and its number of columns.
  setSlides(v) {
    const S = this.S
    const w = this.slideW, per = S.cols / S.slides
    S.slides = v
    S.W = w * v
    if (this.isPrints) { this.spread(); return }
    if (Number.isInteger(per) && per * v <= MAX_COLS && per * v !== S.cols) this.setGrid('cols', per * v)
  }

  // Makes a cell wider or taller (key 'w' or 'h'). False: no room left.
  span(cell, key, delta) {
    const S = this.S
    const origin = key === 'w' ? 'c' : 'r'
    const limit = key === 'w' ? S.cols : S.rows
    const next = { ...cell }
    next[key] += delta
    if (next[key] < 1 || next[key] > limit) return false
    if (next[origin] + next[key] > limit) next[origin]--
    Object.assign(cell, next)
    const cut = []
    // A neighbour in the way is broken up; whatever isn't covered comes back
    // as single cells.
    S.cells = S.cells.filter(x => {
      if (x === cell || !overlaps(x, cell)) return true
      if (x.p) cut.push(x.p)
      return false
    })
    plug(S)
    this.autofill(delta < 0 ? this.spare() : cut)
    return true
  }

  presetCells(p) {
    return Array.from({ length: this.S.slides }, (_, i) => p.cells.map(([c, r, w, h]) => [c + i * p.cols, r, w, h])).flat()
  }

  isPreset(p) {
    const S = this.S
    if (this.isPrints) return false
    return signature(p.cols * S.slides, p.rows, this.presetCells(p)) ===
      signature(S.cols, S.rows, S.cells.map(c => [c.c, c.r, c.w, c.h]))
  }

  usePreset(p) {
    const S = this.S
    if (p.cols * S.slides > MAX_COLS) return false
    const ids = [...this.placed(), ...this.spare()]
    S.kind = 'grid'
    S.cols = p.cols * S.slides
    S.rows = p.rows
    S.cw = Array(S.cols).fill(1)
    S.rh = Array(S.rows).fill(1)
    S.cells = this.presetCells(p).map(([c, r, w, h]) => ({ ...newCell(c, r), w, h }))
    plug(S)
    this.autofill(ids)
    return true
  }

  // Applies a saved layout, keeping the photos and what belongs to them.
  useLayout(state) {
    const ids = [...this.placed(), ...this.spare()]
    const ph = this.S.ph
    this.S = tidyState(state)
    this.S.ph = ph
    if (this.isPrints) {
      const spots = this.S.cells.map(c => c.d)
      if (spots.length === ids.length) this.S.cells = spots.map((d, i) => this.newPrint(ids[i], d))
      else this.spread(ids)
      this.S.at = {}
      return
    }
    this.S.cells.forEach(c => { c.p = null })
    this.autofill(ids)
  }

  layoutOnly() {
    const S = JSON.parse(JSON.stringify(this.S))
    return { ...S, ph: {}, at: {}, cells: S.cells.map(({ c, r, w, h, d }) => ({ c, r, w, h, ...(d && { d }) })) }
  }

  get isEven() {
    return [this.S.cw, this.S.rh].every(a => a.every(v => Math.abs(v - a[0]) < 1e-6))
  }

  // Drags the line between track i and i + 1 to position v.
  resize(key, i, v) {
    const a = this.axis(key === 'cw')
    const w = this.S[key]
    const lo = a[i].a
    const room = a[i + 1].b - lo - this.S.gap
    const total = w[i] + w[i + 1]
    const min = Math.min(room / 2, 40)
    const z = clamp(v - this.S.gap / 2 - lo, min, room - min)
    w[i] = (total * z) / room
    w[i + 1] = total - w[i]
  }

  // ── What is under a point ───────────────────────────────────────────────

  cellAt(x, y) {
    if (this.isPrints) {
      return this.S.cells.findLastIndex(c => {
        const b = this.paper(c), p = this.unturn(c, { x, y })
        return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h
      })
    }
    return this.S.cells.findIndex(c => {
      const r = this.rect(c)
      return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h
    })
  }

  // The gap between two columns or rows, unless a merged cell crosses it here.
  dividerAt(x, y, slack) {
    const S = this.S
    if (this.isPrints) return null
    for (const key of ['cw', 'rh']) {
      const isCol = key === 'cw'
      const a = this.axis(isCol)
      const v = isCol ? x : y
      const u = isCol ? y : x
      if (u < 0 || u > (isCol ? S.H : S.W)) continue
      for (let i = 0; i < a.length - 1; i++) {
        if (this.isSeam(isCol, i)) continue
        const mid = (a[i].b + a[i + 1].a) / 2
        if (Math.abs(v - mid) > Math.max(S.gap / 2, slack)) continue
        const crossed = S.cells.some(c => {
          const r = this.rect(c)
          return isCol
            ? c.c <= i && c.c + c.w > i + 1 && u >= r.y && u <= r.y + r.h
            : c.r <= i && c.r + c.h > i + 1 && u >= r.x && u <= r.x + r.w
        })
        if (!crossed) return { key, i, off: v - mid }
      }
    }
    return null
  }

  get logoOn() { return !!this.logo && this.S.wm.on }

  // which: a text's index, or 'logo' together with the slide it is on.
  overlayBox(which, slide = 0) {
    const S = this.S
    if (which === 'logo') {
      const c = S.wm
      const w = (this.slideW * c.size) / 100
      const h = (w * this.logo.h) / this.logo.w
      return { c, w, h, x: (slide + c.x) * this.slideW - w / 2, y: c.y * S.H - h / 2 }
    }
    const c = S.texts[which]
    measure.font = fontCss(c, 100)
    const lines = (c.t || ' ').split('\n')
    const w = (Math.max(...lines.map(l => measure.measureText(l).width)) * c.size) / 100
    const h = lines.length * c.size * 1.15
    return { c, w, h, x: c.x * S.W - w / 2, y: c.y * S.H - h / 2 }
  }

  overlayAt(x, y, slack) {
    const hit = (which, slide) => {
      const b = this.overlayBox(which, slide)
      return x >= b.x - slack && x <= b.x + b.w + slack && y >= b.y - slack && y <= b.y + b.h + slack
    }
    if (this.logoOn) for (let i = 0; i < this.S.slides; i++) if (hit('logo', i)) return { which: 'logo', slide: i }
    for (let i = this.S.texts.length - 1; i >= 0; i--) if (hit(i)) return { which: i, slide: 0 }
    return null
  }

  // ── Drawing (g = canvas context, k = canvas pixels per output pixel) ────

  // The photo as the preview shows it, with its adjustments.
  previewImage(id) {
    const p = this.pics.get(id)
    if (!p.cv) return p.low || null
    const a = this.S.ph[id]?.adj
    const key = a ? [a.b, a.c, a.w].join() : ''
    if (p.sharp?.key === key) return p.sharp.cv
    if (p.tunedKey !== key || p.tunedFrom !== p.cv) {
      p.tunedKey = key
      p.tunedFrom = p.cv
      p.tuned = adjustImage(p.cv, a)
    }
    return p.tuned
  }

  // A cell, or a print with its paper. src: null while the photo is loading.
  drawCell(g, k, c, src) {
    if (!c.d) { if (src) this.drawPhoto(g, k, c, src); return }
    const b = this.paper(c), pr = this.S.pr, cx = (b.x + b.w / 2) * k, cy = (b.y + b.h / 2) * k
    g.save()
    g.translate(cx, cy)
    g.rotate((this.turn(c) * Math.PI) / 180)
    g.translate(-cx, -cy)
    g.save()
    if (pr.shadow) {
      // Shadows aren't turned or scaled by the canvas.
      const q = (Math.min(b.w, b.h) * k) / 100
      g.shadowColor = `rgba(18,20,32,${(0.2 + pr.shadow / 160).toFixed(3)})`
      g.shadowBlur = q * (1.5 + pr.shadow / 14)
      g.shadowOffsetY = q * (0.3 + pr.shadow / 60)
    }
    g.fillStyle = pr.edge ? pr.color : '#9ca3af'
    g.fillRect(b.x * k, b.y * k, b.w * k, b.h * k)
    g.restore()
    if (src) this.drawPhoto(g, k, c, src)
    else if (pr.edge) { const r = this.rect(c); g.fillStyle = '#9ca3af'; g.fillRect(r.x * k, r.y * k, r.w * k, r.h * k) }
    g.restore()
  }

  drawPhoto(g, k, c, src) {
    const m = this.place(c), b = m.b
    const x0 = Math.max(b.x, m.x), y0 = Math.max(b.y, m.y)
    const x1 = Math.min(b.x + b.w, m.x + m.w), y1 = Math.min(b.y + b.h, m.y + m.h)
    // Edges on whole pixels, so there are no hairlines when spacing is 0.
    const X0 = Math.round(x0 * k), Y0 = Math.round(y0 * k), X1 = Math.round(x1 * k), Y1 = Math.round(y1 * k)
    const w = X1 - X0, h = Y1 - Y0
    if (w < 1 || h < 1) return
    g.save()
    g.beginPath()
    const r = this.isPrints ? 0 : Math.min(this.S.rad * k, w / 2, h / 2)
    if (r > 0) g.roundRect(X0, Y0, w, h, r)
    else g.rect(X0, Y0, w, h)
    g.clip()
    g.imageSmoothingEnabled = true
    g.imageSmoothingQuality = 'high'
    let dx = m.x * k, dy = m.y * k, dw = m.w * k, dh = m.h * k
    // Grow by under a pixel to cover the rounded edge.
    if (dx > X0) { dw += dx - X0; dx = X0 }
    if (dy > Y0) { dh += dy - Y0; dy = Y0 }
    if (dx + dw < X1) dw = X1 - dx
    if (dy + dh < Y1) dh = Y1 - dy
    if (c.f) { g.translate(2 * dx + dw, 0); g.scale(-1, 1) }
    g.drawImage(src, dx, dy, dw, dh)
    g.restore()
    this.drawCaption(g, k, c, x0, y0, x1 - x0, y1 - y0)
  }

  // Shrinks to stay on its photo.
  drawCaption(g, k, c, x, y, w, h) {
    const t = this.S.cap
    const line = this.S.ph[c.p]?.cap?.trim()
    if (!t.on || !line) return
    if (c.d && this.S.pr.lip && this.S.pr.edge) {
      // Written on the wide edge below the photo.
      const b = this.paper(c), ink = { ...t, color: isLight(this.S.pr.color) ? '#23252b' : '#ffffff', fx: 'none' }
      measure.font = fontCss(t, 100)
      const s = Math.min(b.lip * 0.55, ((b.w - 2 * b.edge) / measure.measureText(line).width) * 100)
      g.save()
      g.font = fontCss(t, s * k)
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillStyle = ink.color
      drawInk(g, line, (b.x + b.w / 2) * k, (b.y + b.h - b.lip * 0.5) * k, s * k, ink)
      g.restore()
      return
    }
    measure.font = fontCss(t, 100)
    const pad = t.size * 0.5 + Math.min(this.S.rad, w / 2, h / 2) * 0.3
    const s = Math.min(t.size, ((w - 2 * pad) / measure.measureText(line).width) * 100, h * 0.5)
    if (s < 1) return
    const side = t.pos[1]
    const X = side === 'l' ? x + pad : side === 'r' ? x + w - pad : x + w / 2
    const Y = t.pos[0] === 't' ? y + pad + s * 0.4 : y + h - pad - s * 0.4
    g.save()
    g.font = fontCss(t, s * k)
    g.textAlign = side === 'l' ? 'left' : side === 'r' ? 'right' : 'center'
    g.textBaseline = 'middle'
    g.fillStyle = t.color
    drawInk(g, line, X * k, Y * k, s * k, t)
    g.restore()
  }

  drawText(g, k, i) {
    const b = this.overlayBox(i), t = b.c, s = t.size * k
    g.save()
    g.globalAlpha = t.op / 100
    g.font = fontCss(t, s)
    g.textAlign = t.al
    g.textBaseline = 'middle'
    g.fillStyle = t.color
    const x = (t.al === 'left' ? b.x : t.al === 'right' ? b.x + b.w : b.x + b.w / 2) * k
    t.t.split('\n').forEach((line, n) => drawInk(g, line, x, (b.y + t.size * 1.15 * (n + 0.5)) * k, s, t))
    g.restore()
  }

  drawLogo(g, k) {
    const key = this.logo.key + this.S.wm.tint
    if (this.logo.tintKey !== key) {
      this.logo.tintKey = key
      this.logo.tinted = tintImage(this.logo.cv, this.S.wm.tint)
    }
    g.save()
    g.globalAlpha = this.S.wm.op / 100
    g.imageSmoothingQuality = 'high'
    for (let i = 0; i < this.S.slides; i++) {
      const b = this.overlayBox('logo', i)
      g.drawImage(this.logo.tinted, b.x * k, b.y * k, b.w * k, b.h * k)
    }
    g.restore()
  }

  drawOverlays(g, k, logo = true) {
    this.S.texts.forEach((_, i) => this.drawText(g, k, i))
    if (logo && this.logoOn) this.drawLogo(g, k)
  }

  // The whole collage from the working copies.
  compose(g, k) {
    g.fillStyle = this.S.bg
    g.fillRect(0, 0, Math.ceil(this.S.W * k), Math.ceil(this.S.H * k))
    for (const c of this.S.cells) {
      if (!c.p || !this.pics.has(c.p)) continue
      this.drawCell(g, k, c, this.previewImage(c.p))
    }
    this.drawOverlays(g, k)
  }

  // Loads the fonts this collage uses, so the canvas never draws a fallback.
  loadFonts() {
    const used = [...this.S.texts]
    if (this.S.cap.on && this.S.cells.some(c => c.p && this.S.ph[c.p]?.cap)) used.push(this.S.cap)
    return Promise.all([...new Set(used.map(t => fontCss(t, 40)))].map(f => document.fonts.load(f).catch(() => {})))
  }

  // A copy at another size ("1080x1920"), with the framing chosen for it.
  atSize(key) {
    const copy = new Collage(JSON.parse(JSON.stringify(this.S)), this.pics, this.logo)
    if (key) {
      const [w, h] = key.split('x').map(Number)
      if (w !== copy.slideW || h !== copy.S.H) copy.setSize(w, h)
    }
    copy.settle()
    return copy
  }

  thumbnail(max = 320) {
    const k = max / Math.max(this.S.W, this.S.H)
    const c = makeCanvas(this.S.W * k, this.S.H * k)
    this.compose(c.getContext('2d'), c.width / this.S.W)
    return c.toDataURL('image/jpeg', 0.75)
  }
}
