import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Maximize } from 'lucide-react'
import BoothSlide, { useSignFont } from '../components/booth/BoothSlide.jsx'
import PickStage, { usePictures } from '../components/booth/PickStage.jsx'
import { boothSettings, buildSlides, keepPlace } from '../components/booth/show.js'
import { boothChannel, getShow } from '../components/booth/local.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'

// The monitor window (/tools/booth/screen). It runs the slideshow by itself,
// from what is kept in this browser, and needs neither internet nor the page
// with the controls: browsers slow down pages that are hidden behind another
// app, and the controls usually are. That page sends messages (see
// local.js) and is told what is on screen.
//
// While someone picks photos, those cover the slideshow, which waits.

const FADE = 800

function useSize() {
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight })
  useEffect(() => {
    const on = () => setSize({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return size
}

// The old slide stays until the new one is ready, then the new one fades in.
function Fading({ slide, ...rest }) {
  const [layers, setLayers] = useState([{ slide, key: 0, ready: false }])
  const count = useRef(0)
  const top = layers.at(-1)
  if (top.slide.key !== slide.key) {
    // Skipping quickly: leave out the ones that never got to show.
    const shown = layers.filter(l => l.ready).slice(-1)
    setLayers([...shown, { slide, key: ++count.current, ready: false }])
  }
  const ready = key => {
    setLayers(list => list.map(l => (l.key === key ? { ...l, ready: true } : l)))
    setTimeout(() => setLayers(list => (list.at(-1).key === key ? list.slice(-1) : list)), FADE + 100)
  }
  return layers.map(l => (
    <div key={l.key} data-slide={l.slide.kind} style={{ position: 'absolute', inset: 0, opacity: l.ready ? 1 : 0, transition: l.key ? `opacity ${FADE}ms ease` : 'none' }}>
      <BoothSlide slide={l.slide} {...rest} onReady={() => ready(l.key)} />
    </div>
  ))
}

export default function BoothShow() {
  const [show, setShow] = useState(undefined) // null: nothing kept here
  const [pos, setPos] = useState({ at: 0, seed: () => Math.floor(Math.random() * 1e9) })
  const [paused, setPaused] = useState(false)
  const [full, setFull] = useState(!!document.fullscreenElement)
  const [idle, setIdle] = useState(false)
  const [pick, setPick] = useState(null)
  const size = useSize()
  const channel = useRef(null)
  const now = useRef({})
  const pictures = usePictures(pick, channel)
  useDocumentTitle('Booth screen', { suffix: false })
  useSignFont(show?.info)

  if (typeof pos.seed === 'function') setPos({ at: 0, seed: pos.seed() })
  const tall = size.h > size.w, shape = size.w / size.h
  const settings = useMemo(() => boothSettings(show?.settings), [show])
  const slides = useMemo(
    () => (show ? buildSlides(show.photos, settings, pos.seed, show.info, tall) : []),
    [show, settings, pos.seed, tall])
  const at = Math.min(pos.at, Math.max(0, slides.length - 1))
  now.current = { slides, at, seed: pos.seed, paused, full, photos: show?.photos, tall, shape, pick, take: pictures.take }

  const tell = useCallback(() => {
    const { at: a, seed, paused: p, full: f, shape: s } = now.current
    channel.current?.postMessage({ type: 'state', at: a, seed, paused: p, full: f, shape: s })
  }, [])
  const step = useCallback(d => setPos(p => {
    const n = now.current.slides.length
    if (!n) return p
    const to = Math.min(p.at, n - 1) + d
    if (to >= n) return { at: 0, seed: p.seed + 1 } // a new round, in a new order
    return { ...p, at: to < 0 ? n - 1 : to }
  }), [])
  const fill = useCallback(() => { document.documentElement.requestFullscreen?.().catch(() => {}) }, [])

  const load = useCallback(async () => {
    const next = await getShow().catch(() => null)
    const before = now.current
    setShow(next || null)
    if (!next || !before.slides?.length) return
    const after = buildSlides(next.photos, boothSettings(next.settings), before.seed, next.info, before.tall)
    setPos(p => ({ ...p, at: keepPlace(before.slides, before.at, after) }))
  }, [])

  useEffect(() => {
    const ch = boothChannel()
    channel.current = ch
    let ending = null
    ch.onmessage = ({ data }) => {
      if (data.type === 'load') load()
      else if (data.type === 'go') setPos({ at: data.at, seed: data.seed })
      else if (data.type === 'step') step(data.by)
      else if (data.type === 'pause') setPaused(data.on)
      else if (data.type === 'stop') window.close()
      else if (data.type === 'hello') tell()
      else if (data.type === 'pick') { clearTimeout(ending); setPick(data.pick) }
      else if (data.type === 'pickPhoto') now.current.take(data)
      // The page with the controls may only be reloading: give it a moment.
      else if (data.type === 'pickEnd') { clearTimeout(ending); ending = setTimeout(() => setPick(null), data.later ? 6000 : 0) }
    }
    load()
    ch.postMessage({ type: 'pickHello' })
    const bye = () => ch.postMessage({ type: 'bye' })
    window.addEventListener('pagehide', bye)
    return () => { window.removeEventListener('pagehide', bye); clearTimeout(ending); bye(); ch.close(); channel.current = null }
  }, [load, step, tell])

  // Tells the controls after every change, and now and then that it is alive.
  useEffect(() => {
    tell()
    const t = setInterval(tell, 2000)
    return () => clearInterval(t)
  }, [tell, at, pos.seed, paused, full, show, shape])

  useEffect(() => {
    if (paused || pick || slides.length < 2) return undefined
    const t = setTimeout(() => step(1), (slides[at].kind === 'prices' ? Math.max(8, settings.seconds) : settings.seconds) * 1000)
    return () => clearTimeout(t)
  }, [paused, pick, slides, at, settings.seconds, step])

  useEffect(() => {
    const onFull = () => setFull(!!document.fullscreenElement)
    // The controls may pass on their click, which full screen needs.
    const onMessage = e => { if (e.origin === window.location.origin && e.data?.boothFull) fill() }
    const onKey = e => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (now.current.pick && e.key !== 'f') { // the controls decide what it does
        if (/^([0-9aoczhu ]|Arrow(Left|Right))$/i.test(e.key) || (e.shiftKey && /^Digit/.test(e.code))) { e.preventDefault(); channel.current?.postMessage({ type: 'pickKey', key: e.key, code: e.code, shiftKey: e.shiftKey, repeat: e.repeat }) }
        return
      }
      const act = { ArrowRight: () => step(1), ArrowLeft: () => step(-1), ' ': () => setPaused(p => !p), f: fill }[e.key]
      if (act) { e.preventDefault(); act() }
    }
    document.addEventListener('fullscreenchange', onFull)
    window.addEventListener('message', onMessage)
    window.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('fullscreenchange', onFull); window.removeEventListener('message', onMessage); window.removeEventListener('keydown', onKey) }
  }, [fill, step])

  // Keeps the monitor awake, and hides the pointer when nobody moves it.
  useEffect(() => {
    let lock = null, off = false, timer = null
    const wake = async () => {
      if (document.visibilityState !== 'visible') return
      try { const l = await navigator.wakeLock?.request('screen'); if (off) l?.release(); else lock = l } catch { /* not allowed: the Mac's own settings decide */ }
    }
    const moved = () => { setIdle(false); clearTimeout(timer); timer = setTimeout(() => setIdle(true), 2500) }
    wake(); moved()
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('mousemove', moved)
    return () => { off = true; lock?.release().catch(() => {}); clearTimeout(timer); document.removeEventListener('visibilitychange', wake); window.removeEventListener('mousemove', moved) }
  }, [])

  const slide = slides[at]
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#000', color: '#fff', overflow: 'hidden', cursor: idle ? 'none' : 'default' }} data-testid="booth-show">
      {slide && <Fading slide={slide} info={show.info} settings={settings} width={size.w} height={size.h} />}
      {pick && <div data-testid="booth-pick-show" style={{ position: 'absolute', inset: 0 }}><PickStage pick={pick} info={show?.info} width={size.w} height={size.h} src={pictures.src} /></div>}
      {show !== undefined && !slide && !pick && (
        <p style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: 0, padding: 40, textAlign: 'center', fontSize: 28 }}>Add photos on the Booth screen page, and they show up here.</p>
      )}
      {!full && !idle && (
        <button type="button" onClick={fill} data-testid="booth-fill" className="inline-flex items-center gap-2 font-semibold"
          style={{ position: 'absolute', right: 24, bottom: 24, height: 52, padding: '0 22px', borderRadius: 10, border: 'none', background: '#6366f1', color: '#fff', fontSize: 17, cursor: 'pointer', boxShadow: '0 2px 12px rgba(0,0,0,0.5)' }}>
          <Maximize size={20} />Fill the screen
        </button>
      )}
    </div>
  )
}
