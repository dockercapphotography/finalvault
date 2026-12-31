// Shot list PDF for shoot day (v1.7.0 step 10). Made in the browser:
// pdf-lib in the Edge Functions can't embed WebP, so each preview is drawn
// to a canvas and added as a JPEG (the scope's plan, as PoseVault did).
//
// Layout, decided with Nick (Dec 16): one "shoot-day list" -- a row per
// pose with a tick box, its number, the photo, the name, the photographer's
// note and who favorited it, grouped by section, with approved client
// photos as their own "From clients" group. A "Favorites only" switch keeps
// just the poses someone favorited. Letter size, portrait.
//
// buildShotListPdf({
//   studioName, sessionName, sessionDate,
//   groups: [{ title, items: [{ id, name, note, addedBy, favoritedBy: [names], imageUrl }] }],
//   favoritesOnly, onProgress(done, total),
// }) -> Blob
//
// imageUrl is an object URL or any URL the browser can draw; a missing or
// broken image gets a grey "No preview" box instead.

const PAGE = { w: 612, h: 792 }       // US Letter, points
const MARGIN = 40
const THUMB = 78                      // photo box, points
const ROW_GAP = 10
const INK = [17, 24, 39]
const MUTED = [107, 114, 128]
const ACCENT = [99, 102, 241]
const LINE = [229, 231, 235]

// The standard PDF fonts only cover Latin-1; anything else would print as
// garbage, so it's swapped for its nearest plain letter or dropped.
export function pdfText(s) {
  return String(s ?? '')
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...').replace(/\u00B7/g, '-')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '')
}

function formatDate(d) {
  if (!d) return ''
  const date = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T00:00:00`) : new Date(d)
  return date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
}

// A JPEG data URL of the image fitted inside a square (letterboxed in
// white), at 3x the printed size, or null if it can't be drawn.
async function squareJpeg(url, size) {
  if (!url) return null
  try {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.src = url
    await img.decode()
    const px = Math.round(size * 3)
    const canvas = document.createElement('canvas')
    canvas.width = px
    canvas.height = px
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, px, px)
    const scale = Math.min(px / img.naturalWidth, px / img.naturalHeight)
    const w = img.naturalWidth * scale
    const h = img.naturalHeight * scale
    ctx.drawImage(img, (px - w) / 2, (px - h) / 2, w, h)
    return canvas.toDataURL('image/jpeg', 0.82)
  } catch {
    return null
  }
}

export async function buildShotListPdf({ studioName, sessionName, sessionDate, groups, favoritesOnly = false, onProgress }) {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'pt', format: 'letter', orientation: 'portrait' })

  const shown = groups
    .map(g => ({ ...g, items: favoritesOnly ? g.items.filter(i => i.favoritedBy?.length) : g.items }))
    .filter(g => g.items.length)
  const total = shown.reduce((n, g) => n + g.items.length, 0)

  // Photos first, a few at a time, so the layout pass below is quick.
  const images = new Map()
  const all = shown.flatMap(g => g.items)
  let done = 0
  onProgress?.(0, total)
  for (let i = 0; i < all.length; i += 4) {
    await Promise.all(all.slice(i, i + 4).map(async item => {
      images.set(item.id, await squareJpeg(item.imageUrl, THUMB))
      done += 1
      onProgress?.(done, total)
    }))
  }

  const contentW = PAGE.w - MARGIN * 2
  const textX = MARGIN + 22 + 20 + THUMB + 14     // tick box, number, photo, gap
  const textW = PAGE.w - MARGIN - textX
  let y = MARGIN

  function setColor(rgb) { doc.setTextColor(rgb[0], rgb[1], rgb[2]) }

  // Title block (first page only).
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  setColor(ACCENT)
  doc.text(pdfText((studioName || '').toUpperCase()), MARGIN, y + 8, { charSpace: 0.6 })
  y += 26
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(20)
  setColor(INK)
  doc.text(pdfText(`Shot list - ${sessionName || 'Session'}`), MARGIN, y, { maxWidth: contentW })
  y += 18
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  setColor(MUTED)
  const facts = [formatDate(sessionDate), `${total} pose${total === 1 ? '' : 's'}`, favoritesOnly ? 'Favorites only' : null].filter(Boolean).join('  -  ')
  doc.text(pdfText(facts), MARGIN, y)
  y += 22

  function newPage() {
    doc.addPage()
    y = MARGIN
  }

  if (!total) {
    doc.setFontSize(12)
    setColor(MUTED)
    doc.text(favoritesOnly ? 'Nobody has favorited a pose yet.' : 'This shot list has no poses yet.', MARGIN, y + 10)
  }

  let number = 0
  for (const group of shown) {
    // A group heading never sits alone at the bottom of a page.
    if (y + 24 + THUMB > PAGE.h - MARGIN - 20) newPage()
    if (group.title) {
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(12)
      setColor(INK)
      doc.text(pdfText(group.title), MARGIN, y + 10)
      doc.setDrawColor(LINE[0], LINE[1], LINE[2])
      doc.setLineWidth(0.75)
      doc.line(MARGIN, y + 16, PAGE.w - MARGIN, y + 16)
      y += 26
    }

    for (const item of group.items) {
      number += 1
      doc.setFontSize(9.5)
      const noteLines = item.note ? doc.splitTextToSize(pdfText(item.note), textW) : []
      const favText = item.favoritedBy?.length ? `Favorited by ${item.favoritedBy.join(', ')}` : ''
      const favLines = favText ? doc.splitTextToSize(pdfText(favText), textW) : []
      const byText = item.addedBy ? pdfText(`Added by ${item.addedBy}`) : ''
      const textH = 14 + (byText ? 12 : 0) + noteLines.length * 12 + (favLines.length ? 4 + favLines.length * 12 : 0)
      const rowH = Math.max(THUMB, textH)
      if (y + rowH > PAGE.h - MARGIN - 20) newPage()

      // Tick box and number.
      doc.setDrawColor(MUTED[0], MUTED[1], MUTED[2])
      doc.setLineWidth(1)
      doc.roundedRect(MARGIN, y + 2, 13, 13, 2, 2)
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(9)
      setColor(MUTED)
      doc.text(String(number), MARGIN + 22, y + 12)

      // Photo.
      const px = MARGIN + 42
      const img = images.get(item.id)
      if (img) {
        doc.addImage(img, 'JPEG', px, y, THUMB, THUMB, undefined, 'FAST')
        doc.setDrawColor(LINE[0], LINE[1], LINE[2])
        doc.setLineWidth(0.5)
        doc.rect(px, y, THUMB, THUMB)
      } else {
        doc.setFillColor(243, 244, 246)
        doc.rect(px, y, THUMB, THUMB, 'F')
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(8)
        setColor(MUTED)
        doc.text('No preview', px + THUMB / 2, y + THUMB / 2 + 3, { align: 'center' })
      }

      // Name, note, favorites.
      let ty = y + 11
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(11)
      setColor(INK)
      doc.text(doc.splitTextToSize(pdfText(item.name), textW)[0], textX, ty)
      ty += 14
      if (byText) {
        doc.setFont('helvetica', 'italic')
        doc.setFontSize(9)
        setColor(MUTED)
        doc.text(byText, textX, ty)
        ty += 12
      }
      if (noteLines.length) {
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(9.5)
        setColor([55, 65, 81])
        doc.text(noteLines, textX, ty)
        ty += noteLines.length * 12
      }
      if (favLines.length) {
        ty += 4
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(9.5)
        setColor(ACCENT)
        doc.text(favLines, textX, ty)
      }

      y += rowH + ROW_GAP
      doc.setDrawColor(243, 244, 246)
      doc.setLineWidth(0.5)
      doc.line(textX, y - ROW_GAP / 2, PAGE.w - MARGIN, y - ROW_GAP / 2)
    }
    y += 8
  }

  // Footer on every page.
  const pages = doc.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    setColor(MUTED)
    doc.text(pdfText(`${sessionName || ''} shot list`), MARGIN, PAGE.h - 22)
    doc.text(`Page ${p} of ${pages}`, PAGE.w - MARGIN, PAGE.h - 22, { align: 'right' })
  }

  return doc.output('blob')
}

// "Shot list - Emma & Jake.pdf", safe for every file system.
export function shotListPdfFilename(sessionName, favoritesOnly) {
  const base = pdfText(sessionName || 'Session').replace(/[\\/:*?"<>|]+/g, '').trim() || 'Session'
  return `Shot list - ${base}${favoritesOnly ? ' (favorites)' : ''}.pdf`
}
