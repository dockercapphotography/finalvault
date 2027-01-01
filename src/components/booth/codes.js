import QRCode from 'qrcode'
import { picksUrl } from '../../utils/boothApi.js'
import { readPhoto } from './lightroom.js'
import { readTaken } from './exif.js'

// What goes online for a customer's code: small copies with the studio's name
// across them, and how to find the originals again.

const EDGE = 520

async function marked(blob, studio) {
  const full = await createImageBitmap(blob)
  const k = Math.min(1, EDGE / Math.max(full.width, full.height))
  const cv = Object.assign(document.createElement('canvas'), { width: Math.round(full.width * k), height: Math.round(full.height * k) })
  const g = cv.getContext('2d')
  g.drawImage(full, 0, 0, cv.width, cv.height)
  full.close()
  const text = studio || 'Preview'
  g.font = `700 ${Math.round(cv.width / 15)}px Arial, sans-serif`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.translate(cv.width / 2, cv.height / 2)
  g.rotate(-Math.PI / 7)
  const wide = g.measureText(text).width + cv.width / 8, high = cv.width / 3.4
  for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) {
    const at = [x * wide + (y % 2 ? wide / 2 : 0), y * high]
    g.fillStyle = 'rgba(0,0,0,0.22)'
    g.fillText(text, at[0] + 1, at[1] + 1)
    g.fillStyle = 'rgba(255,255,255,0.34)'
    g.fillText(text, ...at)
  }
  const url = cv.toDataURL('image/jpeg', 0.72)
  cv.width = cv.height = 0
  return url.split(',')[1]
}

// photos: the picks, [{ id, n, name, file, version }]. small: id => blob
export async function packPicks(dir, photos, small, studio) {
  const images = {}, list = []
  for (const p of photos) {
    const blob = small(p.id)
    if (blob) images[p.id] = await marked(blob, studio)
    // Lightroom's quick preview doesn't say when it was taken; the full copy does.
    const taken = p.version > 0 ? await readPhoto(dir, p.file).then(readTaken, () => ({})) : {}
    list.push({ id: p.id, n: p.n, name: p.name, ...taken })
  }
  return { photos: list, images }
}

export const codeImage = token => QRCode.toString(picksUrl(token), { type: 'svg', margin: 0, errorCorrectionLevel: 'M' })
