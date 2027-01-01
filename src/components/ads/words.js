// What an ad can be about: the words each kind starts with, and its slides.

export const ids = () => Math.random().toString(36).slice(2, 9)
const offer = (big, label, detail) => ({ id: ids(), big, label, detail, on: true })

// kind of a slide: what is on it. 'all' has everything.
export const KINDS = {
  all: 'Everything', hook: 'Photo and headline', offers: 'Prices or details', close: 'How to book',
  quote: 'Review', pair: 'Before and after', photo: 'Photo only',
}

export const GOALS = [
  {
    id: 'bookings', title: 'Bookings open', text: 'Prices and how to book', kind: 'all', slides: ['hook', 'offers', 'close'], fill: true,
    words: () => ({ title: 'Your event', sub: 'Bookings open', offers: [offer('$75', '30 min', '7 edited photos'), offer('$125', '60 min', '10 edited photos')], note: 'Lighting and posing help included', cta: 'Book from my bio', close: 'Book yours' }),
  },
  {
    id: 'find', title: 'Find me at the con', text: 'Booth number and hours', kind: 'all', slides: ['hook', 'offers', 'close'], fill: true,
    words: () => ({ title: 'Your event', sub: 'Come find me', offers: [offer('100', 'Booth', 'Main hall'), offer('10 to 6', 'Open', 'Friday to Sunday')], note: '', cta: 'Stop by and say hi', close: 'See you there' }),
  },
  {
    id: 'last', title: 'Last few spots', text: 'How many are left', kind: 'all', slides: ['hook', 'offers', 'close'], fill: true, spots: true,
    words: () => ({ title: 'Last few spots', sub: 'Your event', offers: [offer('$75', '30 min', '7 edited photos'), offer('$125', '60 min', '10 edited photos')], note: '', cta: 'Book from my bio', close: 'Grab yours' }),
  },
  {
    id: 'review', title: 'Client review', text: 'Their words with their photo', kind: 'quote', slides: ['quote', 'close'],
    words: () => ({ title: 'Kind words', sub: '', offers: [], note: '', quote: 'Write or pick a review here.', author: 'Client name', cta: 'Book from my bio', close: 'Your turn' }),
  },
  {
    id: 'compare', title: 'Before and after', text: 'Two photos side by side', kind: 'pair', slides: ['pair', 'close'],
    words: () => ({ title: 'Before and after', sub: '', offers: [], note: '', before: 'Before', after: 'After', cta: 'Book from my bio', close: 'Your turn' }),
  },
  {
    id: 'sale', title: 'Sale or promo', text: 'The offer and when it ends', kind: 'all', slides: ['hook', 'offers', 'close'],
    words: () => ({ title: '20% off', sub: 'All portrait sessions', offers: [], note: 'Ends Sunday', cta: 'Book from my bio', close: 'Don’t miss it' }),
  },
  {
    id: 'giveaway', title: 'Giveaway', text: 'How to enter and when it ends', kind: 'all', slides: ['hook', 'offers', 'close'],
    words: () => ({ title: 'Giveaway', sub: 'Win a cosplay portrait', offers: [offer('Follow', '1', 'my account'), offer('Like', '2', 'this post'), offer('Tag', '3', 'three friends')], note: '', cta: 'Ends Sunday', close: 'Good luck' }),
  },
]
export const BLANK = { id: 'blank', title: 'Blank', text: 'Start from nothing', kind: 'hook', slides: ['hook', 'hook'], words: () => ({ title: 'Your headline', sub: '', offers: [], note: '', cta: '', close: '' }) }
export const goalOf = id => GOALS.find(g => g.id === id) || BLANK

export const shownOffers = w => (w.offers || []).filter(o => o.on && (o.big || o.label || o.detail)).slice(0, 4)

// The text for under the post: as changed by hand, or made from the words.
export const captionOf = S => S.caption ?? caption(S)
export function caption(S) {
  const w = S.words
  const clean = t => (t || '').replace(/\s+/g, ' ').trim()
  const lines = []
  if (S.goal === 'review') lines.push(`“${clean(w.quote)}”${w.author ? ` ${clean(w.author)}` : ''}`)
  else lines.push([clean(w.title), clean(w.sub)].filter(Boolean).join(': '))
  const offers = shownOffers(w).map(o => (S.goal === 'giveaway' ? clean(`${o.label}. ${o.big} ${o.detail}`) : [clean(o.label), [clean(o.big), clean(o.detail)].filter(Boolean).join(', ')].filter(Boolean).join(': ')))
  if (offers.length) lines.push(offers.join('\n'))
  if (w.note) lines.push(`${clean(w.note)}.`.replace(/([.!?])\.$/, '$1'))
  if (S.spots?.on && S.spots.n != null) lines.push(spotsText(S.spots.n))
  if (w.cta) lines.push(`${clean(w.cta)}.`.replace(/([.!?])\.$/, '$1'))
  const handles = [...new Set(S.photos.map(id => clean(S.handles[id])).filter(Boolean))]
  if (handles.length) lines.push(`Cosplay: ${handles.join(' ')}`)
  return lines.filter(Boolean).join('\n\n')
}

export const spotsText = n => (n === 0 ? 'Sold out' : `${n} spot${n === 1 ? '' : 's'} left`)
