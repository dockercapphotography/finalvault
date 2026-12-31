import { Collage, adjustImage, freshState, tidyState, clamp, MAX_COLS, MAX_ROWS, MAX_SLIDES } from './engine.js'
import { checkStorageCapacity } from '../../hooks/useImageUpload.js'
import { loadGalleryPhoto, loadSharp, loadStandIn, getGalleryPhotoRows, openUpload, openStored, loadLogos } from './photos.js'
import * as store from './store.js'

// Collage maker: the open collage. Holds what is selected, undo history,
// photo loading and autosave, and tells React when something changed.
// The components only read from it and call its methods.

const SAVE_DELAY = 1000
const RETRY_DELAY = 8000

// Passed where a cell number goes: split the new photo across slides instead.
export const SPLIT = 'split'

const photoCount = n => `${n} photo${n === 1 ? '' : 's'}`

export class CollageEditor {
  constructor(userId, id) {
    this.userId = userId
    this.id = id
    this.name = 'Untitled collage'
    this.collage = new Collage(freshState())
    this.logos = {}
    this.past = []
    this.future = []
    this.tag = ''
    this.tagAt = 0
    this.sel = -1 // selected cell
    this.overlay = null // selected text's index, or 'logo'
    this.logoSlide = 0
    this.slide = -1 // slide shown alone, -1 = all
    this.swapping = false
    this.tab = 'layout'
    this.message = null
    this.saveState = 'idle' // idle | saving | saved | error
    this.status = 'loading' // loading | ready | notfound | failed | deleted
    this.session = crypto.randomUUID() // who is saving, for telling two open copies apart
    this.revision = 0 // the saved version this one builds on, 0 = never saved
    this.conflict = null // 'newer' | 'deleted': saved over or deleted somewhere else
    this.gone = [] // uploaded photos taken out, whose files can go after the next save
    this.uploading = 0
    this.writing = Promise.resolve()
    this.version = 0
    this.listeners = new Set()
    this.queue = Promise.resolve()
    this.closed = false
    this.subscribe = this.subscribe.bind(this)
    this.getVersion = () => this.version
  }

  subscribe(fn) {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  notify() {
    this.version++
    this.listeners.forEach(fn => fn())
  }

  get S() { return this.collage.S }
  get pics() { return this.collage.pics }
  get cell() { return this.S.cells[this.sel] }
  get text() { return typeof this.overlay === 'number' ? this.S.texts[this.overlay] : undefined }
  // Closing the page now would lose something.
  get busy() { return this.saveState === 'saving' || this.saveState === 'error' || this.uploading > 0 }
  get uploads() { return [...this.pics.values()].filter(p => p.kind === 'upload') }
  get loading() { return [...this.pics.values()].filter(p => p.status === 'loading').length }

  // ── Opening ─────────────────────────────────────────────────────────────

  async open(isNew) {
    loadLogos().then(logos => {
      if (this.closed) return
      this.logos = logos
      this.applyLogo()
      this.notify()
    }).catch(() => {})
    let project
    try {
      project = await store.getProject(this.id)
    } catch {
      this.status = 'failed'
      return this.notify()
    }
    if (this.closed) return
    if (!project) {
      this.status = isNew ? 'ready' : 'notfound'
      return this.notify()
    }
    this.name = project.name
    this.revision = project.revision
    const rows = new Map()
    let rowsFailed = false
    try {
      const ids = project.photos.filter(p => p.kind === 'gallery').map(p => p.id)
      for (const r of await getGalleryPhotoRows(ids)) rows.set(r.id, r)
    } catch {
      rowsFailed = true
    }
    if (this.closed) return
    for (const p of project.photos) {
      const row = rows.get(p.id)
      this.pics.set(p.id, {
        ...p, row, w: row?.width || p.w || 3, h: row?.height || p.h || 4,
        ...(p.kind === 'gallery' && { name: row?.file_name || 'Photo', galleryTitle: row?.gallery?.title, locked: row?.gallery?.is_locked ?? p.locked }),
        status: p.kind === 'gallery' && !row ? 'missing' : 'loading',
      })
    }
    this.collage.S = tidyState(project.state)
    this.applyLogo()
    this.collage.settle()
    this.status = 'ready'
    this.saveState = 'saved'
    const missing = [...this.pics.values()].filter(p => p.status === 'missing')
    if (rowsFailed) this.say("Your gallery photos couldn't be loaded. Check your connection and reload.", { bad: true })
    else if (missing.length) {
      this.say(`${photoCount(missing.length)} can't be shown: deleted from the gallery, or in a gallery that is locked right now.`, { bad: true })
    }
    this.notify()
    if (project.gone?.length) store.releaseUploads(project.gone).catch(() => {})
    await this.loadPhotos([...this.pics.values()].filter(p => p.status === 'loading'))
    // Only looking at a collage doesn't save it, unless its picture was made
    // before all photos had loaded.
    if (project.draft && !this.closed) this.save()
  }

  close() {
    this.hush(true)
    this.closed = true
    return this.flush()
  }

  // Three at a time: originals are big.
  async loadPhotos(list) {
    const waiting = [...list]
    let failed = 0, marked = 0
    const next = async () => {
      for (let p = waiting.shift(); p; p = waiting.shift()) {
        if (this.closed) return
        try {
          let got
          if (p.kind === 'gallery') {
            if (p.row.preview_r2_key) {
              loadStandIn(p.row.preview_r2_key).then(s => {
                if (p.status === 'loading' && !this.closed) { Object.assign(p, s); this.collage.settle(); this.notify() }
              }).catch(() => {})
            }
            got = await loadGalleryPhoto(p.row)
          } else {
            got = await openStored(await store.getUpload(p))
          }
          Object.assign(p, got, { status: 'ready' })
          if (got.watermarked) marked++
        } catch {
          p.status = 'missing'
          failed++
        }
        if (this.closed) return
        this.collage.settle()
        this.notify()
      }
    }
    await Promise.all([next(), next(), next()])
    if (this.closed || !list.length) return
    if (failed) this.say(`${photoCount(failed)} couldn't be loaded.`, { bad: true })
    else if (marked) this.say(`${photoCount(marked)} opened from the web size, with its watermark: this browser can't read the original file.`, { bad: true })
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

  addFiles(files, at = -1) {
    this.queue = this.queue.then(() => this.readFiles([...files], at)).catch(() => {})
    return this.queue
  }

  async readFiles(files, at) {
    const room = await checkStorageCapacity(this.userId, files).catch(() => ({ allowed: true }))
    if (!room.allowed) return this.say(room.message, { bad: true })
    const added = [], bad = []
    let raws = 0
    for (const [i, file] of files.entries()) {
      if (this.closed) return
      this.say(`Opening photo ${i + 1} of ${files.length}…`, { stay: true })
      try {
        const got = await openUpload(file)
        const id = crypto.randomUUID()
        const p = { id, kind: 'upload', name: file.name, key: store.uploadKey(this.userId, id, got.blob), ...got, status: 'ready' }
        if (got.raw) raws++
        this.upload(p)
        added.push(p)
      } catch {
        bad.push(file.name)
      }
    }
    if (added.length) this.placeNew(added, added.map(p => p.id), at)
    if (bad.length) this.say(`Couldn't open ${bad.join(', ')}. Try it as a JPG.`, { bad: true })
    else if (raws) this.say('RAW photos use the JPEG your camera stored inside them, not your RAW edits.')
    return undefined
  }

  // Stores an uploaded photo in the account. The collage already works with
  // the copy in memory, so this runs on the side.
  async upload(photo) {
    this.uploading++
    photo.unsaved = false
    try {
      await store.saveUpload(photo)
    } catch {
      photo.unsaved = true
    }
    this.uploading--
    if (!this.uploading && this.uploads.some(p => p.unsaved)) this.saveFailed()
    else this.notify()
  }

  placeNew(added, ids, at) {
    const first = this.pics.size === 0
    this.mark()
    added.forEach(p => this.pics.set(p.id, p))
    if (at === SPLIT) { this.split(ids[0]); return }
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
  put(id, index = this.sel) {
    const cells = this.S.cells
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

  // ── History ─────────────────────────────────────────────────────────────

  // Call before a change. Changes with the same tag in quick succession
  // (dragging a slider) are one undo step.
  mark(tag = '') {
    const now = Date.now()
    if (tag && tag === this.tag && now - this.tagAt < 900) {
      this.tagAt = now
      return
    }
    this.tag = tag
    this.tagAt = now
    this.past.push(JSON.stringify(this.S))
    if (this.past.length > 150) this.past.shift()
    this.future = []
  }

  endTag() { this.tag = '' }

  travel(from, to) {
    if (!from.length) return
    to.push(JSON.stringify(this.S))
    this.collage.S = JSON.parse(from.pop())
    this.tag = ''
    this.sel = Math.min(this.sel, this.S.cells.length - 1)
    if (typeof this.overlay === 'number' && this.overlay >= this.S.texts.length) this.overlay = null
    this.swapping = false
    this.applyLogo()
    this.changed()
  }

  undo() { this.travel(this.past, this.future) }
  redo() { this.travel(this.future, this.past) }

  changed() {
    this.collage.settle()
    if (this.slide >= this.S.slides || this.S.slides < 2) this.slide = -1
    if (this.logoSlide >= this.S.slides) this.logoSlide = 0
    this.save()
    this.notify()
  }

  // One undoable change: edit(state => { ... }, 'tag').
  edit(fn, tag) {
    this.mark(tag)
    fn(this.S, this.collage)
    this.changed()
  }

  // ── Selection ───────────────────────────────────────────────────────────

  select({ cell = -1, overlay = null, slide }) {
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
    this.edit((_, c) => c.setPhoto(this.cell, null))
    this.swapping = false
    this.say('Moved to the photo strip.', { undo: () => this.undo() })
  }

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
    this.edit(S => { S.W = w * S.slides; S.H = h })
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

  // ── Messages ────────────────────────────────────────────────────────────

  say(text, { bad = false, undo, done, stay = false } = {}) {
    this.hush(true)
    this.message = { text, bad, undo: undo && (() => { this.message = null; undo() }), done }
    if (!stay) this.messageTimer = setTimeout(() => this.hush(), bad ? 9000 : undo ? 7000 : 4500)
    this.notify()
  }

  hush(quiet) {
    clearTimeout(this.messageTimer)
    const done = this.message?.done
    this.message = null
    done?.()
    if (!quiet) this.notify()
  }

  // ── Saving ──────────────────────────────────────────────────────────────

  save() {
    if (this.status !== 'ready' || this.conflict) return
    // Nothing worth keeping yet: don't fill the list with empty collages.
    if (!this.pics.size && this.saveState === 'idle' && !this.revision && this.name === 'Untitled collage') return
    this.saveState = 'saving'
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.write(), SAVE_DELAY)
  }

  saveFailed() {
    this.saveState = 'error'
    if (!this.closed) {
      clearTimeout(this.saveTimer)
      this.saveTimer = setTimeout(() => this.write(), RETRY_DELAY)
      if (!this.warned) this.say("Your changes couldn't be saved. Check your connection and keep this page open: it keeps trying.", { bad: true })
      this.warned = true
    }
    this.notify()
  }

  // One save at a time, in order.
  write() {
    clearTimeout(this.saveTimer)
    this.saveTimer = null
    this.writing = this.writing.then(() => this.writeNow())
    return this.writing
  }

  // What is stored. Names of gallery photos are looked up when it opens.
  contents() {
    // A picture of photos from a locked gallery would show on the Tools page
    // while the gallery itself is hidden, so those get no thumbnail.
    const locked = this.collage.placed().some(id => this.pics.get(id)?.locked)
    return {
      name: this.name,
      by: this.session,
      state: JSON.parse(JSON.stringify(this.S)),
      photos: [...this.pics.values()].map(({ id, kind, name, key, galleryId, locked: l, w, h }) => (
        kind === 'upload' ? { id, kind, name, key, w, h } : { id, kind, galleryId, locked: l, w, h })),
      gone: this.gone.map(({ id, key }) => ({ id, key })),
      draft: this.loading > 0,
      locked,
      thumb: locked ? null : this.collage.thumbnail(),
    }
  }

  async writeNow() {
    if (this.status !== 'ready' || this.conflict) return
    const free = this.gone.filter(p => p.final)
    try {
      this.revision = await store.saveProject({ id: this.id, revision: this.revision, ...this.contents() })
    } catch (err) {
      if (!err.conflict) return this.saveFailed()
      this.conflict = err.conflict
      this.saveState = 'error'
      return this.notify()
    }
    this.gone = this.gone.filter(p => !free.includes(p))
    if (free.length) store.releaseUploads(free).catch(() => {})
    if (!this.saveTimer) this.saveState = 'saved'
    const again = this.uploads.filter(p => p.unsaved)
    if (!again.length) this.warned = false
    again.forEach(p => this.upload(p))
    this.notify()
  }

  flush() { return this.saveTimer ? this.write() : this.writing }

  // Saves what is open here as a new collage, and returns its id. Used when
  // the saved one was changed or deleted somewhere else.
  async saveCopy() {
    const id = crypto.randomUUID()
    await store.saveProject({ id, revision: 0, ...this.contents(), name: store.copyName(this.name), gone: [] })
    // Deleting the other one took these files along.
    if (this.conflict === 'deleted') await Promise.all(this.uploads.filter(p => p.blob).map(p => store.saveUpload(p)))
    return id
  }

  async remove() {
    clearTimeout(this.saveTimer)
    this.saveTimer = null
    await this.writing
    await store.deleteProject(this.id, [...this.uploads, ...this.gone])
    this.status = 'deleted' // stops the autosave from bringing it back
  }

  rename(name) {
    this.name = name.slice(0, 60)
    this.save()
    this.notify()
  }
}
