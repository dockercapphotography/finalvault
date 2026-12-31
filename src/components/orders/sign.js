import QRCode from 'qrcode'
import { orderImage, price } from '../../utils/orderApi.js'
import { FONT_LINK } from './publicStyle.jsx'

// The printed sign: US Letter at 300 dpi, black and white, one big code.

export const SIGN_W = 2550, SIGN_H = 3300, SIGN_MAX = 6
const M = 175

const font = (weight, size, wide) => `${weight}${wide ? ' expanded' : ''} ${size}px Archivo, Arial, sans-serif`

async function ready() {
  if (!document.querySelector(`link[href="${FONT_LINK}"]`)) {
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: FONT_LINK })
    const loaded = new Promise(ok => { link.onload = ok; link.onerror = ok })
    document.head.appendChild(link)
    await loaded
  }
  await Promise.all([font(900, 100, true), font(800, 100), font(400, 100), font(700, 100)].map(f => document.fonts.load(f))).catch(() => {})
}

async function image(src) {
  const res = await fetch(src)
  if (!res.ok) throw new Error('logo')
  const im = new Image()
  im.src = URL.createObjectURL(await res.blob())
  try { await im.decode() } finally { URL.revokeObjectURL(im.src) }
  return im
}

// The logo in black, whatever its colors: most are made for a dark background.
export async function blackLogo(keys, w, h) {
  for (const key of keys.filter(Boolean)) {
    try {
      const im = await image(orderImage(key))
      const iw = im.naturalWidth || 1000, ih = im.naturalHeight || 400
      const s = Math.min(w / iw, h / ih)
      const cv = Object.assign(document.createElement('canvas'), { width: Math.round(iw * s), height: Math.round(ih * s) })
      const g = cv.getContext('2d')
      g.drawImage(im, 0, 0, cv.width, cv.height)
      // Only a logo with a see-through background can be made black.
      const corner = g.getImageData(0, 0, 1, 1).data[3]
      if (corner < 40) { g.globalCompositeOperation = 'source-in'; g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height) }
      return cv
    } catch { /* try the next one */ }
  }
  return null
}

// Largest size at which the text fits.
function fit(g, text, weight, size, wide, width) {
  g.font = font(weight, size, wide)
  const w = g.measureText(text).width
  if (w > width) { size *= width / w; g.font = font(weight, size, wide) }
  return size
}

function wrap(g, text, width) {
  const out = []
  let line = ''
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word
    if (line && g.measureText(next).width > width) { out.push(line); line = word } else line = next
  }
  return [...out, line]
}

// items: [{ name, blurb, price }], methods: labels, tips: say they're welcome
export async function drawSign({ studio, logoKeys, headline, items, methods, tips, url }) {
  await ready()
  const cv = Object.assign(document.createElement('canvas'), { width: SIGN_W, height: SIGN_H })
  const g = cv.getContext('2d')
  const inner = SIGN_W - 2 * M
  g.fillStyle = '#fff'
  g.fillRect(0, 0, SIGN_W, SIGN_H)
  g.fillStyle = '#000'
  g.textBaseline = 'alphabetic'

  const logo = await blackLogo(logoKeys, 900, 190)
  if (logo) g.drawImage(logo, M, 155)
  else { fit(g, studio, 800, 100, false, inner); g.fillText(studio, M, 290) }

  if ('letterSpacing' in g) g.letterSpacing = '-8px'
  const head = fit(g, headline, 900, 225, true, inner)
  g.fillText(headline, M - 6, 390 + 175 + head * 0.36)
  if ('letterSpacing' in g) g.letterSpacing = '0px'

  // The black part: one code, as large as the page allows.
  const box = 930, footer = 1190, top = SIGN_H - footer
  g.fillRect(0, top, SIGN_W, footer)
  g.fillStyle = '#fff'
  g.fillRect(M, top + 130, box, box)
  const qr = document.createElement('canvas')
  await QRCode.toCanvas(qr, url, { width: box - 110, margin: 0, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } })
  g.imageSmoothingEnabled = false
  g.drawImage(qr, M + 55, top + 185, box - 110, box - 110)
  g.imageSmoothingEnabled = true
  const tx = M + box + 125, tw = SIGN_W - M - tx
  const big = fit(g, 'Scan to', 900, 200, true, tw)
  const ty = top + (tips ? 370 : 430)
  g.fillText('Scan to', tx, ty)
  g.fillText(items.length ? 'order' : 'tip', tx, ty + big)
  g.font = font(400, 70)
  const ways = methods.length > 1 ? `${methods.slice(0, -1).join(', ')} or ${methods.at(-1)}` : methods[0]
  const text = wrap(g, items.length ? `Choose what you want and pay with ${ways}.` : `Pay with ${ways}.`, tw).slice(0, tips ? 4 : 5)
  text.forEach((line, i) => g.fillText(line, tx, ty + big + 155 + i * 95))
  if (tips) { g.font = font(700, 70); g.fillText('Tips welcome', tx, ty + big + 155 + text.length * 95 + 30) }

  // Items share the space in between.
  const y0 = 850, room = top - 90 - y0, list = items.slice(0, SIGN_MAX)
  const h = Math.min(390, room / Math.max(1, list.length)), k = h / 390
  g.fillStyle = '#000'
  list.forEach((item, i) => {
    const y = y0 + i * h
    g.fillRect(M, y, inner, 9)
    const base = y + h * 0.54
    const cost = price(item.price)
    if ('letterSpacing' in g) g.letterSpacing = '-6px'
    g.font = font(900, 190 * k, true)
    const pw = g.measureText(cost).width
    g.fillText(cost, SIGN_W - M - pw, base)
    if ('letterSpacing' in g) g.letterSpacing = '0px'
    fit(g, item.name, 800, Math.max(92, 160 * k), false, inner - pw - 90)
    g.fillText(item.name, M, base)
    if (item.blurb) {
      fit(g, item.blurb, 400, Math.max(58, 68 * k), false, inner - pw - 90)
      g.fillText(item.blurb, M, base + 88 * Math.max(k, 0.8))
    }
  })
  return cv
}

export async function signPdf(canvas) {
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ unit: 'in', format: 'letter' })
  pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, 8.5, 11, undefined, 'FAST')
  return pdf.output('blob')
}

export function printSign(canvas) {
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  frame.onload = () => {
    const img = frame.contentDocument.querySelector('img')
    img.decode().catch(() => {}).then(() => {
      frame.contentWindow.focus()
      frame.contentWindow.print()
      setTimeout(() => frame.remove(), 60000)
    })
  }
  frame.srcdoc = `<!DOCTYPE html><style>@page{size:letter;margin:0}body{margin:0}img{display:block;width:100vw;height:auto;max-height:100vh;object-fit:contain}</style><img alt="" src="${canvas.toDataURL('image/png')}">`
  document.body.appendChild(frame)
}

export function saveBlob(blob, name) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name })
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
