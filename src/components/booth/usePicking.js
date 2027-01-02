import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { boothChannel, getPick, putPick } from './local.js'
import { allowed, canPick, chooseFolder, mark, readJson, readPhoto, sameLook, shrinkPhoto } from './lightroom.js'
import * as people from './people.js'
import { useCodes } from './useCodes.js'

// Everything behind "Pick photos": reading new photos from Lightroom's folder,
// who is who, the picking itself, and what the monitor shows while it goes on.

const SMALL = 900 // long edge in the overviews; one large photo uses the whole file
const SILENT = 20 // seconds without a word from Lightroom
const STUCK = 90

const middle = list => { const s = [...list].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null }

// setup: { session, form, free, extra, studio }: what a customer's code leads to.
// Without a session there are no codes.
export function usePicking(userId, screen, setup) {
  const [link, setLink] = useState(canPick() ? 'loading' : 'unsupported') // loading, none, ask, other, on
  const [error, setError] = useState(null)
  const [photos, setPhotos] = useState([]) // what Lightroom sent, with the small picture and its shape
  const [waiting, setWaiting] = useState([]) // photos Lightroom still has to deliver
  const [silent, setSilent] = useState(false)
  const [unread, setUnread] = useState(false) // the folder can't be read
  const [stuck, setStuck] = useState([])
  const [state, setState] = useState(null)
  const [unsaved, setUnsaved] = useState(false)
  const [lostScreen, setLostScreen] = useState(false)
  const [numbers, setNumbers] = useState({ quick: null, copy: null, change: null })
  const live = useRef({ dir: null, pics: new Map(), seq: null, run: null, since: new Map(), times: { quick: {}, copy: {}, change: {} }, asked: '' }).current
  const now = useRef({})
  const channel = useRef(null)
  now.current = { ...now.current, photos, state, link, screen, setup }

  // ── The folder ──
  const connect = useCallback(async dir => {
    live.dir = dir
    live.seq = null
    setUnread(false)
    setError(null)
    setLink('on')
  }, [live])

  useEffect(() => {
    if (!canPick()) return undefined
    let gone = false, release = null
    const open = async () => {
      const saved = await getPick('folder').catch(() => null)
      if (gone) return
      if (!saved || saved.userId !== userId) return setLink('none')
      live.dir = saved.dir
      if (await allowed(saved.dir).catch(() => false)) { if (!gone) connect(saved.dir) } else if (!gone) setLink('ask')
    }
    // One tab at a time: two would both answer the monitor and ask Lightroom.
    if (navigator.locks) {
      const abort = new AbortController()
      const wait = setTimeout(() => { if (!gone) setLink('other') }, 1500)
      navigator.locks.request('fv-booth-pick', { signal: abort.signal }, () => { clearTimeout(wait); if (gone) return undefined; open(); return new Promise(ok => { release = ok }) }).catch(() => {})
      return () => { gone = true; clearTimeout(wait); abort.abort(); release?.() }
    }
    open()
    return () => { gone = true }
  }, [userId, live, connect])

  const choose = useCallback(async () => {
    setError(null)
    try {
      const dir = await chooseFolder()
      try { await readJson(dir, 'status.json') } catch { setError('That isn’t the folder Lightroom sends photos to. Start the plug-in first: it makes the folder FinalVault Booth in Pictures. Then choose that one.'); return }
      await putPick('folder', { userId, dir }).catch(() => {}) // without it, we ask again next time
      connect(dir)
    } catch (e) { if (e.name !== 'AbortError') setError(e.message) }
  }, [userId, connect])
  const resume = useCallback(async () => {
    try { if (await allowed(live.dir, true)) connect(live.dir) } catch { setLink('none') }
  }, [live, connect])

  // Requests to the plug-in. If one can't be written, the next beat says why.
  const ask = useCallback((kind, ids) => (live.dir && ids.length ? mark(live.dir, kind, ids).then(() => true, () => { setUnread(true); return false }) : Promise.resolve(false)), [live])

  // ── Who is who, kept in this browser ──
  const update = useCallback(work => {
    const before = now.current.state
    if (!before) return
    const next = work(before)
    if (next === before) return
    now.current.state = next
    setState(next)
    putPick('people', { userId, state: next }).then(() => setUnsaved(false), () => setUnsaved(true))
  }, [userId])

  // ── New pictures ──
  const publish = useCallback(() => {
    setPhotos(live.index.map(p => ({ ...p, ...live.pics.get(p.id)?.shown })))
  }, [live])

  const load = useCallback(async () => {
    if (live.loading) return
    live.loading = true
    try {
      for (;;) {
        const todo = live.index.filter(p => p.file && live.pics.get(p.id)?.file !== p.file && live.pics.get(p.id)?.bad !== p.file)
        if (!todo.length) break
        // First the person on screen, then the newest.
        const { state: s } = now.current
        const p = todo.find(x => s?.draft && s.who[x.id] === s.draft.person) || todo.at(-1)
        const old = live.pics.get(p.id)
        try {
          const made = await shrinkPhoto(await readPhoto(live.dir, p.file), SMALL)
          const changed = old?.look && !sameLook(old.look, made.look)
          if (p.version > 0 && old?.look) {
            if (changed) live.times.change[p.id] = p.quick ? p.quickSeconds : p.seconds
            // Lightroom handed out the picture from before the change.
            else if (p.quick) ask('stale', [p.id])
          } else if (p.quick) live.times.quick[p.id] ??= p.quickSeconds
          if (p.version === 1 && !p.quick) live.times.copy[p.id] = p.seconds
          if (old?.shown) setTimeout(() => URL.revokeObjectURL(old.shown.url), 3000) // still on screen for a moment
          live.pics.set(p.id, { file: p.file, look: made.look, small: made.blob, shown: { url: URL.createObjectURL(made.blob), w: made.w, h: made.h, ver: p.file } })
        } catch {
          // Gone already, because there is a newer one. Or not a picture: don't try that file again.
          const fresh = await readJson(live.dir, 'index.json').catch(() => null)
          if (!fresh) break
          if (fresh.photos.find(x => x.id === p.id)?.file === p.file) live.pics.set(p.id, { ...old, bad: p.file })
          live.index = fresh.photos
        }
        publish()
      }
    } finally {
      live.loading = false
      const t = live.times, changes = Object.values(t.change)
      setNumbers({ quick: middle(Object.values(t.quick)), copy: middle(Object.values(t.copy)), change: changes.length ? [Math.min(...changes), Math.max(...changes)] : null })
    }
  }, [live, ask, publish])

  // ── The beat ──
  const beat = useCallback(async () => {
    if (live.beating || !live.dir) return
    live.beating = true
    try {
      const s = await readJson(live.dir, 'status.json')
      live.fails = 0
      setUnread(false)
      if (s.run !== live.run) { // opened, or Lightroom started over
        const saved = now.current.state?.run === s.run ? null : await getPick('people').catch(() => null)
        for (const p of live.pics.values()) if (p.shown) URL.revokeObjectURL(p.shown.url)
        Object.assign(live, { run: s.run, seq: null, index: [], times: { quick: {}, copy: {}, change: {} } })
        live.pics.clear()
        live.since.clear()
        setPhotos([])
        const next = saved?.userId === userId && saved.state.run === s.run ? saved.state : people.emptyState(s.run)
        // Saved before several photos could be side by side.
        if (next.draft && !next.draft.set) next.draft = { ...next.draft, view: 'all', set: [], undo: null }
        now.current.state = next
        setState(next)
      }
      if (s.seq !== live.seq) {
        const index = await readJson(live.dir, 'index.json')
        live.index = index.photos
        live.seq = index.seq
        const { state: st } = now.current
        if (live.index.some(p => !st.who[p.id] && !st.pending.includes(p.id))) update(x => people.arrive(x, live.index))
        publish()
        load()
      }
      const t = Date.now() / 1000, late = s.waiting || []
      for (const id of late) if (!live.since.has(id)) live.since.set(id, t)
      for (const id of live.since.keys()) if (!late.includes(id)) live.since.delete(id)
      setWaiting(list => (list.join() === late.join() ? list : late))
      setStuck(list => { const ids = [...live.since].filter(([, from]) => t - from > STUCK).map(([id]) => id); return ids.join() === list.join() ? list : ids })
      setSilent(!s.on || t - s.time > SILENT)
      live.heard = s.time
    } catch (e) {
      // Once can be a file that was just being written.
      live.fails = (live.fails || 0) + 1
      if (e.name === 'NotAllowedError') setLink('ask')
      else if (live.fails > 8) setUnread(true)
    } finally { live.beating = false }
  }, [live, userId, update, load, publish])

  useEffect(() => {
    if (link !== 'on') return undefined
    const worker = new Worker(new URL('./tick.worker.js', import.meta.url), { type: 'module' })
    worker.onmessage = beat
    // If the worker can't start, a slower beat is better than none.
    worker.onerror = () => { live.timer ||= setInterval(beat, 1000) }
    beat()
    return () => { worker.terminate(); clearInterval(live.timer); live.timer = null }
  }, [link, live, beat])

  useEffect(() => () => { for (const p of live.pics.values()) if (p.shown) URL.revokeObjectURL(p.shown.url) }, [live])

  // ── Picking ──
  const draft = state?.draft || null
  const draftPhotos = useMemo(() => (draft ? people.photosOf(state, photos, draft.person) : []), [state, photos, draft])
  const ids = useMemo(() => draftPhotos.map(p => p.id), [draftPhotos])
  const edit = useCallback(work => update(s => {
    if (!s.draft) return s
    const d = work(s.draft, people.photosOf(s, now.current.photos, s.draft.person).map(p => p.id))
    return d === s.draft ? s : { ...s, draft: d }
  }), [update])

  const begin = useCallback((person, look) => update(s => people.beginPick(s, now.current.photos, person, look)), [update])
  const finish = useCallback(keep => {
    const before = now.current.state, { draft: d } = before
    if (!d) return
    const list = now.current.photos
    update(s => people.endPick(s, list, keep && !d.look, Date.now() / 1000, !!now.current.setup?.session))
    if (!keep || d.look) return
    // A flag asked for a moment ago may not be in Lightroom's list yet, so the
    // picks from before count too.
    const mine = people.photosOf(before, list, d.person), chosen = id => !d.off.includes(id)
    const was = before.people.find(p => p.id === d.person).picks?.ids || []
    ask('flag', mine.filter(p => chosen(p.id) && !(p.flag && was.includes(p.id))).map(p => p.id))
    ask('unflag', mine.filter(p => !chosen(p.id) && (p.flag || was.includes(p.id))).map(p => p.id))
  }, [update, ask])
  const move = useCallback((which, to) => {
    const was = new Set(now.current.state.people.flatMap(p => p.picks?.ids || []))
    update(s => people.move(s, now.current.photos, which, to))
    ask('unflag', now.current.photos.filter(p => which.includes(p.id) && (p.flag || was.has(p.id))).map(p => p.id))
  }, [update, ask])

  const key = useCallback(e => {
    const s = now.current.state
    if (!s?.draft) return false
    if (/^[0-9]$/.test(e.key)) { // two digits typed quickly are one number
      const n = people.photosOf(s, now.current.photos, s.draft.person).length
      const two = Number(`${live.typed?.text || ''}${e.key}`), quick = Date.now() - (live.typed?.at || 0) < (s.draft.view === 'some' ? 600 : 900)
      const number = quick && two >= 10 && two <= n ? two : Number(e.key)
      const { view, set, at } = number >= 10 ? live.typed.before : s.draft // without what the first digit did
      live.typed = { text: String(number), at: Date.now(), before: { view, set, at } }
      if (number >= 1 && number <= n) edit((d, all) => people.show({ ...d, view, set, at }, all, all[number - 1]))
      return true
    }
    const act = {
      ArrowLeft: () => edit((d, all) => people.step(d, all, -1)), ArrowRight: () => edit((d, all) => people.step(d, all, 1)),
      ' ': () => edit((d, all) => people.flip(d, all)),
      a: () => edit((d, all) => people.setView(d, all, 'all')), o: () => edit((d, all) => people.setView(d, all, 'one')), c: () => edit(people.toggleCompare),
      z: () => edit(people.zoom),
      h: () => edit(d => ({ ...d, hidden: !d.hidden })),
      u: () => edit(people.undo),
    }[e.key.length === 1 ? e.key.toLowerCase() : e.key]
    if (!act) return false
    if (!e.repeat || e.key.startsWith('Arrow')) act()
    return true
  }, [edit, live])

  // Lightroom makes the copy of what is on the monitor first. "-": not picking.
  const shownIds = !draft ? [] : draft.view === 'all' || (draft.view === 'some' && !draft.set.length) ? ids.filter(id => !draft.off.includes(id)) : draft.view === 'one' ? [draft.at] : [draft.at, ...draft.set]
  const order = link === 'on' && state ? (draft ? [...new Set([...shownIds, ...ids])].join() : '-') : null
  useEffect(() => {
    if (order === null || order === live.asked) return undefined
    const t = setTimeout(() => { live.asked = order; ask('first', order.split(',').filter(Boolean)) }, draft ? 250 : 0)
    return () => clearTimeout(t)
  }, [order, draft, ask, live])

  // ── Codes ──
  const codes = useCodes({ live, now, update, ask, setup, on: link === 'on' })
  const showing = !draft && state?.showing ? state.people.find(p => p.id === state.showing) : null
  const setShowing = useCallback(person => update(s => ({ ...s, showing: person })), [update])
  // They are done: thank them for a moment, then the slideshow comes back.
  const thanked = showing?.code?.done && showing.id
  useEffect(() => {
    if (!thanked) return undefined
    const t = setTimeout(() => update(s => (s.showing === thanked ? { ...s, showing: null } : s)), 12000)
    return () => clearTimeout(t)
  }, [thanked, update])
  const qr = showing ? codes.draw(showing.code?.token) : null

  // ── The monitor ──
  // It gets the numbers and the layout, and asks for the pictures it lacks.
  const picture = useMemo(() => {
    if (showing) {
      const list = people.photosOf(state, photos, showing.id).map((p, i) => ({ id: p.id, n: i + 1, ver: p.ver, w: p.w, h: p.h })).filter(p => p.ver && showing.picks?.ids.includes(p.id))
      const { code, done, sent, want } = showing.code || {}
      const ready = sent === want
      return { view: 'code', photos: list, off: [], laid: list.map(p => p.id), code: ready ? code : null, qr: ready ? qr : null, typed: !!setup?.typed, done: done ? { number: done.number, name: (done.name || '').trim().split(/\s+/)[0] } : null }
    }
    if (!draft) return null
    // Comparing starts with one photo, or with none: then all of them are still there.
    const { set } = draft, few = draft.view === 'some' && set.length < 2
    return {
      view: few ? (set.length ? 'one' : 'all') : draft.view, laid: draft.laid || [], at: few && set.length ? set[0] : draft.at, set, hidden: draft.hidden, zoom: draft.zoom, off: draft.off,
      photos: draftPhotos.map((p, i) => ({ id: p.id, n: i + 1, ver: p.ver, w: p.w, h: p.h })).filter(p => p.ver),
    }
  }, [draft, draftPhotos, showing, state, photos, qr, setup?.typed])
  now.current.picture = picture
  const tell = useCallback(() => {
    const { picture: p } = now.current
    channel.current?.postMessage(p ? { type: 'pick', pick: p } : { type: 'pickEnd' })
  }, [])
  useEffect(() => { tell() }, [picture, tell])
  useEffect(() => {
    const ch = boothChannel()
    channel.current = ch
    ch.onmessage = async ({ data }) => {
      if (data.type === 'pickHello') { if (now.current.picture) tell() }
      else if (data.type === 'pickKey') key(data)
      else if (data.type === 'pickWant') {
        const pic = live.pics.get(data.id)
        if (!pic || pic.file !== data.ver) return
        const blob = data.big ? await readPhoto(live.dir, data.ver).catch(() => null) : pic.small
        // Not there anymore: a newer one is on its way.
        ch.postMessage({ type: 'pickPhoto', id: data.id, ver: data.ver, big: data.big, blob })
      }
    }
    const bye = () => ch.postMessage({ type: 'pickEnd', later: true })
    window.addEventListener('pagehide', bye)
    return () => { window.removeEventListener('pagehide', bye); bye(); ch.close(); channel.current = null }
  }, [live, key, tell])

  // The monitor window went away in the middle of picking.
  const had = useRef(false)
  const picking = !!draft || !!showing, open = !!screen
  useEffect(() => {
    if (!picking || open) setLostScreen(false)
    if (picking && had.current && !open) setLostScreen(true)
    had.current = open
  }, [open, picking])

  // ── What the photographer should know ──
  const numberOf = useCallback(id => {
    const person = state?.who[id]
    return person ? people.photosOf(state, photos, person).findIndex(p => p.id === id) + 1 : 0
  }, [state, photos])
  const problems = useMemo(() => {
    if (link !== 'on') return []
    const list = []
    if (unread) list.push({ id: 'folder', title: 'The photo folder can’t be read', text: 'It may have been moved or renamed. Start the plug-in in Lightroom again, or choose the folder once more.', action: 'choose', label: 'Choose the folder' })
    else if (silent) list.push({ id: 'silent', title: 'Lightroom isn’t sending photos', text: 'In Lightroom, choose File, Plug-in Extras, Start sending new photos. Then choose Go on, so nothing is lost.' })
    for (const p of photos.filter(x => x.error)) {
      const person = state?.people.find(x => x.id === state.who[p.id])
      list.push({ id: `copy:${p.id}:${p.version}`, photo: p.id, person: person?.id, title: `Lightroom couldn’t copy number ${numberOf(p.id)}${person ? ` of ${people.called(person)}` : ''}`, text: `${p.name}. ${p.file ? 'It can still be picked, but shows an earlier or smaller version.' : 'It can’t be shown yet.'}`, action: 'again', label: 'Try again' })
    }
    const long = stuck.filter(id => photos.some(p => p.id === id && !p.error))
    if (!silent && !unread && long.length) list.push({ id: 'stuck', title: long.length === 1 ? 'One photo is taking very long' : `${long.length} photos are taking very long`, text: 'Lightroom may be busy, or may be showing a message that needs an answer. Have a look there.' })
    if (lostScreen) list.push({ id: 'screen', title: 'The monitor window was closed', text: 'The customer can’t see the photos now.', action: 'screen', label: 'Open it again' })
    if (codes.trouble && state?.people.some(p => p.code && p.code.want !== p.code.sent && !p.code.done)) {
      list.push(codes.trouble === 'offline' ? { id: 'code-offline', title: 'No connection for the code', text: 'The picks are saved here. The code shows up on the monitor once you’re online.' }
        : { id: 'code', title: 'The code couldn’t be made', text: `${codes.trouble} Check the setup of your codes.`, action: 'event', label: 'Set up codes' })
    }
    if (unsaved) list.push({ id: 'unsaved', title: 'This browser isn’t saving the picks', text: 'They would be gone if this page is closed. Private windows and a full disk can cause it. The flags in Lightroom are not affected.' })
    return list
  }, [link, unread, silent, photos, state, stuck, lostScreen, unsaved, numberOf, codes.trouble])

  return {
    codes, showing, showCode: setShowing, hideCode: () => setShowing(null),
    link, error, choose, resume, state, photos, draft, draftPhotos, picture, waiting, silent, heard: () => live.heard, problems, numbers, key,
    photosOf: person => people.photosOf(state, photos, person),
    begin, finish, move, edit,
    show: id => edit((d, all) => people.show(d, all, id)),
    add: id => edit((d, all) => people.add(d, all, id)),
    step: by => edit((d, all) => people.step(d, all, by)),
    flip: id => edit((d, all) => people.flip(d, all, id)),
    view: v => edit((d, all) => people.setView(d, all, v)),
    closeGaps: () => edit(people.closeGaps),
    undo: () => edit(people.undo),
    zoom: () => edit(people.zoom),
    nextPerson: () => update(s => ({ ...s, next: !s.next })),
    again: id => ask('again', [id]),
  }
}
