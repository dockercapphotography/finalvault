// Tools: making MP4 files (H.264) in the browser, which Instagram takes as
// they are. Used by the ad maker and the collage maker.

export const FPS = 30
export const canMakeVideo = () => 'VideoEncoder' in window

// Draws `frames` frames on a canvas with draw(g, i) and returns the file, or
// null when stopped() says so.
export async function encodeVideo({ width, height, frames, draw, onProgress, stopped = () => false }) {
  const { Output, Mp4OutputFormat, BufferTarget, CanvasSource, canEncodeVideo } = await import('mediabunny')
  const bitrate = 9_000_000
  if (!canMakeVideo() || !(await canEncodeVideo('avc', { width, height, bitrate }))) throw new Error('This browser can’t make videos. Use a current version of Chrome, Edge or Safari.')
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  const g = c.getContext('2d', { alpha: false })
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })
  const track = new CanvasSource(c, { codec: 'avc', bitrate, keyFrameInterval: 1 })
  output.addVideoTrack(track, { frameRate: FPS })
  await output.start()
  for (let i = 0; i < frames; i++) {
    if (stopped()) { await output.cancel(); return null }
    g.setTransform(1, 0, 0, 1, 0, 0)
    draw(g, i)
    await track.add(i / FPS, 1 / FPS)
    if (i % 6 === 0) { onProgress?.(i / frames); await new Promise(r => setTimeout(r)) } // lets the page breathe
  }
  await output.finalize()
  return new Blob([output.target.buffer], { type: 'video/mp4' })
}
