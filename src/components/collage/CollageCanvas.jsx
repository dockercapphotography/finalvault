import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeftRight, BringToFront, Crop, Expand, FlipHorizontal2, Hand, ImageMinus, SendToBack, Shrink, ZoomIn, ZoomOut } from 'lucide-react'
import { IconButton } from '../tools/controls.jsx'
import { clamp } from './engine.js'

// The collage itself: draws it, and turns mouse, touch and keyboard into
// changes. Pan and zoom a photo, drag the lines between cells, drag text and
// the logo (they snap to the middle).
//
// The view can be zoomed too, which changes nothing in the collage. While
// zoomed in, dragging moves around (the hand is on); switching the hand off,
// dragging works on the photos again. Space always works as the hand.
//
// The canvas element only covers the part that is on screen, so its size, and
// the work of drawing, stay the same however far you zoom in.

const ACCENT = '#6366f1'
const MAX_VIEW = 8

export default function CollageCanvas({ editor, version, onPickFor }) {
  const stageRef = useRef(null)
  const canvasRef = useRef(null)
  const toolbarRef = useRef(null)
  const gripsRef = useRef(null)
  // Things that change many times a second and never need a React render.
  const live = useRef({
    view: 1, frame: 0, pointers: new Map(), grab: null, moved: false, spread: 0,
    pressedEmpty: -1, hover: null, guide: null, bar: null, drop: -1,
    // zoom: 1 = the whole collage fits. x, y: its top left corner on the stage.
    zoom: 1, hand: false, space: false, left: 0, top: 0, x: 0, y: 0, sharpTimer: 0,
  }).current
  const [view, setView] = useState({ zoom: 1, hand: false })

  const draw = useCallback(() => {
    if (live.frame) return
    live.frame = requestAnimationFrame(() => {
      live.frame = 0
      const stage = stageRef.current, cv = canvasRef.current
      if (!stage || !cv) return
      const col = editor.collage, S = col.S
      const alone = editor.slide >= 0
      // The photo toolbar sits above the selected photo, so the collage
      // leaves room for it on top: it never covers the photo it works on.
      // The view buttons get their own space: below on a computer, on the
      // right on a phone.
      const coarse = matchMedia('(pointer: coarse)').matches
      const top = coarse ? 66 : 58, side = coarse ? 56 : 20, bottom = coarse ? 16 : 60
      const stageW = stage.clientWidth, stageH = stage.clientHeight
      const availW = Math.max(40, stageW - 2 * side), availH = Math.max(40, stageH - top - bottom)
      const shown = alone ? col.slideW : S.W
      const k = Math.min(availW / shown, availH / S.H) * live.zoom
      live.view = k
      // Centered when it fits, else as far as it has been dragged.
      const settle = (at, size, start, room) => (size <= room + 0.5 ? start + (room - size) / 2 : clamp(at, start + room - size, start))
      live.left = settle(live.left, shown * k, side, availW)
      live.top = settle(live.top, S.H * k, top, availH)
      live.x = live.left - (alone ? editor.slide * col.slideW * k : 0)
      live.y = live.top

      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const K = k * dpr
      const x0 = Math.max(0, live.x), y0 = Math.max(0, live.y)
      const pw = Math.max(1, Math.round((Math.min(stageW, live.x + S.W * k) - x0) * dpr))
      const ph = Math.max(1, Math.round((Math.min(stageH, live.y + S.H * k) - y0) * dpr))
      Object.assign(cv.style, { width: `${pw / dpr}px`, height: `${ph / dpr}px`, left: `${x0}px`, top: `${y0}px` })
      if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph }
      const g = cv.getContext('2d')
      const offX = Math.round((x0 - live.x) * dpr), offY = Math.round((y0 - live.y) * dpr)
      const fullW = S.W * K, fullH = S.H * K
      g.setTransform(1, 0, 0, 1, -offX, -offY)
      col.compose(g, K)

      S.cells.forEach((c, i) => {
        const b = col.rect(c)
        const x = b.x * K, y = b.y * K, bw = b.w * K, bh = b.h * K
        const p = c.p && col.pics.get(c.p)
        const waiting = p && !p.cv
        if (!c.d && (!c.p || (waiting && !p.low))) {
          g.save()
          g.beginPath()
          g.roundRect(x, y, bw, bh, Math.min(S.rad * K, bw / 2, bh / 2))
          g.fillStyle = '#9ca3af99'
          g.fill()
          if (!c.p) {
            const a = Math.min(bw, bh, 90 * dpr) * 0.16
            g.strokeStyle = '#fff'
            g.lineWidth = 2.5 * dpr
            g.beginPath()
            g.moveTo(x + bw / 2 - a, y + bh / 2); g.lineTo(x + bw / 2 + a, y + bh / 2)
            g.moveTo(x + bw / 2, y + bh / 2 - a); g.lineTo(x + bw / 2, y + bh / 2 + a)
            g.stroke()
          }
          g.restore()
        }
        if (waiting) {
          g.save()
          g.font = `500 ${13 * dpr}px Geist, sans-serif`
          g.textAlign = 'center'
          g.textBaseline = 'middle'
          g.fillStyle = '#fff'
          g.shadowColor = '#000a'
          g.shadowBlur = 6 * dpr
          g.fillText(p.status === 'missing' ? "Can't be shown" : 'Loading…', x + bw / 2, y + bh / 2, bw - 8 * dpr)
          g.restore()
        }
        if (i === editor.sel && !c.d) {
          g.strokeStyle = '#fff'
          g.lineWidth = 5 * dpr
          g.strokeRect(x + 2.5 * dpr, y + 2.5 * dpr, bw - 5 * dpr, bh - 5 * dpr)
          g.strokeStyle = ACCENT
          g.lineWidth = 3 * dpr
          g.strokeRect(x + 2 * dpr, y + 2 * dpr, bw - 4 * dpr, bh - 4 * dpr)
        }
      })

      if (S.slides > 1) {
        g.save()
        g.setLineDash([7 * dpr, 6 * dpr])
        g.lineWidth = 2 * dpr
        for (let i = 1; i < S.slides; i++) {
          const x = i * col.slideW * K
          for (const [color, offset] of [['#fff', 0], ['#000', 6.5 * dpr]]) {
            g.strokeStyle = color
            g.lineDashOffset = offset
            g.beginPath(); g.moveTo(x, 0); g.lineTo(x, fullH); g.stroke()
          }
        }
        g.restore()
      }

      if (editor.overlay !== null && (editor.overlay !== 'logo' || col.logoOn)) {
        const b = col.overlayBox(editor.overlay, editor.logoSlide)
        const r = [b.x * K - 5 * dpr, b.y * K - 5 * dpr, b.w * K + 10 * dpr, b.h * K + 10 * dpr]
        g.lineWidth = 2 * dpr
        g.strokeStyle = '#fff'
        g.strokeRect(...r)
        g.setLineDash([6 * dpr, 5 * dpr])
        g.strokeStyle = ACCENT
        g.strokeRect(...r)
        g.setLineDash([])
      }
      g.strokeStyle = ACCENT
      if (live.guide) {
        g.lineWidth = dpr
        g.beginPath()
        if (live.guide.x !== null) { g.moveTo(live.guide.x * K, 0); g.lineTo(live.guide.x * K, fullH) }
        if (live.guide.y) { g.moveTo(0, fullH / 2); g.lineTo(fullW, fullH / 2) }
        g.stroke()
      }
      if (S.cells[live.drop] && !col.isPrints) {
        const b = col.rect(S.cells[live.drop])
        g.fillStyle = '#fff6'
        g.fillRect(b.x * K, b.y * K, b.w * K, b.h * K)
        g.lineWidth = 4 * dpr
        g.strokeRect(b.x * K + 2 * dpr, b.y * K + 2 * dpr, b.w * K - 4 * dpr, b.h * K - 4 * dpr)
      }
      const line = live.bar || live.hover
      if (line) {
        const isCol = line.key === 'cw', a = col.axis(isCol)
        if (a[line.i + 1]) {
          const m = ((a[line.i].b + a[line.i + 1].a) / 2) * K
          const at = (isCol ? line.y : line.x) * K, half = 22 * dpr
          const [from, to] = live.bar ? [0, isCol ? fullH : fullW] : [at - half, at + half]
          g.lineCap = 'round'
          for (const [color, width] of live.bar ? [[ACCENT, 3]] : [['#fff', 7], [ACCENT, 4]]) {
            g.strokeStyle = color
            g.lineWidth = width * dpr
            g.beginPath()
            if (isCol) { g.moveTo(m, from); g.lineTo(m, to) } else { g.moveTo(from, m); g.lineTo(to, m) }
            g.stroke()
          }
          g.lineCap = 'butt'
        }
      }

      const bar = toolbarRef.current, cell = editor.cell
      const onScreen = c => {
        const b = c.d ? col.bounds(c) : col.rect(c)
        const l = live.x + b.x * k, t = live.y + b.y * k
        return l < stageW && t < stageH && l + b.w * k > 0 && t + b.h * k > 0 && { l, t, w: b.w * k }
      }
      const at = !!cell?.p && !live.hand && !(live.moved && live.pointers.size > 0) && onScreen(cell)
      bar.style.visibility = at ? 'visible' : 'hidden'
      if (at) {
        bar.style.left = `${clamp(at.l + at.w / 2 - bar.offsetWidth / 2, 6, Math.max(6, stageW - bar.offsetWidth - 6))}px`
        bar.style.top = `${Math.max(4, at.t - bar.offsetHeight - 8)}px`
      }

      // The frame and handles of a selected print: drawn over the whole stage,
      // because a print can stick out of the collage.
      const grips = gripsRef.current, print = cell?.d && !live.hand
      grips.style.display = print ? '' : 'none'
      if (print) {
        const at4 = col.corners(cell).map(([x, y]) => [live.x + x * k, live.y + y * k])
        const pts = at4.map(p => p.map(v => v.toFixed(1)).join()).join(' ')
        grips.querySelectorAll('polygon').forEach(el => el.setAttribute('points', pts))
        grips.querySelectorAll('[data-corner]').forEach(el => { const [x, y] = at4[el.dataset.corner]; el.setAttribute('transform', `translate(${x} ${y})`) })
        // The turning handle hangs below the middle of the lower edge.
        const mx = (at4[2][0] + at4[3][0]) / 2, my = (at4[2][1] + at4[3][1]) / 2, a = (col.turn(cell) * Math.PI) / 180
        let tx = mx - Math.sin(a) * 30, ty = my + Math.cos(a) * 30
        if (ty > stageH - 14) { tx = mx + Math.sin(a) * 34; ty = my - Math.cos(a) * 34 }
        grips.querySelector('line').setAttribute('x1', mx); grips.querySelector('line').setAttribute('y1', my)
        grips.querySelector('line').setAttribute('x2', tx); grips.querySelector('line').setAttribute('y2', ty)
        grips.querySelector('[data-turn]').setAttribute('transform', `translate(${tx} ${ty})`)
        grips.querySelector('[data-all]').style.display = editor.framing ? 'none' : ''
      }

      // Once it holds still: more detail where the working copies run out.
      clearTimeout(live.sharpTimer)
      live.sharpTimer = setTimeout(() => {
        const wanted = new Map()
        for (const c of S.cells) {
          const p = c.p && col.pics.get(c.p)
          if (!p?.cv || !onScreen(c)) continue
          const width = col.place(c).w * K
          if (width > p.cv.width * 1.15 && p.w > p.cv.width * 1.15 && wanted.size < 4) wanted.set(c.p, width)
        }
        editor.sharpen(wanted)
      }, 250)
    })
  }, [editor, live])

  const cursor = useCallback(name => {
    canvasRef.current.style.cursor = name
    stageRef.current.style.cursor = live.hand || live.space ? name : ''
  }, [live])

  const setHand = useCallback(hand => {
    live.hand = hand
    setView({ zoom: live.zoom, hand })
    cursor('grab')
  }, [live, cursor])

  // Zooms the view, keeping the point at (x, y) on the stage where it is.
  const zoomView = useCallback((factor, x = stageRef.current.clientWidth / 2, y = stageRef.current.clientHeight / 2) => {
    const before = live.zoom
    let zoom = clamp(before * factor, 1, MAX_VIEW)
    if (zoom < 1.02) zoom = 1
    live.zoom = zoom
    live.left = x - ((x - live.left) * zoom) / before
    live.top = y - ((y - live.top) * zoom) / before
    setHand(zoom === 1 ? false : before === 1 ? true : live.hand)
    draw()
  }, [live, draw, setHand])

  // Another slide, size or number of slides: show all of it again.
  useEffect(() => { zoomView(0) }, [zoomView, editor.slide, editor.S.W, editor.S.H])

  // Space works as the hand while it is held, like in Photoshop.
  useEffect(() => {
    const onSpace = e => {
      if (e.code !== 'Space' || e.target.closest?.('input, textarea, select, button, a')) return
      e.preventDefault()
      live.space = e.type === 'keydown'
      cursor('grab')
    }
    const release = () => { live.space = false }
    window.addEventListener('keydown', onSpace)
    window.addEventListener('keyup', onSpace)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keydown', onSpace)
      window.removeEventListener('keyup', onSpace)
      window.removeEventListener('blur', release)
      clearTimeout(live.sharpTimer)
    }
  }, [live, cursor])

  useEffect(draw, [draw, version])
  useEffect(() => {
    const ro = new ResizeObserver(draw)
    ro.observe(stageRef.current)
    return () => { ro.disconnect(); cancelAnimationFrame(live.frame); live.frame = 0 }
  }, [draw, live])

  // Redraw once the fonts in use have arrived.
  const fontKey = JSON.stringify([editor.S.texts.map(t => t.font), editor.S.cap.font, editor.S.cap.on])
  useEffect(() => { editor.collage.loadFonts().then(draw) }, [draw, editor, fontKey, version])

  const point = useCallback(e => {
    const b = stageRef.current.getBoundingClientRect()
    return { x: (e.clientX - b.left - live.x) / live.view, y: (e.clientY - b.top - live.y) / live.view }
  }, [live])

  const slack = e => (e.pointerType === 'touch' ? 13 : 6) / live.view
  const overlayAt = p => editor.collage.overlayAt(p.x, p.y, 8 / live.view)

  // A click or tap: selects what is there.
  function pick(p) {
    const col = editor.collage, over = overlayAt(p), i = col.cellAt(p.x, p.y)
    if (over) editor.select({ overlay: over.which, slide: over.slide })
    else {
      editor.select({ cell: i })
      if (i >= 0 && !col.S.cells[i].p) live.pressedEmpty = i
    }
    return over
  }

  function onPointerDown(e) {
    const onCanvas = e.target === canvasRef.current, hand = live.hand || live.space, grip = e.target.dataset?.grip
    if (!onCanvas && e.target !== stageRef.current && !grip) return // a button on top
    const col = editor.collage, p = point(e), i = col.cellAt(p.x, p.y)
    // A print can be taken by the part that sticks out.
    if (!onCanvas && !hand && !grip && !(col.isPrints && i >= 0 && i === editor.sel)) { editor.clearSelection(); return }
    if (grip && live.pointers.size === 0) {
      const { d } = editor.cell, cx = d.u * col.slideW, cy = d.v * col.S.H
      live.moved = false
      live.pressedEmpty = -1
      live.grab = { grip, cx, cy, from: { ...d }, far: Math.max(1, Math.hypot(p.x - cx, p.y - cy)), at: Math.atan2(p.y - cy, p.x - cx), turn: col.turn(editor.cell) }
      live.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      stageRef.current.setPointerCapture(e.pointerId)
      return
    }
    if (live.pointers.size === 0) {
      if (editor.swapping && i >= 0) { editor.swapWith(i); return }
      live.moved = false
      live.pressedEmpty = -1
      live.grab = null
      const over = !hand && overlayAt(p)
      if (hand) live.grab = { pan: true }
      else if (over) {
        pick(p)
        const { c } = col.overlayBox(over.which, over.slide)
        const cx = over.which === 'logo' ? (over.slide + c.x) * col.slideW : c.x * col.S.W
        live.grab = { overlay: over, dx: p.x - cx, dy: p.y - c.y * col.S.H }
      } else {
        const d = col.dividerAt(p.x, p.y, slack(e))
        if (d) {
          live.grab = { divider: d }
          live.bar = d
          live.hover = null
        }
      }
      if (!live.grab) pick(p)
    } else if ((live.grab && !live.grab.pan) || live.pointers.size > 1) return
    live.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    e.target.setPointerCapture(e.pointerId)
    if (live.pointers.size === 2) {
      const [a, b] = [...live.pointers.values()]
      live.spread = Math.hypot(a.x - b.x, a.y - b.y)
      live.slant = Math.atan2(a.y - b.y, a.x - b.x)
    }
    draw()
  }

  function onPointerMove(e) {
    const col = editor.collage, cv = canvasRef.current, from = live.pointers.get(e.pointerId)
    if (!live.pointers.size) {
      if (e.target !== cv || live.hand || live.space) return
      const p = point(e)
      const over = overlayAt(p), d = over || editor.swapping ? null : col.dividerAt(p.x, p.y, slack(e))
      cv.style.cursor = editor.swapping ? 'copy' : over ? 'move' : d ? (d.key === 'cw' ? 'col-resize' : 'row-resize') : 'grab'
      if (d || live.hover) { live.hover = d && { ...d, ...p }; draw() }
      return
    }
    if (!from) return
    if (live.grab?.pan) {
      const dx = e.clientX - from.x, dy = e.clientY - from.y
      if (!live.moved && Math.hypot(dx, dy) < 3) return
      live.moved = true
      cursor('grabbing')
      live.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      const n = live.pointers.size
      live.left += dx / n
      live.top += dy / n
      if (n === 2) {
        const [a, b] = [...live.pointers.values()], spread = Math.hypot(a.x - b.x, a.y - b.y)
        const box = stageRef.current.getBoundingClientRect()
        // Not all the way out in the middle of a pinch: that switches the hand off.
        if (live.spread > 0) zoomView(Math.max(spread / live.spread, 1.03 / live.zoom), (a.x + b.x) / 2 - box.left, (a.y + b.y) / 2 - box.top)
        live.spread = spread
      }
      draw()
      return
    }
    if (live.grab) {
      if (!live.moved) {
        if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < 3) return
        editor.mark()
        live.moved = true
      }
      const p = point(e)
      if (live.grab.grip) {
        const { grip, cx, cy, from: d0, far, at, turn } = live.grab, { d } = editor.cell
        if (grip === 'turn') {
          let t = turn + ((Math.atan2(p.y - cy, p.x - cx) - at) * 180) / Math.PI
          t = ((t + 540) % 360) - 180
          if (Math.abs(t) < 1.5) t = 0
          d.t = t - d.a * col.S.pr.tilt
        } else {
          const q = clamp(Math.hypot(p.x - cx, p.y - cy) / far, 0.08 / Math.min(d0.w, d0.h), 4 / Math.max(d0.w, d0.h))
          d.w = d0.w * q
          d.h = d0.h * q
        }
        col.S.pr.touched = true
      } else if (live.grab.divider) {
        const d = live.grab.divider
        col.resize(d.key, d.i, (d.key === 'cw' ? p.x : p.y) - d.off)
      } else {
        const { which, slide } = live.grab.overlay
        const isLogo = which === 'logo', { c } = col.overlayBox(which, slide)
        const near = 6 / live.view, x = p.x - live.grab.dx, y = (p.y - live.grab.dy) / col.S.H
        const middles = isLogo ? [(slide + 0.5) * col.slideW] : [...Array.from({ length: col.S.slides }, (_, i) => (i + 0.5) * col.slideW), col.S.W / 2]
        const snapX = middles.find(v => Math.abs(v - x) < near) ?? null
        live.guide = { x: snapX, y: Math.abs(y - 0.5) * col.S.H < near }
        const px = snapX ?? x
        c.x = clamp(isLogo ? px / col.slideW - slide : px / col.S.W, 0, 1)
        c.y = live.guide.y ? 0.5 : clamp(y, 0, 1)
      }
      editor.changed()
      return
    }
    const cell = editor.cell
    if (!cell?.p) return
    const dx = e.clientX - from.x, dy = e.clientY - from.y
    if (!live.moved) {
      if (Math.hypot(dx, dy) < 3) return
      editor.mark()
      live.moved = true
      cursor('grabbing')
    }
    live.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const n = live.pointers.size
    if (cell.d && !editor.framing) {
      const { d } = cell
      d.u = clamp(d.u + dx / n / live.view / col.slideW, -0.3, col.S.slides + 0.3)
      d.v = clamp(d.v + dy / n / live.view / col.S.H, -0.3, 1.3)
      if (n === 2) {
        const [a, b] = [...live.pointers.values()], spread = Math.hypot(a.x - b.x, a.y - b.y), slant = Math.atan2(a.y - b.y, a.x - b.x)
        const q = clamp(spread / (live.spread || spread), 0.08 / Math.min(d.w, d.h), 4 / Math.max(d.w, d.h))
        d.w *= q
        d.h *= q
        let by = ((slant - live.slant) * 180) / Math.PI
        if (by > 180) by -= 360
        if (by < -180) by += 360
        d.t = (d.t || 0) + by
        live.spread = spread
        live.slant = slant
      }
      col.S.pr.touched = true
      editor.changed()
      return
    }
    // Inside a turned print, left and right are turned too.
    const a0 = (-col.turn(cell) * Math.PI) / 180, ix = dx * Math.cos(a0) - dy * Math.sin(a0), iy = dx * Math.sin(a0) + dy * Math.cos(a0)
    const m = col.place(cell)
    cell.x -= ix / n / live.view / m.w
    cell.y -= iy / n / live.view / m.h
    col.place(cell)
    if (n === 2) {
      const [a, b] = [...live.pointers.values()], spread = Math.hypot(a.x - b.x, a.y - b.y)
      if (live.spread > 0) col.zoomTo(cell, (cell.z * spread) / live.spread, col.unturn(cell, point({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 })))
      live.spread = spread
    }
    editor.changed()
  }

  function onPointerUp(e) {
    if (!live.pointers.delete(e.pointerId)) return
    live.spread = 0
    if (!live.pointers.size) {
      cursor('grab')
      if (live.grab?.pan && !live.moved && e.type === 'pointerup') pick(point(e))
      live.grab = live.guide = live.bar = null
      editor.endTag()
      if (e.type === 'pointerup' && live.pressedEmpty >= 0 && !live.moved && !editor.collage.spare().length) onPickFor(live.pressedEmpty)
      live.pressedEmpty = -1
    }
    draw()
  }

  // Not onWheel: React's listener can't stop the page from scrolling.
  useEffect(() => {
    const stage = stageRef.current
    function onWheel(e) {
      const col = editor.collage, p = point(e)
      const unit = e.deltaMode ? 16 : 1
      // A trackpad pinch arrives as a wheel with Ctrl held.
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        const box = stage.getBoundingClientRect()
        zoomView(Math.exp(-clamp(e.deltaY * unit, -60, 60) * 0.01), e.clientX - box.left, e.clientY - box.top)
        return
      }
      if (live.hand) {
        e.preventDefault()
        live.left -= e.deltaX * unit
        live.top -= e.deltaY * unit
        draw()
        return
      }
      const over = col.overlayAt(p.x, p.y, 8 / live.view)
      if (over && over.which === editor.overlay && (over.which !== 'logo' || over.slide === editor.logoSlide)) {
        e.preventDefault()
        const isLogo = over.which === 'logo'
        const factor = Math.exp(-clamp(e.deltaY, -120, 120) * 0.002)
        editor.edit(() => {
          const { c } = col.overlayBox(over.which, over.slide)
          c.size = clamp(c.size * factor, isLogo ? 2 : 8, isLogo ? 100 : 600)
        }, 'overlay-wheel')
        return
      }
      const i = col.cellAt(p.x, p.y), cell = col.S.cells[i]
      if (!cell?.p) return
      e.preventDefault()
      if (editor.sel !== i || editor.overlay !== null) editor.select({ cell: i })
      const delta = clamp(e.deltaY * unit, -120, 120) * 0.002
      editor.edit(() => col.zoomTo(cell, cell.z * Math.exp(-delta), col.unturn(cell, p)), `wheel${i}`)
    }
    // Safari on a Mac sends its own events for a trackpad pinch. An iPhone
    // sends them too, but there the fingers are followed one by one.
    let scale = 1
    function onGesture(e) {
      e.preventDefault()
      if (live.pointers.size) return
      const box = stage.getBoundingClientRect()
      if (e.type === 'gesturechange') zoomView(e.scale / scale, e.clientX - box.left, e.clientY - box.top)
      scale = e.scale
    }
    stage.addEventListener('wheel', onWheel, { passive: false })
    stage.addEventListener('gesturestart', onGesture)
    stage.addEventListener('gesturechange', onGesture)
    return () => {
      stage.removeEventListener('wheel', onWheel)
      stage.removeEventListener('gesturestart', onGesture)
      stage.removeEventListener('gesturechange', onGesture)
    }
  }, [editor, live, point, draw, zoomView])

  function onDoubleClick(e) {
    if (live.hand || live.space) return
    const col = editor.collage, p = point(e)
    if (overlayAt(p)) {
      if (editor.text) document.getElementById('collage-text')?.select()
      return
    }
    const d = col.dividerAt(p.x, p.y, slack(e))
    if (d) { editor.edit(S => { S[d.key].fill(1) }); return }
    const cell = col.S.cells[col.cellAt(p.x, p.y)]
    if (cell?.d) editor.setFraming(!editor.framing)
    else if (cell?.p) editor.edit(() => { cell.z = 1; cell.x = cell.y = 0.5 })
  }

  function onKeyDown(e) {
    const col = editor.collage, S = col.S, cell = editor.cell
    const step = e.shiftKey ? 40 : 8
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
    const remove = e.key === 'Delete' || e.key === 'Backspace'
    if (e.altKey && move && cell && !cell.d) {
      e.preventDefault()
      const isCol = move[0] !== 0, key = isCol ? 'cw' : 'rh', i = isCol ? cell.c + cell.w - 1 : cell.r + cell.h - 1
      if (i + 1 < S[key].length && !col.isSeam(isCol, i)) {
        const a = col.axis(isCol)
        editor.edit(() => col.resize(key, i, (a[i].b + a[i + 1].a) / 2 + move[0] + move[1]), 'alt')
      }
    } else if (editor.overlay !== null && (move || remove)) {
      e.preventDefault()
      const isLogo = editor.overlay === 'logo'
      if (move) {
        const { c } = col.overlayBox(editor.overlay, editor.logoSlide)
        editor.edit(() => {
          c.x = clamp(c.x + move[0] / (isLogo ? col.slideW : S.W), 0, 1)
          c.y = clamp(c.y + move[1] / S.H, 0, 1)
        }, 'overlay-key')
      } else if (isLogo) {
        editor.edit(s => { s.wm.on = false })
        editor.clearSelection()
      } else editor.deleteText()
    } else if (e.key === 'Enter' || (editor.sel < 0 && move)) {
      e.preventDefault()
      editor.select({ cell: (editor.sel + 1) % S.cells.length })
    } else if (e.key === 'Escape') { if (editor.framing) editor.setFraming(false); else editor.clearSelection() }
    else if (cell?.p) {
      if (move) {
        e.preventDefault()
        if (cell.d && !editor.framing) editor.movePrint({ u: cell.d.u + move[0] / col.slideW, v: cell.d.v + move[1] / S.H }, `key${editor.sel}`)
        else editor.edit(() => { const m = col.place(cell); cell.x -= move[0] / m.w; cell.y -= move[1] / m.h }, `key${editor.sel}`)
      } else if (['+', '=', '-'].includes(e.key)) {
        e.preventDefault()
        editor.edit(() => col.zoomTo(cell, cell.z * (e.key === '-' ? 1 / 1.05 : 1.05)), `key${editor.sel}`)
      } else if (remove) { e.preventDefault(); editor.takeOut() }
    }
  }

  function onDragOver(e) {
    e.preventDefault()
    const p = point(e), i = editor.collage.cellAt(p.x, p.y)
    if (i !== live.drop) { live.drop = i; draw() }
  }
  function onDrop(e) {
    e.preventDefault()
    e.stopPropagation()
    const p = point(e), i = editor.collage.cellAt(p.x, p.y), id = e.dataTransfer.getData('text/x-collage-photo')
    live.drop = -1
    draw()
    if (id && editor.collage.isPrints) editor.put(id, -1, { u: p.x / editor.collage.slideW, v: p.y / editor.S.H })
    else if (id) { if (i >= 0) editor.put(id, i) } else if (e.dataTransfer.files.length) editor.addFiles(e.dataTransfer.files, i)
  }

  const act = fn => () => editor.edit(() => fn(editor.cell))
  const coarse = matchMedia('(pointer: coarse)').matches
  const size = coarse ? 44 : 36, viewSize = coarse ? 40 : 32
  return (
    <div ref={stageRef} className="relative flex-1 min-h-0 overflow-hidden" data-testid="collage-stage"
      style={{ touchAction: view.hand ? 'none' : undefined }}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
      onDragOver={onDragOver} onDragLeave={() => { live.drop = -1; draw() }} onDrop={onDrop}>
      <canvas ref={canvasRef} tabIndex={0} data-testid="collage-canvas"
        aria-label="Collage. Press Enter to select a photo, then use the arrow keys to move it, plus and minus to zoom, Alt and arrow keys to resize its cell."
        style={{ position: 'absolute', touchAction: 'none', cursor: 'grab', boxShadow: '0 1px 3px rgba(0,0,0,0.2), 0 8px 28px rgba(0,0,0,0.2)' }}
        onPointerLeave={() => { if (live.hover) { live.hover = null; draw() } }}
        onDoubleClick={onDoubleClick} onKeyDown={onKeyDown} />
      <svg ref={gripsRef} className="absolute inset-0 w-full h-full" style={{ display: 'none', pointerEvents: 'none', overflow: 'hidden' }} data-testid="collage-grips">
        <polygon fill="none" stroke="#fff" strokeWidth="5" strokeOpacity="0.9" />
        <polygon fill="none" stroke={ACCENT} strokeWidth="2.5" strokeDasharray={editor.framing ? '7 5' : undefined} />
        <g data-all="">
          <line stroke={ACCENT} strokeWidth="2" />
          {[0, 1, 2, 3].map(i => (
            <g key={i} data-corner={i}>
              <circle r={coarse ? 22 : 14} fill="transparent" data-grip="size" style={{ pointerEvents: 'auto', cursor: i % 2 ? 'nesw-resize' : 'nwse-resize', touchAction: 'none' }} />
              <circle r="6.5" fill="#fff" stroke={ACCENT} strokeWidth="2.5" />
            </g>
          ))}
          <g data-turn="">
            <circle r={coarse ? 22 : 14} fill="transparent" data-grip="turn" data-testid="collage-turn" style={{ pointerEvents: 'auto', cursor: 'grab', touchAction: 'none' }} />
            <circle r="8" fill={ACCENT} stroke="#fff" strokeWidth="2.5" />
          </g>
        </g>
      </svg>
      <div ref={toolbarRef} role="toolbar" aria-label="Photo tools" className="absolute flex gap-0.5 p-1 rounded-xl" data-testid="collage-photo-toolbar"
        style={{ visibility: 'hidden', width: 'max-content', background: 'var(--surface)', boxShadow: '0 1px 3px rgba(0,0,0,0.25), 0 4px 14px rgba(0,0,0,0.18)' }}>
        {editor.cell?.d ? (
          <>
            <IconButton size={size} icon={Crop} label="Move the photo inside its edge" active={editor.framing} onClick={() => editor.setFraming(!editor.framing)} />
            <IconButton size={size} icon={BringToFront} label="Bring to the front" onClick={() => editor.pile(true)} />
            <IconButton size={size} icon={SendToBack} label="Send to the back" onClick={() => editor.pile(false)} />
          </>
        ) : (
          <>
            <IconButton size={size} icon={Expand} label="Fill the cell" onClick={act(c => { c.z = 1; c.x = c.y = 0.5 })} />
            <IconButton size={size} icon={Shrink} label="Fit the whole photo" onClick={act(c => { c.z = 0 })} />
          </>
        )}
        <IconButton size={size} icon={FlipHorizontal2} label="Flip" onClick={act(c => { c.f = !c.f })} />
        <IconButton size={size} icon={ArrowLeftRight} label="Swap with another photo" active={editor.swapping} onClick={() => editor.startSwap()} />
        <IconButton size={size} icon={ImageMinus} label="Take photo out" onClick={() => editor.takeOut()} />
      </div>
      <div role="group" aria-label="View" data-testid="collage-view" className={`absolute flex items-center gap-0.5 p-1 rounded-xl ${coarse ? 'flex-col-reverse' : ''}`}
        style={{ bottom: 12, right: coarse ? 4 : 12, background: 'var(--surface)', boxShadow: '0 1px 3px rgba(0,0,0,0.25), 0 4px 14px rgba(0,0,0,0.18)' }}>
        {view.zoom > 1 && <IconButton size={viewSize} icon={Hand} label="Drag to move around" active={view.hand} onClick={() => setHand(!live.hand)} />}
        <IconButton size={viewSize} icon={ZoomOut} label="Zoom out" disabled={view.zoom <= 1} onClick={() => zoomView(1 / 1.5)} />
        {(view.zoom > 1 || !coarse) && (
          <button type="button" title="Show the whole collage" aria-label={`Zoom ${Math.round(view.zoom * 100)}%. Show the whole collage`} onClick={() => zoomView(0)} className="fv-ghost rounded-lg text-xs font-medium"
            style={{ width: coarse ? viewSize : 48, height: viewSize, padding: 0, background: 'none', border: 'none', color: 'var(--text)' }}>{Math.round(view.zoom * 100)}%</button>
        )}
        <IconButton size={viewSize} icon={ZoomIn} label="Zoom in" disabled={view.zoom >= MAX_VIEW} onClick={() => zoomView(1.5)} />
      </div>
    </div>
  )
}
