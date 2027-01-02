const PREVIEW_MAX_LONG_EDGE = 2048
const PREVIEW_QUALITY = 0.82

const WEB_MAX_LONG_EDGE = 2048
const WEB_QUALITY = 0.88

export async function generatePreview(file, watermark = null) {
  const imageBitmap = await loadImageBitmap(file)
  const { width, height } = getResizeDimensions(
    imageBitmap.width, imageBitmap.height, PREVIEW_MAX_LONG_EDGE
  )

  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(imageBitmap, 0, 0, width, height)
  imageBitmap.close()

  if (watermark?.url) {
    try { await compositeWatermark(ctx, watermark, width, height) }
    catch (err) { console.warn('Watermark failed:', err) }
  }

  return await canvas.convertToBlob({ type: 'image/webp', quality: PREVIEW_QUALITY })
}

/**
 * Generate a web-size JPEG for download delivery.
 * Same dimensions and watermark as preview, but JPEG format for universal compatibility.
 * Reuses the already-loaded bitmap from generatePreview pipeline where possible.
 */
export async function generateWebJpeg(file, watermark = null) {
  const imageBitmap = await loadImageBitmap(file)
  const { width, height } = getResizeDimensions(
    imageBitmap.width, imageBitmap.height, WEB_MAX_LONG_EDGE
  )

  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(imageBitmap, 0, 0, width, height)
  imageBitmap.close()

  if (watermark?.url) {
    try { await compositeWatermark(ctx, watermark, width, height) }
    catch (err) { console.warn('Watermark failed:', err) }
  }

  return await canvas.convertToBlob({ type: 'image/jpeg', quality: WEB_QUALITY })
}

const UPLOAD_MAX_LONG_EDGE = 1600
const UPLOAD_QUALITY = 0.85

// Lightweight single-output compressor for direct-upload paths (studio
// logo, dark logo, about photo, testimonial photo) -- these aren't part
// of the main gallery pipeline (no preview/web/original triad, no
// gallery_images row), just one file going straight to R2 via
// /watermark-upload, which does zero processing of its own. Reuses the
// same resize+canvas approach as generatePreview, output as WebP.
// Deliberately not used for favicons -- see this patch's own docstring.
export async function compressForUpload(file, maxLongEdge = UPLOAD_MAX_LONG_EDGE, quality = UPLOAD_QUALITY) {
  const imageBitmap = await loadImageBitmap(file)
  const { width, height } = getResizeDimensions(imageBitmap.width, imageBitmap.height, maxLongEdge)

  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(imageBitmap, 0, 0, width, height)
  imageBitmap.close()

  return await canvas.convertToBlob({ type: 'image/webp', quality })
}

export async function getImageDimensions(file) {
  const bitmap = await loadImageBitmap(file)
  const { width, height } = bitmap
  bitmap.close()
  return { width, height }
}

// Light or dark under the watermark? Decides the color of an automatic one.
function lightUnder(ctx, x, y, w, h) {
  const { data } = ctx.getImageData(Math.max(0, x), Math.max(0, y), Math.max(1, w), Math.max(1, h))
  const step = 4 * Math.max(1, Math.floor(data.length / 4 / 4000))
  let sum = 0, n = 0
  for (let i = 0; i < data.length; i += step, n++) sum += 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]
  return sum / n > 150
}

// watermark: { url, darkUrl, opacity, position, scale }. darkUrl: the black
// version of an automatic one, used where the photo is light.
export async function compositeWatermark(ctx, watermark, canvasWidth, canvasHeight) {
  const open = async url => createImageBitmap(await (await fetch(url)).blob())
  let wmBitmap = await open(watermark.url)
  const wmWidth = Math.round(canvasWidth * (watermark.scale ?? 0.15))
  const wmHeight = Math.round((wmBitmap.height / wmBitmap.width) * wmWidth)
  const PADDING = 8
  const { x, y } = getWatermarkPosition(watermark.position, canvasWidth, canvasHeight, wmWidth, wmHeight, PADDING)
  if (watermark.darkUrl && lightUnder(ctx, Math.round(x), Math.round(y), wmWidth, wmHeight)) {
    wmBitmap.close()
    wmBitmap = await open(watermark.darkUrl)
  }
  ctx.save()
  ctx.globalAlpha = watermark.opacity ?? 0.3
  ctx.drawImage(wmBitmap, x, y, wmWidth, wmHeight)
  ctx.restore()
  wmBitmap.close()
}

function getWatermarkPosition(position, cW, cH, wmW, wmH, pad) {
  switch (position) {
    case 'top-left':     return { x: pad, y: pad }
    case 'top-right':    return { x: cW - wmW - pad, y: pad }
    case 'bottom-left':  return { x: pad, y: cH - wmH - pad }
    case 'center':       return { x: (cW - wmW) / 2, y: (cH - wmH) / 2 }
    case 'bottom-right':
    default:             return { x: cW - wmW - pad, y: cH - wmH - pad }
  }
}

function getResizeDimensions(w, h, maxLongEdge) {
  if (w <= maxLongEdge && h <= maxLongEdge) return { width: w, height: h }
  if (w >= h) return { width: maxLongEdge, height: Math.round((h / w) * maxLongEdge) }
  return { width: Math.round((w / h) * maxLongEdge), height: maxLongEdge }
}

async function loadImageBitmap(file) {
  try { return await createImageBitmap(file) }
  catch { return await loadViaBlobUrl(file) }
}

async function loadViaBlobUrl(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = async () => {
      URL.revokeObjectURL(url)
      try { resolve(await createImageBitmap(img)) }
      catch (err) { reject(err) }
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`Failed to load: ${file.name}`)) }
    img.src = url
  })
}
