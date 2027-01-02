import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, Plus } from 'lucide-react'
import Button from '../components/ui/Button.jsx'
import { IconButton, Segmented } from '../components/tools/controls.jsx'
import { freshAd } from '../components/ads/editor.js'
import { drawAd, forgetWidths } from '../components/ads/engine.js'
import { listSources, readSource } from '../components/ads/fill.js'
import { loadFonts } from '../components/ads/fonts.js'
import { layout, styleFonts } from '../components/ads/styles.js'
import { getEventLogos } from '../components/ads/store.js'
import { BLANK, GOALS } from '../components/ads/words.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useMediaQuery } from '../hooks/useMediaQuery.js'
import { APP_HEIGHT, useAppHeight } from '../hooks/useAppHeight.js'

// A new ad: what is it about, and where do the words come from?

// Each picture in its own style, to show what is possible.
const LOOKS = { bookings: 'studio', find: 'film', last: 'comic', review: 'blocks', compare: 'magazine', sale: 'studio', giveaway: 'comic' }
const nothing = { pic: () => null, logos: {}, logo: () => null, frame: () => undefined }

function Picture({ goal, width }) {
  const ref = useRef(null)
  const S = useMemo(() => freshAd(goal.id, 'one', LOOKS[goal.id]), [goal])
  useEffect(() => {
    let gone = false
    const draw = () => {
      const c = ref.current
      if (!c || gone) return
      c.width = width * 2; c.height = width * 2.5
      drawAd(c.getContext('2d'), (width * 2) / 1080, layout(S, 'post', { id: 'one', kind: goal.kind }, nothing), {}, nothing)
    }
    draw()
    loadFonts(Object.values(styleFonts(S))).then(() => { forgetWidths(); draw() })
    return () => { gone = true }
  }, [S, goal, width])
  return <canvas ref={ref} aria-hidden="true" className="rounded" style={{ width, height: width * 1.25, display: 'block' }} />
}

export default function AdNew() {
  const navigate = useNavigate()
  const photos = useLocation().state?.photos || [] // picked on another page
  const phone = useMediaQuery('(max-width: 767px)')
  const [goal, setGoal] = useState(GOALS[0])
  const [format, setFormat] = useState('one')
  const [sources, setSources] = useState(null)
  const [source, setSource] = useState(null) // null: not chosen yet
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const side = useRef(null)
  useAppHeight()
  useDocumentTitle('New ad')
  useEffect(() => { listSources().then(setSources).catch(() => setSources([])) }, [])
  const chosen = goal.fill ? source ?? sources?.[0]?.id ?? '' : ''

  function choose(g) {
    setGoal(g)
    if (phone) setTimeout(() => side.current?.scrollIntoView({ behavior: 'smooth' }), 50)
  }

  async function make() {
    setBusy(true)
    setError('')
    try {
      const state = freshAd(goal.id, format)
      let name = goal.title
      if (chosen) {
        const [got, logos] = await Promise.all([readSource(chosen), chosen.startsWith('page:') ? getEventLogos().catch(() => ({})) : {}])
        state.source = chosen
        if (got.title) { state.words = { ...state.words, ...(goal.id === 'last' ? { sub: got.title } : { title: got.title }) }; name = `${got.title}: ${goal.title.toLowerCase()}` }
        if (got.offers?.length && goal.id !== 'find') state.words.offers = got.offers
        state.spots = { on: !!goal.spots && got.spots != null, n: got.spots ?? null }
        state.event = logos[chosen.slice(5)] || null
      }
      navigate(`/tools/ads/${crypto.randomUUID()}`, { state: { isNew: true, start: { name, state }, photos } })
    } catch {
      setError('That couldn’t be loaded. Check your connection, or choose “Nothing”.')
      setBusy(false)
    }
  }

  return (
    <div className="fv-tool flex flex-col" style={{ height: APP_HEIGHT, background: 'var(--bg)' }}>
      <header className="flex items-center gap-2 shrink-0" style={{ height: phone ? 56 : 64, padding: phone ? '0 12px 0 4px' : '0 24px 0 12px', background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
        <IconButton icon={ArrowLeft} iconSize={18} size={phone ? 44 : 36} label="Back to your ads" onClick={() => navigate('/tools/ads')} />
        <h1 className="text-base font-semibold" style={{ margin: 0, color: 'var(--text)' }}>New ad</h1>
      </header>
      <div className="flex-1 min-h-0 overflow-y-auto md:overflow-hidden flex flex-col md:flex-row">
        <main className="flex-1 min-w-0 md:overflow-y-auto p-4 md:p-8">
          <h2 className="text-xl font-semibold" style={{ margin: '0 0 18px', color: 'var(--text)' }}>What are you posting?</h2>
          <div className="grid gap-3.5" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${phone ? 150 : 200}px, 1fr))`, maxWidth: 1100 }}>
            {GOALS.map(g => (
              <button key={g.id} type="button" aria-pressed={goal === g} onClick={() => choose(g)} data-testid={`ad-goal-${g.id}`} className="flex flex-col items-center gap-3 rounded-2xl text-left p-3"
                style={{ background: goal === g ? 'rgba(var(--tint, 99,102,241),0.08)' : 'var(--surface)', border: `2px solid ${goal === g ? 'var(--accent)' : 'var(--border)'}`, color: 'var(--text)', cursor: 'pointer' }}>
                <Picture goal={g} width={phone ? 122 : 164} />
                <span className="w-full"><span className="block text-sm font-semibold">{g.title}</span><span className="block text-xs" style={{ color: 'var(--text-secondary)' }}>{g.text}</span></span>
              </button>
            ))}
            <button type="button" aria-pressed={goal === BLANK} onClick={() => choose(BLANK)} data-testid="ad-goal-blank" className="flex flex-col items-center justify-center gap-2 rounded-2xl text-sm font-semibold"
              style={{ minHeight: 200, border: `2px ${goal === BLANK ? 'solid var(--accent)' : 'dashed var(--border-strong)'}`, background: goal === BLANK ? 'rgba(var(--tint, 99,102,241),0.08)' : 'var(--surface)', color: 'var(--text)', cursor: 'pointer' }}>
              <Plus size={24} />Blank<span className="text-xs font-normal" style={{ color: 'var(--text-secondary)' }}>Start from nothing</span>
            </button>
          </div>
        </main>
        <aside ref={side} className="shrink-0 flex flex-col" style={{ width: phone ? 'auto' : 340, background: 'var(--surface)', ...(phone ? { borderTop: '1px solid var(--border)' } : { borderLeft: '1px solid var(--border)' }) }}>
          <div className="flex-1 min-h-0 md:overflow-y-auto flex flex-col gap-5 p-5">
            <div className="flex flex-col gap-3">
              <h2 className="text-base font-semibold" style={{ margin: 0, color: 'var(--text)' }}>{goal.title}</h2>
              <Segmented label="Format" options={[['one', 'One image'], ['slides', `${goal.slides.length} slides`]]} value={format} onChange={setFormat} />
              <p className="text-sm" style={{ margin: 0, color: 'var(--text-secondary)' }}>A matching story and video are made too.{photos.length > 0 && ` Your ${photos.length === 1 ? 'photo is' : `${photos.length} photos are`} added when it opens.`}</p>
            </div>
            {goal.fill && (
              <fieldset className="flex flex-col gap-2" style={{ border: 'none', padding: 0, margin: 0 }}>
                <legend className="text-sm font-semibold mb-2" style={{ padding: 0, color: 'var(--text)' }}>Fill it in from</legend>
                {!sources && <p className="text-sm" style={{ margin: 0, color: 'var(--text-secondary)' }}>Loading…</p>}
                {sources && [...sources, { id: '', name: 'Nothing', text: 'Type it yourself' }].map(s => (
                  <label key={s.id} className="flex items-center gap-3 rounded-xl px-3.5 py-2.5" style={{ border: `1px solid ${chosen === s.id ? 'var(--accent)' : 'var(--border)'}`, background: chosen === s.id ? 'rgba(var(--tint, 99,102,241),0.08)' : 'transparent', color: 'var(--text)', cursor: 'pointer' }}>
                    <input type="radio" name="source" checked={chosen === s.id} onChange={() => setSource(s.id)} style={{ width: 16, height: 16, accentColor: 'var(--accent)' }} />
                    <span className="min-w-0"><span className="block text-sm font-medium truncate">{s.name}</span><span className="block text-xs" style={{ color: 'var(--text-secondary)' }}>{s.text}</span></span>
                  </label>
                ))}
              </fieldset>
            )}
          </div>
          <div className="p-4 flex flex-col gap-2" style={{ borderTop: '1px solid var(--border)' }}>
            {error && <p role="alert" className="text-sm" style={{ margin: 0, color: 'var(--danger)' }}>{error}</p>}
            <Button size="lg" disabled={busy || (goal.fill && !sources)} onClick={make}><span data-testid="ad-make">{busy ? 'Making it…' : 'Make the ad'}</span></Button>
          </div>
        </aside>
      </div>
    </div>
  )
}
