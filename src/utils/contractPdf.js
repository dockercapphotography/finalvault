// A PDF of a contract that hasn't been signed in FinalVault (v1.7.3), for a
// client who signs with their own software. Made in the browser with jsPDF,
// laid out like the signed PDF (the Edge Function generate-contract-pdf):
// same header band, same Markdown rules (the shared parser), Letter size.
// It ends with blank signature lines instead of the signed details, and
// carries no hash: the hash is for the signed copy.
//
// buildContractPdf({ studioName, clientName, title, body, contractId }) -> Blob

import { parseContractMarkdown } from '../../supabase/functions/_shared/contractMarkdown.ts'

const PAGE = { w: 612, h: 792 }
const MARGIN = 60
const INK = [17, 17, 17]
const BODY = [51, 51, 51]
const MUTED = [102, 102, 102]
const FAINT = [153, 153, 153]
const RULE = [217, 217, 217]

// The standard PDF fonts only cover Latin-1; anything else is swapped for
// its nearest plain letter or dropped.
function pdfText(s) {
  return String(s ?? '')
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...').replace(/\u2022/g, '*')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '')
}

export async function buildContractPdf({ studioName, clientName, title, body, contractId }) {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'pt', format: 'letter', orientation: 'portrait' })
  let y = 0

  const color = c => doc.setTextColor(c[0], c[1], c[2])
  const style = (bold, italic) => doc.setFont('helvetica', bold ? (italic ? 'bolditalic' : 'bold') : (italic ? 'italic' : 'normal'))
  const rule = (yy, c = RULE) => { doc.setDrawColor(c[0], c[1], c[2]); doc.setLineWidth(1); doc.line(MARGIN, yy, PAGE.w - MARGIN, yy) }

  function checkNewPage(needed = 16) {
    if (y + needed > PAGE.h - MARGIN - 40) { doc.addPage(); y = MARGIN }
  }

  // Header band, title, who it is for.
  doc.setFillColor(17, 17, 17)
  doc.rect(0, 0, PAGE.w, 50, 'F')
  style(true, false); doc.setFontSize(11); doc.setTextColor(255, 255, 255)
  doc.text(pdfText(String(studioName || 'Photographer').toUpperCase()), MARGIN, 32)
  y = 50 + 50
  style(true, false); doc.setFontSize(18); color(INK)
  doc.text(pdfText(title || 'Contract'), MARGIN, y, { maxWidth: PAGE.w - MARGIN * 2 })
  y += 28
  style(false, false); doc.setFontSize(10); color(MUTED)
  doc.text(pdfText(`Client: ${clientName || 'Client'}  -  Unsigned copy`), MARGIN, y)
  y += 16
  rule(y)
  y += 24

  // Styled runs from x to the right margin, wrapping on spaces. A word that
  // changes style part-way ("**bold**,") stays together.
  function drawRuns(runs, x, size, c) {
    doc.setFontSize(size)
    const words = [[]]
    for (const r of runs) {
      for (const part of pdfText(r.text).split(/( +)/)) {
        if (!part) continue
        if (/^ +$/.test(part)) { if (words[words.length - 1].length) words.push([]); continue }
        words[words.length - 1].push({ text: part, bold: r.bold, italic: r.italic })
      }
    }
    const widthOf = piece => { style(piece.bold, piece.italic); return doc.getTextWidth(piece.text) }
    style(false, false)
    const space = doc.getTextWidth(' ')
    const maxWidth = PAGE.w - MARGIN - x
    let line = []
    let lineWidth = 0
    const flush = () => {
      checkNewPage(size * 1.6)
      y += size
      let cx = x
      line.forEach((w, i) => {
        if (i) cx += space
        for (const p of w) {
          style(p.bold, p.italic); color(c); doc.setFontSize(size)
          doc.text(p.text, cx, y)
          cx += doc.getTextWidth(p.text)
        }
      })
      y += size * 0.6
      line = []
      lineWidth = 0
    }
    for (const w of words) {
      if (!w.length) continue
      const ww = w.reduce((s, p) => s + widthOf(p), 0)
      if (line.length && lineWidth + space + ww > maxWidth) flush()
      lineWidth += (line.length ? space : 0) + ww
      line.push(w)
    }
    if (line.length) flush()
  }

  for (const block of parseContractMarkdown(String(body ?? ''))) {
    if (block.kind === 'blank') { y += 10; checkNewPage(); continue }
    if (block.kind === 'heading') {
      const size = block.level === 1 ? 14 : block.level === 2 ? 12 : 11
      y += 6
      checkNewPage(size * 3)
      drawRuns(block.runs, MARGIN, size, INK)
      y += 2
      continue
    }
    if (block.kind === 'item') {
      checkNewPage()
      const markerY = y + 10
      style(false, false); doc.setFontSize(10); color(BODY)
      doc.text(pdfText(block.marker), MARGIN + 4, markerY)
      drawRuns(block.runs, MARGIN + 22, 10, BODY)
      continue
    }
    // Plain all-capitals lines are drawn bold, as in the signed PDF.
    const runs = block.allCaps ? block.runs.map(r => ({ ...r, bold: true })) : block.runs
    if (runs.every(r => r.bold)) checkNewPage(48)
    drawRuns(runs, MARGIN, 10, block.allCaps ? [38, 38, 38] : BODY)
  }

  // Blank signature lines.
  y += 20
  checkNewPage(190)
  rule(y)
  y += 24
  style(true, false); doc.setFontSize(10); color(BODY)
  doc.text('SIGNATURES', MARGIN, y)
  y += 36
  const half = (PAGE.w - MARGIN * 2 - 30) / 2
  for (const who of ['Client', 'Photographer']) {
    doc.setDrawColor(FAINT[0], FAINT[1], FAINT[2]); doc.setLineWidth(0.75)
    doc.line(MARGIN, y, MARGIN + half, y)
    doc.line(MARGIN + half + 30, y, PAGE.w - MARGIN, y)
    style(false, false); doc.setFontSize(9); color(MUTED)
    doc.text(`${who} signature`, MARGIN, y + 13)
    doc.text('Date', MARGIN + half + 30, y + 13)
    y += 60
  }

  // Footer on every page.
  const pages = doc.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    style(false, false); doc.setFontSize(8); color(FAINT)
    doc.text(pdfText(`FinalVault - Contract ID: ${contractId || ''}  -  Unsigned copy`), MARGIN, PAGE.h - 30)
    doc.text(`Page ${i} of ${pages}`, PAGE.w - MARGIN, PAGE.h - 30, { align: 'right' })
  }

  return doc.output('blob')
}
