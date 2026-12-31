import { useEffect, useRef } from 'react'

// A square picture of a photo in the collage, drawn from the copy in memory.
export default function PhotoThumb({ photo }) {
  const ref = useRef(null)
  const source = photo.cv || photo.low
  useEffect(() => {
    const cv = ref.current
    if (!cv || !source) return
    const g = cv.getContext('2d'), s = Math.max(120 / source.width, 120 / source.height)
    g.imageSmoothingQuality = 'high'
    g.drawImage(source, 60 - (source.width * s) / 2, 60 - (source.height * s) / 2, source.width * s, source.height * s)
  }, [source])
  return <canvas ref={ref} width={120} height={120} className="block w-full h-full" />
}
