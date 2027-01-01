// The fonts an ad can use. Widths are spelled out as words because that is
// the only form the canvas understands.
export const FONTS = {
  wide: { label: 'Wide', family: 'Archivo', stretch: 'expanded', weight: 800, query: 'Archivo:wdth,wght@62..125,400..900' },
  sans: { label: 'Plain', family: 'Archivo', stretch: 'normal', weight: 600, query: 'Archivo:wdth,wght@62..125,400..900' },
  narrow: { label: 'Narrow', family: 'Archivo', stretch: 'condensed', weight: 600, query: 'Archivo:wdth,wght@62..125,400..900' },
  anton: { label: 'Poster', family: 'Anton', weight: 400, query: 'Anton' },
  bebas: { label: 'Tall', family: 'Bebas Neue', weight: 400, query: 'Bebas+Neue' },
  oswald: { label: 'Tall, rounder', family: 'Oswald', weight: 600, query: 'Oswald:wght@500;600' },
  comic: { label: 'Comic cover', family: 'Barlow Condensed', weight: 900, italic: true, query: 'Barlow+Condensed:ital,wght@1,900' },
  bangers: { label: 'Comic lettering', family: 'Bangers', weight: 400, query: 'Bangers' },
  didone: { label: 'Magazine', family: 'Bodoni Moda', weight: 800, query: 'Bodoni+Moda:opsz,wght@6..96,800' },
  playfair: { label: 'Classic', family: 'Playfair Display', weight: 700, query: 'Playfair+Display:wght@700' },
  round: { label: 'Round', family: 'Montserrat', weight: 800, query: 'Montserrat:wght@600;800' },
  spartan: { label: 'Geometric', family: 'League Spartan', weight: 800, query: 'League+Spartan:wght@800' },
  slab: { label: 'Slab', family: 'Roboto Slab', weight: 900, query: 'Roboto+Slab:wght@900' },
  marker: { label: 'Marker', family: 'Permanent Marker', weight: 400, query: 'Permanent+Marker' },
}

export function fontString(id, size) {
  const f = FONTS[id] || FONTS.sans
  return `${f.italic ? 'italic ' : ''}${f.weight}${f.stretch && f.stretch !== 'normal' ? ` ${f.stretch}` : ''} ${size}px "${f.family}", Arial, sans-serif`
}

const ready = new Set()
const waiting = new Map()
export const fontReady = id => ready.has(id)

// Resolves when it can be drawn with. Without a connection it gives up
// quietly and the text shows in Arial.
export function loadFont(id) {
  const f = FONTS[id]
  if (!f || ready.has(id)) return Promise.resolve()
  if (!waiting.has(id)) {
    waiting.set(id, (async () => {
      const href = `https://fonts.googleapis.com/css2?family=${f.query}&display=swap`
      let link = document.querySelector(`link[href="${href}"]`)
      if (!link) {
        link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href })
        link.loaded = new Promise(ok => { link.onload = ok; link.onerror = ok })
        document.head.append(link)
      }
      await link.loaded
      const faces = await document.fonts.load(fontString(id, 100), 'AaBb$09').catch(() => [])
      if (faces.length) ready.add(id)
      else { waiting.delete(id); link.remove() }
    })())
  }
  return waiting.get(id)
}

export const loadFonts = ids => Promise.all([...new Set(ids)].map(loadFont))
