// Puts photos in rows of the same width, each photo whole, so that the
// smallest one is as large as it can be. Returns [{ x, y, w, h }] in the same
// order, centered in the space there is, or from its left side (left).

function rowsFor(shapes, breaks) {
  const rows = []
  let row = []
  shapes.forEach((a, i) => { row.push(a); if (breaks(i)) { rows.push(row); row = [] } })
  if (row.length) rows.push(row)
  return rows
}

function measure(rows, W, H, gap, maxH) {
  const sums = rows.map(r => r.reduce((a, b) => a + b, 0))
  // All rows as wide as each other, then no higher than there is room for.
  const inverse = sums.reduce((n, a) => n + 1 / a, 0)
  const gaps = rows.reduce((n, r, i) => n + gap * (r.length - 1) / sums[i], 0)
  const w = Math.min(W, (H - gap * (rows.length - 1) + gaps) / inverse)
  const heights = rows.map((r, i) => Math.min(maxH, (w - gap * (r.length - 1)) / sums[i]))
  const smallest = Math.min(...rows.map((r, i) => heights[i] * heights[i] * Math.min(...r)))
  return { heights, smallest }
}

export function arrange(shapes, W, H, { gap = 10, maxH = Infinity, left = false } = {}) {
  const n = shapes.length
  if (!n || W <= 0 || H <= 0) return []
  let best = null
  const look = rows => {
    const m = measure(rows, W, H, gap, maxH)
    if (Math.min(...m.heights) > 0 && (!best || m.smallest > best.smallest * 1.001)) best = { rows, ...m }
  }
  if (n <= 11) for (let bits = 0; bits < 2 ** (n - 1); bits++) look(rowsFor(shapes, i => bits & (1 << i)))
  else {
    // Too many ways to try them all: rows of about the same width.
    const total = shapes.reduce((a, b) => a + b, 0)
    for (let count = 1; count <= n; count++) {
      let sum = 0, made = 1
      look(rowsFor(shapes, i => { sum += shapes[i]; if (made < count && sum + (shapes[i + 1] || 0) / 2 >= total * made / count) { made++; return true } return false }))
    }
  }
  if (!best) return []
  const out = []
  const high = best.heights.reduce((a, b) => a + b, 0) + gap * (best.rows.length - 1)
  let y = (H - high) / 2
  best.rows.forEach((row, i) => {
    const h = best.heights[i], wide = row.reduce((a, b) => a + b * h, 0) + gap * (row.length - 1)
    let x = left ? 0 : (W - wide) / 2
    for (const a of row) { out.push({ x, y, w: a * h, h }); x += a * h + gap }
    y += h + gap
  })
  return out
}
