import { FONTS, fontString } from './fonts.js'

// Ad maker: the drawing engine.
//
// A style (styles.js) turns the words, photos and colors into a list of
// elements for one picture. This file builds those elements, moves them by
// what the photographer changed, finds what is under the pointer, and draws
// them. The preview, the small pictures, the export and the video all go
// through drawAd, so they can't look different.
//
// All numbers are in output pixels (1080 wide).

export const SIZES = {
  post: { W: 1080, H: 1350, top: 54, bottom: 54 },
  // The name is drawn over the top of a story. The message box is below it; only
  // on old, short phones it covers the last 170 or so.
  story: { W: 1080, H: 1920, top: 195, bottom: 100 },
  // A reel has the caption over the bottom and buttons on the right; words end
  // left of those.
  reel: { W: 1080, H: 1920, top: 195, bottom: 340, clear: 905 },
}
export const M = 54 // margin left and right
export const MIN_TEXT = 36 // about 13 px on a phone

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v))

export function makeCanvas(w, h) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  return c
}
const meter = makeCanvas(8, 8).getContext('2d')

// ── Text ──────────────────────────────────────────────────────────────────

let widths = new Map()
export function forgetWidths() { widths = new Map() } // after a font has loaded

function lineWidth(text, font, size, ls) {
  const key = `${font}|${text}`
  let w = widths.get(key)
  if (w === undefined) {
    meter.font = fontString(font, 100)
    w = meter.measureText(text).width
    widths.set(key, w)
  }
  return (w * size) / 100 + ls * size * Math.max(0, text.length - 1)
}

function wrap(text, font, size, ls, max) {
  const lines = []
  for (const part of text.split('\n')) {
    let line = ''
    for (const word of part.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word
      if (line && lineWidth(next, font, size, ls) > max) { lines.push(line); line = word } else line = next
    }
    lines.push(line)
  }
  return lines
}

// The largest size at which the text fits the box.
function fit(text, { font, w, h, ls = 0, lh = 1.1, max, min = MIN_TEXT, lines = 1 }) {
  const at = size => {
    const list = wrap(text, font, size, ls, w)
    const wide = Math.max(...list.map(l => lineWidth(l, font, size, ls)))
    return { size, list, wide, ok: list.length <= Math.max(lines, text.split('\n').length) && wide <= w + 0.5 && list.length * lh * size <= h + 0.5 }
  }
  let lo = Math.min(min, max), hi = max, best = at(lo)
  for (let i = 0; i < 11 && hi - lo > 1; i++) {
    const mid = (lo + hi) / 2, got = at(mid)
    if (got.ok) { lo = mid; best = got } else hi = mid
  }
  return best
}

// One word as large as it fits, for the quick cuts.
export function fontFor(word, font, w, max) {
  return { css: fontString(font, Math.min(max, (w / Math.max(1, lineWidth(word, font, 100, 0))) * 100)) }
}

function drawLine(g, text, x, y, ls, paint) {
  if (!ls) return paint(text, x, y)
  // Letter by letter: Safari has no letter spacing of its own here. Measuring
  // what comes before each letter keeps the font's own kerning.
  for (let i = 0; i < text.length; i++) paint(text[i], x + g.measureText(text.slice(0, i + 1)).width - g.measureText(text[i]).width + i * ls, y)
  return undefined
}

// ── Building elements ─────────────────────────────────────────────────────

// P: everything a style needs for one picture, see layout() in styles.js.
// key: stays the same for the same piece, so a change the photographer makes
//      to it is found again. word: which of the words it shows.
export function text(P, key, value, x, y, w, h, o = {}) {
  const own = P.ov[key] || {}, plateBox = P.pin ? P.pin({ x, y, w, h }) : { x, y, w, h }
  if (P.mapX) [x, w] = [P.mapX(x), P.mapX(x + w) - P.mapX(x)]
  let t = String(value ?? '').trim()
  if (!t) return null
  if (o.upper) t = t.toUpperCase()
  const font = FONTS[own.font] ? own.font : P.fonts[o.font || 'head']
  const ls = o.ls || 0, lh = o.lh || 1.06, al = own.al || o.al || 'left'
  const pad = o.pad || 0
  const f = fit(t, { font, w: w - pad * 2, h, ls, lh, max: o.max || 400, min: o.min || MIN_TEXT, lines: o.lines || 1 })
  const th = f.list.length * lh * f.size
  const va = o.va || 'top'
  const ty = va === 'top' ? y : va === 'bottom' ? y + h - th : y + (h - th) / 2
  const tx = al === 'left' ? x + pad : al === 'right' ? x + w - pad - f.wide : x + (w - f.wide) / 2
  const el = {
    type: 'text', key, role: o.role || 'sub', word: o.word, font, size: f.size, lines: f.list, ls: ls * f.size, lh: lh * f.size, al,
    left: x + pad, right: x + w - pad, ty, color: own.color || P.colors[o.color || 'text'] || o.color,
    stroke: o.stroke, strokeW: o.strokeW, extrude: o.extrude, skew: o.skew, tilt: o.tilt || 0,
    box: { x: tx, y: ty, w: f.wide, h: th }, small: f.size < MIN_TEXT,
  }
  if (o.plate) {
    el.plate = { ...o.plate, color: P.colors[o.plate.color] || o.plate.color, ...(o.plate.tight ? { x: tx - pad, y: ty - (o.plate.py || 0), w: f.wide + pad * 2, h: th + (o.plate.py || 0) * 2 } : plateBox) }
    el.box = { x: el.plate.x, y: el.plate.y, w: el.plate.w, h: el.plate.h }
    if (!own.color && o.plate.ink) el.color = readable(el.plate.color, el.color)
  }
  return el
}

// Several pieces that move as one.
export function group(key, role, kids, box) {
  const list = kids.filter(Boolean)
  if (!list.length) return null
  if (!box) {
    const x = Math.min(...list.map(k => k.box.x)), y = Math.min(...list.map(k => k.box.y))
    box = { x, y, w: Math.max(...list.map(k => k.box.x + k.box.w)) - x, h: Math.max(...list.map(k => k.box.y + k.box.h)) - y }
  }
  return { type: 'group', key, role, kids: list, box, tilt: 0 }
}

export const rect = (key, x, y, w, h, color, o = {}) => ({ type: 'rect', key, role: 'deco', color, box: { x, y, w, h }, tilt: 0, ...o })

// ── Colors ────────────────────────────────────────────────────────────────

export function rgb(hex) {
  const n = parseInt((hex || '#000000').slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const channel = v => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
export const light = hex => { const [r, g, b] = rgb(hex).map(channel); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
export const contrast = (a, b) => { const x = light(a), y = light(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
// color when it can be read on bg, otherwise black or white.
export const readable = (bg, color, min = 3) => (color && contrast(bg, color) >= min ? color : light(bg) > 0.3 ? '#000000' : '#ffffff')
export const mix = (a, b, k) => '#' + rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * k).toString(16).padStart(2, '0')).join('')
const fade = (hex, a) => `rgba(${rgb(hex).join(',')},${a})`

// ── Photos ────────────────────────────────────────────────────────────────

// Where a photo lands: covering its box, then moved and zoomed by the
// photographer. Returns the whole picture's position.
export function place(pic, el) {
  const { box } = el, f = el.frame || {}
  const z = (f.z || 1) * (el.zoom || 1)
  let w, h, x, y
  if (el.type === 'cut' && !el.same && pic.subject) {
    // The cut-out person fills the box, standing on its bottom edge.
    const s = pic.subject
    const k = Math.min(box.w / (s.w * pic.w), box.h / (s.h * pic.h)) * z
    w = pic.w * k; h = pic.h * k
    x = box.x + box.w / 2 - (s.x + s.w / 2) * w
    y = s.y + s.h > 0.97 || el.stand ? box.y + box.h - (s.y + s.h) * h : box.y + (box.h - s.h * h) / 2 - s.y * h
    return { x: x + (f.x || 0), y: y + (f.y || 0), w, h }
  }
  const k = Math.max(box.w / pic.w, box.h / pic.h) * z
  w = pic.w * k; h = pic.h * k
  // Faces are usually in the upper part, so that part is kept.
  const focus = { x: 0.5, y: 0.06 }
  if (pic.subject) focus.y = clamp(((pic.subject.y + pic.subject.h * 0.17) * h - box.h * (el.aim || 0.4)) / Math.max(1, h - box.h), 0, 1)
  if (pic.subject) focus.x = clamp(((pic.subject.x + pic.subject.w / 2) * w - box.w / 2) / Math.max(1, w - box.w), 0, 1)
  x = box.x - (w - box.w) * focus.x + (f.x || 0)
  y = box.y - (h - box.h) * focus.y
  // Room above the head for a title behind it. What is left open is filled
  // with a blurred copy (see 'feather').
  if (el.headAt && pic.subject) y = Math.max(y, el.headAt - pic.subject.y * h)
  y += f.y || 0
  if (el.feather) return { x, y, w, h }
  // A plain photo never leaves a gap. over: how far it was pulled back.
  const cx = clamp(x, box.x + box.w - w, box.x), cy = clamp(y, box.y + box.h - h, box.y)
  return { x: cx, y: cy, w, h, over: { x: cx - x, y: cy - y } }
}

const cuts = new WeakMap() // picture -> { mask, canvas }
// The photo with everything around the person taken out.
export function cutOut(pic) {
  const src = pic.big || pic.cv
  const have = cuts.get(src)
  if (have?.mask === pic.mask) return have.canvas
  const c = makeCanvas(src.width, src.height), g = c.getContext('2d')
  g.drawImage(src, 0, 0)
  g.globalCompositeOperation = 'destination-in'
  g.imageSmoothingQuality = 'high'
  g.drawImage(pic.mask, 0, 0, c.width, c.height)
  cuts.set(src, { mask: pic.mask, canvas: c })
  return c
}

const soft = new WeakMap()
function blurred(pic) {
  const src = pic.cv
  if (!soft.has(src)) {
    // Tiny copies, enlarged step by step: no canvas blur in Safari.
    let c = src
    for (const n of [24, 48, 96]) { const t = makeCanvas(n, (n * src.height) / src.width), g = t.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, t.width, t.height); c = t }
    soft.set(src, c)
  }
  return soft.get(src)
}

// ── Drawing ───────────────────────────────────────────────────────────────

function roundRect(g, { x, y, w, h }, r = 0) {
  g.beginPath()
  if (!r) return g.rect(x, y, w, h)
  const q = Math.min(r, w / 2, h / 2)
  g.moveTo(x + q, y); g.arcTo(x + w, y, x + w, y + h, q); g.arcTo(x + w, y + h, x, y + h, q); g.arcTo(x, y + h, x, y, q); g.arcTo(x, y, x + w, y, q); g.closePath()
  return undefined
}

function plate(g, p) {
  g.save()
  if (p.skew) { g.translate(p.x + p.w / 2, p.y + p.h / 2); g.transform(1, 0, p.skew, 1, 0, 0); g.translate(-p.x - p.w / 2, -p.y - p.h / 2) }
  roundRect(g, p, p.r)
  if (p.color) { g.fillStyle = p.color; g.fill() }
  if (p.line) { g.lineWidth = p.line; g.strokeStyle = p.ink === true ? '#000000' : p.edge || '#000000'; g.stroke() }
  g.restore()
}

function drawText(g, el) {
  if (el.plate) plate(g, el.plate)
  g.font = fontString(el.font, el.size)
  g.textBaseline = 'alphabetic'
  g.textAlign = 'left'
  const m = g.measureText('Hg')
  const up = m.fontBoundingBoxAscent ?? el.size * 0.8, down = m.fontBoundingBoxDescent ?? el.size * 0.2
  const spots = el.lines.map((line, i) => {
    const w = g.measureText(line).width + el.ls * Math.max(0, line.length - 1)
    const x = el.al === 'left' ? el.left : el.al === 'right' ? el.right - w : (el.left + el.right - w) / 2
    return [line, x, el.ty + i * el.lh + (el.lh - up - down) / 2 + up]
  })
  const all = paint => spots.forEach(([line, x, y]) => drawLine(g, line, x, y, el.ls, paint))
  g.lineJoin = 'round'
  if (el.extrude) {
    g.fillStyle = g.strokeStyle = '#000000'
    g.lineWidth = el.strokeW || 1
    for (let i = el.extrude; i > 0; i -= 2) all((t, x, y) => { g.strokeText(t, x + i, y + i); g.fillText(t, x + i, y + i) })
  }
  if (el.stroke) { g.strokeStyle = el.stroke; g.lineWidth = el.strokeW; all((t, x, y) => g.strokeText(t, x, y)) }
  g.fillStyle = el.color
  all((t, x, y) => g.fillText(t, x, y))
}

function emptyPhoto(g, el) {
  const { x, y, w, h } = el.box
  g.fillStyle = '#9aa3af'
  g.fillRect(x, y, w, h)
  // A simple person, so the small previews make sense without photos.
  const r = Math.min(w, h) * 0.17, cx = x + w / 2, cy = y + h * (el.head || 0.34)
  g.fillStyle = '#c3c9d1'
  g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill()
  g.beginPath(); g.ellipse(cx, cy + r * 3.5, r * 2.1, r * 2.2, 0, Math.PI, 0); g.lineTo(cx + r * 2.1, y + h); g.lineTo(cx - r * 2.1, y + h); g.closePath(); g.fill()
}

function drawPhoto(g, el, pic, k) {
  const { box } = el
  g.save()
  if (el.type !== 'cut') { roundRect(g, box, el.r); g.clip() }
  const src = pic?.big || pic?.cv || pic?.low
  if (!src) { if (el.type !== 'cut') emptyPhoto(g, el); g.restore(); return }
  const at = place(pic, el)
  g.imageSmoothingQuality = 'high'
  if (el.type === 'cut') {
    if (pic.mask) {
      if (el.shadow) { g.shadowColor = el.shadow.color; g.shadowOffsetX = el.shadow.x * k; g.shadowOffsetY = el.shadow.y * k; g.shadowBlur = el.shadow.blur * k }
      g.drawImage(cutOut(pic), at.x, at.y, at.w, at.h)
    }
  } else if (el.feather && (at.y > box.y || at.x > box.x || at.x + at.w < box.x + box.w || at.y + at.h < box.y + box.h)) {
    const b = blurred({ cv: src }), s = Math.max(box.w / b.width, box.h / b.height) * 1.3
    g.drawImage(b, box.x + (box.w - b.width * s) / 2, box.y + (box.h - b.height * s) / 2, b.width * s, b.height * s)
    g.fillStyle = 'rgba(0,0,0,0.18)'
    g.fillRect(box.x, box.y, box.w, box.h)
    // The top edge melts into the blur.
    const t = makeCanvas(box.w / 2, box.h / 2), tg = t.getContext('2d')
    tg.scale(0.5, 0.5); tg.translate(-box.x, -box.y)
    tg.drawImage(src, at.x, at.y, at.w, at.h)
    tg.globalCompositeOperation = 'destination-in'
    const edge = tg.createLinearGradient(0, at.y, 0, at.y + 190)
    edge.addColorStop(0, 'rgba(0,0,0,0)'); edge.addColorStop(1, '#000')
    tg.fillStyle = edge
    tg.fillRect(box.x, box.y - 10, box.w, box.h + 20)
    g.drawImage(t, box.x, box.y, box.w, box.h)
    const sharp = Math.max(at.y + 190, box.y)
    g.beginPath(); g.rect(box.x, sharp, box.w, box.y + box.h - sharp); g.clip()
    g.drawImage(src, at.x, at.y, at.w, at.h)
  } else g.drawImage(src, at.x, at.y, at.w, at.h)
  g.restore()
}

// Something behind an event's logo, so it stands out. The logo itself is never
// changed: events usually don't allow that. Shadows are not scaled by the
// canvas, so their size is given in its real pixels.
function behindLogo(g, { box, behind }, im, k) {
  if (behind === 'box') {
    const pad = Math.max(12, Math.min(box.w, box.h) * 0.14)
    plate(g, { x: box.x - pad, y: box.y - pad, w: box.w + pad * 2, h: box.h + pad * 2, color: '#ffffff', r: 12 })
  }
  if (behind !== 'shadow' && behind !== 'glow') return
  const glow = behind === 'glow'
  g.save()
  g.shadowColor = glow ? 'rgba(255,255,255,0.95)' : 'rgba(0,0,0,0.75)'
  for (const blur of glow ? [5, 14, 26] : [6, 18]) {
    g.shadowBlur = blur * k
    g.shadowOffsetY = glow ? 0 : 5 * k
    g.drawImage(im, box.x, box.y, box.w, box.h)
  }
  g.restore()
}

function drawOne(g, el, env, k, extra) {
  const { box } = el
  if (el.type === 'rect') {
    if (el.grad?.round) {
      // Darkest at one corner, gone before it reaches the other side.
      const l = g.createRadialGradient(el.grad.cx, el.grad.cy, 0, el.grad.cx, el.grad.cy, el.grad.round)
      l.addColorStop(0, fade(el.color, el.grad.from)); l.addColorStop(0.55, fade(el.color, el.grad.from * 0.72)); l.addColorStop(1, fade(el.color, 0))
      g.fillStyle = l
      g.fillRect(box.x, box.y, box.w, box.h)
    } else if (el.grad) {
      const { from, to, a = 0, b = 1, side } = el.grad
      const l = side ? g.createLinearGradient(box.x, 0, box.x + box.w, 0) : g.createLinearGradient(0, box.y, 0, box.y + box.h)
      const mid = (from + to) / 2
      l.addColorStop(a, fade(el.color, from)); l.addColorStop((a + b) / 2, fade(el.color, mid)); l.addColorStop(b, fade(el.color, to))
      g.fillStyle = l
      g.fillRect(box.x, box.y, box.w, box.h)
    } else plate(g, { ...box, color: el.color, line: el.line, edge: el.edge, r: el.r, skew: el.skew })
  } else if (el.type === 'rays') {
    g.fillStyle = el.color
    const n = el.n || 16, cx = el.cx, cy = el.cy, far = 2600
    for (let i = 0; i < n * 2; i += 2) {
      const a = ((i + 0.5) * Math.PI) / n + (extra?.spin || 0), b = a + Math.PI / n
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + far * Math.cos(a), cy + far * Math.sin(a)); g.lineTo(cx + far * Math.cos(b), cy + far * Math.sin(b)); g.fill()
    }
  } else if (el.type === 'dots') {
    g.fillStyle = el.color
    const step = 27
    for (let y = 0; y * step < box.h; y++) {
      const r = (el.even ? 1 : Math.min(1, (y * step) / box.h)) * 8.5
      if (r < 1) continue
      g.beginPath()
      for (let x = 0; x * step < box.w + step; x++) { const px = box.x + x * step + (y % 2 ? step / 2 : 0), py = box.y + y * step; g.moveTo(px + r, py); g.arc(px, py, r, 0, 7) }
      g.fill()
    }
  } else if (el.type === 'photo' || el.type === 'cut') {
    const show = (id, dx, alpha) => {
      g.save()
      if (dx && el.type !== 'cut') { roundRect(g, box, el.r); g.clip() }
      g.translate(dx, 0)
      g.globalAlpha *= alpha
      drawPhoto(g, { ...el, zoom: extra?.zoom, frame: env.frame(el, id) }, env.pic(id), k)
      g.restore()
    }
    const s = extra?.swap
    if (!s) show(el.photo, 0, 1)
    else if (el.type === 'cut' && s.how !== 'cut') { show(s.from, 0, Math.min(1, 2 - s.q * 2)); if (s.q > 0) show(s.to, 0, Math.min(1, s.q * 2)) } // never both half gone
    else if (s.how === 'fade') { show(s.from, 0, 1); if (s.q > 0) show(s.to, 0, s.q) }
    else if (s.how === 'slide') { show(s.from, -s.q * box.w, 1); if (s.q > 0) show(s.to, (1 - s.q) * box.w, 1) }
    else show(s.q < 1 ? s.from : s.to, 0, 1)
    if (el.line) { roundRect(g, box, el.r); g.lineWidth = el.line; g.strokeStyle = el.edge; g.stroke() }
  } else if (el.type === 'logo') {
    const im = env.logo(el)
    if (im) { g.imageSmoothingQuality = 'high'; behindLogo(g, el, im, k); g.drawImage(im, box.x, box.y, box.w, box.h) }
  } else if (el.type === 'text') drawText(g, el)
  else if (el.type === 'group') el.kids.forEach(kid => drawOne(g, kid, env, k))
}

// What the photographer changed about it: moved by x and y, size s, turned r
// degrees. Around its middle.
const middle = el => [el.box.x + el.box.w / 2, el.box.y + el.box.h / 2]
export function moved(el, ov) {
  const o = ov[el.key]
  return { x: o?.x || 0, y: o?.y || 0, s: o?.s || 1, r: (o?.r || 0) + (el.tilt || 0) }
}

// Draws one picture. k: pixels per unit. motion(el, i): how a video moves it
// right now: { x, y, s, r, a, swap, spin }, or null to leave it out.
export function drawAd(g, k, els, ov, env, motion) {
  els.forEach((el, i) => {
    if (ov[el.key]?.hide) return
    const m = motion ? motion(el, i) : undefined
    if (m === null) return
    const o = moved(el, ov), [cx, cy] = el.pivot || middle(el)
    g.save()
    g.scale(k, k)
    g.globalAlpha = m?.a ?? 1
    g.translate(cx + o.x + (m?.x || 0), cy + o.y + (m?.y || 0))
    g.rotate(((o.r + (m?.r || 0)) * Math.PI) / 180)
    if (el.skew && el.type !== 'rect') g.transform(1, 0, el.skew, 1, 0, 0)
    const s = o.s * (m?.s ?? 1)
    g.scale(s, s)
    g.translate(-cx, -cy)
    if (s > 0.001) drawOne(g, el, env, k * s, m)
    g.restore()
  })
}

// ── Pointing ──────────────────────────────────────────────────────────────

// The four corners on the picture after moving, sizing and turning.
export function corners(el, ov, pad = 0) {
  const { x, y, s, r } = moved(el, ov), [cx, cy] = middle(el), a = (r * Math.PI) / 180
  const hw = (el.box.w / 2) * s + pad, hh = (el.box.h / 2) * s + pad
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([u, v]) => [cx + x + u * Math.cos(a) - v * Math.sin(a), cy + y + u * Math.sin(a) + v * Math.cos(a)])
}

const DRAG = { text: 1, group: 1, logo: 1 }
export const canSelect = el => !!DRAG[el.type] || el.type === 'photo' || (el.type === 'cut' && !el.same) || !!el.pick

export function hit(els, ov, px, py) {
  for (let i = els.length - 1; i >= 0; i--) {
    const el = els[i]
    if (!canSelect(el) || ov[el.key]?.hide) continue
    const { x, y, s, r } = moved(el, ov), [cx, cy] = middle(el), a = (-r * Math.PI) / 180
    const dx = px - cx - x, dy = py - cy - y
    const u = (dx * Math.cos(a) - dy * Math.sin(a)) / s, v = (dx * Math.sin(a) + dy * Math.cos(a)) / s
    const slack = DRAG[el.type] ? 8 : 0
    if (Math.abs(u) <= el.box.w / 2 + slack && Math.abs(v) <= el.box.h / 2 + slack) return el
  }
  return null
}
