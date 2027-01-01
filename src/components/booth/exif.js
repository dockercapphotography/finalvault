// When a photo was taken and with which camera, from a JPEG's EXIF. Used to find
// the edited photo again later, because its file name usually changes.

function tiff(v, base) {
  const le = v.getUint16(base) === 0x4949
  const u16 = o => v.getUint16(o, le), u32 = o => v.getUint32(o, le)
  const out = {}
  const ifd = (off, want) => {
    const n = u16(base + off)
    for (let i = 0; i < n; i++) {
      const e = base + off + 2 + i * 12, tag = u16(e)
      if (!(tag in want)) continue
      if (tag === 0x8769) { ifd(u32(e + 8), { 0x9003: 'time', 0x9291: 'sub', 0xa431: 'serial' }); continue }
      const len = u32(e + 4), from = len > 4 ? base + u32(e + 8) : e + 8
      let s = ''
      for (let k = 0; k < len; k++) { const c = v.getUint8(from + k); if (!c) break; s += String.fromCharCode(c) }
      out[want[tag]] = s.trim()
    }
  }
  ifd(u32(base + 4), { 0x0110: 'model', 0x8769: 'exif' })
  return out
}

// { taken: "2026:12:31 14:02:11.32", camera: "Canon EOS R6m2 123" }, or {}
export async function readTaken(blob) {
  try {
    const v = new DataView(await blob.slice(0, 262144).arrayBuffer())
    if (v.getUint16(0) !== 0xffd8) return {}
    for (let at = 2; at + 4 < v.byteLength;) {
      const marker = v.getUint16(at), size = v.getUint16(at + 2)
      if (marker === 0xffda || (marker & 0xff00) !== 0xff00) return {}
      if (marker === 0xffe1 && v.getUint32(at + 4) === 0x45786966) {
        const x = tiff(v, at + 10)
        return { ...(x.time && { taken: x.sub ? `${x.time}.${x.sub}` : x.time }), ...((x.model || x.serial) && { camera: [x.model, x.serial].filter(Boolean).join(' ') }) }
      }
      at += 2 + size
    }
  } catch { /* not readable */ }
  return {}
}
