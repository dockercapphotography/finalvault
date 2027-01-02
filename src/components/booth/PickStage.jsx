import { useEffect, useState } from 'react'
import { look, Logo } from './BoothSlide.jsx'
import { arrange } from './arrange.js'
import './booth.css'

// What the customer sees while picking, drawn 1440 wide (810 on a monitor that
// is turned on its side) and scaled to fit. The monitor and the small preview
// in the controls use the same drawing. The text has the sign's colors; the
// photos are always on black. Nothing moves by itself: a photo that is turned
// off leaves its place empty, and every view keeps its parts where they are.

const W = 1440, TALL_W = 810, ZOOM = 2.6
const BIG = 4 // up to this many side by side use the whole file; more would fill up the memory
const LOW = 430 // height of the part with the code on a tall monitor

function Number({ n, size, family, wide }) {
  return <b style={{ position: 'absolute', left: 0, bottom: 0, minWidth: size, height: size, boxSizing: 'border-box', padding: `0 ${size / 6}px`, background: '#fff', color: '#000', fontFamily: family, fontStretch: wide ? '112%' : undefined, fontSize: size * 0.66, lineHeight: `${size}px`, textAlign: 'center', fontWeight: 900 }}>{n}</b>
}

// src: (photo, big) => url. The large picture replaces the small one when it is there.
function Frame({ photo, box, size, src, big, zoom, mark, dim, onZoom }) {
  const url = src(photo, big)
  // Puts the place that was clicked in the middle, as far as the photo goes.
  const aim = zoom && onZoom && (e => {
    const r = e.currentTarget.getBoundingClientRect()
    const to = (at, o) => Math.min(1, Math.max(0, (ZOOM * (o + (at - o) / ZOOM) - 0.5) / (ZOOM - 1)))
    onZoom({ x: to((e.clientX - r.left) / r.width, zoom.x), y: to((e.clientY - r.top) / r.height, zoom.y) })
  })
  return (
    <div data-photo={photo.n} onClick={aim || undefined} style={{ cursor: aim ? 'crosshair' : undefined, position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h, boxShadow: mark ? '0 0 0 4px #000, 0 0 0 9px #fff' : 'none', zIndex: mark ? 1 : 0 }}>
      <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: '#1a1a1a' }}>
        {url && <img src={url} alt={`Photo ${photo.n}`} draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', opacity: dim ? 0.35 : 1, filter: dim ? 'grayscale(1)' : 'none', transition: 'transform 250ms ease', transformOrigin: `${(zoom?.x ?? 0.5) * 100}% ${(zoom?.y ?? 0.5) * 100}%`, transform: zoom ? `scale(${ZOOM})` : 'none' }} />}
      </div>
      {size > 0 && <Number n={photo.n} size={size} family="inherit" wide />}
    </div>
  )
}

const shape = p => (p.w && p.h ? p.w / p.h : 2 / 3)

// off: their places stay empty.
function Group({ photos, area, sizes, off, ...rest }) {
  const boxes = arrange(photos.map(shape), area.w, area.h, sizes)
  return <div style={{ position: 'absolute', left: area.x, top: area.y, width: area.w, height: area.h }}>{photos.map((p, i) => boxes[i] && !off?.includes(p.id) && <Frame key={p.id} photo={p} box={boxes[i]} {...rest} />)}</div>
}

// The photos that are still in (or all, with turned-off ones gray), small and in one line, or more when there are
// many. Their size comes from how many there were, so it never changes.
function Strip({ pick, area, across, marked, src }) {
  const n = pick.photos.length, gap = 14
  const long = across ? area.w : area.h, deep = across ? area.h : area.w
  let best = null
  for (let lines = 1; lines <= n; lines++) {
    const along = Math.ceil(n / lines)
    const size = Math.min(125, (long - gap * (along - 1)) / along, (deep - gap * (lines - 1)) / lines)
    if (!best || size > best.size + 1) best = { size, along, lines }
  }
  const { size, along, lines } = best
  const side = (deep - lines * size - (lines - 1) * gap) / 2
  return (
    <div style={{ position: 'absolute', left: area.x, top: area.y, width: area.w, height: area.h }}>
      {pick.photos.filter(p => pick.hidden || !pick.off.includes(p.id)).map((p, i) => {
        const a = shape(p), w = a > 1 ? size : size * a, h = a > 1 ? size / a : size
        const far = (i % along) * (size + gap), off = side + Math.floor(i / along) * (size + gap)
        return <Frame key={p.id} photo={p} size={Math.max(18, size * 0.25)} src={src} mark={p.id === marked} dim={pick.off.includes(p.id)} box={{ x: (across ? far : off) + (size - w) / 2, y: (across ? off : far) + (size - h) / 2, w, h }} />
      })}
    </div>
  )
}

// Side by side, in the order of their numbers or of the places they took.
const sideBySide = pick => pick.view === 'some' && pick.set.map(id => pick.photos.find(p => p.id === id)).filter(Boolean)

// The photos with a place in the overview. One that came back, or is new, gets
// everything laid out again.
const laidOut = (pick, inn) => (inn.every(p => pick.laid.includes(p.id)) ? pick.photos.filter(p => pick.laid.includes(p.id)) : inn)

function Big({ n, size, face, off }) {
  return <div style={{ opacity: off ? 0.25 : 1, fontSize: String(n).length > 1 ? size * 0.72 : size, lineHeight: 0.8, whiteSpace: 'nowrap', ...face.big }}>{n}</div>
}

const yours = n => (n === 1 ? 'Your photo' : `Your ${n} photos`)
const ASK = 'Which ones do you like?'

// Their picks with the code to scan, and a thank you once the form is done.
function CodeWords({ pick, face, size, tall }) {
  const { big, k } = face
  const head = (text, by = 1) => <div style={{ fontSize: size * by * k, lineHeight: 1.02, ...big }}>{text}</div>
  if (pick.done) {
    const { number, name } = pick.done, say = { fontSize: size * 0.72, lineHeight: 1.2, fontWeight: 600, overflowWrap: 'anywhere' }
    return (
      <div data-testid="stage-done">
        {number ? <div style={tall && { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 30, marginBottom: size * 0.5 }}>
          <div style={{ minWidth: 0 }}><div style={say}>Thanks{name && `, ${name}`}!</div><div style={{ ...say, marginTop: size * 0.4 }}>You&rsquo;re order</div></div>
          <div style={tall ? { flex: 'none' } : { margin: `${size * 0.5}px 0 ${size * 0.8}px -4px` }}><Big n={number} size={size * 5 * k} face={face} /></div>
        </div>
          : <>{head('You’re all set')}<div style={{ ...say, margin: `${size * 0.4}px 0` }}>Thanks{name && `, ${name}`}!</div></>}
        <div style={{ fontSize: size * 0.58, lineHeight: 1.35, fontWeight: 500 }}>We&rsquo;ll email you when your {pick.photos.length === 1 ? 'photo is' : 'photos are'} ready.</div>
      </div>
    )
  }
  if (!pick.qr) return <div>{head('One moment')}<div style={{ fontSize: size * 0.56, lineHeight: 1.35, fontWeight: 500, marginTop: size * 0.4 }}>Your code is on its way.</div></div>
  return null
}

function Code({ pick, face, height: H, tall }) {
  const { big, k, f } = face
  const words = <CodeWords pick={pick} face={face} size={tall ? 50 : 44} tall={tall} />
  const show = !pick.done && pick.qr
  const typed = show && pick.typed && pick.code
  const letters = typed && <div style={{ fontSize: 84 * (f.family === 'Barlow Condensed' ? 1.15 : 1), lineHeight: 1, fontWeight: 900, letterSpacing: '0.06em' }} data-testid="stage-code">{pick.code}</div>
  const image = size => <div role="img" aria-label="Code to scan" className="fv-booth-code" style={{ width: size, height: size, flex: 'none' }} dangerouslySetInnerHTML={{ __html: pick.qr }} />
  const box = { position: 'absolute', boxSizing: 'border-box', background: '#fff', color: '#000', overflow: 'hidden', display: 'flex', flexDirection: 'column', justifyContent: 'center' }
  if (tall) {
    // Low and wide, so that the photos above get most of the screen.
    return (
      <div style={{ ...box, left: 0, top: H - LOW, width: TALL_W, height: LOW, padding: '0 40px' }}>
        {words}{show && <div style={{ display: 'flex', alignItems: 'center', gap: 40 }}>{image(350)}<div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 58 * k, lineHeight: 1, ...big }}>Scan to finish</div>{typed && <><div style={{ fontSize: 25, lineHeight: 1.3, fontWeight: 500, margin: '34px 0 10px' }}>Or enter this code on the order page</div>{letters}</>}</div></div>}
      </div>
    )
  }
  return (
    <div style={{ ...box, right: 0, top: 0, width: 430, height: H, padding: '36px 50px' }}>
      {words}{show && <><div style={{ fontSize: 46 * k, lineHeight: 1, ...big }}>Scan to finish</div><div style={{ margin: '28px 0' }}>{image(330)}</div>{typed && <><div style={{ fontSize: 24, lineHeight: 1.3, fontWeight: 500, marginBottom: 12 }}>Or enter this code on the order page</div>{letters}</>}</>}
    </div>
  )
}

function Wide({ pick, info, face, height: H, src, onZoom }) {
  const { s, big, k } = face
  const inn = pick.photos.filter(p => !pick.off.includes(p.id)), out = pick.photos.filter(p => pick.off.includes(p.id))
  const left = `${inn.length} ${inn.length === 1 ? 'photo' : 'photos'} left`, laid = laidOut(pick, inn)
  const column = (w, children) => <div style={{ position: 'absolute', left: 0, top: 0, width: w, height: H, boxSizing: 'border-box', padding: '40px 24px 40px 40px', background: s.block, color: s.block_ink, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}><Logo info={info} height={48} /><div style={{ marginTop: 'auto' }}>{children}</div></div>
  if (pick.view === 'code') {
    return (
      <>
        <div style={{ position: 'absolute', left: 0, top: 0, width: W - 430, height: 104, boxSizing: 'border-box', padding: '0 30px', background: s.block, color: s.block_ink, display: 'flex', alignItems: 'center', justifyContent: 'space-between', overflow: 'hidden' }}><div style={{ fontSize: 60 * k, lineHeight: 1, whiteSpace: 'nowrap', ...big }}>{yours(inn.length)}</div><Logo info={info} height={44} /></div>
        <Group photos={inn} area={{ x: 16, y: 120, w: W - 462, h: H - 136 }} size={inn.length > 12 ? 40 : 54} src={src} big={inn.length <= 2} />
        <Code pick={pick} face={face} height={H} />
      </>
    )
  }
  if (pick.view === 'all') {
    const low = pick.hidden ? 168 : 0
    return (
      <>
        {column(404, <><div style={{ fontSize: 62 * k, lineHeight: 0.97, ...big }}>{ASK}</div><div style={{ fontSize: 27, lineHeight: 1.3, fontWeight: 500, marginTop: 22 }}>Tell us the numbers.<br />{left}</div></>)}
        <Group photos={laid} off={pick.off} area={{ x: 420, y: 10, w: W - 430, h: H - 20 - low }} size={laid.length > 24 ? 40 : 58} src={src} big={laid.length <= 2} />
        {low > 0 && out.length > 0 && <div style={{ position: 'absolute', left: 430, top: H - 90, fontSize: 24, fontWeight: 600, width: 130 }}>Turned off</div>}
        {low > 0 && <Group photos={out} area={{ x: 580, y: H - 150, w: W - 600, h: 138 }} sizes={{ maxH: 138, left: true }} size={34} src={src} />}
        {!inn.length && <p style={{ position: 'absolute', left: 404, right: 0, top: H / 2 - 40, margin: 0, textAlign: 'center', fontSize: 32, fontWeight: 600 }}>No photos left</p>}
      </>
    )
  }
  const one = pick.photos.find(p => p.id === pick.at), some = sideBySide(pick), two = some?.length === 2
  if (two) {
    return (
      <>
        {column(232, <div style={{ display: 'flex', flexDirection: 'column', gap: 36 }}><Big n={some[0].n} off={pick.off.includes(some[0].id)} size={210 * k} face={face} /><div style={{ fontSize: 46, lineHeight: 1, fontWeight: 600 }}>or</div><Big n={some[1].n} off={pick.off.includes(some[1].id)} size={210 * k} face={face} /></div>)}
        {some.map((p, i) => <Group key={i} photos={[p]} off={pick.off} area={{ x: 232 + i * ((W - 222) / 2), y: 0, w: (W - 242) / 2, h: H }} size={84} src={src} big zoom={pick.zoom} onZoom={onZoom} />)}
      </>
    )
  }
  if (some?.length) return <Group photos={some} off={pick.off} area={{ x: 10, y: 10, w: W - 20, h: H - 20 }} size={72} src={src} big={some.length <= BIG} zoom={pick.zoom} onZoom={onZoom} />
  if (!one) return null
  // The same places for wide and tall photos, and as many small ones as needed.
  const strip = pick.photos.length > 14 ? 270 : 180
  return (
    <>
      {column(300, <><Big n={one.n} size={270 * k} face={face} /><div style={{ fontSize: 27, fontWeight: 500, marginTop: 26 }}>{pick.off.includes(one.id) ? 'Turned off' : left}</div></>)}
      <Group photos={[one]} area={{ x: 300, y: 0, w: W - 300 - strip, h: H }} size={0} src={src} big zoom={pick.zoom} onZoom={onZoom} />
      <Strip pick={pick} area={{ x: W - strip + 20, y: 24, w: strip - 40, h: H - 48 }} marked={one.id} src={src} />
    </>
  )
}

function Tall({ pick, info, face, height: H, src, onZoom }) {
  const { s, big, k } = face, w = TALL_W
  const inn = pick.photos.filter(p => !pick.off.includes(p.id)), out = pick.photos.filter(p => pick.off.includes(p.id))
  const left = `${inn.length} ${inn.length === 1 ? 'photo' : 'photos'} left`, laid = laidOut(pick, inn)
  const band = (top, h, children) => <div style={{ position: 'absolute', left: 0, top, width: w, height: h, boxSizing: 'border-box', padding: '0 40px', background: s.block, color: s.block_ink, display: 'flex', alignItems: 'center', overflow: 'hidden' }}>{children}</div>
  if (pick.view === 'code') {
    return (
      <>
        {band(0, 116, <><div style={{ flex: 1, fontSize: 64 * k, lineHeight: 1, whiteSpace: 'nowrap', ...big }}>{yours(inn.length)}</div><Logo info={info} height={40} /></>)}
        <Group photos={inn} area={{ x: 16, y: 130, w: w - 32, h: H - LOW - 146 }} size={inn.length > 12 ? 36 : 48} src={src} big={inn.length <= 2} />
        <Code pick={pick} face={face} height={H} tall />
      </>
    )
  }
  if (pick.view === 'all') {
    const low = pick.hidden ? 196 : 0
    return (
      <>
        {band(0, 300, <div><div style={{ fontSize: 86 * k, lineHeight: 0.94, ...big }}>{ASK}</div><div style={{ fontSize: 31, fontWeight: 500, marginTop: 22 }}>Tell us the numbers.</div></div>)}
        <Group photos={laid} off={pick.off} area={{ x: 20, y: 320, w: w - 40, h: H - 440 - low }} size={laid.length > 24 ? 40 : 58} src={src} big={laid.length <= 2} />
        {low > 0 && out.length > 0 && <div style={{ position: 'absolute', left: 40, top: H - 210, fontSize: 24, fontWeight: 600, width: 130 }}>Turned off</div>}
        {low > 0 && <Group photos={out} area={{ x: 180, y: H - 280, w: w - 200, h: 150 }} sizes={{ maxH: 150, left: true }} size={34} src={src} />}
        {!inn.length && <p style={{ position: 'absolute', left: 0, right: 0, top: H / 2, margin: 0, textAlign: 'center', fontSize: 34, fontWeight: 600 }}>No photos left</p>}
        {band(H - 104, 104, <><div style={{ flex: 1, minWidth: 0 }}><Logo info={info} height={46} /></div><div style={{ fontSize: 31, fontWeight: 600 }}>{left}</div></>)}
      </>
    )
  }
  const one = pick.photos.find(p => p.id === pick.at), some = sideBySide(pick), two = some?.length === 2
  if (two) {
    const h = (H - 10) / 2
    return some.map((p, i) => {
      // Next to a tall photo there is room for a large number.
      const wide = h * shape(p), room = w - wide > 210
      return (
        <div key={i} style={{ position: 'absolute', left: 0, top: i * (h + 10), width: w, height: h, background: room ? s.block : '#000', color: s.block_ink }}>
          <Group photos={[p]} off={pick.off} area={{ x: 0, y: 0, w: room ? wide : w, h }} size={room ? 0 : 84} src={src} big zoom={pick.zoom} onZoom={onZoom} />
          {room && <div style={{ position: 'absolute', left: wide, right: 0, top: 0, bottom: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Big n={p.n} off={pick.off.includes(p.id)} size={Math.min(330, (w - wide) * 0.95) * k} face={face} /></div>}
        </div>
      )
    })
  }
  if (some?.length) return <Group photos={some} off={pick.off} area={{ x: 10, y: 10, w: w - 20, h: H - 20 }} size={66} src={src} big={some.length <= BIG} zoom={pick.zoom} onZoom={onZoom} />
  if (!one) return null
  return (
    <>
      <Group photos={[one]} area={{ x: 0, y: 0, w, h: H - 225 }} size={0} src={src} big zoom={pick.zoom} onZoom={onZoom} />
      {band(H - 225, 225, <Big n={one.n} size={190 * k} face={face} />)}
      <Strip pick={pick} across area={{ x: 250, y: H - 205, w: w - 280, h: 185 }} marked={one.id} src={src} />
    </>
  )
}

export default function PickStage({ pick, info, width, height, src, onZoom }) {
  // A window that is nearly square looks best like a wide one.
  const tall = width / height < 0.72, w = tall ? TALL_W : W
  // A monitor of an odd shape gets black bars, as in the slideshow.
  const h = Math.min(w * 2.4, Math.max(w * 0.42, height * w / width)), scale = Math.min(width / w, height / h)
  const face = look(info)
  const View = tall ? Tall : Wide
  return (
    <div style={{ position: 'absolute', inset: 0, background: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: w * scale, height: h * scale, overflow: 'hidden', flex: 'none' }}>
        <div className="fv-booth-slide" data-view={pick.view} style={{ position: 'relative', width: w, height: h, transform: `scale(${scale})`, transformOrigin: '0 0', overflow: 'hidden', background: '#000', color: '#fff', fontFamily: face.family, textAlign: 'left' }}>
          <View pick={pick} info={info || {}} face={face} height={h} src={src} onZoom={onZoom} />
        </div>
      </div>
    </div>
  )
}

// On the monitor: the pictures come from the page with the controls, which
// reads them from Lightroom's folder. An old one stays until the new one is ready.
export function usePictures(pick, channel) {
  const [pics, setPics] = useState(() => ({ store: new Map(), asked: new Map(), n: 0 }))
  const [, draw] = useState(0)
  const large = pick && (pick.view === 'all' || pick.view === 'code' ? laidOut(pick, pick.photos.filter(p => !pick.off.includes(p.id))).length <= 2 : pick.view !== 'some' || pick.set.length <= BIG)
  useEffect(() => {
    if (!pick) {
      for (const p of pics.store.values()) URL.revokeObjectURL(p.url)
      if (pics.store.size) setPics({ store: new Map(), asked: new Map(), n: 0 })
      return undefined
    }
    const want = () => {
      const show = new Set(pick.view === 'all' || pick.view === 'code' ? pick.photos.filter(p => !pick.off.includes(p.id)).map(p => p.id) : pick.view === 'some' ? pick.set : [pick.at])
      const need = (p, big) => {
        const k = `${p.id}:${big}`, have = pics.store.get(k)
        if (have?.ver === p.ver || Date.now() - (pics.asked.get(k + p.ver) || 0) < 3000) return
        pics.asked.set(k + p.ver, Date.now())
        channel.current?.postMessage({ type: 'pickWant', id: p.id, ver: p.ver, big })
      }
      for (const p of pick.photos) need(p, false)
      if (large) for (const p of pick.photos) if (show.has(p.id)) need(p, true)
      // Only a few large ones at a time, or the memory fills up.
      for (const [k, v] of pics.store) if (v.big && !show.has(v.id)) { URL.revokeObjectURL(v.url); pics.store.delete(k); pics.asked.delete(k + v.ver) }
    }
    want()
    const t = setInterval(want, 1000)
    return () => clearInterval(t)
  }, [pick, pics, channel, large])
  const take = async ({ id, ver, big, blob }) => {
    if (!blob) return
    const url = URL.createObjectURL(blob), im = new Image()
    im.src = url
    try { await im.decode() } catch { URL.revokeObjectURL(url); return }
    const k = `${id}:${big}`, old = pics.store.get(k)
    pics.store.set(k, { id, ver, big, url })
    draw(n => n + 1)
    if (old) setTimeout(() => URL.revokeObjectURL(old.url), 1000)
  }
  // The large one, unless the small one is newer.
  const src = (p, big) => {
    const s = pics.store.get(`${p.id}:false`), b = big && pics.store.get(`${p.id}:true`)
    return (b && (b.ver === p.ver || s?.ver !== p.ver) ? b : s)?.url
  }
  return { take, src }
}
