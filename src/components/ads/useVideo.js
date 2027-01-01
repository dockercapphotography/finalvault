import { useEffect, useRef, useState } from 'react'
import { SIZES } from './engine.js'
import { drawFrame, videoLength } from './motion.js'
import { spotKey } from './styles.js'

// The video on a canvas that is `width` wide, and its clock. It starts over
// when another way to move is picked.
export function useVideo({ editor, version, width, size = 'story', paused = false }) {
  const { W, H } = SIZES.story, height = (width * H) / W
  const ref = useRef(null)
  const [playing, setPlaying] = useState(true)
  const [now, setNow] = useState(0)
  const clock = useRef(0), replay = useRef(editor.replay.n)
  const length = videoLength(editor.S, editor.S.photos.filter(id => editor.env.pic(id)).length)
  const dpr = Math.min(1.5, window.devicePixelRatio || 1)

  const draw = useRef(null)
  useEffect(() => {
    draw.current = () => {
      editor.videoAt = clock.current
      const c = ref.current
      if (!c) return
      const w = Math.round(width * dpr), h = Math.floor((w * H) / W)
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h }
      const g = c.getContext('2d'), page = editor.storyPage
      g.setTransform(1, 0, 0, 1, 0, 0)
      drawFrame(g, w / W, editor.S, page, editor.envFor(spotKey(editor.S, size, page)), Math.min(clock.current, length - 0.01), size)
    }
    if (replay.current !== editor.replay.n) {
      replay.current = editor.replay.n
      clock.current = editor.replay.at
      setNow(clock.current)
      setPlaying(true)
    }
    draw.current()
  }, [editor, version, width, height, dpr, length, W, H, size])

  const going = playing && !paused
  useEffect(() => {
    if (!going) return undefined
    let id, last = performance.now()
    const tick = t => {
      clock.current = (clock.current + Math.min(0.1, Math.max(0, (t - last) / 1000))) % length // a frame's time can be from before we started
      last = t
      draw.current()
      setNow(clock.current)
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [going, length])

  const seek = t => { clock.current = t; setPlaying(false); setNow(t); draw.current() }
  return { ref, width, height, now, length, playing, setPlaying, seek }
}
