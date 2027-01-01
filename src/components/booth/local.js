// What the booth screen keeps in this browser, so it runs without internet:
// the photos at screen size, and everything else the monitor shows.
//
// The monitor window reads only from here. Signing out removes all of it.

const DB = 'fv-booth'
let opening = null

function open() {
  opening ||= new Promise((ok, no) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => { req.result.createObjectStore('photos', { keyPath: 'id' }); req.result.createObjectStore('show') }
    req.onsuccess = () => {
      // Another window is signing out: let go, or it could not delete.
      req.result.onversionchange = () => { req.result.close(); opening = null }
      ok(req.result)
    }
    req.onerror = () => { opening = null; no(req.error) }
  })
  return opening
}

async function run(store, mode, work) {
  const db = await open()
  return new Promise((ok, no) => {
    const t = db.transaction(store, mode), req = work(t.objectStore(store))
    t.oncomplete = () => ok(req?.result)
    t.onerror = t.onabort = () => no(t.error || new Error('storage'))
  })
}

// { id, w, h, full, small, blur }: sizes, and three JPEGs
export const putPhoto = photo => run('photos', 'readwrite', s => s.put(photo))
export const getPhoto = id => run('photos', 'readonly', s => s.get(id))
export const photoIds = () => run('photos', 'readonly', s => s.getAllKeys())
export const dropPhotos = ids => run('photos', 'readwrite', s => { ids.forEach(id => s.delete(id)) })

// { userId, settings, photos: [{ id, w, h }], info }
export const putShow = show => run('show', 'readwrite', s => s.put(show, 'now'))
export const getShow = () => run('show', 'readonly', s => s.get('now'))

export async function clearBooth() {
  if (!('indexedDB' in window)) return
  const db = await opening?.catch(() => null)
  db?.close()
  opening = null
  await new Promise(ok => { const r = indexedDB.deleteDatabase(DB); r.onsuccess = r.onerror = r.onblocked = ok })
}

// Messages between the controls and the monitor window.
export const boothChannel = () => new BroadcastChannel('fv-booth')
