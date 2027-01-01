import { SIZES, drawAd, fontFor } from './engine.js'
import { layout, spotKey, styleColors, styleFonts } from './styles.js'

// Ad maker: the videos. A video is the story picture, moving: where
// everything ends up and how it looks comes from the same layout, so every
// change made to the story shows in the video too.
//
//   swap  the photos change, the rest stays still
//   zoom  a slow zoom into the photo while the words come in
//   pop   everything lands one after the other
//   cuts  one photo and one big word at a time, then the whole ad

export const FPS = 30
export const MOTIONS = { swap: 'Photo swap', zoom: 'Slow zoom', pop: 'Pop-up', cuts: 'Quick cuts' }
export const CHANGES = [['slide', 'Slide'], ['fade', 'Fade'], ['cut', 'Cut']]
const RAY = Math.PI / 8 // after this turn the rays look the same again
export const RAYS = [['still', 'Still'], ['slow', 'Slow'], ['medium', 'Medium'], ['fast', 'Fast']]
const SPIN = { slow: 0.1, medium: 0.25, fast: 0.55 } // radians a second
export const raysOf = v => v.rays || (v.motion === 'pop' ? 'slow' : 'still')
const BEAT = 0.55 // quick cuts: seconds per word
const TURN = 0.55 // swap: how long a change takes

const c01 = x => Math.min(1, Math.max(0, x))
const out = x => 1 - (1 - c01(x)) ** 3
const inOut = x => { const t = c01(x); return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2 }
const back = x => { const t = c01(x), k = 1.7; return 1 + (k + 1) * (t - 1) ** 3 + k * (t - 1) ** 2 }

const beats = S => `${S.words.title || ''} ${S.words.sub || ''}`.replace(/\n/g, ' ').split(/\s+/).filter(Boolean).slice(0, 7)

// How long the video is, in seconds.
export function videoLength(S, count) {
  const v = S.video
  if (v.motion === 'swap') return Math.max(3, Math.max(1, count) * v.sec)
  if (v.motion === 'cuts') return beats(S).length * BEAT + Math.max(3, v.len - 4)
  return v.len
}

// How far the rays have turned. A whole number of steps per video, so there is
// no jump when it starts over.
function spinAt(S, count, t) {
  const speed = SPIN[raysOf(S.video)], length = videoLength(S, count)
  return speed ? (Math.max(1, Math.round((speed * length) / RAY)) * RAY * t) / length : 0
}

// Quick cuts: how many of the photos get a turn on their own, and which one is
// on screen after t seconds (-1: the whole ad).
export const flashes = (S, count) => Math.min(count, beats(S).length)
export function flashAt(S, count, t) { const n = beats(S).length, i = Math.floor(t / BEAT); return i < n && count ? i % count : -1 }
export const flashPhoto = id => ({ type: 'photo', key: 'flash', role: 'photo', photo: id, tilt: 0, box: { x: 0, y: 0, w: SIZES.story.W, h: SIZES.story.H } })

// One photo with one word of a quick cut. zoom: 1 is how it ends.
export function drawFlash(g, k, S, env, i, zoom = 1) {
  const { W, H } = SIZES.story, colors = styleColors(S), words = beats(S), text = words[i % words.length]
  const photos = S.photos.filter(p => env.pic(p)), id = photos[i % Math.max(1, photos.length)]
  g.save()
  g.scale(k, k)
  g.fillStyle = colors.bg
  g.fillRect(0, 0, W, H)
  if (id) {
    g.save()
    g.translate(W / 2, H / 2); g.scale(zoom, zoom); g.translate(-W / 2, -H / 2)
    drawAd(g, 1, [flashPhoto(id)], {}, env)
    g.restore()
    g.fillStyle = 'rgba(0,0,0,0.24)'
    g.fillRect(0, 0, W, H)
  }
  if (text) {
    g.font = fontFor(text, styleFonts(S).head, W - 90, 520).css
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = id ? '#ffffff' : colors.head
    g.fillText(text, W / 2, H * 0.47)
  }
  g.restore()
}

const ORDER = { title: 0, sub: 1, offer: 2, cta: 3, logo: 4, handle: 5 }

// One frame, t seconds in, as a story or as a reel.
export function drawFrame(g, k, S, page, env, time, size = 'story') {
  const t = Math.max(0, time || 0)
  const { W, H } = SIZES[size], v = S.video
  const ov = S.ov[spotKey(S, size, page)] || {}
  const count = S.photos.filter(id => env.pic(id)).length, spin = spinAt(S, count, t)
  const turned = el => (el.role === 'rays' ? { spin } : undefined)
  if (v.motion === 'swap') {
    const turn = count > 1 ? Math.floor(t / v.sec) : 0
    const q = count > 1 ? (v.change === 'cut' ? 0 : inOut((t - turn * v.sec - (v.sec - TURN)) / TURN)) : 0
    const now = layout(S, size, page, env, { shift: turn, even: true })
    if (!q) return drawAd(g, k, now, ov, env, turned)
    const next = layout(S, size, page, env, { shift: turn + 1, even: true })
    const byKey = new Map(next.map(el => [el.key, el]))
    return drawAd(g, k, now, ov, env, el => {
      const to = byKey.get(el.key)
      return el.photo && to?.photo && to.photo !== el.photo ? { swap: { from: el.photo, to: to.photo, q, how: v.change } } : turned(el)
    })
  }
  const els = layout(S, size, page, env)
  let late = 0
  const words = beats(S), intro = v.motion === 'cuts' ? words.length * BEAT : 0
  const rank = new Map()
  els.filter(el => el.role in ORDER).sort((a, b) => ORDER[a.role] - ORDER[b.role]).forEach(el => rank.set(el.key, late++))

  if (v.motion === 'zoom') {
    const grow = 1 + 0.16 * (t / videoLength(S, count))
    return drawAd(g, k, els, ov, env, el => {
      if (el.photo) return { zoom: grow }
      if (!rank.has(el.key)) return turned(el)
      const q = out((t - 0.3 - rank.get(el.key) * 0.45) / 1.1)
      return { a: q, y: (1 - q) * (el.role === 'title' ? 0 : 26), s: el.role === 'title' ? 1 + (1 - q) * 0.12 : 1 }
    })
  }
  if (v.motion === 'pop') {
    return drawAd(g, k, els, ov, env, el => {
      if (el.role === 'rays') return { spin }
      if (el.role === 'person') return { y: (1 - back((t - 0.5) / 0.6)) * 1500 + Math.sin(t * 2) * 6 }
      if (el.role === 'photo' && el.key !== 'photo0' && el.type === 'photo') { const q = back((t - 0.25 - el.slot * 0.22) / 0.5); return { s: Math.max(0, q) } }
      if (el.role === 'photo') return undefined
      if (!rank.has(el.key)) return undefined
      const at = 0.15 + rank.get(el.key) * 0.36 + (rank.get(el.key) ? 0.5 : 0)
      if (t < at) return null
      if (el.plate && el.role !== 'handle') { const q = out((t - at) / 0.24); return { s: 1.9 - 0.9 * q, a: q } }
      return { s: Math.max(0.01, back((t - at) / 0.42)) }
    })
  }
  // Quick cuts.
  if (t < intro && words.length) {
    const i = Math.min(words.length - 1, Math.floor(t / BEAT))
    return drawFlash(g, k, S, env, i, 1.14 - (0.14 * (t - i * BEAT)) / BEAT)
  }
  const q = out((t - intro) / 0.35)
  if (q < 1) { g.fillStyle = styleColors(S).bg; g.fillRect(0, 0, W * k, H * k) }
  g.save()
  g.translate(0, (1 - q) * H * k)
  drawAd(g, k, els, ov, env, turned)
  g.restore()
  return undefined
}
