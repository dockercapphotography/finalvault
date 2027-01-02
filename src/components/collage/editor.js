import { Collage, PRESETS, adjustImage, freshState, tidyState, clamp, MAX_COLS, MAX_ROWS, MAX_SLIDES } from './engine.js'
import { ProjectEditor, photoCount } from '../tools/ProjectEditor.js'
import { loadSharp } from './photos.js'
import * as store from './store.js'

// Collage maker: the open collage. What is selected and everything that can
// be done to it. Undo, photos and autosave: see ProjectEditor.

// Passed where a cell number goes: split the new photo across slides instead.
export const SPLIT = 'split'
// Or make it scattered prints with these photos.
export const PRINTS = 'prints'

export class CollageEditor extends ProjectEditor {
  constructor(userId, id) {
    super(userId, id, { store, emptyName: 'Untitled collage' })
    this.collage = new Collage(freshState(), this.pics)
    this.sel = -1 // selected cell
    this.overlay = null // selected text's index, or 'logo'
    this.logoSlide = 0
    this.slide = -1 // slide shown alone, -1 = all
    this.swapping = false
    this.framing = false // a print: dragging moves the photo inside its edge
    this.tab = 'layout'
  }

  get S() { return this.collage.S }
  set S(state) { this.collage.S = state }
  get cell() { return this.S.cells[this.sel] }
  get text() { return typeof this.overlay === 'number' ? this.S.texts[this.overlay] : undefined }

  restore(state) { this.S = tidyState(state) }
  settle() { this.collage.settle() }
  placed() { return this.collage.placed() }
  thumbnail() { return this.collage.thumbnail() }

  afterTravel() {
    this.sel = Math.min(this.sel, this.S.cells.length - 1)
    if (typeof this.overlay === 'number' && this.overlay >= this.S.texts.length) this.overlay = null
    this.swapping = false
  }

  changed() {
    this.settle()
    if (this.sel >= this.S.cells.length) this.sel = -1
    if (this.slide >= this.S.slides || this.S.slides < 2) this.slide = -1
    if (this.logoSlide >= this.S.slides) this.logoSlide = 0
    this.save()
    this.notify()
  }

  // One undoable change: edit((state, collage) => { ... }, 'tag').
  edit(fn, tag) {
    this.mark(tag)
    fn(this.S, this.collage)
    this.changed()
  }

  // ── Adding photos ───────────────────────────────────────────────────────

  // rows: what the gallery photo picker returns. at: a cell to fill first.
  addGalleryPhotos(rows, at = -1) {
    if (at === SPLIT && this.pics.has(rows[0]?.id)) return this.splitPhoto(rows[0].id)
    const fresh = rows.filter(r => !this.pics.has(r.id))
    const reused = rows.filter(r => this.pics.has(r.id)).map(r => r.id).filter(id => this.collage.spare().includes(id))
    if (!fresh.length && !reused.length) return undefined
    const added = fresh.map(r => ({
      id: r.id, kind: 'gallery', name: r.file_name || 'Photo', galleryId: r.gallery_id, galleryTitle: r.gallery_title,
      locked: !!r.gallery_locked, row: r, w: r.width || 3, h: r.height || 4, status: 'loading',
    }))
    this.placeNew(added, rows.map(r => r.id), at)
    // Saved again once they are sharp, for the picture on the Tools page.
    this.loadPhotos(added).then(() => { if (added.length && !this.closed) this.save() })
    return undefined
  }

  // The smallest starter layout that holds this many photos.
  makeRoom(n) {
    const fits = [...PRESETS].sort((a, b) => a.cells.length - b.cells.length)
    this.collage.usePreset(fits.find(p => p.cells.length >= n) || fits[fits.length - 1])
  }

  placeNew(added, ids, at) {
    const first = this.pics.size === 0
    this.mark()
    added.forEach(p => this.pics.set(p.id, p))
    if (at === SPLIT) { this.split(ids[0]); return }
    if (at === PRINTS) {
      this.collage.makePrints()
      this.sel = -1
      this.changed()
      this.say(this.S.slides > 1 ? `Spread over ${this.S.slides} slides. Drag a print to move it, or use Shuffle.` : 'Drag a print to move it. Shuffle arranges them again.')
      return
    }
    if (this.collage.isPrints) {
      const { touched } = this.S.pr
      this.sel = -1
      this.collage.autofill(ids.filter(id => this.collage.spare().includes(id)))
      if (first) this.say('Drag a print to move it. Shuffle arranges them again.')
      else if (touched) this.say('Added where there was room. Shuffle arranges everything again.')
      else this.hush()
      this.changed()
      return
    }
    const left = ids.filter(id => this.collage.spare().includes(id))
    if (at >= 0 && this.S.cells[at] && left.length) this.collage.setPhoto(this.S.cells[at], left.shift())
    this.collage.autofill(left)
    const spare = this.collage.spare().length
    if (spare) this.say(`${photoCount(spare)} waiting in the photo strip. Select a cell, then a photo.`)
    else if (first) this.say('Drag a photo to frame it. Scroll over it to zoom it.')
    else this.hush()
    this.changed()
  }

  // Puts a photo from the strip into a cell (the first empty one if none).
  put(id, index = this.sel, at) {
    const cells = this.S.cells
    if (this.collage.isPrints) {
      const i = cells.findIndex(c => c.p === id)
      if (i >= 0) return this.select({ cell: i })
      this.mark()
      this.collage.addPrints([id])
      const c = cells === this.S.cells ? cells[cells.length - 1] : this.S.cells.find(x => x.p === id)
      if (at) { Object.assign(c.d, at); this.S.pr.touched = true }
      this.sel = this.S.cells.indexOf(c)
      return this.changed()
    }
    const i = index >= 0 ? index : cells.findIndex(c => !c.p)
    if (!cells[i]) return this.say('Select a cell first, then choose a photo.')
    const from = cells.findIndex(c => c.p === id)
    if (from === i) return undefined
    this.mark()
    if (from >= 0) this.collage.trade(from, i)
    else this.collage.setPhoto(cells[i], id)
    this.sel = i
    this.overlay = null
    this.changed()
    return undefined
  }

  // Removing a photo also takes it out of the undo history.
  removePhoto(id) {
    const backup = { state: JSON.stringify(this.S), past: this.past, future: this.future, pics: [...this.pics] }
    this.S.cells.forEach(c => { if (c.p === id) this.collage.setPhoto(c, null) })
    const photo = this.pics.get(id)
    const leaving = photo.kind === 'upload' && { id, key: photo.key }
    if (leaving) this.gone.push(leaving)
    this.pics.delete(id)
    delete this.S.ph[id]
    const strip = list => list.map(s => {
      const o = JSON.parse(s)
      o.cells.forEach(c => { if (c.p === id) c.p = null })
      return JSON.stringify(o)
    })
    this.past = strip(this.past)
    this.future = strip(this.future)
    this.changed()
    this.say('Photo removed.', {
      undo: () => {
        this.pics.clear()
        backup.pics.forEach(([k, v]) => this.pics.set(k, v))
        this.collage.S = JSON.parse(backup.state)
        this.past = backup.past
        this.future = backup.future
        this.gone = this.gone.filter(p => p !== leaving)
        this.sel = -1
        this.changed()
      },
      done: () => {
        if (!leaving) return
        leaving.final = true
        this.save()
      },
    })
  }

  // ── Selection ───────────────────────────────────────────────────────────

  select({ cell = -1, overlay = null, slide }) {
    if (cell !== this.sel) this.framing = false
    this.sel = cell
    this.overlay = overlay
    if (slide !== undefined) this.logoSlide = slide
    if (overlay !== null) this.tab = overlay === 'logo' ? 'logo' : 'text'
    this.notify()
  }

  clearSelection() {
    this.swapping = false
    this.select({})
  }

  setTab(tab) {
    this.tab = tab
    this.overlay = null
    this.notify()
  }

  showSlide(i) {
    this.slide = i
    this.notify()
  }

  startSwap() {
    this.swapping = !this.swapping
    if (this.swapping) this.say('Now click the photo to swap with.')
    this.notify()
  }

  swapWith(i) {
    if (i !== this.sel) {
      this.mark()
      this.collage.trade(this.sel, i)
      this.sel = i
    }
    this.swapping = false
    this.changed()
  }

  takeOut() {
    if (!this.cell?.p) return
    const print = this.collage.isPrints
    this.edit((s, c) => { c.setPhoto(this.cell, null); if (print) s.pr.touched = true })
    if (print) this.select({})
    this.swapping = false
    this.say('Moved to the photo strip.', { undo: () => this.undo() })
  }

  // ── Scattered prints ────────────────────────────────────────────────────

  setKind(kind) {
    if ((kind === 'prints') === this.collage.isPrints) return
    const { slides } = this.S
    this.select({})
    this.slide = -1
    this.edit((_, c) => (kind === 'prints' ? c.makePrints() : c.makeGrid()))
    if (this.S.slides !== slides) this.say(`Spread over ${this.S.slides} slides. Change that under Carousel.`, { undo: () => this.undo() })
    else if (kind === 'grid') this.sayWaiting()
  }

  shuffle() {
    if (this.collage.isPrints) this.select({})
    this.edit((_, c) => c.shuffle())
  }

  // Changes the place of the selected print.
  movePrint(patch, tag) {
    this.edit(s => { Object.assign(this.cell.d, patch); s.pr.touched = true }, tag)
  }

  // To the top or the bottom of the pile.
  pile(top) {
    const c = this.cell
    this.edit(s => {
      s.cells = s.cells.filter(x => x !== c)
      if (top) s.cells.push(c)
      else s.cells.unshift(c)
      s.pr.touched = true
    })
    this.sel = this.S.cells.indexOf(c)
    this.notify()
  }

  setFraming(on) { this.framing = on; this.notify() }

  // ── Layout ──────────────────────────────────────────────────────────────

  sayWaiting(prefix = '') {
    const n = this.collage.spare().length
    const text = [prefix, n ? `${photoCount(n)} waiting in the photo strip.` : ''].filter(Boolean).join(' ')
    if (text) this.say(text, { undo: () => this.undo() })
  }

  resizeGrid(key, delta) {
    const v = clamp(this.S[key] + delta, 1, key === 'cols' ? MAX_COLS : MAX_ROWS)
    if (v === this.S[key]) return
    const cur = this.cell
    this.edit((_, c) => c.setGrid(key, v))
    this.sel = this.S.cells.indexOf(cur)
    this.sayWaiting()
  }

  setSlides(delta) {
    const v = clamp(this.S.slides + delta, 1, MAX_SLIDES)
    if (v === this.S.slides) return
    if (!this.collage.isSplit) this.sel = -1
    this.edit((_, c) => c.setSlides(v))
    this.sayWaiting()
  }

  spanCell(key, delta) {
    const cell = this.cell
    const n = cell[key] + delta
    if (n < 1) return
    if (n > (key === 'w' ? this.S.cols : this.S.rows)) {
      this.say('It already spans the whole grid. Add columns or rows to go bigger.')
      return
    }
    this.mark()
    this.collage.span(cell, key, delta)
    this.sel = this.S.cells.indexOf(cell)
    this.changed()
    this.sayWaiting()
  }

  usePreset(p) {
    this.mark()
    if (!this.collage.usePreset(p)) {
      this.past.pop()
      this.say('That layout needs too many columns for this many slides.')
      return
    }
    this.sel = -1
    this.overlay = null
    this.swapping = false
    this.changed()
    this.sayWaiting()
  }

  useLayout(layout) {
    this.mark()
    this.collage.useLayout(layout.state)
    this.sel = -1
    this.overlay = null
    this.applyLogo()
    this.changed()
    this.sayWaiting(`Using “${layout.name}”.`)
  }

  // One photo across several slides, for a carousel that swipes through it.
  splitPhoto(id) {
    this.mark()
    this.split(id)
  }

  split(id) {
    this.collage.splitPhoto(id)
    this.sel = 0
    this.overlay = null
    this.swapping = false
    this.slide = -1
    this.changed()
    const spare = this.collage.spare().length
    this.say(`Split across ${this.S.slides} slides. Drag the photo to frame it.${spare ? ` ${spare === 1 ? 'The other photo is' : 'The other photos are'} in the photo strip.` : ''}`, { undo: () => this.undo() })
  }

  // Zoomed in: gets sharper copies of the photos on screen and lets go of the
  // others. wanted: photo id -> width in screen pixels.
  async sharpen(wanted) {
    let changed = false
    for (const [id, p] of this.pics) {
      if (p.sharp && !wanted.has(id)) { p.sharp = null; changed = true }
    }
    this.wanted = wanted
    if (this.sharpening) return
    this.sharpening = true
    for (;;) {
      const adj = id => this.S.ph[id]?.adj
      const key = id => (adj(id) ? Object.values(adj(id)).join() : '')
      const next = [...this.wanted].find(([id, width]) => {
        const p = this.pics.get(id)
        return p?.blob && !p.noSharp && (p.sharp?.key !== key(id) || p.sharp.width < Math.min(width, p.w) * 0.85)
      })
      if (!next || this.closed) break
      const [id, width] = next, p = this.pics.get(id), k = key(id)
      try {
        // Some extra, so the next small step in needs no new copy.
        const cv = await loadSharp(p.blob, width * 1.3)
        const small = cv.width < Math.min(width, p.w) * 0.85
        p.sharp = { key: k, cv: adjustImage(cv, adj(id)), width: small ? Infinity : cv.width }
      } catch {
        p.noSharp = true
      }
      if (!this.wanted.has(id)) p.sharp = null
      changed = true
      this.notify()
    }
    this.sharpening = false
    if (changed) this.notify()
  }

  setSize(w, h) {
    if (w === this.collage.slideW && h === this.S.H) return
    if (this.collage.isPrints) this.select({})
    this.edit((_, c) => c.setSize(w, h))
  }

  // ── Text and logo ───────────────────────────────────────────────────────

  addText() {
    this.edit(S => {
      S.texts.push({
        t: 'Your text', font: 'Bebas Neue', size: Math.round(clamp(Math.min(this.collage.slideW, S.H) * 0.1, 8, 600)),
        color: '#ffffff', fx: 'shadow', al: 'center', op: 100, x: (Math.max(0, this.slide) + 0.5) / S.slides, y: 0.5,
      })
    })
    this.select({ overlay: this.S.texts.length - 1 })
  }

  deleteText() {
    const i = this.overlay
    this.overlay = null
    this.edit(S => { S.texts.splice(i, 1) })
    this.say('Text deleted.', { undo: () => this.undo() })
  }

  applyLogo() {
    this.collage.logo = this.logos[this.S.wm.src] || this.logos.main || this.logos.dark || null
    if (!this.collage.logo && this.overlay === 'logo') this.overlay = null
  }
}
