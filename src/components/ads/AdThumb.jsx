import { useEffect, useRef } from 'react'
import { SIZES } from './engine.js'

// A small live picture of one page, in any style.
export default function AdThumb({ editor, version, page, size = 'post', style, width }) {
  const ref = useRef(null)
  const { W, H } = SIZES[size], h = Math.round((width * H) / W)
  useEffect(() => {
    // A moment later, so dragging and typing stay quick.
    const t = setTimeout(() => {
      const c = ref.current
      if (!c) return
      c.width = width * 2; c.height = Math.floor((c.width * H) / W)
      editor.drawPage(c.getContext('2d'), c.width / W, page, size, style ? { S: { ...editor.S, style } } : undefined)
    }, 120)
    return () => clearTimeout(t)
  }, [editor, version, page, size, style, width, h, W, H])
  return <canvas ref={ref} aria-hidden="true" style={{ width, height: h, display: 'block' }} />
}
