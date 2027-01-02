import { useEffect, useRef, useState } from 'react'
import { getDonePicks, getPaid, savePicks } from '../../utils/boothApi.js'
import { codeImage, packPicks } from './codes.js'

// Sends picks online for their code, tries again until it works, and notices
// when a customer is done. A person's code:
//
//   { id, want, sent, full, code, token, free, done }
//   want/sent: when the picks were saved, and which of those is online
//   full: also when and with which camera the photos were taken
//   done: { at, kept, number, name, invoice, paid }

const RETRY = 8000, LOOK = 5000

export function useCodes({ live, now, update, ask, setup, on }) {
  const [images, setImages] = useState({}) // token -> the code to scan
  const [trouble, setTrouble] = useState(null) // why the last one didn't get online
  const args = useRef({})
  args.current = { setup }
  const busy = useRef(false)

  useEffect(() => {
    if (!on) return undefined
    let gone = false, last = 0
    const patch = (id, make) => update(s => ({ ...s, people: s.people.map(p => (p.id === id && p.code ? { ...p, code: { ...p.code, ...make(p.code) } } : p)) }))
    const photosOf = (s, id) => now.current.photos.filter(p => s.who[p.id] === id).map((p, i) => ({ ...p, n: i + 1 }))

    const send = async () => {
      const s = now.current.state, set = args.current.setup
      if (!s || !set?.session || busy.current || Date.now() - last < RETRY) return
      const ready = (p, list) => list.filter(x => p.picks.ids.includes(x.id)).every(x => x.version > 0)
      const person = s.people.find(p => p.code && p.picks?.ids.length && ((p.code.want !== p.code.sent && !p.code.done) || (p.code.sent && !p.code.full && ready(p, photosOf(s, p.id)))))
      if (!person) return
      busy.current = true
      const { want, id, free } = person.code
      const picks = photosOf(s, person.id).filter(x => person.picks.ids.includes(x.id))
      const full = ready(person, photosOf(s, person.id))
      try {
        const packed = await packPicks(live.dir, picks, x => live.pics.get(x)?.small, set.studio)
        const res = await savePicks({ id, session: set.session, form: set.form, free: free ?? set.free, extra: set.extra, ...packed })
        if (gone) return
        setTrouble(null)
        patch(person.id, () => ({ code: res.code, token: res.token, sent: want, full }))
      } catch (e) {
        last = Date.now()
        // A code of its own means the database said no; without one it was the connection.
        if (!gone) setTrouble(e.code ? e.message : 'offline')
      } finally { busy.current = false }
    }

    const look = async () => {
      const s = now.current.state
      // name: not there on forms filled out before it was kept
      const open = (s?.people || []).filter(p => p.code?.token && (!p.code.done || p.code.done.name === undefined) && Date.now() / 1000 - p.code.want < 86400 * 7)
      const owing = (s?.people || []).filter(p => p.code?.done?.invoice && !p.code.done.paid && Date.now() / 1000 - p.code.done.at < 86400)
      const [rows, paid] = await Promise.all([
        open.length ? getDonePicks(open.map(p => p.code.id)).catch(() => []) : [],
        owing.length ? getPaid(owing.map(p => p.code.done.invoice)).catch(() => []) : [],
      ])
      if (gone) return
      for (const p of owing) if (paid.includes(p.code.done.invoice)) patch(p.id, c => ({ done: { ...c.done, paid: true } }))
      for (const row of rows) {
        const person = open.find(p => p.code.id === row.id)
        const known = !!person.code.done
        patch(person.id, () => ({ done: { at: Date.parse(row.done_at) / 1000, kept: row.kept, number: row.order_number, name: (row.submission?.credit_handle || '').trim(), invoice: row.order_number ? row.invoice_id : null } }))
        if (known) continue // the picks may have changed since
        // What they kept on their phone is what gets edited.
        const dropped = person.picks.ids.filter(x => !row.kept.includes(x))
        update(x => ({ ...x, people: x.people.map(p => (p.id === person.id ? { ...p, picks: { ...p.picks, ids: row.kept } } : p)) }))
        ask('flag', row.kept)
        ask('unflag', dropped)
        ask('green', row.kept)
      }
    }
    const a = setInterval(send, 700), b = setInterval(look, LOOK)
    const wake = () => { last = 0; send(); if (!document.hidden) look() }
    window.addEventListener('online', wake)
    document.addEventListener('visibilitychange', wake)
    return () => { gone = true; clearInterval(a); clearInterval(b); window.removeEventListener('online', wake); document.removeEventListener('visibilitychange', wake) }
  }, [on, live, now, update, ask])

  const draw = token => {
    if (token && !images[token]) codeImage(token).then(svg => setImages(m => (m[token] ? m : { ...m, [token]: svg })), () => {})
    return images[token] || null
  }
  return { draw, trouble }
}
