import { supabase } from '../supabaseClient.js'
import { svgTwin } from './logoFile.js'

// Logos and watermarks made from one uploaded file: as it is, all white or all
// black. The name says what a file is, so a color can be changed later:
//   photographers/<user>/logos/logo-<id>-<version>.svg.png   (see logoFile.js)
//   photographers/<user>/watermarks/wm-<id>-<version>.png
// An 'original' is always kept to make the others from. A watermark's 'auto' is
// the white one; its black twin is used on light photos (imageProcessor.js).

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL
const NAME = /^(.*\/(?:logo|wm)-([0-9a-f-]{36}))-(original|white|black|auto)((?:\.svg)?\.png)$/
const COLORS = { white: '#ffffff', black: '#000000' }
const EDGE = 1600

export function parseName(key) {
  const m = NAME.exec(key || '')
  return m && { base: m[1], id: m[2], version: m[3], ext: m[4] }
}
export const versionOf = key => parseName(key)?.version || 'original'

// ── Reading a file ────────────────────────────────────────────────────────

function canvas(w, h) {
  return Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) })
}

async function picture(blob) {
  const url = URL.createObjectURL(blob)
  try {
    const im = new Image()
    im.src = url
    await im.decode()
    return im
  } finally { URL.revokeObjectURL(url) }
}

// The part that isn't see-through, and how much of it is.
function bounds(cv) {
  const { width: w, height: h } = cv, px = cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data
  let x0 = w, y0 = h, x1 = -1, y1 = -1, clear = 0, light = 0, dark = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, a = px[i + 3]
      if (a < 40) clear++
      if (a <= 8) continue
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
      if (a > 127) { const l = 0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2]; if (l > 190) light++; else if (l < 75) dark++ }
    }
  }
  if (x1 < 0) throw new Error('That file is empty.')
  const ink = Math.max(1, w * h - clear)
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, clear: clear > w * h * 0.1, light: light / ink > 0.5, dark: dark / ink > 0.5 }
}

const KEEP_LINK = /^(#|data:image\/(png|jpe?g|webp|gif)[;,])/i
const BAD_CSS = /@import|expression\(|url\(\s*(?!["']?(?:#|data:image\/))/i

// Only what draws: no scripts, no links, nothing loaded from elsewhere.
function cleanSvg(text) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml'), svg = doc.documentElement
  if (svg.nodeName !== 'svg' || doc.querySelector('parsererror')) throw new Error('That SVG couldn’t be read. Export it again, or use a PNG.')
  for (const el of [...svg.querySelectorAll('*')]) {
    if (el.namespaceURI !== 'http://www.w3.org/2000/svg' || /^(script|foreignObject|metadata|animate.*|set|audio|video|iframe)$/i.test(el.localName)) { el.remove(); continue }
    if (el.localName === 'style' && BAD_CSS.test(el.textContent)) el.remove()
  }
  for (const el of [svg, ...svg.querySelectorAll('*')]) {
    for (const a of [...el.attributes]) {
      if (/^on/i.test(a.localName) || (a.localName === 'href' && !KEEP_LINK.test(a.value.trim())) || (a.name !== 'xmlns' && !a.name.startsWith('xmlns:') && a.localName !== 'href' && BAD_CSS.test(a.value))) el.removeAttributeNode(a)
    }
  }
  for (const el of svg.querySelectorAll('image')) if (!el.getAttribute('href') && !el.getAttribute('xlink:href')) el.remove()
  return svg
}

const svgBlob = svg => new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' })

// Crops the see-through edges off and gives it a size.
async function trimSvg(svg) {
  const num = v => (/%$/.test(v || '') ? 0 : parseFloat(v) || 0)
  let box = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number)
  if (box.length !== 4 || box.some(n => !Number.isFinite(n)) || !(box[2] > 0 && box[3] > 0)) box = [0, 0, num(svg.getAttribute('width')) || 300, num(svg.getAttribute('height')) || 150]
  const sized = ([x, y, w, h], edge) => {
    const k = edge / Math.max(w, h)
    svg.setAttribute('viewBox', [x, y, w, h].map(n => +n.toFixed(4)).join(' '))
    svg.setAttribute('width', Math.max(1, Math.round(w * k)))
    svg.setAttribute('height', Math.max(1, Math.round(h * k)))
    for (const name of ['x', 'y', 'preserveAspectRatio']) svg.removeAttribute(name)
    svg.style.removeProperty('width'); svg.style.removeProperty('height')
  }
  sized(box, 1000)
  const im = await picture(svgBlob(svg)), cv = canvas(im.naturalWidth, im.naturalHeight)
  cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height)
  const b = bounds(cv), k = box[2] / cv.width, pad = 2
  sized([box[0] + (b.x - pad) * k, box[1] + (b.y - pad) * k, (b.w + 2 * pad) * k, (b.h + 2 * pad) * k], EDGE)
}

// A logo or watermark file, ready to make versions from.
//   { svg, cv, clear: can be recolored, light, dark: mostly one of them, text: has live text }
export async function readArt(blob, name = '') {
  if (blob.size > 10 * 1024 * 1024) throw new Error('That file is over 10 MB. Use a smaller one.')
  const isSvg = blob.type.startsWith('image/svg') || /\.svg$/i.test(name)
  let svg = null, im
  try {
    if (isSvg) { svg = cleanSvg(await blob.text()); await trimSvg(svg); im = await picture(svgBlob(svg)) } else im = await picture(blob)
  } catch (err) {
    throw /SVG|empty/.test(err.message) ? err : new Error('That file couldn’t be read as a picture.')
  }
  const w = im.naturalWidth || 1000, h = im.naturalHeight || 1000, k = Math.min(1, EDGE / Math.max(w, h))
  let cv = canvas(w * k, h * k)
  cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height)
  const b = bounds(cv)
  if (!svg && (b.w < cv.width || b.h < cv.height)) {
    const out = canvas(b.w, b.h)
    out.getContext('2d').drawImage(cv, -b.x, -b.y)
    cv = out
  }
  return { svg, cv, clear: b.clear || (!svg && b.w * b.h < cv.width * cv.height * 0.9), light: b.light, dark: b.dark, text: !!svg?.querySelector('text') }
}

// ── Versions ──────────────────────────────────────────────────────────────

// Every shape in one color. null when a drawing can't be done that way (it
// holds a photo); the PNG is then used everywhere.
function paintSvg(svg, color) {
  if (svg.querySelector('image, pattern, filter')) return null
  const copy = svg.cloneNode(true), host = document.createElement('div')
  // In a shadow root, so its styles and ours don't mix.
  Object.assign(host.style, { position: 'fixed', left: '-9999px', width: '0', height: '0', overflow: 'hidden' })
  host.attachShadow({ mode: 'open' }).append(copy)
  document.body.append(host)
  try {
    const shapes = [...copy.querySelectorAll('path, rect, circle, ellipse, line, polyline, polygon, text, tspan')].filter(el => !el.closest('mask, clipPath'))
    const found = shapes.map(el => { const s = getComputedStyle(el); return [el, s.fill, s.stroke] })
    for (const [el, fill, stroke] of found) {
      for (const [prop, value] of [['fill', fill], ['stroke', stroke]]) {
        if (!value || value === 'none') continue
        const alpha = /^rgba\(.*,\s*([\d.]+)\)$/.exec(value)?.[1]
        if (alpha === '0') continue
        el.style.setProperty(prop, color, 'important')
        if (alpha) el.style.setProperty(`${prop}-opacity`, alpha, 'important')
      }
    }
    return copy
  } finally { host.remove() }
}

const png = cv => new Promise((resolve, reject) => { cv.toBlob(b => (b ? resolve(b) : reject(new Error('The picture couldn’t be made.'))), 'image/png') })

async function version(art, name) {
  const color = COLORS[name === 'auto' ? 'white' : name]
  if (!color) return { png: await png(art.cv), svg: art.svg && svgBlob(art.svg) }
  const cv = canvas(art.cv.width, art.cv.height), g = cv.getContext('2d')
  g.drawImage(art.cv, 0, 0)
  g.globalCompositeOperation = 'source-in'
  g.fillStyle = color
  g.fillRect(0, 0, cv.width, cv.height)
  const painted = art.svg && paintSvg(art.svg, color)
  return { png: await png(cv), svg: painted && svgBlob(painted) }
}

const token = async () => (await supabase.auth.getSession()).data.session?.access_token

async function put(key, blob) {
  const form = new FormData()
  form.append('file', new File([blob], key.split('/').pop(), { type: blob.type }))
  form.append('key', key)
  const resp = await fetch(`${WORKER_URL}/watermark-upload`, { method: 'POST', headers: { Authorization: `Bearer ${await token()}` }, body: form })
  const result = await resp.json().catch(() => ({}))
  if (!result.ok) throw new Error('The upload didn’t work. Check your connection and try again.')
}

// Stores the versions that are asked for next to the original, and returns
// { version: key }. base: of files that exist already, to add a color to them.
export async function saveVersions(userId, kind, art, names, base) {
  const at = base || `photographers/${userId}/${kind === 'logo' ? 'logos/logo' : 'watermarks/wm'}-${crypto.randomUUID()}`
  const keys = {}
  for (const name of new Set([...(base ? [] : ['original']), ...names.flatMap(n => (n === 'auto' ? ['auto', 'black'] : [n]))])) {
    const made = await version(art, name), svg = kind === 'logo' && made.svg
    const key = `${at}-${name}${svg ? '.svg' : ''}.png`
    await Promise.all([put(key, made.png), svg && put(svgTwin(key), made.svg)])
    keys[name] = key
  }
  return keys
}

// The file that other colors are made from. A file from before there were
// versions is its own original.
export async function openStored(key, kind) {
  const named = parseName(key)
  const load = async k => {
    const resp = await fetch(`${WORKER_URL}/${kind === 'logo' ? 'logo' : 'watermark'}/${encodeURIComponent(k)}`, { headers: kind === 'logo' ? {} : { Authorization: `Bearer ${await token()}` } })
    return resp.ok ? resp.blob() : null
  }
  const tries = named ? (kind === 'logo' ? [`${named.base}-original.svg`, `${named.base}-original.png`, `${named.base}-original.svg.png`] : [`${named.base}-original.png`]) : [svgTwin(key) || key]
  for (const k of tries) {
    const blob = await load(k)
    if (blob) return { art: await readArt(blob, k), base: named?.base }
  }
  throw new Error('The original file couldn’t be loaded. Upload it again.')
}

// Another color of a stored file: the key to save.
export async function recolor(userId, kind, key, name) {
  const { art, base } = await openStored(key, kind)
  if (name !== 'original' && !art.clear) throw new Error('This has a solid background, so it can’t be recolored. Upload one with a see-through background.')
  if (name === 'original' && base) {
    const ext = art.svg ? '.svg.png' : '.png'
    return `${base}-original${ext}`
  }
  return (await saveVersions(userId, kind, art, [name], base))[name]
}

// Which version suits a background when nobody chose yet.
export const suits = (art, on) => (!art.clear ? 'original' : on === 'dark' ? (art.dark ? 'white' : 'original') : art.light ? 'black' : 'original')

// ── Cleaning up ───────────────────────────────────────────────────────────

function family(key) {
  const n = parseName(key)
  if (!n) return [key, svgTwin(key)].filter(Boolean)
  return ['original', 'white', 'black', 'auto'].flatMap(v => (n.base.includes('/logos/') ? (v === 'auto' ? [] : ['.png', '.svg.png', '.svg']) : ['.png']).map(e => `${n.base}-${v}${e}`))
}

export async function deleteFiles(keys) {
  const t = await token()
  await Promise.all([...new Set(keys.filter(Boolean).flatMap(family))].map(k => fetch(`${WORKER_URL}/delete/${encodeURIComponent(k)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${t}` } }).catch(() => {})))
}

// After the account points at other logos: deletes the old files, except those
// that the other logo, the invoices or the website still use.
export async function retireLogos(userId, keys) {
  const old = [...new Set(keys.filter(Boolean))]
  if (!old.length) return
  const [me, site] = await Promise.all([
    supabase.from('photographers').select('logo_r2_key, logo_dark_r2_key, invoice_logo_r2_key').eq('id', userId).single(),
    supabase.from('microsites').select('logo_r2_key, logo_dark_r2_key').eq('photographer_id', userId).maybeSingle(),
  ])
  if (me.error || site.error) return // not sure: keep them
  const used = [...Object.values(me.data), ...Object.values(site.data || {})].filter(Boolean)
  const bases = new Set(used.map(k => parseName(k)?.base).filter(Boolean))
  await deleteFiles(old.filter(k => !used.includes(k) && !bases.has(parseName(k)?.base)))
}
