// The text at the top of a form, as HTML (minimal, same as MarkdownToolbar).
// Used by SubmitForm.jsx and PickedPhotos.jsx. Colors come from --bk-ink and
// --bk-muted, which the page around it sets.

// Escape before any markdown rule runs: the result is injected with
// dangerouslySetInnerHTML, and the text is written by any photographer.
// None of the supported syntax uses these characters.
function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function renderMarkdown(text) {
  if (!text) return ''
  return escapeHtml(text).split('\n').map(line => {
    if (line.startsWith('## ')) return `<h2 style="font-size:17px;font-weight:700;color:var(--bk-ink);margin:12px 0 6px">${line.slice(3)}</h2>`
    if (line.startsWith('- ')) return `<li style="margin-left:20px;list-style-type:disc;margin-bottom:4px;color:var(--bk-muted)">${applyInline(line.slice(2))}</li>`
    const ol = line.match(/^(\d+)\.\s(.*)/)
    if (ol) return `<li style="margin-left:20px;list-style-type:decimal;margin-bottom:4px;color:var(--bk-muted)">${applyInline(ol[2])}</li>`
    if (line.trim() === '') return '<br/>'
    return `<p style="margin:4px 0;color:var(--bk-muted)">${applyInline(line)}</p>`
  }).join('')
}

function applyInline(text) {
  return text
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
}
