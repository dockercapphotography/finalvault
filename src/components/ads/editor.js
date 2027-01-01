import { ProjectEditor } from '../tools/ProjectEditor.js'
import { getUpload, releaseUploads, saveUpload, uploadKey } from '../tools/uploads.js'
import { decodeImage, shrink } from '../collage/photos.js'
import { tintImage } from '../collage/engine.js'
import { findSubject, openMask, removeBackground, toBlob } from './cutout.js'
import { SIZES, clamp, drawAd, forgetWidths, light, makeCanvas, place, rgb } from './engine.js'
import { fontReady, loadFonts } from './fonts.js'
import { drawFlash, flashAt, flashPhoto, flashes } from './motion.js'
import { STYLES, layout, spotKey, styleColors, styleFonts } from './styles.js'
import { readAccount } from './fill.js'
import { goalOf, ids, shownOffers } from './words.js'
import * as store from './store.js'

// Ad maker: the open ad. What is selected and everything that can be done to
// it. Undo, photos and autosave: see ProjectEditor.
//
// The state (S):
//   goal, format ('one' or 'slides'), pages [{ id, kind }] for the slides
//   words, spots { on, n }, source (where the words came from)
//   style, colors and fonts per style (only what differs from the style)
//   photos [photo ids, in order], handles { photo id: '@name' }
//   cut { photo id: false } where the cutout is switched off
//   ov      changes by hand, per style, size and page: { key: { x, y, s, r, hide, color, font, al } }
//   slots   another photo in one place    frames  how a photo is moved in it
//   extras  added texts, per size and page
//   event   { id, key } the event's logo
//   show    { logo, event, handles }, logoColor ('auto', 'white', 'black', 'original')
//   video   { motion, change, sec, len }
//   caption the text for under the post, only if it was changed by hand

export function freshAd(goalId, format = 'one', style = 'film') {
  const goal = goalOf(goalId)
  return {
    goal: goal.id, format, style, words: goal.words(), spots: { on: !!goal.spots, n: null }, source: '',
    pages: goal.slides.map(kind => ({ id: ids(), kind })),
    colors: {}, fonts: {}, photos: [], handles: {}, cut: {}, ov: {}, slots: {}, frames: {}, extras: {},
    event: null, show: { logo: true, event: true, handles: true }, logoColor: 'auto', video: { motion: 'swap', change: 'slide', sec: 2, len: 8 },
  }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

export class AdEditor extends ProjectEditor {
  constructor(userId, id, start) {
    super(userId, id, { store, emptyName: 'Untitled ad' })
    this.S = { ...freshAd('blank'), ...start?.state }
    if (start?.name) this.name = start.name.slice(0, 60)
    this.view = 'post' // post | story | video
    this.as = 'story' // the video: for a story or a reel
    this.arranging = false // the video stands still, to move things on it
    this.step = 0 // and which of its photos shows then
    this.videoAt = 0 // where the video is, in seconds
    this.page = 0 // the slide being worked on
    this.sel = null // key of the selected piece
    this.tab = 'words'
    this.cutting = new Set() // photo ids whose background is being removed
    this.eventLogo = null // { cv, w, h }
    this.account = { handle: 'you', name: '' } // for the Instagram preview
    this.replay = { n: 0, at: 0 } // the video starts over when n changes
    this.tints = new Map()
    this.env = {
      pic: p => { const x = this.pics.get(p); return x && (x.cv || x.low) ? x : null },
      logos: {},
      logo: el => this.logoPicture(el),
      frame: (el, photo) => this.S.frames[this.frameKey(el, photo)],
    }
    this.fontsFor()
  }

  // ── What is on screen ───────────────────────────────────────────────────

  get size() { return this.view === 'video' ? this.as : this.view }
  get moving() { return this.view === 'video' && !this.arranging }
  get pages() {
    if (this.view === 'post' && this.S.format === 'slides') return this.S.pages
    return [{ id: this.view === 'post' ? 'one' : 'story', kind: goalOf(this.S.goal).kind }]
  }
  get current() { return this.pages[Math.min(this.page, this.pages.length - 1)] }
  get storyPage() { return { id: 'story', kind: goalOf(this.S.goal).kind } }
  get placeKey() { return spotKey(this.S, this.size, this.current) }
  get own() { return this.S.ov[this.placeKey] || {} }
  get shown() { return this.S.photos.filter(id => this.env.pic(id)) }
  // While arranging a video with several photos: what can be stepped through.
  // Photo swap: each photo in the ad. Quick cuts: the ad, then each photo alone.
  get scene() {
    const { motion } = this.S.video, n = this.shown.length
    if (!this.arranging || (motion !== 'swap' && motion !== 'cuts')) return null
    const count = motion === 'swap' ? Math.max(1, n) : 1 + flashes(this.S, n), at = Math.min(this.step, count - 1)
    return { motion, count, at, flash: motion === 'cuts' && at > 0 ? this.shown[at - 1] : null }
  }
  setStep(step) { this.step = step; this.sel = null; this.notify() }
  elements(page = this.current, size = this.size) {
    const s = this.scene
    if (s?.flash) return [flashPhoto(s.flash)]
    return layout(this.S, size, page, this.env, s?.motion === 'swap' ? { shift: s.at, even: true } : {})
  }
  get selected() { return this.sel ? this.elements().find(el => el.key === this.sel) : undefined }
  frameKey(el, photo) { return `${this.placeKey}/${el.same || el.key}/${photo}` }

  // Draws one page. Frames belong to the page being drawn, which is not
  // always the one being worked on.
  drawPage(g, k, page, size, { S = this.S } = {}) {
    const key = spotKey(S, size, page)
    drawAd(g, k, layout(S, size, page, this.env), S.ov[key] || {}, this.envFor(key))
  }
  // The page being worked on, as it shows at this step of a video.
  drawStage(g, k, page) {
    const s = this.scene
    if (!s) return this.drawPage(g, k, page, this.size)
    const env = this.envFor(this.placeKey)
    if (s.flash) return drawFlash(g, k, this.S, env, s.at - 1)
    return drawAd(g, k, this.elements(page), this.own, env)
  }
  envFor(key) { return { ...this.env, frame: (el, photo) => this.S.frames[`${key}/${el.same || el.key}/${photo}`] } }

  placed() { return this.S.photos }
  restore(state) { this.S = { ...freshAd('blank'), ...state }; this.fontsFor() }

  settle() { this.env.logos = { logo: this.pickLogo(), event: this.eventLogo } }
  applyLogo() { this.tints.clear(); this.settle(); this.account = { ...this.account, logo: this.pickLogo() }; this.loadEventLogo() }
  afterTravel() { if (this.page >= this.pages.length) this.page = this.pages.length - 1; this.fontsFor(); this.openMasks() }

  changed() {
    this.settle()
    this.page = clamp(this.page, 0, this.pages.length - 1)
    this.fontsFor()
    this.save()
    this.notify()
  }

  async fontsFor(more = []) {
    const f = styleFonts(this.S)
    const need = [f.head, f.body, ...more, ...Object.values(this.S.ov).flatMap(o => Object.values(o).map(x => x.font)).filter(Boolean)].filter(x => !fontReady(x))
    if (!need.length) return
    await loadFonts(need)
    forgetWidths()
    if (!this.closed) this.notify()
  }

  // ── Logos ───────────────────────────────────────────────────────────────

  pickLogo() { return this.logos.main || this.logos.dark || null }

  logoPicture(el) {
    if (el.key === 'event') return this.eventLogo?.cv
    const im = this.pickLogo()
    if (!im) return null
    if (im.clear === undefined) {
      const t = shrink(im.cv, 120), d = t.getContext('2d').getImageData(0, 0, t.width, t.height).data
      let n = 0
      for (let i = 3; i < d.length; i += 4) if (d[i] < 40) n++
      im.clear = n > (d.length / 4) * 0.1
    }
    const want = this.S.logoColor
    // A logo in a solid box can't be tinted: it would become one flat block.
    if (want === 'original' || !im.clear) return im.cv
    const color = { white: '#ffffff', black: '#000000' }[want] || (light(el.on || '#000000') > 0.36 ? '#000000' : '#ffffff')
    if (!this.tints.has(color)) this.tints.set(color, tintImage(im.cv, color))
    return this.tints.get(color)
  }

  async loadEventLogo() {
    const want = this.S.event
    if (this.eventLogo?.id === want?.id) return
    this.eventLogo = null
    if (want) {
      try {
        const im = await decodeImage(await getUpload(want))
        if (this.S.event?.id === want.id) this.eventLogo = { id: want.id, cv: shrink(im, 1000), w: im.width, h: im.height }
      } catch { /* shown without it */ }
    }
    this.settle()
    if (!this.closed) this.notify()
  }

  async setEventLogo(file) {
    try {
      const cv = shrink(await decodeImage(file), 1000)
      const blob = await toBlob(cv, 'image/png'), id = crypto.randomUUID()
      const logo = { id, key: uploadKey(this.userId, id, blob) }
      this.edit(S => { S.event = logo; S.show = { ...S.show, event: true } })
      this.eventLogo = { id, cv, w: cv.width, h: cv.height }
      this.settle()
      this.notify()
      await saveUpload({ ...logo, blob })
      if (this.S.source.startsWith('page:')) await store.saveEventLogo(this.S.source.slice(5), logo)
    } catch {
      this.say("The logo couldn't be saved. Try a PNG or JPG.", { bad: true })
    }
  }

  // 'shadow', 'glow', 'box' or nothing. Remembered with the logo.
  setEventBack(back) {
    this.edit(S => { S.event = { ...S.event, back: back || undefined } })
    if (this.S.source.startsWith('page:')) store.saveEventLogo(this.S.source.slice(5), this.S.event).catch(() => {})
  }

  // ── Photos ──────────────────────────────────────────────────────────────

  addGalleryPhotos(rows, at) {
    const fresh = rows.filter(r => !this.pics.has(r.id)).map(r => ({
      id: r.id, kind: 'gallery', name: r.file_name || 'Photo', galleryId: r.gallery_id, galleryTitle: r.gallery_title,
      locked: !!r.gallery_locked, row: r, w: r.width || 3, h: r.height || 4, status: 'loading',
    }))
    this.placeNew(fresh, rows.map(r => r.id), at)
    this.loadPhotos(fresh).then(() => { if (fresh.length && !this.closed) { this.save(); this.autoCut() } })
  }

  // at: a place on the ad ('photo0') that gets the first one.
  placeNew(added, list, at) {
    this.mark()
    added.forEach(p => this.pics.set(p.id, p))
    const S = this.S, fresh = list.filter(id => !S.photos.includes(id))
    if (at && list.length) S.slots[`${this.placeKey}/${at}`] = list[0]
    S.photos = [...S.photos, ...fresh]
    this.changed()
    if (added.some(p => p.status === 'ready')) this.autoCut()
  }

  removePhoto(id) {
    this.edit(S => { S.photos = S.photos.filter(x => x !== id) })
    this.sel = null
    this.say('Photo removed.', { undo: () => this.undo() })
  }

  movePhoto(id, step) {
    this.edit(S => {
      const list = [...S.photos], i = list.indexOf(id), j = i + step
      if (j < 0 || j >= list.length) return
      ;[list[i], list[j]] = [list[j], list[i]]
      S.photos = list
    })
  }

  usePhoto(slot, id) { this.edit(S => { S.slots[`${this.placeKey}/${slot}`] = id }) }

  // Moves or zooms the photo in one place. A plain photo stays over its box.
  frame(el, patch, tag) {
    const pic = this.env.pic(el.photo)
    if (!pic) return
    this.edit(S => {
      const key = this.frameKey(el, el.photo)
      const f = { ...S.frames[key], ...patch }
      const at = place(pic, { ...el, frame: f })
      if (at.over) { f.x = (f.x || 0) + at.over.x; f.y = (f.y || 0) + at.over.y }
      S.frames = { ...S.frames, [key]: f }
    }, tag)
  }
  resetFrame(el) { this.edit(S => { const f = { ...S.frames }; delete f[this.frameKey(el, el.photo)]; S.frames = f }) }

  // ── Cutouts ─────────────────────────────────────────────────────────────

  get files() {
    const masks = [...this.pics.values()].filter(p => p.cutFile && this.S.photos.includes(p.id)).map(p => p.cutFile)
    return [...masks, ...(this.S.event ? [this.S.event] : [])]
  }

  async loadPhotos(list) {
    await super.loadPhotos(list)
    await this.openMasks()
  }

  async openMasks() {
    for (const p of this.pics.values()) {
      if (!p.cutFile || p.mask || p.maskFailed || !p.cv) continue
      try { this.setMask(p, await openMask(await getUpload(p.cutFile))) } catch { p.maskFailed = true }
      if (this.closed) return
      this.notify()
    }
  }

  setMask(p, mask) { p.mask = mask; p.subject = findSubject(mask) || undefined }

  // Styles that need a cutout make it by themselves, once per photo, for the
  // photos that show. The photographer can switch it off or repair it.
  autoCut() {
    if (!STYLES[this.S.style].cut) return
    const shown = new Set([...this.pages.map(p => [this.size, p]), ['story', this.storyPage]].flatMap(([size, p]) => this.elements(p, size).map(el => el.photo)).filter(Boolean))
    if (this.view === 'video') this.S.photos.slice(0, 12).forEach(id => shown.add(id)) // each one gets its turn
    for (const id of shown) {
      const p = this.pics.get(id)
      if (p?.cv && !p.mask && !p.cutFile && !p.cutFailed && this.S.cut[id] !== false) this.cutOut(id, true)
    }
  }

  async cutOut(id, quiet = false) {
    const p = this.pics.get(id)
    if (!p?.cv || this.cutting.has(id)) return
    this.cutting.add(id)
    this.notify()
    try {
      const mask = await removeBackground(p)
      await this.keepMask(p, mask)
    } catch (err) {
      p.cutFailed = true
      if (!quiet || !this.saidCut) this.say(`${err.message} The style works without a cutout too.`, { bad: true })
      this.saidCut = true
    }
    this.cutting.delete(id)
    if (this.closed) return
    this.changed()
  }

  // Also used after repairing it by hand.
  async keepMask(p, mask) {
    const blob = await toBlob(mask, 'image/png'), id = crypto.randomUUID()
    const old = p.cutFile
    p.cutFile = { id, key: uploadKey(this.userId, id, blob) }
    this.setMask(p, mask)
    if (this.S.cut[p.id] === false) this.S.cut = { ...this.S.cut, [p.id]: true }
    if (old) this.gone.push({ ...old, final: true })
    saveUpload({ ...p.cutFile, blob }).catch(() => this.say("The cutout couldn't be saved. Check your connection.", { bad: true }))
    this.changed()
  }

  setCut(id, on) {
    this.edit(S => { S.cut = { ...S.cut, [id]: on } })
    if (on && !this.pics.get(id)?.mask) { this.pics.get(id).cutFailed = false; this.cutOut(id) }
  }

  // ── Changes by hand ─────────────────────────────────────────────────────

  select(key) {
    if (this.sel === key) return
    this.sel = key
    this.endTag()
    this.notify()
  }

  setTab(tab) { this.tab = tab; this.sel = null; this.notify() }
  showAs(as) { this.as = as; this.sel = null; this.notify() }
  // Stops at what the video was showing.
  setArranging(on) {
    const v = this.S.video, n = this.shown.length
    this.arranging = on
    this.sel = null
    this.step = v.motion === 'swap' ? Math.floor(this.videoAt / v.sec) % Math.max(1, n) : flashAt(this.S, n, this.videoAt) + 1
    this.notify()
  }
  setView(view) { this.view = view; this.arranging = false; this.page = 0; this.sel = null; if (this.tab === 'video' && view !== 'video') this.tab = 'words'; if (view === 'video') this.tab = 'video'; this.notify(); this.autoCut() }
  showPage(i) { if (i !== this.page) { this.page = i; this.sel = null; this.notify() } }

  // Everything on this picture as the style has it. Added texts stay.
  get movedAny() { const at = `${this.placeKey}/`; return Object.keys(this.own).length > 0 || [this.S.slots, this.S.frames].some(all => Object.keys(all).some(k => k.startsWith(at))) }
  putAllBack() {
    const at = this.placeKey, rest = all => Object.fromEntries(Object.entries(all).filter(([k]) => k !== at && !k.startsWith(`${at}/`)))
    this.sel = null
    this.edit(S => { for (const part of ['ov', 'slots', 'frames']) S[part] = rest(S[part]) })
    this.say('Everything is back in its place.', { undo: () => this.undo() })
  }

  // One piece on this page: { x, y, s, r, hide, color, font, al }.
  adjust(key, patch, tag) {
    this.edit(S => {
      const at = this.placeKey, all = { ...S.ov[at] }, next = { ...all[key], ...patch }
      for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k]
      if (Object.keys(next).length) all[key] = next
      else delete all[key]
      S.ov = { ...S.ov, [at]: all }
    }, tag)
  }
  putBack(key) { this.edit(S => { const all = { ...S.ov[this.placeKey] }; delete all[key]; S.ov = { ...S.ov, [this.placeKey]: all } }) }
  get hidden() { return Object.entries(this.own).filter(([, o]) => o.hide).map(([k]) => k) }

  hide(el) {
    if (el.extra) return this.removeExtra(el.key)
    this.adjust(el.key, { hide: true })
    this.sel = null
    return this.say('Hidden on this picture.', { undo: () => this.undo() })
  }

  setCaption(text) { this.edit(S => { S.caption = text }, 'caption') }

  setWord(key, value) { this.edit(S => { S.words = { ...S.words, [key]: value } }, `word-${key}`) }
  setOffer(id, patch, tag) { this.edit(S => { S.words = { ...S.words, offers: S.words.offers.map(o => (o.id === id ? { ...o, ...patch } : o)) } }, tag && `offer-${id}-${tag}`) }
  addOffer() { this.edit(S => { S.words = { ...S.words, offers: [...S.words.offers, { id: ids(), big: '$100', label: '45 min', detail: '', on: true }] } }) }
  removeOffer(id) { this.edit(S => { S.words = { ...S.words, offers: S.words.offers.filter(o => o.id !== id) } }) }
  offerAt(i) { return shownOffers(this.S.words)[i] }

  get extraKey() { return `${this.size}/${this.current.id}` }
  addText() {
    const id = `text-${ids()}`
    this.edit(S => { S.extras = { ...S.extras, [this.extraKey]: [...(S.extras[this.extraKey] || []), { id, t: 'Your text' }] } })
    this.select(id)
  }
  setExtra(id, t) { this.edit(S => { S.extras = { ...S.extras, [this.extraKey]: S.extras[this.extraKey].map(x => (x.id === id ? { ...x, t } : x)) } }, `extra-${id}`) }
  removeExtra(id) {
    this.edit(S => { S.extras = { ...S.extras, [this.extraKey]: S.extras[this.extraKey].filter(x => x.id !== id) } })
    this.sel = null
    this.say('Text deleted.', { undo: () => this.undo() })
  }

  // ── Slides ──────────────────────────────────────────────────────────────

  setFormat(format) { this.page = 0; this.sel = null; this.edit(S => { S.format = format }); this.autoCut() }
  addPage(kind) { this.edit(S => { S.pages = [...S.pages, { id: ids(), kind }] }); this.page = this.S.pages.length - 1; this.sel = null; this.notify(); this.autoCut() }
  removePage(i) {
    if (this.S.pages.length < 2) return
    this.edit(S => { S.pages = S.pages.filter((_, n) => n !== i) })
    this.sel = null
    this.say('Slide removed.', { undo: () => this.undo() })
  }
  movePage(i, step) {
    const j = i + step
    if (j < 0 || j >= this.S.pages.length) return
    this.edit(S => { const l = [...S.pages]; [l[i], l[j]] = [l[j], l[i]]; S.pages = l })
    this.page = j
    this.notify()
  }

  // ── Style ───────────────────────────────────────────────────────────────

  setStyle(style, look) {
    this.sel = null
    this.edit(S => {
      S.style = style
      if (look) { S.colors = { ...S.colors, [style]: look.colors || {} }; S.fonts = { ...S.fonts, [style]: look.fonts || {} } }
    })
    this.autoCut()
  }
  // Another way to move, or the same one again: plays it from the start. A
  // change between photos plays from just before the first one.
  setMotion(patch) {
    const v = this.S.video
    this.arranging = false
    this.sel = null
    this.replay = { n: this.replay.n + 1, at: patch.change ? Math.max(0, v.sec - 1) : 0 }
    if (Object.keys(patch).some(k => patch[k] !== v[k])) this.edit(S => { S.video = { ...S.video, ...patch } })
    else this.notify()
  }

  setColor(key, value) { this.edit(S => { S.colors = { ...S.colors, [S.style]: { ...S.colors[S.style], [key]: value } } }, `color-${key}`) }
  setFont(key, value) { this.edit(S => { S.fonts = { ...S.fonts, [S.style]: { ...S.fonts[S.style], [key]: value } } }) }
  resetLook() { this.edit(S => { S.colors = { ...S.colors, [S.style]: {} }; S.fonts = { ...S.fonts, [S.style]: {} } }) }
  get lookChanged() { const { colors, fonts } = STYLES[this.S.style]; return !same(styleColors(this.S), colors) || !same(styleFonts(this.S), fonts) }
  get look() { return { style: this.S.style, colors: this.S.colors[this.S.style] || {}, fonts: this.S.fonts[this.S.style] || {} } }

  // Strong colors from the photos, as suggestions.
  get photoColors() {
    const found = []
    for (const id of this.S.photos.slice(0, 4)) {
      const p = this.pics.get(id)
      if (!p?.cv) continue
      if (!p.swatches) p.swatches = swatches(p.cv)
      for (const c of p.swatches) if (found.every(f => rgb(f).reduce((a, v, i) => a + Math.abs(v - rgb(c)[i]), 0) > 90)) found.push(c)
    }
    return found.slice(0, 6)
  }

  // ── Saving ──────────────────────────────────────────────────────────────

  // For the list of ads: the first picture of the post.
  thumbnail() {
    const { W, H } = SIZES.post, c = makeCanvas(360, 450)
    const page = this.S.format === 'slides' ? this.S.pages[0] : { id: 'one', kind: goalOf(this.S.goal).kind }
    this.drawPage(c.getContext('2d'), Math.min(360 / W, 450 / H), page, 'post')
    for (const q of [0.8, 0.6, 0.4]) { const url = c.toDataURL('image/jpeg', q); if (url.length < 140000) return url }
    return null
  }

  // Only what the ad uses. Uploaded photos taken out of it are listed as
  // gone, so their files go the next time it is opened, when they can no
  // longer be brought back with Undo.
  contents() {
    const all = super.contents(), inUse = new Set(this.S.photos)
    const out = [...this.pics.values()].filter(p => !inUse.has(p.id))
    return {
      ...all, files: this.files,
      photos: all.photos.filter(p => inUse.has(p.id)).map(p => { const f = this.pics.get(p.id).cutFile; return f ? { ...p, cutFile: f } : p }),
      gone: [...all.gone, ...out.flatMap(p => [p.kind === 'upload' && { id: p.id, key: p.key }, p.cutFile]).filter(Boolean)],
    }
  }

  async open(isNew) {
    readAccount(this.userId).then(a => { this.account = { ...this.account, ...a }; if (!this.closed) this.notify() }).catch(() => {})
    await super.open(isNew)
    if (this.closed || this.status !== 'ready') return
    this.applyLogo()
    if (isNew && !this.revision) this.save()
    this.autoCut()
  }

  save() {
    // A new ad is worth keeping from the start: it already has words.
    if (this.saveState === 'idle' && this.status === 'ready' && !this.revision && this.name === this.emptyName) this.name = 'My ad'
    super.save()
  }

  async close() {
    await super.close()
    const inUse = new Set(this.S.photos)
    const left = [...this.pics.values()].filter(p => p.kind === 'upload' && !inUse.has(p.id))
    if (left.length && !this.conflict) releaseUploads(left).catch(() => {})
  }
}

function swatches(cv) {
  const t = shrink(cv, 40), d = t.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, t.width, t.height).data
  const bins = new Map()
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b] = [d[i], d[i + 1], d[i + 2]], hi = Math.max(r, g, b), lo = Math.min(r, g, b)
    if (hi - lo < 60 || hi < 70) continue
    const hue = Math.round((hi === r ? ((g - b) / (hi - lo) + 6) % 6 : hi === g ? (b - r) / (hi - lo) + 2 : (r - g) / (hi - lo) + 4) * 2)
    const bin = bins.get(hue) || { n: 0, best: [r, g, b], s: 0 }
    bin.n++
    if (hi - lo > bin.s) { bin.s = hi - lo; bin.best = [r, g, b] }
    bins.set(hue, bin)
  }
  return [...bins.values()].filter(b => b.n > 6).sort((a, b) => b.n * b.s - a.n * a.s).slice(0, 4).map(b => '#' + b.best.map(v => v.toString(16).padStart(2, '0')).join(''))
}
