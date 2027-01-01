import { M, SIZES, group, light, mix, readable, rect, text } from './engine.js'
import { shownOffers, spotsText } from './words.js'

// Ad maker: the styles. Each one is a function that says where everything
// goes, for every kind of slide, as a post and as a story. Texts get a box
// and are made as large as fits, so short and long words both work.
//
// Keys ('title', 'sub', 'offer0', 'photo0' …) mean the same thing in every
// style, so the settings on the right can find them.

// ── Shared pieces ─────────────────────────────────────────────────────────

const keep = list => list.flat(3).filter(Boolean)

// Blocks from top to bottom that end at a given height. Missing ones leave no
// hole: everything above moves down.
function stack(bottom, blocks) {
  let y = bottom
  const els = []
  for (const b of blocks.filter(Boolean).reverse()) {
    y -= b.h
    els.unshift(b.at(y))
    y -= b.gap || 0
  }
  return { els, top: y }
}

const photo = (P, slot, x, y, w, h, o = {}) => ({
  type: 'photo', key: `photo${slot}`, role: 'photo', slot, photo: P.photoAt(slot), box: { x, y, w, h }, tilt: 0, ...o,
})
// The same photo again with only the person, drawn over what came before.
const overPhoto = (P, el) => (P.cut(el.slot) ? { ...el, type: 'cut', key: `cut${el.slot}`, same: el.key, role: 'photo' } : null)
// The person alone, standing in a box.
const person = (P, slot, x, y, w, h, o = {}) => ({ type: 'cut', key: `photo${slot}`, role: 'person', slot, photo: P.photoAt(slot), box: { x, y, w, h }, tilt: 0, ...o })

const handle = (P, el, o = {}) => P.handle(el.slot) && text(P, `handle${el.slot}`, P.handle(el.slot), Math.max(el.box.x, 0) + 20, (o.bottom ?? el.box.y + el.box.h) - 62, Math.min(el.box.x + el.box.w, P.W) - Math.max(el.box.x, 0) - 40, 46, {
  role: 'handle', font: 'body', max: 38, min: 26, color: '#ffffff', va: 'bottom', plate: { color: '#000000', tight: true, py: 2, r: 6 }, pad: 12, ...o,
})

function logoBox(P, key, x, y, w, h, al, o = {}) {
  const im = P.logo(key)
  if (!im) return null
  if (P.mapX) [x, w] = [P.mapX(x), P.mapX(x + w) - P.mapX(x)]
  const k = Math.min(w / im.w, h / im.h)
  const lw = im.w * k, lh = im.h * k
  return { type: 'logo', key, role: 'logo', box: { x: al === 'right' ? x + w - lw : al === 'center' ? x + (w - lw) / 2 : x, y: y + (h - lh) / 2, w: lw, h: lh }, tilt: 0, on: o.on || P.colors.bg, behind: key === 'event' ? P.behind : undefined }
}
// Both logos in the top corners, or the one there is.
const topLogos = (P, y, h, { al = 'left', on, big = 1 } = {}) => {
  const event = logoBox(P, 'event', P.W - M - 250, y, 250, 130 * big, 'right', { on })
  return [logoBox(P, 'logo', M, y, event ? 420 : P.W - M * 2, h, event ? 'left' : al, { on }), event]
}

const title = (P, x, y, w, h, o = {}) => text(P, 'title', P.w.title, x, y, w, h, { word: 'title', role: 'title', color: 'head', lines: 2, va: 'middle', lh: 1, ...o })
const sub = (P, x, y, w, h, o = {}) => text(P, 'sub', P.w.sub, x, y, w, h, { word: 'sub', color: 'accent', va: 'middle', max: 80, ...o })
const note = (P, x, y, w, h, o = {}) => text(P, 'note', P.w.note, x, y, w, h, { word: 'note', font: 'body', max: 46, va: 'middle', lines: 2, lh: 1.25, ...o })
const cta = (P, x, y, w, h, o = {}) => text(P, 'cta', P.w.cta, x, y, w, h, { word: 'cta', role: 'cta', font: 'body', max: 52, va: 'middle', ...o })
const spots = (P, x, y, w, h, o = {}) => text(P, 'spots', P.spots, x, y, w, h, { word: 'spots', role: 'offer', font: 'body', max: 50, va: 'middle', ...o })

// Prices (or booth and hours, or steps) next to each other. one(o, i, box)
// draws one of them.
function offers(P, x, y, w, h, gap, one, { rows = 1 } = {}) {
  const n = P.offers.length, per = Math.ceil(n / rows)
  const draw = () => P.offers.map((o, i) => {
    const r = Math.floor(i / per), inRow = Math.min(per, n - r * per)
    const bw = (w - gap * (inRow - 1)) / inRow, bh = (h - gap * (rows - 1)) / rows
    const box = { x: x + (i % per) * (bw + gap), y: y + r * (bh + gap), w: bw, h: bh }
    return group(`offer${i}`, 'offer', one(o, i, box), undefined)
  })
  // All the big ones get the size of the smallest, so they look like a set.
  const first = draw(), sizes = first.flatMap(g => g?.kids.filter(k => k.key.endsWith('.big')).map(k => k.size) || [])
  if (new Set(sizes).size < 2) return first
  P.bigMax = Math.min(...sizes)
  const same = draw()
  P.bigMax = 0
  return same
}
const piece = (P, i, part, value, x, y, w, h, o) => text(P, `offer${i}.${part}`, value, x, y, w, h, { ...o, max: part === 'big' && P.bigMax ? P.bigMax : o.max, word: undefined })

// Label over a big number over the details, all in one column.
const column = (P, al, k = {}) => (o, i, b) => {
  const lh = o.label ? b.h * 0.24 : 0, dh = o.detail ? b.h * 0.24 : 0
  return [
    piece(P, i, 'label', o.label, b.x, b.y, b.w, lh, { font: 'body', al, va: 'middle', max: 50, color: 'text', ...k.label }),
    piece(P, i, 'big', o.big, b.x, b.y + lh, b.w, b.h - lh - dh, { al, va: 'middle', max: 150, color: 'head', lh: 1, ...k.big }),
    piece(P, i, 'detail', o.detail, b.x, b.y + b.h - dh, b.w, dh, { font: 'body', al, va: 'middle', max: 44, color: 'text', ...k.detail }),
  ]
}
// Big number left, label and details right of it.
const wideRow = (P, k = {}) => (o, i, b) => {
  const split = b.w * (k.split || 0.52)
  return [
    piece(P, i, 'big', o.big, b.x, b.y, split - 20, b.h, { va: 'middle', max: 300, color: 'head', lh: 1, ...k.big }),
    piece(P, i, 'label', o.label, b.x + split, b.y + b.h * (o.detail ? 0.14 : 0), b.w - split, b.h * (o.detail ? 0.4 : 1), { font: 'body', va: o.detail ? 'bottom' : 'middle', max: 76, color: 'text', ...k.label }),
    piece(P, i, 'detail', o.detail, b.x + split, b.y + b.h * 0.56, b.w - split, b.h * 0.34, { font: 'body', max: 46, color: 'text', lines: 2, ...k.detail }),
  ]
}

const pairOf = (P, x, y, w, h, gap, o = {}) => {
  const bw = (w - gap) / 2
  return [0, 1].map(i => {
    const el = photo(P, i, x + i * (bw + gap), y, bw, h, o)
    return [el, text(P, i ? 'after' : 'before', i ? P.w.after : P.w.before, el.box.x, el.box.y + h - 96, bw, 96, {
      word: i ? 'after' : 'before', max: 58, al: 'center', va: 'middle', color: 'text', plate: { color: 'bg' }, ...o.label,
    })]
  })
}

// ── Movie poster ──────────────────────────────────────────────────────────

function film(P) {
  const { W, H, kind, w } = P, B = H - P.bottom, CW = W - M * 2, bg = P.colors.bg
  const z = P.story && !P.clear ? 1.25 : 1 // a story has room for larger words
  const big = { al: 'center', ls: 0.07, upper: true }
  if (kind === 'pair') {
    const s = stack(B, [
      w.title && { h: 110, gap: 20, at: y => title(P, M, y, CW, 110, { ...big, lines: 1, max: 96 }) },
      w.cta && { h: 56, at: y => cta(P, M, y, CW, 56, { al: 'center' }) },
    ])
    return [rect('bg', 0, 0, W, H, bg), pairOf(P, 0, 0, W, s.top - 34, 10), topLogos(P, P.top, 66, { al: 'center' }), s.els]
  }
  if (kind === 'offers') {
    const n = P.offers.length || 1, el = photo(P, 1, 0, 0, W, H)
    const room = B - P.top - 130
    return [el, rect('shade', 0, 0, W, H, bg, { grad: { from: 0.78, to: 0.9 } }), topLogos(P, P.top, 66, { al: 'center' }),
      offers(P, M, P.top + 130, CW, room - (w.note ? 130 : 0), 34, column(P, 'center', { big: { max: 290 }, label: { upper: true, ls: 0.1, max: 64, color: 'accent' }, detail: { max: 52 } }), { rows: n }),
      note(P, M, B - 110, CW, 110, { al: 'center' })]
  }
  const words = kind === 'photo' ? [] : kind === 'quote' ? [
    { h: P.story ? 400 : 330, gap: 24, at: y => text(P, 'quote', w.quote && `“${w.quote}”`, M, y, CW, P.story ? 400 : 330, { word: 'quote', role: 'title', color: 'head', al: 'center', va: 'middle', lines: 6, lh: 1.16, max: 84 }) },
    w.author && { h: 54, gap: 26, at: y => text(P, 'author', w.author, M, y, CW, 54, { word: 'author', font: 'body', color: 'accent', al: 'center', max: 46 }) },
  ] : [
    (kind === 'close' ? w.close : w.title) && { h: 176 * z, gap: 6 * z, at: y => (kind === 'close' ? text(P, 'close', w.close, M - 14, y, CW + 28, 176 * z, { word: 'close', role: 'title', color: 'head', lines: 2, va: 'middle', lh: 1, max: 150 * z, ...big }) : title(P, M - 14, y, CW + 28, 176 * z, { max: 160 * z, ...big })) },
    (kind === 'close' ? w.title : w.sub) && { h: 58 * z, gap: 30 * z, at: y => sub({ ...P, w: kind === 'close' ? { sub: w.title } : w }, M, y, CW, 58 * z, { font: 'body', upper: true, ls: 0.16, al: 'center', max: 46 * z, word: kind === 'close' ? 'title' : 'sub' }) },
    P.spots && { h: 54 * z, gap: 22 * z, at: y => spots(P, M, y, CW, 54 * z, { al: 'center', max: 46 * z }) },
    kind === 'all' && P.offers.length > 0 && { h: 224 * z, gap: 28 * z, at: y => offers(P, M, y, CW, 224 * z, 40, column(P, 'center', { big: { max: 124 * z }, label: { upper: true, ls: 0.05, max: 50 * z }, detail: { max: 44 * z } })) },
    kind === 'all' && w.note && { h: 50 * z, gap: 14 * z, at: y => note(P, M, y, CW, 50 * z, { al: 'center', lines: 1, max: 42 * z }) },
    w.cta && { h: 56 * z, at: y => cta(P, M, y, CW, 56 * z, { al: 'center', max: 46 * z }) },
  ]
  const s = stack(B, words)
  const ph = kind === 'photo' ? H : Math.min(H, s.top + (kind === 'quote' ? 60 : 190))
  const el = photo(P, kind === 'close' ? 2 : 0, 0, 0, W, ph)
  return [rect('bg', 0, 0, W, H, bg), el,
    rect('topshade', 0, 0, W, P.top + 190, '#000000', { grad: { from: 0.42, to: 0 } }),
    kind !== 'photo' && rect('fade', 0, ph * 0.42, W, ph * 0.58 + 2, bg, { grad: { from: 0, to: 1, b: 0.94 } }),
    topLogos(P, P.top, 70, { al: 'center', on: '#000000' }), s.els, handle(P, el, { bottom: kind === 'photo' ? B : s.top + 4 })]
}

// ── Magazine cover ────────────────────────────────────────────────────────

function magazine(P) {
  const { W, H, kind, w } = P, B = H - P.bottom, CW = W - M * 2, sh = '#000000'
  const top = P.story ? P.top + 90 : P.top - 16
  const slot = kind === 'close' ? 2 : kind === 'offers' ? 1 : 0
  const isQuote = kind === 'quote', name = kind === 'close' ? w.close : w.title
  const head = (P.cut(slot) && name && kind !== 'photo') ? top + 150 : undefined
  const el = photo(P, slot, 0, 0, W, H, { feather: true, headAt: head, aim: isQuote ? 0.2 : undefined })
  if (kind === 'pair') {
    return [rect('bg', 0, 0, W, H, P.colors.bg), pairOf(P, 0, top + 250, W, B - top - 250 - (w.cta ? 90 : 0), 10), title(P, M - 20, top, CW + 40, 220, { al: 'center', max: 230, lines: 1 }), cta(P, M, B - 62, CW, 62, { color: 'text' })]
  }
  const mast = kind === 'photo' ? null : isQuote ? null : kind === 'close'
    ? text(P, 'close', w.close, M - 24, top, CW + 48, 262, { word: 'close', role: 'title', color: 'head', al: 'center', lines: 1, va: 'middle', lh: 1, ls: -0.035, max: 300 })
    : title(P, M - 24, top, CW + 48, 262, { al: 'center', lines: 1, ls: -0.035, max: 300 })
  const wide = kind === 'offers' ? CW : 500, n = P.offers.length
  const line = (o, i, b) => [
    piece(P, i, 'big', o.big, b.x, b.y, b.w, b.h * 0.5, { va: 'bottom', max: kind === 'offers' ? 190 : 96, color: 'head', lh: 1 }),
    piece(P, i, 'label', [o.label, o.detail].filter(Boolean).join(', '), b.x, b.y + b.h * 0.53, b.w, b.h * 0.47, { font: 'body', max: kind === 'offers' ? 58 : 40, lines: 2, lh: 1.2, color: 'text' }),
  ]
  // What is left under the title, shared by the prices.
  const room = B - 96 - top - 300 - (w.sub ? 80 : 0) - (P.spots ? 76 : 0) - (w.note ? 128 : 0)
  const each = Math.min(kind === 'offers' ? 280 : 186, room / Math.max(1, n) - 24)
  const s = stack(B, [
    isQuote && { h: 400, gap: 20, at: y => text(P, 'quote', w.quote && `“${w.quote}”`, M, y, CW, 400, { word: 'quote', role: 'title', color: 'head', va: 'bottom', lines: 6, lh: 1.1, max: 84 }) },
    isQuote && w.author && { h: 56, gap: 24, at: y => text(P, 'author', w.author, M, y, CW, 56, { word: 'author', font: 'body', color: 'accent', max: 46 }) },
    !isQuote && kind !== 'photo' && kind !== 'close' && w.sub && { h: 60, gap: 20, at: y => sub(P, M, y, wide, 60, { font: 'body', max: 52, lines: 2 }) },
    P.spots && kind !== 'photo' && { h: 56, gap: 20, at: y => spots(P, M, y, wide, 56, { max: 44, color: 'accent' }) },
    (kind === 'all' || kind === 'offers') && n > 0 && { h: each * n + 24 * (n - 1), gap: 30, at: y => offers(P, M, y, wide, each * n + 24 * (n - 1), 24, line, { rows: n }) },
    (kind === 'all' || kind === 'offers') && w.note && { h: 104, gap: 24, at: y => note(P, M, y, wide, 104, { max: 40, va: 'top' }) },
    (w.cta || P.logo('logo')) && kind !== 'photo' && { h: 96, at: y => [cta(P, M, y, 560, 96, { font: 'head', max: 78, color: 'head', lines: 2, lh: 1, va: 'bottom' }), logoBox(P, 'logo', W - M - 340, y + 10, 340, 86, 'right', { on: sh })] },
  ])
  return [el, !P.cut(slot) && mast && rect('topshade', 0, 0, W, top + 420, sh, { grad: { from: 0.5, to: 0 } }), mast, overPhoto(P, el),
    kind !== 'photo' && rect('leftshade', 0, 0, W, H, sh, { grad: { round: W * 0.8, cx: 0, cy: B - 300, from: 0.78 } }),
    kind !== 'photo' && rect('fade', 0, H * 0.5, W, H * 0.5, sh, { grad: { from: 0, to: 0.72 } }), s.els,
    logoBox(P, 'event', W - M - 230, P.story ? P.top : B - 250, 230, 120, 'right', { on: sh }),
    handle(P, el, { al: 'right', bottom: P.logo('event') && !P.story ? B - 262 : kind === 'photo' ? B : B - 104 })]
}

// ── Comic book cover ──────────────────────────────────────────────────────

function comic(P) {
  const { W, H, kind, w } = P, B = H - P.bottom, c = P.colors, ink = '#000000', T = P.top - 18
  const back = [rect('bg', 0, 0, W, H, c.bg), { type: 'rays', key: 'rays', role: 'rays', color: c.text, cx: W * 0.55, cy: H * 0.48, pivot: [W * 0.55, H * 0.48], box: { x: 0, y: 0, w: W, h: H } },
    { type: 'dots', key: 'dots', role: 'deco', color: 'rgba(200,0,20,0.5)', box: { x: 0, y: H * 0.45, w: W, h: H * 0.55 } }]
  const headline = { upper: true, stroke: ink, strokeW: 20, extrude: 18, al: 'center', lh: 0.9, color: 'head' }
  const banner = (key, value, y, h, o = {}) => text(P, key, value, -30, y, W + 60, h, { word: key, upper: true, al: 'center', va: 'middle', max: h * 1.02, pad: 70, lh: 0.95, color: 'head', tilt: -3, plate: { color: 'accent', line: 10, edge: ink }, role: 'cta', ...o })
  const tag = (key, value, x, y, ww, h, o = {}) => text(P, key, value, x, y, ww, h, { word: key, upper: true, font: 'head', va: 'middle', max: h * 0.86, pad: 24, color: ink, role: 'offer', plate: { color: '#ffffff', line: 8, edge: ink }, ...o })
  // The person bursts out of the page; without a cutout it is a framed panel.
  const star = (slot, y, h) => (P.cut(slot)
    ? person(P, slot, 30, y, W - 60, h, { shadow: { color: 'rgba(0,0,0,0.9)', x: 14, y: 14, blur: 0 }, stand: true })
    : photo(P, slot, M + 30, y + 24, W - M * 2 - 60, h - 30, { line: 16, edge: ink, tilt: 2 }))
  // On black, so it can be read on top of any photo.
  const logoPlate = (x, y) => {
    const l = logoBox(P, 'logo', x + 18, y + 12, 250, 50, 'left', { on: ink })
    return l && { ...group('logo', 'logo', [rect('logoplate', x, y, l.box.w + 36, 74, ink, { fits: true }), { ...l, key: 'mark', box: { ...l.box } }]) }
  }
  const evt = y => logoBox(P, 'event', W - M - 230, y, 230, 120, 'right', { on: c.bg })

  if (kind === 'pair') {
    const t = T + 216, bottom = w.cta ? B - 120 : B
    return [back, pairOf(P, M, t, W - M * 2, bottom - t - 24, 26, { line: 12, edge: ink, label: { upper: true, color: ink, plate: { color: '#ffffff', line: 8, edge: ink } } }),
      title(P, M, T, W - M * 2, 180, { ...headline, max: 170, lines: 1 }), w.cta && tag('cta', w.cta, M, B - 100, W - M * 2, 96, { al: 'center' })]
  }
  if (kind === 'quote') {
    const h = P.story ? 480 : 430, bubble = { x: M, y: T + 10, w: W - M * 2, h }
    const s = star(0, T + h - 10, B - T - h + (P.story ? 340 : 54) + 10)
    return [back, s, rect('bubble', bubble.x, bubble.y, bubble.w, bubble.h, '#ffffff', { line: 12, edge: ink, r: 50 }),
      text(P, 'quote', w.quote && `“${w.quote}”`, bubble.x + 44, bubble.y + 34, bubble.w - 88, h - 68, { word: 'quote', role: 'title', color: ink, al: 'center', va: 'middle', lines: 6, lh: 1.04, max: 96 }),
      w.author && tag('author', w.author, M, B - 200, 560, 84), w.cta && banner('cta', w.cta, B - 96, 104, { tilt: 0 })]
  }
  if (kind === 'offers') {
    const n = Math.max(1, P.offers.length), area = B - T - (w.note ? 150 : 0), colors = [c.accent, mix(c.accent, '#1446ff', 1), '#00a5a5', '#7a1fd1']
    return [back, offers(P, M, T + 10, W - M * 2, area - 20, 30, (o, i, b) => {
      const bg = colors[i % 4], k = readable(bg, '#ffffff', 2.4)
      return [rect(`offer${i}.plate`, b.x, b.y, b.w, b.h, bg, { line: 12, edge: ink, skew: -0.05 }), ...wideRow(P, { split: 0.56, big: { max: 300, color: k, upper: true }, label: { font: 'head', upper: true, color: k, max: 92 }, detail: { color: k } })(o, i, { x: b.x + 50, y: b.y + 10, w: b.w - 90, h: b.h - 20 })]
    }, { rows: n }), w.note && tag('note', w.note, M, B - 120, W - M * 2, 110, { al: 'center', lines: 2, font: 'body', upper: false, max: 46, lh: 1.1 })]
  }
  const close = kind === 'close', showOffers = kind === 'all' && P.offers.length > 0
  const hasBox = kind === 'all' && P.offers.length > 0 && P.offers.length < 3
  const name = close ? w.close : w.title, second = close ? w.title : w.sub
  const boxW = 228, mastX = hasBox ? M + boxW : M - 20, mastW = W - mastX - (hasBox ? 24 : M - 20), mastH = P.story ? 300 : 250
  const mast = kind === 'photo' ? null : text(P, close ? 'close' : 'title', name, mastX, T, mastW, mastH, { ...headline, word: close ? 'close' : 'title', role: 'title', lines: 2, va: 'middle', max: 340 })
  const low = [
    kind !== 'photo' && second && { h: P.story ? 170 : 150, gap: 20, at: y => banner(close ? 'title' : 'sub', second, y, P.story ? 170 : 150) },
    showOffers && !hasBox && { h: 130, gap: 20, at: y => offers(P, M, y, W - M * 2, 130, 16, (o, i, b) => [rect(`offer${i}.plate`, b.x, b.y, b.w, b.h, '#ffffff', { line: 8, edge: ink }),
      piece(P, i, 'big', o.big, b.x + 12, b.y + 6, b.w - 24, b.h * 0.56, { upper: true, al: 'center', va: 'middle', color: ink, max: 90, lh: 0.9 }),
      piece(P, i, 'detail', o.detail || o.label, b.x + 12, b.y + b.h * 0.6, b.w - 24, b.h * 0.34, { font: 'body', al: 'center', va: 'middle', color: ink, max: 40, min: 24 })]) },
    (w.cta || P.spots) && kind !== 'photo' && { h: 84, at: y => tag(P.spots ? 'spots' : 'cta', P.spots || w.cta, M, y, W - M * 2 - (hasBox ? 0 : 0), 78, { plate: { color: '#ffffff', line: 8, edge: ink, tight: true, py: 6 }, max: 60 }) },
  ]
  const s = stack(B + 14, low)
  const from = kind === 'photo' ? P.top : T + mastH - (P.cut(close ? 2 : 0) ? 40 : -6), to = kind === 'photo' ? B : P.cut(close ? 2 : 0) ? H : s.top + 40
  const hero = star(close ? 2 : 0, from, to - from)
  const box = hasBox && group('offers', 'offer', [
    rect('corner', M - 18, T, boxW, 100 + P.offers.length * 170, '#ffffff', { line: 8, edge: ink }), P.logo('logo') && rect('cornertop', M - 14, T + 4, boxW - 8, 74, ink),
    logoBox(P, 'logo', M, T + 12, boxW - 36, 58, 'center', { on: ink }),
    ...P.offers.flatMap((o, i) => [
      piece(P, i, 'big', o.big, M - 4, T + 88 + i * 170, boxW - 28, 92, { upper: true, al: 'center', va: 'middle', color: ink, max: 100, lh: 0.9 }),
      piece(P, i, 'label', o.label, M - 4, T + 180 + i * 170, boxW - 28, 46, { upper: true, al: 'center', va: 'middle', color: ink, max: 46, min: 28 }),
      i < P.offers.length - 1 && rect(`rule${i}`, M + 6, T + 236 + i * 170, boxW - 48, 6, ink)]),
  ], { x: M - 18, y: T, w: boxW, h: 100 + P.offers.length * 170 })
  return [back, mast, hero, box, !hasBox && logoPlate(M, kind === 'photo' ? P.top : s.top - 96), s.els,
    evt(kind === 'photo' ? P.top : T + mastH + 24), handle(P, hero, { al: 'right', bottom: kind === 'photo' ? B : s.top + 34 })]
}

// ── Studio ────────────────────────────────────────────────────────────────

function studio(P) {
  const { W, H, kind, w } = P, B = H - P.bottom, c = P.colors, CW = W - M * 2, T = P.story ? P.top : P.top - 20
  const back = [rect('bg', 0, 0, W, H, c.bg), rect('glow', 0, 0, W, H, mix(c.bg, '#ffffff', 0.3), { grad: { from: 0.55, to: 0 } })]
  const slot = kind === 'close' ? 2 : kind === 'offers' ? 1 : 0, cutting = P.cut(slot)
  const shadow = { color: 'rgba(0,0,0,0.38)', x: 24, y: 18, blur: 44 }
  if (kind === 'pair') {
    return [back, title(P, M, T, CW, 200, { lines: 2, ls: -0.045, max: 180 }), pairOf(P, M, T + 230, CW, B - T - 230 - (w.cta ? 100 : 0), 20), cta(P, M, B - 70, CW, 70)]
  }
  if (kind === 'quote') {
    const h = P.story ? 560 : 500
    const el = cutting ? person(P, 0, W * 0.34, T + h - 80, W * 0.66, H - T - h + 80, { shadow, stand: true }) : photo(P, 0, 0, T + h + 20, W, H - T - h - 20)
    return [back, text(P, 'quote', w.quote && `“${w.quote}”`, M, T + 20, CW, h - 60, { word: 'quote', role: 'title', color: 'head', lines: 6, lh: 1.02, ls: -0.03, max: 116 }), el,
      w.author && text(P, 'author', w.author, M, B - 190, 470, 60, { word: 'author', font: 'body', max: 50, color: cutting ? 'text' : '#ffffff' }), cta(P, M, B - 76, 560, 76, { plate: { color: 'text', tight: true, py: 8, ink: true }, color: 'head', pad: 26, max: 44 })]
  }
  const name = kind === 'close' ? w.close : w.title
  if (kind === 'offers') {
    const n = Math.max(1, P.offers.length), foot = (w.note ? 130 : 0)
    return [back, offers(P, M, T + 20, CW, B - T - 20 - foot, 20, (o, i, b) => [i > 0 && rect(`rule${i}`, b.x, b.y - 13, b.w, 6, c.text), ...wideRow(P, { split: 0.64, big: { ls: -0.05, max: 330 } })(o, i, b)], { rows: n }), note(P, M, B - 104, CW, 104, { max: 50 })]
  }
  if (kind === 'photo') {
    const el = cutting ? person(P, 0, 0, P.top, W, H - P.top, { shadow, stand: true }) : photo(P, 0, 0, 0, W, H)
    return [back, el, topLogos(P, P.top, 74), handle(P, el, { bottom: B })]
  }
  // Huge words behind the person, one under the other.
  const wordsList = (name || '').split(/\s+/), tall = cutting ? (P.story ? 760 : 700) : P.story ? 420 : 270
  const shown = cutting && wordsList.length > 1 && wordsList.length < 4 && !name.includes('\n') ? wordsList.join('\n') : name
  const split = !cutting && kind === 'all' && P.offers.length > 0
  const x = cutting ? W * 0.585 : M, colW = split ? W * 0.44 : W - M - x, second = kind === 'close' ? w.title : w.sub, n = kind === 'all' ? P.offers.length : 0
  const prices = (px, y, pw, rows) => offers(P, px, y, pw, 92 * rows, 0, (o, i, b) => [
      piece(P, i, 'big', o.big, b.x, b.y, b.w * 0.54, b.h, { color: 'text', va: 'middle', max: 84, ls: -0.03, font: 'body' }),
      piece(P, i, 'label', o.label || o.detail, b.x + b.w * 0.58, b.y, b.w * 0.42, b.h, { color: 'text', font: 'body', va: 'middle', max: 44 })], { rows })
  const s = stack(B, [
    cutting && P.logo('event') && { h: 104, gap: 10, at: y => logoBox(P, 'event', x, y, 220, 104, 'left') },
    second && { h: 116, gap: 26, at: y => sub({ ...P, w: { sub: second } }, x, y, colW, 116, { word: kind === 'close' ? 'title' : 'sub', lines: 2, color: 'text', font: 'body', max: 62, va: 'bottom', lh: 1.04 }) },
    P.spots && { h: 54, gap: 18, at: y => spots(P, x, y, colW, 54, { color: 'text' }) },
    n > 0 && !split && { h: 92 * n, gap: 30, at: y => prices(x, y, colW, n) },
    kind === 'all' && w.note && !cutting && { h: 54, gap: 24, at: y => note(P, x, y, colW, 54, { lines: 1 }) },
    w.cta && { h: 74, gap: 38, at: y => cta(P, x, y, colW, 74, { plate: { color: 'text', tight: true, py: 8, ink: true }, color: 'head', pad: 26, max: 44 }) },
    P.logo('logo') && { h: 64, at: y => logoBox(P, 'logo', x, y, colW, 64, 'left') },
  ])
  // The headline gets what the words leave over.
  const mast = text(P, kind === 'close' ? 'close' : 'title', shown, M - 34, T, W - (M - 34) * 2, cutting ? Math.max(300, Math.min(tall, s.top - T - 20)) : tall, { word: kind === 'close' ? 'close' : 'title', role: 'title', color: 'head', al: 'center', lines: 3, lh: 0.88, ls: -0.05, max: 420, upper: true })
  const mastB = mast ? mast.box.y + mast.box.h : T
  const el = cutting
    ? person(P, slot, -70, Math.max(T + 90, mastB - (P.story ? 620 : 560)), W * 0.64, H - Math.max(T + 90, mastB - (P.story ? 620 : 560)), { shadow, stand: true })
    : photo(P, slot, 0, mastB + 26, W, Math.min(s.top, split ? B - 92 * n : B) - mastB - 54)
  return [back, mast, el, s.els, split && prices(W * 0.56, B - 92 * n, W * 0.44 - M, n), !cutting && logoBox(P, 'event', W - M - 220, mastB + 46, 200, 110, 'right'), handle(P, el, { bottom: cutting ? B + 10 : undefined })]
}

// ── Color blocks ──────────────────────────────────────────────────────────

function blocks(P) {
  const { W, H, kind, w } = P, B = H - P.bottom, c = P.colors, G = 12, L = (W - G) / 2, R = L + G
  const paper = '#ffffff', T = 0, clear = P.story ? P.top - 30 : 0
  const block = (key, x, y, ww, h, color) => rect(key, x, y, ww, h, color)
  const on = bg => readable(bg, c.text, 4)
  // Under a reel's bar is the caption; a story's bar goes down to the edge.
  const reel = !!P.clear, barH = P.story && !reel ? 220 : 130, barY = reel ? B - barH : H - barH, inset = (barH - 78) / 2
  const bar = value => [block('bar', 0, barY, W, H - barY, c.accent), logoBox(P, 'logo', W - M - 320, barY + inset, 320, 78, 'right', { on: c.accent }),
    value && cta({ ...P, w: { cta: value } }, 34, barY, P.logo('logo') ? 640 : W - 68, barH, { max: reel || !P.story ? 54 : 66, color: readable(c.accent, '#ffffff') })]
  const ink = { color: 'head', ls: -0.04, lh: 0.95 }
  if (kind === 'pair') return [block('bg', 0, 0, W, H, '#000000'), pairOf(P, 0, T, W, barY - G - 200 - G - T, G), block('titleblock', 0, barY - G - 200, W, 200, c.bg), title(P, 34, barY - G - 180, W - 68, 160, { ...ink, max: 130 }), bar(w.cta)]
  if (kind === 'photo') { const el = photo(P, 0, 0, T, W, barY - G - T); return [block('bg', 0, 0, W, H, '#000000'), el, handle(P, el), bar(w.cta)] }
  if (kind === 'quote') {
    const ph = P.story ? 840 : 560, el = photo(P, 0, 0, T, W, ph), y = T + ph + G
    return [block('bg', 0, 0, W, H, '#000000'), el, handle(P, el), block('titleblock', 0, y, W, barY - G - y, c.bg),
      text(P, 'quote', w.quote && `“${w.quote}”`, 44, y + 30, W - 88, barY - G - y - (w.author ? 130 : 60), { word: 'quote', role: 'title', lines: 6, max: 110, va: 'middle', ...ink, lh: 1.05 }), w.author && text(P, 'author', w.author, 44, barY - G - 84, W - 88, 56, { word: 'author', font: 'body', max: 44 }), bar(w.cta)]
  }
  const priceRow = (y, h, rows) => offers(P, 0, y, W, h, G, (o, i, b) => {
    const k = on(paper), narrow = b.w < 400
    return [rect(`offer${i}.plate`, b.x, b.y, b.w, b.h, paper),
      narrow ? column(P, 'center', { big: { max: 90, color: k, lh: 1 }, label: { color: k, max: 40, min: 28 }, detail: { color: k, max: 38, min: 26 } })(o, i, { x: b.x + 14, y: b.y + 12, w: b.w - 28, h: b.h - 24 })
        : [piece(P, i, 'big', o.big, b.x + 32, b.y, b.w * 0.4, b.h, { va: 'middle', max: 112, color: k, ls: -0.05, lh: 1 }),
          piece(P, i, 'label', o.label, b.x + b.w * 0.47, b.y + (o.detail ? 20 : 0), b.w * 0.53 - 30, (b.h - (o.detail ? 40 : 0)) * (o.detail ? 0.5 : 1), { font: 'body', al: 'right', va: o.detail ? 'bottom' : 'middle', color: k, max: 46 }),
          piece(P, i, 'detail', o.detail, b.x + b.w * 0.47, b.y + b.h / 2, b.w * 0.53 - 30, b.h * 0.42, { font: 'body', al: 'right', color: k, max: 42, min: 28 })]].flat()
  }, { rows })
  if (kind === 'offers') {
    const n = Math.max(1, P.offers.length), noteH = w.note ? 130 : 0
    return [block('bg', 0, 0, W, H, '#000000'), block('titleblock', 0, 0, W, 230 + clear, c.bg), title(P, 34, clear + 20, W - 68, 190, { ...ink, max: 150 }),
      priceRow(clear + 230 + G, barY - G - noteH - (noteH ? G : 0) - clear - 230 - G, n), w.note && [block('noteblock', 0, barY - G - noteH, W, noteH, c.bg), note(P, 34, barY - G - noteH, W - 68, noteH, { max: 48 })], bar(w.cta)]
  }
  const close = kind === 'close', name = close ? w.close : w.title, second = close ? w.title : w.sub
  const n = kind === 'all' ? P.offers.length : 0, rowH = n ? (n === 4 ? 320 : 172) : 0, end = barY - G - (n ? rowH + G : 0)
  const tb = clear + Math.round((end - clear) * (close ? 0.5 : 0.42)), three = P.count > 2
  const a = photo(P, 0, 0, T, L, three && !close ? Math.round((end - T) * 0.8) : end - T)
  const b = photo(P, 1, R, T + tb + G, L, end - T - tb - G)
  const third = three && !close && photo(P, 2, 0, a.box.y + a.box.h + G, L, end - a.box.y - a.box.h - G)
  const key = close ? 'close' : 'title', subH = second ? 110 : 20, extra = [P.spots, !close && w.note].filter(Boolean)
  return [block('bg', 0, 0, W, H, '#000000'), a, third, b, block('titleblock', R, T, L, tb, c.bg),
    text(P, key, name, R + 32, clear + 26, L - 60, tb - clear - 40 - subH - (extra.length ? 86 : 0), { word: key, role: 'title', lines: 4, max: 130, va: 'top', ...ink }),
    sub({ ...P, w: { sub: second } }, R + 32, T + tb - subH - (extra.length ? 100 : 0), L - 60, subH - 14, { word: close ? 'title' : 'sub', font: 'body', color: 'text', max: 50, lines: 2, va: 'bottom', lh: 1.12 }),
    extra.length > 0 && (P.spots ? spots(P, R + 32, T + tb - 88, L - 60, 60, { max: 44 }) : note(P, R + 32, T + tb - 112, L - 60, 92, { max: 38, min: 30, lines: 2, lh: 1.15 })),
    n > 0 && priceRow(end + G, rowH, n === 4 ? 2 : 1), logoBox(P, 'event', R + 20, b.box.y + 20, 220, 116, 'left', { on: '#000000' }), handle(P, a), handle(P, b), bar(w.cta)]
}

// ── The list ──────────────────────────────────────────────────────────────

// colors: bg (background), head (headline), text, accent.
// cut: what a cutout does in this style; only in the styles that use one.
export const STYLES = {
  film: { name: 'Movie poster', draw: film, colors: { bg: '#0c0a0a', head: '#ffffff', text: '#efe9e5', accent: '#ffb45c' }, fonts: { head: 'wide', body: 'narrow' }, photos: 1 },
  magazine: { name: 'Magazine cover', draw: magazine, colors: { bg: '#111111', head: '#ffffff', text: '#ffffff', accent: '#ffe14a' }, fonts: { head: 'didone', body: 'sans' }, cut: 'The headline goes behind them.', photos: 1 },
  comic: { name: 'Comic cover', draw: comic, colors: { bg: '#ff9d00', head: '#ffffff', text: '#ffd60a', accent: '#e5173f' }, fonts: { head: 'comic', body: 'sans' }, cut: 'They stand in front of the rays.', photos: 1, labels: { text: 'Rays' } },
  studio: { name: 'Studio', draw: studio, colors: { bg: '#ff4f1f', head: '#ffffff', text: '#180500', accent: '#180500' }, fonts: { head: 'wide', body: 'sans' }, cut: 'They stand on the plain background, in front of the headline.', photos: 1 },
  blocks: { name: 'Color blocks', draw: blocks, colors: { bg: '#13c4d3', head: '#000000', text: '#000000', accent: '#2a1fb8' }, fonts: { head: 'wide', body: 'sans' }, photos: 3 },
}

export const styleColors = (S, id = S.style) => ({ ...STYLES[id].colors, ...S.colors[id] })
export const styleFonts = (S, id = S.style) => ({ ...STYLES[id].fonts, ...S.fonts[id] })

// What the photographer changed by hand on one picture of one style.
// Where the changes by hand are kept: apart for a post, a story and a reel.
export const spotKey = (S, size, page, style = S.style) => `${style}/${size}/${page.id}`

// A reel is laid out like a story, but narrower, so that nothing ends up under
// the buttons. Words and logos do that while they are being made (P.mapX), so
// they still get the largest size that fits; plates and photos follow here.
// What touches the side of the picture stays there.
function narrow(P) {
  const k = (P.clear - M) / (P.W - M * 2)
  P.mapX = x => Math.min(P.clear, M + (x - M) * k)
  P.pin = b => { const x = b.x <= 0 ? b.x : P.mapX(b.x), to = b.x + b.w >= P.W ? b.x + b.w : P.mapX(b.x + b.w); return { ...b, x, w: to - x } }
}
function follow(P, el) {
  if (el.type === 'group') {
    const kids = el.kids.map(kid => follow(P, kid))
    return { ...group(el.key, el.role, kids, el.key === 'offers' ? P.pin(el.box) : undefined) }
  }
  return el.fits || el.type === 'text' || el.type === 'logo' ? el : { ...el, box: P.pin(el.box) }
}

// Every element of one picture.
//   size  'post', 'story' or 'reel'      page  { id, kind }
//   env   { pic(id), logo(el) image sizes: logos.logo, logos.event }
//   shift moves the photos along by this many, for a video that swaps them
//   even  use cutouts only if every photo has one, so nothing jumps in it
export function layout(S, size, page, env, { style = S.style, shift = 0, even = false } = {}) {
  const dims = SIZES[size], photos = S.photos.filter(id => env.pic(id))
  const P = {
    ...dims, story: size !== 'post', kind: page.kind, w: S.words, offers: shownOffers(S.words), count: photos.length,
    colors: styleColors(S, style), fonts: styleFonts(S, style), ov: S.ov[spotKey(S, size, page, style)] || {},
    spots: S.spots?.on && S.spots.n != null && ['all', 'hook'].includes(page.kind) ? spotsText(S.spots.n) : '',
    photoAt: slot => {
      const own = S.slots[`${spotKey(S, size, page, style)}/photo${slot}`]
      const at = own && photos.includes(own) ? photos.indexOf(own) : slot
      return photos.length ? photos[(at + shift) % photos.length] : null
    },
    behind: S.event?.back,
    logo: key => (S.show[key] === false ? null : env.logos[key]),
  }
  if (P.clear) narrow(P)
  const cuttable = id => !!id && S.cut[id] !== false && !!env.pic(id)?.mask
  const all = !even || photos.every(cuttable)
  P.cut = slot => all && cuttable(P.photoAt(slot))
  P.handle = slot => { const id = P.photoAt(slot); return (S.show.handles !== false && id && S.handles[id]) || '' }
  let els = keep(STYLES[style].draw(P))
  if (P.clear) els = els.map(el => follow(P, el))
  const extras = (S.extras[`${size}/${page.id}`] || []).map(x => text({ ...P, ov: { ...P.ov } }, x.id, x.t, M, dims.H / 2 - 160, dims.W - M * 2, 320, {
    role: 'sub', extra: true, font: 'head', al: 'center', va: 'middle', lines: 5, max: 110, color: light(P.colors.bg) > 0.5 ? '#000000' : 'head',
  })).filter(Boolean).map(el => ({ ...el, extra: true }))
  return [...els, ...extras]
}
