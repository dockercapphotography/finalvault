import { loadSharp } from '../collage/photos.js'
import { FPS, encodeVideo } from '../tools/video.js'
import { toBlob } from './cutout.js'
import { SIZES, drawAd, makeCanvas } from './engine.js'
import { drawFrame, videoLength } from './motion.js'
import { layout, spotKey } from './styles.js'

// Ad maker: making the files. Pictures are JPG; videos are MP4 (H.264), which
// Instagram takes as they are. Everything happens in the browser.

const safeName = name => name.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '') || 'ad'

// The same photos with more detail than the copies used on screen.
async function sharpPics(ids, env, width) {
  const big = new Map()
  for (const id of ids) {
    const p = env.pic(id)
    if (!p?.blob || big.has(id)) continue
    try { big.set(id, { ...p, big: await loadSharp(p.blob, width) }) } catch { /* the screen copy will do */ }
  }
  return { ...env, pic: id => big.get(id) || env.pic(id) }
}
const used = els => els.map(el => el.photo).filter(Boolean)

export async function renderPicture(S, size, page, env) {
  const { W, H } = SIZES[size], els = layout(S, size, page, env)
  const sharp = await sharpPics(used(els), env, W * 2)
  const c = makeCanvas(W, H)
  drawAd(c.getContext('2d'), 1, els, S.ov[spotKey(S, size, page)] || {}, sharp)
  const blob = await toBlob(c, 'image/jpeg', 0.94)
  c.width = c.height = 0
  return blob
}

export async function renderVideo(S, size, page, env, onProgress, stopped) {
  const { W, H } = SIZES.story
  const ids = S.photos.filter(id => env.pic(id)), sharp = await sharpPics(ids.slice(0, 12), env, W * 1.3)
  return encodeVideo({
    width: W, height: H, frames: Math.round(videoLength(S, ids.length) * FPS), onProgress, stopped,
    draw: (g, i) => drawFrame(g, 1, S, page, sharp, i / FPS, size),
  })
}

// parts: [{ type: 'picture', size, page, tag } | { type: 'video', size, page, tag }]
// Each page has its own photo positions, so each one gets its own env.
export async function makeFiles(editor, parts, name, onProgress, stopped) {
  const S = editor.S
  const files = []
  for (const [i, part] of parts.entries()) {
    if (stopped?.()) return null
    onProgress(i, parts.length, 0)
    const video = part.type === 'video', env = editor.envFor(spotKey(S, part.size, part.page))
    const blob = video ? await renderVideo(S, part.size, part.page, env, q => onProgress(i, parts.length, q), stopped) : await renderPicture(S, part.size, part.page, env)
    if (!blob) return null
    files.push(new File([blob], `${safeName(name)}_${part.tag}.${video ? 'mp4' : 'jpg'}`, { type: blob.type }))
  }
  return files
}

