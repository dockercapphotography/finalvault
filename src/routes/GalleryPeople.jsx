import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { RefreshCw, Upload } from 'lucide-react'
import Button from '../components/ui/Button.jsx'
import PageBreadcrumb from '../components/ui/PageBreadcrumb.jsx'
import { LockedGalleryScreen } from '../components/poses/PoseUnlock.jsx'
import PeopleDialog from '../components/people/PeopleDialog.jsx'
import PeopleMatch from '../components/people/PeopleMatch.jsx'
import PeopleSend from '../components/people/PeopleSend.jsx'
import PeopleSetup from '../components/people/PeopleSetup.jsx'
import { count } from '../components/people/words.js'
import { useAuthToken } from '../hooks/useAuthToken.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { getGallery } from '../utils/galleryApi.js'
import { supabase } from '../supabaseClient.js'
import { dayName, dayOf, getDelivery, getPeople, getPeopleImages, getSessionPicks, readMissing, setPhotoPeople, stopDelivery, syncDelivery } from '../utils/photoPeopleApi.js'

// Edited photos to the people in them (/galleries/:id/people): matches them,
// then sends everyone a link of their own.
export default function GalleryPeople() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const token = useAuthToken()
  const [gallery, setGallery] = useState(null)
  const [locked, setLocked] = useState(null)
  const [data, setData] = useState(null) // { delivery, people, images, picks }; delivery null: not set up
  const [start, setStart] = useState(null) // what the setup begins with
  const [reading, setReading] = useState(null) // { done, total }
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(null) // failed to save, said once
  const [changing, setChanging] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState(null)
  const answer = useRef(null)
  const round = useRef(0)
  useDocumentTitle(gallery ? `Send to people, ${gallery.title}` : 'Send to people')
  const sending = params.get('step') === 'send'

  const load = useCallback(async () => {
    const mine = ++round.current, old = () => mine !== round.current
    setError(null)
    try {
      const g = await getGallery(id)
      if (old()) return
      setLocked(null)
      setGallery(g)
      const delivery = await getDelivery(id)
      let images = await getPeopleImages(id)
      if (!delivery) {
        const { data: links } = await supabase.from('session_galleries').select('session_id').eq('gallery_id', id).order('created_at', { ascending: false }).limit(1)
        if (old()) return
        setStart({ session: params.get('session') || links?.[0]?.session_id || '', day: params.get('day') })
        setData({ delivery: null, images, people: [], picks: [] })
        return
      }
      if (await readMissing(images, (done, total) => { if (!old()) setReading({ done, total }) })) images = null
      if (old()) return
      setReading(null)
      await syncDelivery(id)
      const [people, fresh, picks] = await Promise.all([getPeople(id), getPeopleImages(id), delivery.session_id ? getSessionPicks(delivery.session_id) : []])
      if (!old()) setData({ delivery, people, images: fresh, picks })
    } catch (err) {
      if (old()) return
      setReading(null)
      if (err?.code === 'gallery_locked') setLocked(err.gallery)
      else setError('This page couldn’t be loaded. Check your connection and try again.')
    }
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps -- session and day only matter the first time
  useEffect(() => { load(); return () => { round.current++ } }, [load]) // eslint-disable-line react-hooks/exhaustive-deps

  const assign = async (images, people, everyone = false) => {
    setSaving(null)
    const ids = new Set(images.map(i => i.id))
    await setPhotoPeople(id, [...ids], people, everyone)
    setData(d => ({
      ...d,
      people: d.people.map(p => ({ ...p, images: [...p.images.filter(x => !ids.has(x)), ...(people.includes(p.id) ? [...ids] : [])] })),
      images: d.images.map(i => (ids.has(i.id) ? { ...i, people_by_hand: true, for_everyone: everyone } : i)),
    }))
  }
  // Answers true once saved, so the page can drop its selection.
  const choose = images => new Promise(resolve => { answer.current = resolve; setDialog(images) })
  const closeDialog = ok => { setDialog(null); answer.current?.(ok); answer.current = null }

  const crumbs = [{ label: 'Galleries', to: '/' }, { label: gallery?.title || 'Gallery', to: `/galleries/${id}` }, { label: 'Send to people' }]
  if (locked) return <LockedGalleryScreen name={locked.title} onUnlocked={load} />

  const { delivery, people = [], images = [], picks = [] } = data || {}
  const owned = new Set(people.flatMap(p => p.images))
  const has = images.filter(i => owned.has(i.id)).length, holders = people.filter(p => p.images.length).length
  const open = images.filter(i => !owned.has(i.id) && !i.people_by_hand).length
  const anySent = people.some(p => p.sent_at)
  const about = delivery && [delivery.sessions?.name || 'A deleted session', delivery.from_at ? dayName(dayOf(delivery.from_at), true) : 'every day'].join(', ')
  const go = step => setParams(step ? { step } : {}, { replace: true })

  return (
    <div className="flex flex-col gap-5" style={{ color: 'var(--text)' }} data-testid="gallery-people">
      <PageBreadcrumb crumbs={crumbs} />
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1" style={{ minWidth: 240 }}>
          <h1 className="text-xl font-semibold" style={{ margin: 0 }}>{!delivery ? 'Send photos to the people in them' : sending ? 'Send to everyone' : 'Whose photos are these?'}</h1>
          {delivery && <p className="text-sm" data-testid="people-about" style={{ margin: '4px 0 0', color: 'var(--text-secondary)' }}>{about}. {count(images.length)}, {has} matched to {holders === 1 ? '1 person' : `${holders} people`}.{' '}
            {!anySent && !busy && <button type="button" onClick={() => setChanging(!changing)} style={{ padding: 0, border: 'none', background: 'none', color: 'var(--accent-ink, var(--accent))' }}>Change</button>}</p>}
        </div>
        {delivery && !changing && (sending
          ? <Button variant="secondary" onClick={() => go(null)} disabled={busy}>Back to the photos</Button>
          : <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={load} disabled={!!reading}><RefreshCw size={14} />Match again</Button>
            <Button variant="secondary" onClick={() => navigate(`/galleries/${id}`)}><Upload size={14} />Add photos</Button>
            <Button onClick={() => go('send')} disabled={!holders}><span data-testid="people-next">Write the email</span></Button>
          </div>)}
      </div>

      {error && <div className="text-sm flex items-center gap-3" role="alert" style={{ color: 'var(--danger)' }}>{error}<Button size="sm" variant="secondary" onClick={load}>Try again</Button></div>}
      {saving && <p className="text-sm" role="alert" style={{ margin: 0, color: 'var(--danger)' }}>{saving}</p>}
      {reading ? <p className="text-sm" role="status" style={{ margin: 0, color: 'var(--text-secondary)' }}>Reading when the photos were taken, {reading.done} of {reading.total}</p>
        : !data && !error && <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 rounded-full animate-spin" style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} /></div>}

      {data && !delivery && start && <PeopleSetup gallery={gallery} photos={images.length} start={start} onDone={load} />}
      {data && delivery && changing && (
        <div className="flex flex-col gap-4">
          <PeopleSetup gallery={gallery} photos={0} changing start={{ session: delivery.session_id || '', day: delivery.from_at ? dayOf(delivery.from_at) : '' }} onDone={async () => { setChanging(false); await load() }} onCancel={() => setChanging(false)} />
          <div className="text-sm flex flex-wrap items-center gap-2" style={{ maxWidth: 620 }}>
            {stopping ? <><span className="flex-1" style={{ minWidth: 220 }}>Everyone with the gallery&rsquo;s link sees all its photos again, also those with someone under 18. Sure?</span>
              <Button variant="danger" onClick={async () => { try { await stopDelivery(id); setStopping(false); setChanging(false); await load() } catch { setSaving('That didn’t work. Check your connection and try again.') } }}>Yes, make it normal</Button><Button variant="secondary" onClick={() => setStopping(false)}>Cancel</Button></>
              : <button type="button" onClick={() => setStopping(true)} style={{ padding: 0, border: 'none', background: 'none', color: 'var(--danger)' }}>Make it a normal gallery again</button>}
          </div>
        </div>
      )}
      {data && delivery && !changing && !reading && (sending
        ? <PeopleSend key={id} gallery={gallery} delivery={delivery} people={people} images={images} open={open} token={token} onBusy={setBusy}
          setPeople={fn => setData(d => ({ ...d, people: fn(d.people) }))} setDelivery={fn => setData(d => ({ ...d, delivery: fn(d.delivery) }))} />
        : <PeopleMatch people={people} images={images} picks={picks} token={token} choose={choose}
          assign={(list, ids) => assign(list, ids).catch(() => setSaving('That didn’t save. Check your connection and try again.'))} />)}
      {dialog && <PeopleDialog images={dialog} people={people} token={token} onClose={() => closeDialog(false)} onSave={async (ids, everyone) => { await assign(dialog, ids, everyone); closeDialog(true) }} />}
    </div>
  )
}
