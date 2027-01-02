import { checkStorageCapacity } from '../../hooks/useImageUpload.js'
import { loadGalleryPhoto, loadStandIn, getGalleryPhotoRows, openUpload, openStored, loadLogos } from '../collage/photos.js'
import { copyName } from './projects.js'
import { getUpload, releaseUploads, saveUpload, uploadKey } from './uploads.js'

// The open project of a Tools editor: undo history, photo loading, messages
// and autosave. It tells React when something changed; the components only
// read from it and call its methods. The collage and the ad maker build on it.
//
// What each of them adds:
//   S             the state (plain JSON), readable and writable
//   restore(state)   takes a saved state
//   settle()         called after anything that may change the geometry
//   changed()        after every change: settle, save, notify
//   afterTravel()    after an undo or a redo
//   applyLogo()      logos have loaded, or the state was replaced
//   placeNew(added, ids, at)   photos that were just added
//   placed()         ids of the photos that are in use
//   thumbnail()      small JPEG as a data: address

const SAVE_DELAY = 1000
const RETRY_DELAY = 8000

export const photoCount = n => `${n} photo${n === 1 ? '' : 's'}`

export class ProjectEditor {
  constructor(userId, id, { store, emptyName }) {
    this.userId = userId
    this.id = id
    this.store = store
    this.emptyName = emptyName
    this.name = emptyName
    this.pics = new Map() // photo id -> photo, see collage/engine.js
    this.logos = {}
    this.past = []
    this.future = []
    this.tag = ''
    this.tagAt = 0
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

  get files() { return [] } // uploaded files that aren't photos: [{ id, key }]
  settle() {}
  afterTravel() {}
  makeRoom() {}
  applyLogo() {}

  subscribe(fn) {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  notify() {
    this.version++
    this.listeners.forEach(fn => fn())
  }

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
      project = await this.store.getProject(this.id)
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
    this.restore(project.state)
    this.applyLogo()
    this.settle()
    this.status = 'ready'
    this.saveState = 'saved'
    const missing = [...this.pics.values()].filter(p => p.status === 'missing')
    if (rowsFailed) this.say("Your gallery photos couldn't be loaded. Check your connection and reload.", { bad: true })
    else if (missing.length) {
      this.say(`${photoCount(missing.length)} can't be shown: deleted from the gallery, or in a gallery that is locked right now.`, { bad: true })
    }
    this.notify()
    if (project.gone?.length) releaseUploads(project.gone).catch(() => {})
    await this.loadPhotos([...this.pics.values()].filter(p => p.status === 'loading'))
    // Only looking at a project doesn't save it, unless its picture was made
    // before all photos had loaded.
    if (project.draft && !this.closed) this.save()
  }

  // A new project that was started from photos picked on another page. Does
  // nothing when it was saved before, for example after reloading the page.
  async startWith(ids) {
    if (this.closed || this.status !== 'ready' || this.revision || this.pics.size) return
    try {
      const rows = new Map((await getGalleryPhotoRows(ids)).map(r => [r.id, { ...r, gallery_title: r.gallery?.title, gallery_locked: !!r.gallery?.is_locked }]))
      const found = ids.map(id => rows.get(id)).filter(Boolean)
      if (this.closed || this.pics.size) return
      if (found.length) { this.makeRoom(found.length); this.addGalleryPhotos(found) }
      if (found.length < ids.length) this.say(`${photoCount(ids.length - found.length)} couldn't be added: deleted, or in a gallery that is locked.`, { bad: true })
    } catch {
      if (!this.closed) this.say('Your photos couldn\'t be added. Use "Add photos" to choose them again.', { bad: true })
    }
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
                if (p.status === 'loading' && !this.closed) { Object.assign(p, s); this.settle(); this.notify() }
              }).catch(() => {})
            }
            got = await loadGalleryPhoto(p.row)
          } else {
            got = await openStored(await getUpload(p))
          }
          Object.assign(p, got, { status: 'ready' })
          if (got.watermarked) marked++
        } catch {
          p.status = 'missing'
          failed++
        }
        if (this.closed) return
        this.settle()
        this.notify()
      }
    }
    await Promise.all([next(), next(), next()])
    if (this.closed || !list.length) return
    if (failed) this.say(`${photoCount(failed)} couldn't be loaded.`, { bad: true })
    else if (marked) this.say(`${photoCount(marked)} opened from the web size, with its watermark: this browser can't read the original file.`, { bad: true })
  }

  // ── Uploaded files ──────────────────────────────────────────────────────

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
        const p = { id, kind: 'upload', name: file.name, key: uploadKey(this.userId, id, got.blob), ...got, status: 'ready' }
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

  // Stores an uploaded photo in the account. The project already works with
  // the copy in memory, so this runs on the side.
  async upload(photo) {
    this.uploading++
    photo.unsaved = false
    try {
      await saveUpload(photo)
    } catch {
      photo.unsaved = true
    }
    this.uploading--
    if (!this.uploading && this.uploads.some(p => p.unsaved)) this.saveFailed()
    else this.notify()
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
    this.S = JSON.parse(from.pop())
    this.tag = ''
    this.afterTravel()
    this.applyLogo()
    this.changed()
  }

  undo() { this.travel(this.past, this.future) }
  redo() { this.travel(this.future, this.past) }

  // One undoable change: edit(state => { ... }, 'tag').
  edit(fn, tag) {
    this.mark(tag)
    fn(this.S)
    this.changed()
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
    // Nothing worth keeping yet: don't fill the list with empty ones.
    if (!this.pics.size && this.saveState === 'idle' && !this.revision && this.name === this.emptyName) return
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
    const locked = this.placed().some(id => this.pics.get(id)?.locked)
    return {
      name: this.name,
      by: this.session,
      state: JSON.parse(JSON.stringify(this.S)),
      photos: [...this.pics.values()].map(({ id, kind, name, key, galleryId, locked: l, w, h }) => (
        kind === 'upload' ? { id, kind, name, key, w, h } : { id, kind, galleryId, locked: l, w, h })),
      gone: this.gone.map(({ id, key }) => ({ id, key })),
      draft: this.loading > 0,
      locked,
      thumb: locked ? null : this.thumbnail(),
    }
  }

  async writeNow() {
    if (this.status !== 'ready' || this.conflict) return
    const free = this.gone.filter(p => p.final)
    try {
      this.revision = await this.store.saveProject({ id: this.id, revision: this.revision, ...this.contents() })
    } catch (err) {
      if (!err.conflict) return this.saveFailed()
      this.conflict = err.conflict
      this.saveState = 'error'
      return this.notify()
    }
    this.gone = this.gone.filter(p => !free.includes(p))
    if (free.length) releaseUploads(free).catch(() => {})
    if (!this.saveTimer) this.saveState = 'saved'
    const again = this.uploads.filter(p => p.unsaved)
    if (!again.length) this.warned = false
    again.forEach(p => this.upload(p))
    this.notify()
  }

  flush() { return this.saveTimer ? this.write() : this.writing }

  // Saves what is open here as a new project, and returns its id. Used when
  // the saved one was changed or deleted somewhere else.
  async saveCopy() {
    const id = crypto.randomUUID()
    await this.store.saveProject({ id, revision: 0, ...this.contents(), name: copyName(this.name), gone: [] })
    // Deleting the other one took these files along.
    if (this.conflict === 'deleted') await Promise.all(this.uploads.filter(p => p.blob).map(p => saveUpload(p)))
    return id
  }

  async remove() {
    clearTimeout(this.saveTimer)
    this.saveTimer = null
    await this.writing
    await this.store.deleteProject(this.id, [...this.uploads, ...this.files, ...this.gone])
    this.status = 'deleted' // stops the autosave from bringing it back
  }

  rename(name) {
    this.name = name.slice(0, 60)
    this.save()
    this.notify()
  }
}
