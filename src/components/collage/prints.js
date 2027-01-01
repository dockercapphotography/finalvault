// Collage maker: scattered prints. Instead of sitting in a grid, every photo is
// a paper print with its own place, size and angle, and they overlap.
//
// A print's place is kept in S.cells[i].d, next to the photo and its framing:
//   u, v   the middle: u in slides from the left, v as a part of the height
//   w, h   the whole print with its paper edge, in slide widths
//   a      how far it is turned, as a part of S.pr.tilt (-1 to 1)
//   t      and turned by hand, in degrees
// The order of S.cells is the pile: the last one lies on top.

const clamp = (v, a, b) => Math.min(b, Math.max(a, v))

export const freshPrints = () => ({ size: 100, tilt: 12, edge: 5, lip: true, color: '#f7f8fa', shadow: 50, seed: 1, touched: false })

export function tidyPrints(v, num, hex) {
  const d = freshPrints(), o = v && typeof v === 'object' ? v : {}
  return {
    size: num(o.size, 50, 200, d.size), tilt: num(o.tilt, 0, 30, d.tilt), edge: num(o.edge, 0, 15, d.edge), lip: o.lip !== false,
    color: hex(o.color, d.color), shadow: num(o.shadow, 0, 100, d.shadow), seed: Math.round(num(o.seed, 1, 2 ** 31, 1)), touched: !!o.touched,
  }
}
export const tidySpot = (d, num) => ({ u: num(d?.u, -1, 11, 0.5), v: num(d?.v, -0.5, 1.5, 0.5), w: num(d?.w, 0.03, 6, 0.4), h: num(d?.h, 0.03, 6, 0.5), a: num(d?.a, -2, 2, 0), t: num(d?.t, -180, 180, 0) })

// The same numbers every time for the same seed.
function dice(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
function mix(list, roll) {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(roll() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

// Spreads photos over a canvas of `slides` slides, `tall` slide widths high.
// Photos lie in loose rows; the fewer there are, the larger they get, so they
// always fill the space. photos: [{ id, ar }] with ar = width / height.
// Returns [{ id, d }] from the bottom of the pile to the top.
export function scatter(photos, slides, tall, seed) {
  const n = photos.length, roll = dice(seed)
  if (!n) return []
  const near = (v, by) => v * (1 + (roll() * 2 - 1) * by)
  const ars = photos.map(p => clamp(p.ar || 0.75, 0.6, 1.7)).sort((a, b) => a - b)
  const usual = ars[n >> 1] * 0.96
  // The number of rows that gives prints about the shape of the photos.
  let rows = 1, best = Infinity
  for (let r = 1; r <= Math.min(n, 12); r++) {
    const off = Math.abs(Math.log((slides * r * r) / (n * tall) / usual))
    if (off < best) { best = off; rows = r }
  }
  const counts = Array.from({ length: rows }, () => Math.floor(n / rows))
  mix(counts.map((_, i) => i), roll).slice(0, n % rows).forEach(i => { counts[i]++ })

  // Large prints stay inside the picture, so their edges show; smaller ones
  // run off it a little.
  const over = rows === 1 ? 0.97 : rows === 2 ? 1.1 : 1.16
  const order = mix(photos, roll)
  const share = list => { const all = list.reduce((a, b) => a + b, 0); return list.map(v => v / all) }
  const heights = share(counts.map(() => near(1, rows > 1 ? 0.1 : 0)))
  const out = []
  let y = 0, flip = roll() < 0.5 ? 1 : -1
  heights.forEach((rowH, r) => {
    const row = order.splice(0, counts[r]), many = row.length > 1
    const widths = share(row.map((p, i) => near(clamp(p.ar || 0.75, 0.6, 1.7) ** 0.7, 0.1)
      // Every other row starts and ends differently, like bricks.
      * (many && i === 0 ? (r % 2 ? 0.8 : 1.08) : 1) * (many && i === row.length - 1 ? (r % 2 ? 1.08 : 0.8) : 1)))
    let x = 0
    row.forEach((p, i) => {
      const cw = widths[i] * slides, ch = rowH * tall
      // Towards the shape of the photo, without leaving large holes.
      const lean = clamp(((p.ar || 0.75) * 0.96) / (cw / ch), 0.55, 1.8) ** 0.3
      const w = near(cw * over * Math.max(lean, 0.93), 0.04), h = near(ch * over * Math.max(1 / lean, 0.93), 0.04)
      // Wide prints turn less: their corners would reach too far.
      const turn = (0.3 + 0.7 * roll()) * flip * clamp(0.62 / Math.max(w, h * 0.8), 0.28, 1)
      flip = -flip
      out.push({ id: p.id, pile: r + roll() * 1.35, d: {
        u: x + cw / 2 + (roll() - 0.5) * cw * 0.1,
        v: y + rowH / 2 + (roll() - 0.5) * rowH * (rows > 1 ? 0.14 : 0.02) + (rows > 1 ? (i % 2 ? 0.05 : -0.05) * rowH : 0)
          // Off the bottom rather than off the top, where the heads are.
          + (rows > 1 && r === 0 ? 0.07 * rowH : 0),
        w, h, a: turn,
      } })
      x += cw
    })
    y += rowH
  })
  // Mostly the lower ones on top: they cover feet then, not faces.
  return out.sort((a, b) => a.pile - b.pile).map(({ id, d }) => ({ id, d }))
}

// The emptiest place for one more print among those that are there.
export function freeSpot(spots, slides, tall) {
  const sorted = key => spots.map(d => d[key]).sort((a, b) => a - b)[spots.length >> 1]
  const w = sorted('w') || 0.45, h = sorted('h') || 0.55
  let best = null
  for (let i = 0; i < slides * 8; i++) {
    for (let j = 0; j < 8; j++) {
      const u = (i + 0.5) / 8, v = (j + 0.5) / 8
      const room = Math.min(...spots.map(d => Math.hypot((u - d.u) / d.w, ((v - d.v) * tall) / d.h)), 9)
      if (!best || room > best.room) best = { u, v, room }
    }
  }
  return { u: best.u, v: best.v, w, h, a: spots.length % 2 ? 0.5 : -0.5 }
}
