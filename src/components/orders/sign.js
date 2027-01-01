import QRCode from 'qrcode'
import { orderImage, ORDER_METHODS, price } from '../../utils/orderApi.js'
import { SIGN_FONTS, SIGN_SIZES, signStyle } from './signStyle.js'

// The printed sign: US Letter at 300 dpi, one big code.

export const SIGN_W = 2550, SIGN_H = 3300, SIGN_MAX = 6
const M = 175

const font = (f, weight, size, wide) => `${weight}${wide && f.wide ? ' expanded' : ''} ${size}px "${f.family}", Arial, sans-serif`

export async function signFont(f) {
  const href = `https://fonts.googleapis.com/css2?family=${f.query}&display=swap`
  if (!document.querySelector(`link[href="${href}"]`)) {
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href })
    const loaded = new Promise(ok => { link.onload = ok; link.onerror = ok })
    document.head.appendChild(link)
    await loaded
  }
  await Promise.all([font(f, 900, 100, true), font(f, 800, 100), font(f, 400, 100), font(f, 700, 100)].map(x => document.fonts.load(x))).catch(() => {})
}

async function image(src) {
  const res = await fetch(src)
  if (!res.ok) throw new Error('logo')
  const im = new Image()
  im.src = URL.createObjectURL(await res.blob())
  try { await im.decode() } finally { URL.revokeObjectURL(im.src) }
  return im
}

// Is enough of it see-through to be a shape of its own? Not just a corner: a
// logo that is cropped tightly can have a letter in every one of them.
function seeThrough(g, { width, height }) {
  const px = g.getImageData(0, 0, width, height).data
  let clear = 0
  for (let i = 3; i < px.length; i += 4) if (px[i] < 40) clear++
  return clear > (px.length / 4) * 0.1
}

// The logo in one color (black unless told otherwise), whatever its own colors:
// most are made for a dark background. color null: as it is.
export async function blackLogo(keys, w, h, color = '#000') {
  for (const key of keys.filter(Boolean)) {
    try {
      const im = await image(orderImage(key))
      const iw = im.naturalWidth || 1000, ih = im.naturalHeight || 400
      const s = Math.min(w / iw, h / ih)
      const cv = Object.assign(document.createElement('canvas'), { width: Math.round(iw * s), height: Math.round(ih * s) })
      const g = cv.getContext('2d')
      g.drawImage(im, 0, 0, cv.width, cv.height)
      // Only a logo with a see-through background can be recolored.
      if (color && seeThrough(g, cv)) { g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, cv.width, cv.height) }
      return cv
    } catch { /* try the next one */ }
  }
  return null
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

// Ways to pay that are set up and switched on.
export function signMethods(page, profile) {
  const links = profile.payment_links || {}
  return ORDER_METHODS.filter(m => (m.id === 'cash' || (links[m.id] || '').trim()) && page.methods.includes(m.id))
}

// What goes on the sign (and on the booth screen), for drawSign.
export function signContent(page, rows, profile) {
  return {
    studio: profile.business_name || profile.display_name || '', logoKeys: [profile.logo_dark_r2_key, profile.logo_r2_key], headline: page.headline,
    items: rows.filter(r => r.visible && r.on_sign && r.item.active).map(r => ({ name: r.item.name, price: r.item.default_unit_price, blurb: r.blurb || r.choices.map(c => c.name).join(', ') })),
    methods: signMethods(page, profile).map(m => (m.id === 'cash' ? 'cash' : m.label)),
    tips: page.tips_on && page.tip_on_sign, style: page.sign_style,
  }
}

// items: [{ name, blurb, price }], methods: labels, tips: say they're welcome,
// style: see signStyle.js
export async function drawSign({ studio, logoKeys, headline, items, methods, tips, url, style }) {
  const s = signStyle(style), f = SIGN_FONTS[s.font], scale = SIGN_SIZES[s.size]
  await signFont(f)
  const cv = Object.assign(document.createElement('canvas'), { width: SIGN_W, height: SIGN_H })
  const g = cv.getContext('2d')
  const inner = SIGN_W - 2 * M
  const spacing = px => { if ('letterSpacing' in g) g.letterSpacing = `${f.wide ? px : 0}px` }
  // Largest size, up to the one asked for, at which the text fits.
  const fit = (text, weight, size, wide, width) => {
    g.font = font(f, weight, size, wide)
    const w = g.measureText(text).width
    if (w > width) { size *= width / w; g.font = font(f, weight, size, wide) }
    return size
  }
  g.fillStyle = s.bg
  g.fillRect(0, 0, SIGN_W, SIGN_H)
  g.fillStyle = s.ink
  g.textBaseline = 'alphabetic'

  if (s.logo) {
    const logo = await blackLogo(s.logo_file === 'main' ? [...logoKeys].reverse() : logoKeys, 900, 190, { text: s.ink, white: '#ffffff', black: '#000000', original: null }[s.logo_color])
    if (logo) g.drawImage(logo, M, 155)
    else { fit(studio, 800, 100, false, inner); g.fillText(studio, M, 290) }
  }
  const up = s.logo ? 0 : 215 // without a logo everything moves up

  spacing(-8)
  const head = fit(headline, 900, Math.min((f.wide ? 225 : 270) * scale, 285), true, inner)
  g.fillText(headline, M - 6, 565 - up + Math.min(head, 260) * 0.36)
  spacing(0)

  // The bottom block: one code, as large as the page allows. The code itself
  // is always black on white, so every phone can read it.
  const box = 930, footer = 1190, top = SIGN_H - footer
  g.fillStyle = s.block
  g.fillRect(0, top, SIGN_W, footer)
  g.fillStyle = '#fff'
  g.fillRect(M, top + 130, box, box)
  const qr = document.createElement('canvas')
  await QRCode.toCanvas(qr, url, { width: box - 110, margin: 0, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } })
  g.imageSmoothingEnabled = false
  g.drawImage(qr, M + 55, top + 185, box - 110, box - 110)
  g.imageSmoothingEnabled = true
  g.fillStyle = s.block_ink
  const tx = M + box + 125, tw = SIGN_W - M - tx
  const what = items.length ? 'order' : 'tip'
  const big = Math.min(fit('Scan to', 900, 260, true, tw), fit(what, 900, 260, true, tw), f.wide ? 200 : 250)
  g.font = font(f, 400, 70)
  const ways = methods.length > 1 ? `${methods.slice(0, -1).join(', ')} or ${methods.at(-1)}` : methods[0]
  const text = s.pay ? wrap(g, items.length ? `Choose what you want and pay with ${ways}.` : `Pay with ${ways}.`, tw).slice(0, tips ? 4 : 5) : []
  const ty = top + (!text.length ? 560 : tips ? 370 : 430)
  g.font = font(f, 900, big, true)
  g.fillText('Scan to', tx, ty)
  g.fillText(what, tx, ty + big)
  g.font = font(f, 400, 70)
  text.forEach((line, i) => g.fillText(line, tx, ty + big + 155 + i * 95))
  if (tips) { g.font = font(f, 700, 70); g.fillText('Tips welcome', tx, ty + big + 155 + text.length * 95 + (text.length ? 30 : 0)) }

  // Items share the space in between.
  const y0 = 850 - up, room = top - 90 - y0, list = items.slice(0, SIGN_MAX)
  const h = Math.min(390, room / Math.max(1, list.length)), k = h / 390
  const tall = f.family === 'Barlow Condensed' ? 1.2 : 1 // narrow letters can be larger
  g.fillStyle = s.ink
  list.forEach((item, i) => {
    const y = y0 + i * h
    g.fillRect(M, y, inner, 9)
    const blurb = s.blurbs && item.blurb
    const base = y + h * (blurb ? 0.54 : 0.66)
    const cost = price(item.price)
    spacing(-6)
    g.font = font(f, 900, Math.min(190 * k * scale * tall, h * 0.56), true)
    const pw = g.measureText(cost).width
    g.fillText(cost, SIGN_W - M - pw, base)
    spacing(0)
    fit(item.name, 800, Math.min(Math.max(92, 160 * k) * scale * tall, h * 0.53), false, inner - pw - 90)
    g.fillText(item.name, M, base)
    if (blurb) {
      fit(blurb, 400, Math.min(Math.max(58, 68 * k) * scale * tall, h * 0.3), false, inner - pw - 90)
      g.fillText(blurb, M, base + Math.min(88 * Math.max(k, 0.8) * Math.max(1, scale * tall), h * 0.38))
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
