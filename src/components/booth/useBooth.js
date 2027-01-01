import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { boothChannel, clearBooth, dropPhotos, getPhoto, getShow, photoIds, putShow } from './local.js'
import { getGalleryPhotoRows, keepPhoto, loadBooth, loadInfo, saveBooth } from './store.js'
import { boothSettings, buildSlides, keepPlace, MAX_PHOTOS } from './show.js'

// Everything behind the booth screen's controls: the settings, loading the
// photos into this browser, and talking to the monitor window.

const AT_ONCE = 2
const SHAPE = 'fv-booth-shape'
const lastShape = () => { try { return Number(localStorage.getItem(SHAPE)) || 16 / 9 } catch { return 16 / 9 } }
const newSeed = () => Math.floor(Math.random() * 1e9)

export function useBooth(userId) {
  const [settings, setSettings] = useState(null)
  const [info, setInfo] = useState(null)
  const [kept, setKept] = useState(() => new Map()) // photo id -> { id, w, h, thumb }
  const [hidden, setHidden] = useState([]) // deleted, in a gallery that is locked now, or only for the people in them
  const [failed, setFailed] = useState([])
  const [online, setOnline] = useState(true) // false: the account could not be reached
  const [message, setMessage] = useState(null) // { text, undo?, bad? }
  const [screen, setScreen] = useState(null) // what the monitor window says it shows
  const [pos, setPos] = useState(() => ({ at: 0, seed: newSeed() }))
  const [shape, setShape] = useState(lastShape) // of the monitor, width / height, also from last time
  const channel = useRef(null)
  const win = useRef(null)
  const live = useRef({ saved: null, timer: null, closed: false, wanted: new Set(), busy: 0, queue: [] }).current
  const now = useRef({})

  const send = useCallback(msg => channel.current?.postMessage(msg), [])

  // ── What the monitor shows ──
  const photos = useMemo(() => (settings ? settings.ids.filter(id => kept.has(id) && !hidden.includes(id)).map(id => { const { w, h } = kept.get(id); return { id, w, h } }) : []), [settings, kept, hidden])
  const seed = screen ? screen.seed : pos.seed
  const tall = shape < 1
  const slides = useMemo(() => (settings ? buildSlides(photos, settings, seed, info, tall) : []), [photos, settings, seed, info, tall])
  const at = Math.min(screen ? screen.at : pos.at, Math.max(0, slides.length - 1))
  now.current = { settings, slides, at, seed, screen, kept }

  useEffect(() => {
    if (!settings) return
    putShow({ userId, settings, photos, info }).then(() => send({ type: 'load' }))
      .catch(() => setMessage({ bad: true, text: "This browser won't let FinalVault keep photos here, so the slideshow can't run. Private windows often block it." }))
  }, [userId, settings, photos, info, send])

  // Without a monitor window the preview keeps its own place.
  const before = useRef(slides)
  useEffect(() => {
    if (!now.current.screen && before.current.length) setPos(p => { const to = keepPlace(before.current, p.at, slides); return to === p.at ? p : { ...p, at: to } })
    before.current = slides
  }, [slides])

  // ── Photos ──
  const addKept = useCallback(async meta => {
    const p = await getPhoto(meta.id)
    if (!p || live.closed) return
    setKept(m => new Map(m).set(p.id, { id: p.id, w: p.w, h: p.h, thumb: URL.createObjectURL(p.small) }))
  }, [live])

  const pump = useCallback(() => {
    while (live.busy < AT_ONCE && live.queue.length) {
      const row = live.queue.shift()
      if (!live.wanted.has(row.id)) continue
      live.busy++
      keepPhoto(row).then(addKept).catch(() => { if (!live.closed) setFailed(f => [...f, row.id]) })
        .finally(() => { live.busy--; if (!live.closed) pump() })
    }
  }, [addKept, live])

  // Brings this browser in line with the list: loads what is missing, and
  // forgets what was deleted or sits in a gallery that got locked.
  const sync = useCallback(async ids => {
    live.wanted = new Set(ids)
    const rows = await getGalleryPhotoRows(ids)
    if (live.closed) return
    setOnline(true)
    // Hidden from others: with someone under 18, or nobody knows yet whose it is (sql/198).
    const fine = new Map(rows.filter(r => r.gallery && !r.gallery.is_locked && !r.hidden_from_others).map(r => [r.id, r]))
    const gone = ids.filter(id => !fine.has(id))
    setHidden(gone)
    const here = new Set(await photoIds())
    await dropPhotos([...here].filter(id => !fine.has(id)))
    setFailed([])
    live.queue = ids.filter(id => fine.has(id) && !here.has(id)).map(id => fine.get(id))
    pump()
  }, [live, pump])

  // ── Opening ──
  useEffect(() => {
    live.closed = false
    const open = async () => {
      let local = await getShow().catch(() => null)
      if (local && local.userId !== userId) { await clearBooth(); local = null }
      if (live.closed) return
      if (local) { // first what is here, which also works without internet
        setInfo(local.info)
        for (const p of local.photos) await addKept(p)
        setSettings(boothSettings(local.settings))
      }
      try {
        const [saved, fresh] = await Promise.all([loadBooth(), loadInfo(userId)])
        if (live.closed) return
        live.saved = saved
        const s = boothSettings(saved?.settings)
        setInfo(fresh)
        setSettings(s)
        for (const id of await photoIds()) if (s.ids.includes(id)) await addKept({ id })
        await sync(s.ids)
      } catch {
        if (live.closed) return
        setOnline(false)
        setSettings(s => s || boothSettings())
      }
    }
    open()
    return () => { live.closed = true; clearTimeout(live.timer); if (live.dirty) live.dirty() }
  }, [userId, live, addKept, sync])
  useEffect(() => {
    const again = () => { if (now.current.settings) { live.save?.(); sync(now.current.settings.ids).catch(() => setOnline(false)); loadInfo(userId).then(setInfo).catch(() => {}) } }
    window.addEventListener('online', again)
    return () => window.removeEventListener('online', again)
  }, [live, sync, userId])

  // ── Saving ──
  const change = useCallback((patch, { photosChanged } = {}) => {
    const next = { ...now.current.settings, ...patch }
    now.current.settings = next
    setSettings(next)
    const save = async () => {
      clearTimeout(live.timer)
      live.dirty = null
      // One save at a time, so each knows the revision before it.
      live.chain = (live.chain || Promise.resolve()).then(async () => {
        try {
          live.saved = await saveBooth(live.saved, next)
          if (live.closed) return
          setOnline(true)
          if (live.saved.newer) {
            const s = boothSettings(live.saved.settings)
            setSettings(s)
            setMessage({ text: 'This was changed on another device. You now see that version.' })
            await sync(s.ids)
          }
        } catch { if (!live.closed) { setOnline(false); live.dirty = save } }
      })
      return live.chain
    }
    live.dirty = save
    live.save = () => live.dirty?.()
    clearTimeout(live.timer)
    live.timer = setTimeout(save, 600)
    if (photosChanged) sync(next.ids).catch(() => setOnline(false))
  }, [live, sync])

  const add = useCallback(rows => {
    const { settings: s } = now.current
    const locked = rows.filter(r => r.gallery_locked), have = new Set(s.ids)
    const fresh = rows.filter(r => !r.gallery_locked && !have.has(r.id)).map(r => r.id)
    const room = Math.max(0, MAX_PHOTOS - s.ids.length)
    const notes = [
      locked.length && `${locked.length === 1 ? 'One photo is' : `${locked.length} photos are`} in a locked gallery and can't go on a public screen.`,
      fresh.length > room && `There is room for ${MAX_PHOTOS} photos.`,
    ].filter(Boolean)
    setMessage(notes.length ? { text: notes.join(' ') } : null)
    if (fresh.length) change({ ids: [...s.ids, ...fresh.slice(0, room)] }, { photosChanged: true })
  }, [change])

  // Off the monitor at once. The photo stays in its gallery.
  const remove = useCallback(ids => {
    const was = now.current.settings.ids
    change({ ids: was.filter(id => !ids.includes(id)) })
    setMessage({
      text: ids.length === 1 ? 'Photo taken off.' : `${ids.length} photos taken off.`,
      undo: () => {
        // Back in the same places, next to anything added since.
        const have = now.current.settings.ids, back = was.filter(id => ids.includes(id) || have.includes(id))
        change({ ids: [...back, ...have.filter(id => !back.includes(id))] }, { photosChanged: true })
        setMessage(null)
      },
    })
  }, [change])

  // ── The monitor window ──
  useEffect(() => {
    const ch = boothChannel()
    channel.current = ch
    let last = 0
    ch.onmessage = ({ data }) => {
      if (data.type === 'state') {
        last = Date.now()
        setScreen({ at: data.at, seed: data.seed, paused: data.paused, full: data.full })
        if (data.shape) { setShape(data.shape); try { localStorage.setItem(SHAPE, data.shape) } catch { /* only for the next preview */ } }
        // Our click also counts for the window we opened with it.
        if (live.fill < Date.now()) live.fill = 0
        if (!data.full && live.fill && navigator.userActivation?.isActive) { live.fill = 0; fillWindow(win.current) }
      } else if (data.type === 'bye') { last = 0; setScreen(s => { if (s) setPos({ at: s.at, seed: s.seed }); return null }) }
    }
    ch.postMessage({ type: 'hello' })
    // A window that crashed can't say goodbye. Ask first: this page may have been asleep.
    const t = setInterval(() => {
      if (!last || Date.now() - last < 7000) return
      ch.postMessage({ type: 'hello' })
      setTimeout(() => { if (last && Date.now() - last > 7000) { last = 0; setScreen(null) } }, 1500)
    }, 3000)
    return () => { clearInterval(t); ch.close(); channel.current = null }
  }, [live])

  const start = useCallback(async () => {
    setMessage(null)
    // Only right after this click, and not on the screen with the controls.
    live.fill = window.screen.isExtended === false ? 0 : Date.now() + 6000
    const w = window.open('/tools/booth/screen', 'fv-booth-screen', 'popup,width=1200,height=700')
    if (!w) { setMessage({ bad: true, text: 'Your browser blocked the window. Allow pop-ups for FinalVault and press Start again.' }); return }
    win.current = w
    // Chrome can say where the second screen is, after asking once.
    if (!window.getScreenDetails) return
    try {
      const d = await window.getScreenDetails()
      const other = d.screens.find(s => s !== d.currentScreen)
      if (!other) return
      w.moveTo(other.availLeft, other.availTop)
      w.resizeTo(other.availWidth, other.availHeight)
    } catch { /* not allowed: the window can be dragged over */ }
  }, [live])

  const go = useCallback(to => (now.current.screen ? send({ type: 'go', at: to, seed: now.current.seed }) : setPos(p => ({ ...p, at: to }))), [send])
  const step = useCallback(by => {
    const { screen: s, slides: list, at: a } = now.current
    if (s) send({ type: 'step', by })
    else if (list.length) setPos(p => ({ ...p, at: (a + by + list.length) % list.length }))
  }, [send])

  const loading = settings ? settings.ids.filter(id => !kept.has(id) && !hidden.includes(id) && !failed.includes(id)).length : 0
  return {
    settings, info, kept, hidden, failed, online, loading, photos, slides, at, screen, shape, tall, message, setMessage,
    change, add, remove, go, step, start,
    pause: on => send({ type: 'pause', on }),
    stop: () => send({ type: 'stop' }),
    fill: () => (win.current && !win.current.closed ? fillWindow(win.current) : false),
    ownsWindow: !!win.current && !win.current.closed,
    retry: () => sync(now.current.settings.ids).catch(() => setOnline(false)),
  }
}

// Full screen needs a click in the window itself, unless the click is passed on.
function fillWindow(w) {
  if (!w || w.closed) return
  try { w.postMessage({ boothFull: true }, { targetOrigin: window.location.origin, delegate: 'fullscreen' }) } catch { /* the window has its own button */ }
}
