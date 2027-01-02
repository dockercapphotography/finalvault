import { Component, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import Button from '../ui/Button.jsx'
import { SIZES, clamp, corners, hit, moved } from './engine.js'
import { FOOT, HEAD, PostCount, PostFoot, PostHead, REPLY, ReelOver, SCREEN, StoryOver, StoryReply, TABS, Tabs } from './instagram.jsx'
import { useVideo } from './useVideo.js'
import { captionOf } from './words.js'

// The ad on the stage. Click a piece to select it, drag to move it, drag a
// corner to make it bigger or smaller. Photos move inside their frame;
// scrolling or pinching zooms them.

const SNAP = 9
const LIFT = '0 1px 3px rgba(0,0,0,0.18), 0 8px 26px rgba(0,0,0,0.16)'

// Lines a moving piece sticks to: the middle, the margins, and the edges and
// middles of the other pieces.
function guides(els, own, key, W, H) {
  const xs = [W / 2, 54, W - 54], ys = [H / 2]
  for (const el of els) {
    if (el.key === key || !['text', 'group', 'logo'].includes(el.type) || own[el.key]?.hide) continue
    const pts = corners(el, own), x = pts.map(p => p[0]), y = pts.map(p => p[1])
    xs.push(Math.min(...x), Math.max(...x), (Math.min(...x) + Math.max(...x)) / 2)
    ys.push(Math.min(...y), Math.max(...y), (Math.min(...y) + Math.max(...y)) / 2)
  }
  return { xs, ys }
}
// edges: both sides and the middle. The middle of the picture wins over
// anything else that is about as close.
function stick(edges, lines) {
  const mid = lines[0] - edges[2]
  if (Math.abs(mid) < SNAP) return { by: mid, line: lines[0] }
  let best = null
  for (const e of edges) for (const l of lines) if (Math.abs(l - e) < SNAP && (!best || Math.abs(l - e) < Math.abs(best.by))) best = { by: l - e, line: l }
  return best
}

function Page({ editor, version, page, index, active, k, over }) {
  const { W, H } = SIZES[editor.size]
  const ref = useRef(null)
  const drag = useRef(null)
  const touches = useRef(new Map())
  const [lines, setLines] = useState(null)
  const dpr = Math.min(2, window.devicePixelRatio || 1)

  useLayoutEffect(() => {
    const c = ref.current
    const w = Math.round(W * k * dpr), h = Math.floor((w * H) / W) // rounding up would leave a half-drawn last row
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h }
    editor.drawStage(c.getContext('2d'), w / W, page)
  }, [editor, version, page, k, dpr, W, H])

  const at = e => { const r = ref.current.getBoundingClientRect(); return [(e.clientX - r.left) / k, (e.clientY - r.top) / k] }

  function down(e) {
    if (e.button) return
    e.currentTarget.setPointerCapture(e.pointerId)
    touches.current.set(e.pointerId, [e.clientX, e.clientY])
    if (!active) { editor.showPage(index); return }
    const [x, y] = at(e), els = editor.elements(), own = editor.own
    if (touches.current.size === 2) {
      const el = editor.selected, [a, b] = [...touches.current.values()]
      if (el) drag.current = { mode: 'pinch', el, d: Math.hypot(a[0] - b[0], a[1] - b[1]), from: el.photo ? editor.env.frame(el, el.photo)?.z || 1 : own[el.key]?.s || 1 }
      return
    }
    const grip = e.target.dataset.grip
    if (grip !== undefined && editor.selected) {
      const el = editor.selected, m = moved(el, own), cx = el.box.x + el.box.w / 2 + m.x, cy = el.box.y + el.box.h / 2 + m.y
      drag.current = { mode: 'size', el, cx, cy, d: Math.max(8, Math.hypot(x - cx, y - cy)), from: m.s }
      editor.endTag()
      return
    }
    // What is selected already keeps the pointer, also when something lies over it.
    const top = hit(els, own, x, y), cur = editor.selected
    const el = cur && cur.type !== 'photo' && cur.type !== 'cut' && hit([cur], own, x, y) ? cur : top
    editor.select(el?.key || null)
    if (!el) return
    editor.endTag()
    const f = el.photo ? editor.env.frame(el, el.photo) || {} : own[el.key] || {}
    drag.current = { mode: el.photo !== undefined ? 'photo' : 'move', el, x, y, from: { x: f.x || 0, y: f.y || 0 }, guides: guides(els, own, el.key, W, H), pts: corners(el, own) }
  }

  function move(e) {
    if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, [e.clientX, e.clientY])
    const d = drag.current
    if (!d) return
    const [x, y] = at(e)
    if (d.mode === 'pinch') {
      const [a, b] = [...touches.current.values()]
      if (!b) return
      const q = (d.from * Math.hypot(a[0] - b[0], a[1] - b[1])) / d.d
      if (d.el.photo) editor.frame(d.el, { z: clamp(q, 1, 5) }, 'pinch')
      else editor.adjust(d.el.key, { s: clamp(q, 0.3, 4) }, 'pinch')
      return
    }
    if (d.mode === 'size') { editor.adjust(d.el.key, { s: clamp((d.from * Math.hypot(x - d.cx, y - d.cy)) / d.d, 0.3, 4) }, 'size'); return }
    let dx = x - d.x, dy = y - d.y
    if (!d.moving && Math.hypot(dx, dy) * k < 4) return
    d.moving = true
    if (d.mode === 'photo') { if (d.el.photo) editor.frame(d.el, { x: d.from.x + dx, y: d.from.y + dy }, 'photo'); return }
    const px = d.pts.map(p => p[0] + dx), py = d.pts.map(p => p[1] + dy)
    const ex = [Math.min(...px), Math.max(...px)], ey = [Math.min(...py), Math.max(...py)]
    const sx = !e.altKey && stick([...ex, (ex[0] + ex[1]) / 2], d.guides.xs), sy = !e.altKey && stick([...ey, (ey[0] + ey[1]) / 2], d.guides.ys)
    if (sx) dx += sx.by
    if (sy) dy += sy.by
    setLines(sx || sy ? { x: sx?.line, y: sy?.line } : null)
    editor.adjust(d.el.key, { x: Math.round(d.from.x + dx) || undefined, y: Math.round(d.from.y + dy) || undefined }, 'move')
  }

  function up(e) {
    touches.current.delete(e.pointerId)
    drag.current = null
    setLines(null)
    editor.endTag()
  }

  // Scrolling over a selected photo zooms it. Not passive, so the page stays.
  useEffect(() => {
    const c = ref.current
    if (!active) return undefined
    function wheel(e) {
      const el = editor.selected
      if (!el?.photo) return
      e.preventDefault()
      const z = editor.env.frame(el, el.photo)?.z || 1
      editor.frame(el, { z: clamp(z * Math.exp(-e.deltaY * 0.002), 1, 5) }, 'zoom')
    }
    c.addEventListener('wheel', wheel, { passive: false })
    return () => c.removeEventListener('wheel', wheel)
  }, [editor, active])

  function key(e) {
    const el = editor.selected
    if (!el || !active) return
    if (e.key === 'Escape') { editor.select(null); return }
    if ((e.key === 'Delete' || e.key === 'Backspace') && el.photo === undefined) { e.preventDefault(); editor.hide(el); return }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (!step) return
    e.preventDefault()
    const n = e.shiftKey ? 20 : 2
    if (el.photo) { const f = editor.env.frame(el, el.photo) || {}; editor.frame(el, { x: (f.x || 0) + step[0] * n, y: (f.y || 0) + step[1] * n }, 'keys') }
    else { const o = editor.own[el.key] || {}; editor.adjust(el.key, { x: (o.x || 0) + step[0] * n || undefined, y: (o.y || 0) + step[1] * n || undefined }, 'keys') }
  }

  const el = active ? editor.selected : undefined
  const isPhoto = el && el.photo !== undefined
  const pts = el && corners(el, editor.own, isPhoto ? 0 : 10).map(([x, y]) => [x * k, y * k])
  return (
    <div className="relative shrink-0" style={{ width: W * k, height: H * k, touchAction: 'none', boxShadow: over ? 'none' : LIFT, cursor: el && !isPhoto ? 'move' : 'default' }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      onDoubleClick={() => { if (el) document.getElementById('ad-text')?.focus() }}>
      <canvas ref={ref} tabIndex={0} role="img" aria-label={editor.pages.length > 1 ? `Slide ${index + 1}` : 'Your ad'} data-testid={`ad-page-${index}`} onKeyDown={key} style={{ width: W * k, height: H * k, display: 'block', outlineOffset: 3 }} />
      {over}
      {pts && (
        <svg className="absolute inset-0 overflow-visible" width={W * k} height={H * k} style={{ pointerEvents: 'none' }} data-testid="ad-selection">
          {lines?.x !== undefined && <line x1={lines.x * k} x2={lines.x * k} y1={0} y2={H * k} stroke="var(--ink-accent, #6366f1)" strokeWidth="1.5" />}
          {lines?.y !== undefined && <line y1={lines.y * k} y2={lines.y * k} x1={0} x2={W * k} stroke="var(--ink-accent, #6366f1)" strokeWidth="1.5" />}
          <polygon points={pts.map(p => p.join()).join(' ')} fill="none" stroke="#fff" strokeWidth="4" strokeOpacity="0.8" />
          <polygon points={pts.map(p => p.join()).join(' ')} fill="none" stroke="var(--ink-accent, #6366f1)" strokeWidth="2" />
          {!isPhoto && pts.map(([x, y], i) => (
            <g key={i} style={{ pointerEvents: 'auto', cursor: i % 2 ? 'nesw-resize' : 'nwse-resize' }}>
              <circle cx={x} cy={y} r="16" fill="transparent" data-grip={i} /><circle cx={x} cy={y} r="6" fill="#fff" stroke="var(--ink-accent, #6366f1)" strokeWidth="2" style={{ pointerEvents: 'none' }} />
            </g>
          ))}
        </svg>
      )}
      {editor.pages.length > 1 && !active && <span className="absolute inset-0" style={{ cursor: 'pointer' }} />}
    </div>
  )
}

// What Instagram shows with each view, above and below the picture.
const AROUND = { post: [HEAD, FOOT], story: [0, REPLY], reel: [0, TABS], none: [0, 0] }

function Video({ editor, version, k, ig, paused }) {
  const v = useVideo({ editor, version, width: SIZES.story.W * k, size: editor.as, paused })
  const { ref, width, height, now, length, playing, setPlaying, seek } = v, done = now / length, u = width / SCREEN
  const over = { account: editor.account, width, height, done, caption: captionOf(editor.S) }
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative" style={{ width, height: height + AROUND[ig][1] * u, boxShadow: LIFT }}>
        <canvas ref={ref} role="img" aria-label="Your video" data-testid="ad-video" onClick={() => setPlaying(p => !p)} style={{ width, height, display: 'block', cursor: 'pointer' }} />
        {ig === 'story' && <><StoryOver {...over} /><StoryReply width={width} top={height} /></>}
        {ig === 'reel' && <><ReelOver {...over} /><Tabs dark account={editor.account} width={width} top={height} /></>}
      </div>
      <div className="flex items-center gap-3 rounded-full" style={{ width: 300, maxWidth: '90vw', height: 40, padding: '0 16px 0 8px', background: 'var(--fill-pop, #111827)', color: '#fff' }}>
        <button type="button" aria-label={playing ? 'Pause' : 'Play'} onClick={() => setPlaying(!playing)} className="flex items-center justify-center shrink-0" style={{ width: 32, height: 32, padding: 0, border: 'none', background: 'none', color: 'inherit' }}>{playing ? <Pause size={17} /> : <Play size={17} />}</button>
        <input type="range" aria-label="Time" min={0} max={length} step={0.01} value={Math.min(now, length)} onChange={e => seek(Number(e.target.value))} className="flex-1 min-w-0" style={{ accentColor: '#fff', height: 20 }} />
        <span className="text-xs" style={{ fontVariantNumeric: 'tabular-nums' }}>{now.toFixed(1)} / {length.toFixed(1)} s</span>
      </div>
    </div>
  )
}

// Arranging a video with several photos: which one shows.
function Steps({ editor, scene: { motion, count, at } }) {
  const go = by => () => editor.setStep((at + by + count) % count), look = { width: 32, height: 32, padding: 0, border: 'none', background: 'none', color: 'inherit' }
  const label = motion === 'swap' ? `Photo ${at + 1} of ${count}` : at ? `Photo ${at} of ${count - 1}` : 'The whole ad'
  return (
    <div className="flex items-center justify-between rounded-full text-sm" data-testid="ad-steps" style={{ width: 220, height: 40, padding: '0 6px', background: 'var(--fill-pop, #111827)', color: '#fff' }}>
      <button type="button" aria-label="Previous" onClick={go(-1)} className="flex items-center justify-center" style={look}><ChevronLeft size={18} /></button>
      <span aria-live="polite">{label}</span>
      <button type="button" aria-label="Next" onClick={go(1)} className="flex items-center justify-center" style={look}><ChevronRight size={18} /></button>
    </div>
  )
}

// A post or a story with what Instagram shows around and over it.
function Framed({ editor, ig, k, index, active, children }) {
  const { W, H } = SIZES[editor.size], width = W * k, u = width / SCREEN, [above, below] = AROUND[ig], count = editor.pages.length, account = editor.account
  const over = ig === 'story' ? <StoryOver account={account} width={width} height={H * k} /> : ig === 'reel' ? <ReelOver account={account} width={width} height={H * k} caption={captionOf(editor.S)} /> : active && ig === 'post' ? <PostCount width={width} index={index} count={count} /> : null
  return (
    <div className="relative shrink-0" data-back="1" style={{ width, height: H * k + (above + below) * u, paddingTop: above * u, boxShadow: active ? LIFT : 'none' }}>
      {active && ig === 'post' && <PostHead account={account} width={width} top={0} />}
      {children(over)}
      {active && ig === 'post' && <PostFoot account={account} width={width} top={H * k + above * u} caption={captionOf(editor.S)} index={index} count={count} />}
      {ig === 'story' && <StoryReply width={width} top={H * k} />}
      {ig === 'reel' && <Tabs dark account={account} width={width} top={H * k} />}
    </div>
  )
}

// If a picture can't be drawn, only the stage says so. The settings and Undo
// keep working, and it tries again after every change.
class Guard extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidUpdate(before) { if (this.state.failed && before.version !== this.props.version) this.setState({ failed: false }) }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div role="alert" data-testid="ad-stage-failed" className="flex-1 min-h-0 flex flex-col items-center justify-center gap-3 text-center px-6">
        <p className="text-sm" style={{ margin: 0, color: 'var(--text)' }}>This couldn&rsquo;t be drawn. Undo your last change, or try again.</p>
        <Button variant="secondary" onClick={() => this.setState({ failed: false })}>Try again</Button>
      </div>
    )
  }
}

export default function AdCanvas(props) {
  return <Guard version={props.version}><Stage {...props} /></Guard>
}

// ig: what of Instagram is shown, 'post', 'story', 'reel' or 'none'.
function Stage({ editor, version, ig, paused }) {
  const stage = useRef(null)
  const [room, setRoom] = useState(null)
  useLayoutEffect(() => {
    const el = stage.current
    const see = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.clientHeight }))
    see.observe(el)
    return () => see.disconnect()
  }, [])
  const { W, H } = SIZES[editor.size], many = editor.pages.length > 1, video = editor.moving, scene = editor.scene, steps = scene?.count > 1
  const k = room && Math.max(0.05, Math.min((room.h - (video || steps ? 92 : 40)) / (H + ((AROUND[ig][0] + AROUND[ig][1]) * W) / SCREEN), (room.w - 32) / W))

  // Keep the slide being worked on in view.
  useEffect(() => {
    if (many) stage.current.querySelectorAll('[data-slide]')[editor.page]?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' })
  }, [editor.page, many])

  return (
    <div ref={stage} className="flex-1 min-h-0 overflow-x-auto overflow-y-hidden flex" data-testid="ad-stage" onPointerDown={e => { if (e.target === e.currentTarget || e.target.dataset.back) editor.select(null) }}>
      {k && (
        <div className="m-auto flex items-center gap-2 px-4" data-back="1" style={{ paddingTop: 8, paddingBottom: 8 }}>
          {video ? <Video key={editor.as} editor={editor} version={version} k={k} ig={ig} paused={paused} />
            : <div className="flex flex-col items-center gap-3" data-back="1"><div className="flex items-center gap-2" data-back="1">{editor.pages.map((p, i) => <div key={p.id} data-slide={i}><Framed editor={editor} ig={ig} k={k} index={i} active={i === editor.page}>{over => <Page editor={editor} version={version} page={p} index={i} active={i === editor.page} k={k} over={over} />}</Framed></div>)}</div>{steps && <Steps editor={editor} scene={scene} />}</div>}
        </div>
      )}
    </div>
  )
}
