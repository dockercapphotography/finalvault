// Files from a drag-and-drop. Folders dropped from Finder or Explorer are
// opened, so dropping a whole folder of photos works like dropping the photos.
// Falls back to the plain file list where the browser can't read folders.

export function hasFiles(dataTransfer) {
  return !!dataTransfer && [...(dataTransfer.types || [])].includes('Files')
}

function readEntries(reader) {
  return new Promise((resolve, reject) => reader.readEntries(resolve, reject))
}

async function walk(entry, out) {
  if (entry.isFile) {
    await new Promise(resolve => entry.file(f => { out.push(f); resolve() }, resolve))
  } else if (entry.isDirectory) {
    const reader = entry.createReader()
    // readEntries returns at most ~100 at a time; keep asking until empty.
    for (;;) {
      const batch = await readEntries(reader).catch(() => [])
      if (!batch.length) break
      for (const e of batch) await walk(e, out)
    }
  }
}

export async function filesFromDrop(dataTransfer) {
  const items = [...(dataTransfer?.items || [])]
  const entries = items.map(i => (typeof i.webkitGetAsEntry === 'function' ? i.webkitGetAsEntry() : null))
  if (!items.length || entries.some(e => !e)) return [...(dataTransfer?.files || [])]
  const out = []
  for (const e of entries) await walk(e, out)
  return out
}
