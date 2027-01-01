// The folder that the Lightroom plug-in (lightroom/FinalVaultBooth.lrplugin)
// writes to, read by the browser. Nothing is uploaded.
//
//   status.json  written about every second while the plug-in runs
//   index.json   the photos it sent
//   photos/      the pictures
//   marks/       our requests to the plug-in, as small text files

export const FOLDER = 'FinalVault Booth'
export const PLUGIN = '/downloads/finalvault-booth-plugin.zip'
// Phones can't: Lightroom Classic isn't there.
export const canPick = () => !/Android|iPhone|iPad/.test(navigator.userAgent) && typeof window.showDirectoryPicker === 'function' && typeof Worker === 'function'

export const chooseFolder = () => window.showDirectoryPicker({ id: 'fv-booth', mode: 'readwrite', startIn: 'pictures' })
export const allowed = async (dir, ask) => (await dir[ask ? 'requestPermission' : 'queryPermission']({ mode: 'readwrite' })) === 'granted'

export async function readJson(dir, name) {
  return JSON.parse(await (await (await dir.getFileHandle(name)).getFile()).text())
}

// Read into memory right away: the plug-in removes a file once there is a newer one.
export async function readPhoto(dir, file) {
  const f = await (await (await dir.getDirectoryHandle('photos')).getFileHandle(file)).getFile()
  return new Blob([await f.arrayBuffer()], { type: 'image/jpeg' })
}

let count = 0
// The plug-in reads only finished .txt files; the browser writes under another name first.
export async function mark(dir, kind, ids) {
  if (!ids.length) return
  const marks = await dir.getDirectoryHandle('marks')
  const out = await (await marks.getFileHandle(`${Date.now()}-${String(++count).padStart(4, '0')}.txt`, { create: true })).createWritable()
  await out.write(ids.map(id => `${kind} ${id}\n`).join(''))
  await out.close()
}

const draw = (source, w, h) => {
  const cv = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) })
  cv.getContext('2d').drawImage(source, 0, 0, cv.width, cv.height)
  return cv
}

// A smaller JPEG, its shape, and 16 by 16 colors to tell two looks apart.
export async function shrinkPhoto(blob, edge) {
  const full = await createImageBitmap(blob)
  const { width: w, height: h } = full
  const k = Math.min(1, edge / Math.max(w, h)), cv = draw(full, w * k, h * k)
  full.close()
  const small = draw(cv, 16, 16), look = small.getContext('2d').getImageData(0, 0, 16, 16).data
  const out = await new Promise((ok, no) => cv.toBlob(b => (b ? ok(b) : no(new Error('encode'))), 'image/jpeg', 0.82))
  cv.width = cv.height = 0
  return { blob: out, w, h, look }
}

export const sameLook = (a, b) => {
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i])
  return sum / (a.length * 0.75) < 2.5
}
