import { useEffect, useState } from 'react'
import { price } from '../../utils/orderApi.js'
import { SIGN_FONTS, signStyle } from '../orders/signStyle.js'
import { signFont } from '../orders/sign.js'
import { getPhoto } from './local.js'
import './booth.css'

// One screen of the booth slideshow, drawn 1440 wide (810 on a monitor that
// is turned on its side) and scaled to fit. The monitor and the small preview
// in the controls use the same drawing.

const W = 1440, TALL_W = 810
const SIDE = 388, FOOT = 176

// Object URLs for the photos of a slide, loaded and decoded before use.
function usePhotos(slide) {
  const [photos, setPhotos] = useState(null)
  useEffect(() => {
    let gone = false
    const made = []
    const url = blob => { const u = URL.createObjectURL(blob); made.push(u); return u }
    Promise.all(slide.ids.map(async id => {
      const p = await getPhoto(id)
      if (!p || gone) return null
      const full = url(p.full)
      const im = new Image()
      im.src = full
      await im.decode().catch(() => {})
      return { id, w: p.w, h: p.h, full, blur: url(p.blur) }
    })).then(list => { if (!gone) setPhotos(list) }).catch(() => { if (!gone) setPhotos([]) })
    return () => { gone = true; made.forEach(u => URL.revokeObjectURL(u)) }
  }, [slide])
  return photos
}

export function look(info) {
  const s = signStyle(info?.style), f = SIGN_FONTS[s.font]
  return {
    s, f,
    family: `"${f.family}", Arial, sans-serif`,
    big: { fontWeight: 900, ...(f.wide ? { fontStretch: '118%', letterSpacing: '-0.04em' } : { letterSpacing: '-0.01em' }) },
    k: f.family === 'Barlow Condensed' ? 1.18 : 1, // narrow letters can be larger
  }
}

// Long words and headlines get smaller instead of falling off the edge.
const fit = (text, size, room) => Math.min(size, size * Math.sqrt(room / Math.max(room, text.length)))
const longest = text => Math.max(...text.split(/\s+/).map(w => w.length))

function Code({ info, size }) {
  return <div role="img" aria-label="Order code" style={{ width: size, height: size, flex: 'none', background: '#fff', padding: size * 0.07, boxSizing: 'border-box' }} dangerouslySetInnerHTML={{ __html: info.code }} className="fv-booth-code" />
}

export function Logo({ info, height }) {
  if (info.logo) return <img src={info.logo} alt="" style={{ height, maxWidth: '100%', objectFit: 'contain', objectPosition: 'left', display: 'block' }} />
  return <div style={{ fontSize: height * 0.5, lineHeight: 1.15, fontWeight: 800 }}>{info.studio}</div>
}

function Side({ info, title, note }) {
  const { s, big, k } = look(info)
  const size = Math.min(fit(title, 54, 18), 54 * 9 / Math.max(9, longest(title))) * k
  return (
    <div style={{ width: SIDE, flex: 'none', boxSizing: 'border-box', padding: '44px 40px 40px', background: s.block, color: s.block_ink, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <Logo info={info} height={54} />
      <div style={{ marginTop: 'auto', fontSize: size, lineHeight: 1, overflowWrap: 'anywhere', ...big }}>{title}</div>
      <div style={{ marginTop: 28 }}><Code info={info} size={286} /></div>
      <div style={{ fontSize: 25, lineHeight: '32px', fontWeight: 600, marginTop: 20 }}>{note}</div>
    </div>
  )
}

function Foot({ info, title }) {
  const { s, big, k } = look(info)
  return (
    <div style={{ height: FOOT, flex: 'none', boxSizing: 'border-box', background: s.block, color: s.block_ink, display: 'flex', alignItems: 'center', gap: 32, padding: '0 44px' }}>
      <Code info={info} size={152} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: fit(title, 50, 26) * k, lineHeight: 1.08, ...big }}>{title}</div>
        <div style={{ fontSize: 25, fontWeight: 600, marginTop: 4 }}>Scan to order, or ask us</div>
      </div>
      <div style={{ maxWidth: 380 }}><Logo info={info} height={58} /></div>
    </div>
  )
}

// The code in the place of a photo.
function Cell({ info, title, size, text, note, logo }) {
  const { s, big, k } = look(info)
  return (
    <div style={{ background: s.block, color: s.block_ink, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: size * 0.076, textAlign: 'center', padding: '0 14px', overflow: 'hidden' }}>
      <div style={{ fontSize: Math.min(fit(title, text, 16), text * 9 / Math.max(9, longest(title))) * k, lineHeight: 1.04, overflowWrap: 'anywhere', ...big }}>{title}</div>
      <Code info={info} size={size} />
      <div style={{ fontSize: note, fontWeight: 600 }}>Scan to order, or ask us</div>
      {logo && <div style={{ marginTop: 12 }}><Logo info={info} height={44} /></div>}
    </div>
  )
}

// Fills its box. Faces are usually in the upper part, so that part stays.
const Photo = ({ photo, style }) => <div style={{ overflow: 'hidden', minWidth: 0, minHeight: 0, background: '#000', ...style }}>{photo && <img src={photo.full} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 18%', display: 'block' }} />}</div>

// One photo: it fills the space when little is lost, and is otherwise shown
// whole in front of a blurred copy of itself.
function Single({ photo, room, tall }) {
  if (!photo) return <div style={{ flex: 1 }} />
  const shape = photo.w / photo.h
  const fills = tall ? shape / room > 0.8 && shape / room < 1.25 : shape > 1 && shape / room < 1.45
  if (fills) return <Photo photo={photo} style={{ flex: 1 }} />
  return (
    <div style={{ flex: 1, minWidth: 0, position: 'relative', overflow: 'hidden', background: '#000' }}>
      <img src={photo.blur} alt="" style={{ position: 'absolute', inset: '-4%', width: '108%', maxWidth: 'none', height: '108%', objectFit: 'cover', opacity: 0.45 }} />
      <img src={photo.full} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }} />
    </div>
  )
}

const ways = info => {
  const list = info.methods.length > 1 ? `${info.methods.slice(0, -1).join(', ')} or ${info.methods.at(-1)}` : info.methods[0]
  return [signStyle(info.style).pay && list && `Pay with ${list}.`, info.tips && 'Tips welcome.'].filter(Boolean).join(' ')
}

function Price({ item, info, many }) {
  const { s, big, k } = look(info)
  return (
    <div style={{ flex: 1, maxHeight: 190, display: 'flex', alignItems: 'center', gap: 28, borderTop: `5px solid ${s.ink}` }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: (fit(item.name, 48, 22) - many * 4) * k, lineHeight: 1.08, fontWeight: 800 }}>{item.name}</div>
        {s.blurbs && item.blurb && <div style={{ fontSize: (27 - many * 2) * k, lineHeight: 1.25, marginTop: 4, maxHeight: '2.5em', overflow: 'hidden' }}>{item.blurb}</div>}
      </div>
      <div style={{ fontSize: (84 - many * 10) * k, lineHeight: 1, ...big }}>{price(item.price)}</div>
    </div>
  )
}

function Prices({ info }) {
  const { s, big, k } = look(info)
  const items = info.items.slice(0, 6), many = Math.max(0, items.length - 3)
  return (
    <>
      <div style={{ flex: 1, minWidth: 0, boxSizing: 'border-box', padding: '48px 56px 32px', background: s.bg, color: s.ink, display: 'flex', flexDirection: 'column' }}>
        <div style={{ fontSize: fit(info.title, 88, 15) * k, lineHeight: 1, marginBottom: 36, ...big }}>{info.title}</div>
        {items.map((item, i) => <Price key={i} item={item} info={info} many={many} />)}
      </div>
      <Side info={info} title="Scan to order" note={ways(info)} />
    </>
  )
}

// ── On a monitor turned on its side ──

// The code under the photos.
function Band({ info, title }) {
  const { s, big, k } = look(info)
  const size = Math.min(fit(title, 54, 18), 54 * 10 / Math.max(10, longest(title))) * k
  return (
    <div style={{ height: 294, flex: 'none', boxSizing: 'border-box', background: s.block, color: s.block_ink, display: 'flex', alignItems: 'center', gap: 36, padding: '0 40px', overflow: 'hidden' }}>
      <Code info={info} size={214} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: size, lineHeight: 1, overflowWrap: 'anywhere', ...big }}>{title}</div>
        <div style={{ fontSize: 25, lineHeight: '32px', fontWeight: 600, margin: '12px 0 22px' }}>Scan to order, or ask us</div>
        <Logo info={info} height={38} />
      </div>
    </div>
  )
}

// The same as a poster, under two photos.
function Poster({ info, title }) {
  const { s, big, k } = look(info)
  const size = Math.min(fit(title, 94, 18), 94 * 10 / Math.max(10, longest(title))) * k
  return (
    <div style={{ height: 630, flex: 'none', boxSizing: 'border-box', background: s.block, color: s.block_ink, padding: '46px 48px 48px', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div style={{ fontSize: size, lineHeight: 0.97, overflowWrap: 'anywhere', ...big }}>{title}</div>
      <div style={{ marginTop: 'auto', display: 'flex', gap: 40 }}>
        <Code info={info} size={290} />
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div style={{ fontSize: 34, lineHeight: '42px', fontWeight: 600 }}>Scan to order, or ask us</div>
          <Logo info={info} height={56} />
        </div>
      </div>
    </div>
  )
}

function TallPrices({ info }) {
  const { s, big, k } = look(info)
  const items = info.items.slice(0, 6), many = Math.max(0, items.length - 3)
  const title = many > 1 ? fit(info.title, 72, 14) : Math.min(fit(info.title, many ? 104 : 136, 16), 136 * 7 / Math.max(7, longest(info.title)))
  return (
    <>
      <div style={{ flex: 1, minHeight: 0, boxSizing: 'border-box', padding: '56px 48px 12px', background: s.bg, color: s.ink, display: 'flex', flexDirection: 'column' }}>
        <div style={{ fontSize: title * k, lineHeight: 0.9, margin: '0 0 36px -4px', ...big }}>{info.title}</div>
        {items.map((item, i) => <Price key={i} item={item} info={info} many={many} />)}
      </div>
      <div style={{ height: many > 1 ? 430 : 500, flex: 'none', boxSizing: 'border-box', background: s.block, color: s.block_ink, padding: '0 48px', display: 'flex', alignItems: 'center', gap: 42 }}>
        <Code info={info} size={many > 1 ? 330 : 388} />
        <div style={{ flex: 1, minWidth: 0, height: many > 1 ? 330 : 388, display: 'flex', flexDirection: 'column' }}>
          <div style={{ fontSize: 56 * k, lineHeight: 0.98, ...big }}>Scan to order</div>
          <div style={{ fontSize: 26, lineHeight: '34px', fontWeight: 600, margin: '20px 0 auto' }}>{ways(info)}</div>
          <Logo info={info} height={46} />
        </div>
      </div>
    </>
  )
}

function TallBody({ slide, photos, info, settings, height }) {
  if (slide.kind === 'prices') return <TallPrices info={info} />
  const withCode = settings.code && !!info?.code
  const title = settings.headline.trim() || 'Scan to order'
  const band = withCode && <Band info={info} title={title} />
  const room = TALL_W / (height - (withCode ? 294 : 0))
  const grid = (cols, rows) => ({ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: rows, gap: 6 })
  if (slide.kind === 'one') return <><Single photo={photos[0]} room={room} tall />{band}</>
  // Without the code under them, two tall photos side by side would be slivers.
  if (slide.kind === 'wide' || (slide.kind === 'two' && !withCode)) return <><div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>{photos.map((p, i) => <Single key={i} photo={p} room={room * 2} tall />)}</div>{band}</>
  if (slide.kind === 'two') return <><div style={grid(2, 'minmax(0, 1fr)')}>{photos.map((p, i) => <Photo key={i} photo={p} />)}</div><Poster info={info} title={title} /></>
  const [first, ...rest] = photos
  if (slide.kind === 'three') {
    return (
      <div style={grid(2, withCode ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1.4fr) minmax(0, 1fr)')}>
        <Photo photo={first} style={withCode ? undefined : { gridColumn: '1 / 3' }} />
        <Photo photo={rest[0]} />
        {withCode && <Cell info={info} title={title} size={286} text={58} note={26} logo />}
        <Photo photo={rest[1]} />
      </div>
    )
  }
  return (
    <>
      <div style={grid(3, 'repeat(3, minmax(0, 1fr))')}>
        <Photo photo={first} style={{ gridColumn: '1 / 3', gridRow: '1 / 3' }} />
        {rest.map((p, i) => <Photo key={i} photo={p} />)}
      </div>
      {band}
    </>
  )
}

function Body({ slide, photos, info, settings, height }) {
  if (slide.kind === 'prices') return <Prices info={info} />
  const withCode = settings.code && !!info?.code
  const title = settings.headline.trim() || 'Scan to order'
  const side = withCode && <Side info={info} title={title} note="Scan to order, or ask us" />
  if (slide.kind === 'one') return <><Single photo={photos[0]} room={(withCode ? W - SIDE : W) / height} />{side}</>
  const columns = n => ({ flex: 1, minWidth: 0, display: 'grid', gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`, gap: 6 })
  if (slide.kind === 'two') return <><div style={columns(2)}>{photos.map((p, i) => <Photo key={i} photo={p} />)}</div>{side}</>
  if (slide.kind === 'three') {
    return (
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <div style={{ ...columns(3), minHeight: 0 }}>{photos.map((p, i) => <Photo key={i} photo={p} />)}</div>
        {withCode && <Foot info={info} title={title} />}
      </div>
    )
  }
  const [first, ...rest] = photos
  return (
    <div style={{ flex: 1, minWidth: 0, display: 'grid', gridTemplateColumns: '540px repeat(3, minmax(0, 1fr))', gridTemplateRows: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
      <Photo photo={first} style={{ gridRow: '1 / 3' }} />
      {rest.slice(0, 4).map((p, i) => <Photo key={i} photo={p} />)}
      {withCode && <Cell info={info} title={title} size={210} text={34} note={20} />}
      {rest.slice(4).map((p, i) => <Photo key={i} photo={p} />)}
    </div>
  )
}

// width and height: the space there is. Very tall or very wide screens get
// black bars. onReady: the photos are decoded, so it can be faded in.
export default function BoothSlide({ slide, info, settings, width, height, onReady }) {
  const photos = usePhotos(slide)
  useEffect(() => { if (photos) onReady?.() }, [photos]) // eslint-disable-line react-hooks/exhaustive-deps
  const tall = height > width, w = tall ? TALL_W : W
  const shape = Math.min(1.9, Math.max(1.5, tall ? height / width : width / height))
  const h = Math.round(tall ? w * shape : w / shape)
  const scale = Math.min(width / w, height / h)
  return (
    <div style={{ position: 'absolute', inset: 0, background: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: w * scale, height: h * scale, overflow: 'hidden', flex: 'none' }}>
        <div className="fv-booth-slide" style={{ width: w, height: h, transform: `scale(${scale})`, transformOrigin: '0 0', display: 'flex', flexDirection: tall ? 'column' : 'row', overflow: 'hidden', fontFamily: look(info).family, textAlign: 'left' }}>
          {photos && (tall ? <TallBody {...{ slide, photos, info, settings }} height={h} /> : <Body {...{ slide, photos, info, settings }} height={h} />)}
        </div>
      </div>
    </div>
  )
}

export function useSignFont(info) {
  const id = info && signStyle(info.style).font
  useEffect(() => { if (id) signFont(SIGN_FONTS[id]).catch(() => {}) }, [id])
}
