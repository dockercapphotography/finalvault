import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Check, ChevronLeft, ChevronRight, EyeOff, ImagePlus, Images, Maximize, Monitor, Pause, Play, Square, WifiOff, X } from 'lucide-react'
import Button from '../components/ui/Button.jsx'
import Toggle from '../components/ui/Toggle.jsx'
import GalleryPhotoPicker from '../components/tools/GalleryPhotoPicker.jsx'
import { fieldStyle, IconButton, PanelSection, RangeRow, Row, Segmented } from '../components/tools/controls.jsx'
import BoothSlide, { useSignFont } from '../components/booth/BoothSlide.jsx'
import { LAYOUTS, layoutFor } from '../components/booth/show.js'
import PickView from '../components/booth/PickView.jsx'
import { pickSetup } from '../components/booth/PickEvent.jsx'
import { usePicking } from '../components/booth/usePicking.js'
import { useBooth } from '../components/booth/useBooth.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useMediaQuery } from '../hooks/useMediaQuery.js'
import { APP_HEIGHT, useAppHeight } from '../hooks/useAppHeight.js'

// Tools -> Booth screen: the slideshow for a second screen at the booth, and
// its controls. The slideshow itself runs in its own window (BoothShow.jsx).
// Pick photos (PickView.jsx) shows a customer their photos there instead.

const muted = { margin: 0, color: 'var(--text-secondary)' }

function Preview({ booth, phone }) {
  const box = useRef(null)
  const [size, setSize] = useState(null)
  const shape = Math.min(2.4, Math.max(0.42, booth.shape))
  useEffect(() => {
    const measure = () => {
      const r = box.current.getBoundingClientRect()
      const w = Math.min(r.width, (phone ? window.innerHeight * 0.55 : r.height) * shape)
      setSize({ w, h: w / shape })
    }
    const ro = new ResizeObserver(measure)
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [phone, shape])
  const slide = booth.slides[booth.at]
  return (
    <div ref={box} className="w-full flex items-center justify-center" style={phone ? undefined : { flex: 1, minHeight: 0 }}>
      {size && slide && (
        <div className="relative rounded-lg overflow-hidden" data-testid="booth-preview" data-kind={slide.kind} style={{ width: size.w, height: size.h, boxShadow: '0 2px 14px rgba(0,0,0,0.25)' }}>
          <BoothSlide key={slide.key} slide={slide} info={booth.info} settings={booth.settings} width={size.w} height={size.h} />
        </div>
      )}
    </div>
  )
}

function Strip({ booth, onAdd }) {
  const { settings, kept, hidden, slides, at } = booth
  const showing = new Set(slides[at]?.ids)
  const list = settings.ids.filter(id => !hidden.includes(id))
  return (
    <div className="flex items-center gap-2.5 overflow-x-auto shrink-0 px-4 md:px-7 py-3" style={{ background: 'var(--surface)', borderTop: '1px solid var(--border)' }} data-testid="booth-strip">
      <button type="button" onClick={onAdd} className="fv-ghost flex flex-col items-center justify-center gap-1 rounded-lg text-xs font-medium shrink-0" style={{ width: 72, height: 92, border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text)' }}><Images size={16} />Add photos</button>
      {list.map(id => {
        const p = kept.get(id), on = showing.has(id)
        return (
          <div key={id} className="relative shrink-0 group">
            <button type="button" disabled={!p} aria-label="Show this photo now" aria-pressed={on} onClick={() => booth.go(slides.findIndex(s => s.ids.includes(id)))}
              className="block rounded-lg overflow-hidden" style={{ width: 72, height: 92, padding: 0, border: 'none', background: 'var(--surface-raised)', boxShadow: on ? '0 0 0 2px var(--surface), 0 0 0 4px var(--accent)' : 'none' }}>
              {p ? <img src={p.thumb} alt="" className="w-full h-full object-cover" /> : booth.failed.includes(id) ? <span className="text-xs" style={{ color: 'var(--danger)' }}>Not loaded</span>
                : <span className="inline-block w-4 h-4 border-2 rounded-full animate-spin" style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} />}
            </button>
            <button type="button" aria-label="Take this photo off" title="Take off" onClick={() => booth.remove([id])}
              className="absolute top-1 right-1 flex items-center justify-center rounded-full md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
              style={{ width: 22, height: 22, padding: 0, border: 'none', background: 'var(--surface)', color: 'var(--text)', boxShadow: '0 1px 3px rgba(0,0,0,0.35)' }}><X size={13} /></button>
          </div>
        )
      })}
    </div>
  )
}

function LoadState({ booth }) {
  const { settings, loading, failed, hidden, online } = booth
  const total = settings.ids.length - hidden.length
  if (!online) return <p className="text-sm flex items-start gap-2" style={muted} data-testid="booth-load"><WifiOff size={15} className="shrink-0 mt-0.5" />No connection. The slideshow keeps running, and your changes are saved once you&rsquo;re online.</p>
  return (
    <>
      {total > 0 && (loading > 0
        ? <p className="text-sm" style={muted} data-testid="booth-load">Loading photo {total - loading - failed.length + 1} of {total}. Stay online until they&rsquo;re all here.</p>
        : !failed.length && <p className="text-sm flex items-center gap-2" style={{ margin: 0, color: 'var(--success)' }} data-testid="booth-load"><Check size={15} />All loaded. Runs without internet.</p>)}
      {failed.length > 0 && !loading && <div className="text-sm flex items-center justify-between gap-3" style={{ color: 'var(--danger)' }} data-testid="booth-load"><span>{failed.length === 1 ? 'One photo' : `${failed.length} photos`} couldn&rsquo;t be loaded.</span><Button size="sm" variant="secondary" onClick={booth.retry}>Try again</Button></div>}
      {hidden.length > 0 && <div className="text-sm flex items-center justify-between gap-3" style={{ color: 'var(--text-secondary)' }} data-testid="booth-hidden"><span>{hidden.length === 1 ? 'One photo isn’t shown. It was' : `${hidden.length} photos aren’t shown. They were`} deleted, the gallery is locked, or only the people in them may see them.</span><Button size="sm" variant="secondary" onClick={() => booth.change({ ids: settings.ids.filter(id => !hidden.includes(id)) }, { photosChanged: true })}>Remove</Button></div>}
    </>
  )
}

function Panel({ booth, onAdd }) {
  const { settings: s, info, change, photos } = booth
  const n = s.ids.length - booth.hidden.length, layout = layoutFor(s, booth.tall)
  return (
    <>
      <PanelSection title="Photos">
        <Row label={n === 1 ? '1 photo' : `${n} photos`}><Button size="sm" variant="secondary" onClick={onAdd}><ImagePlus size={14} /><span data-testid="booth-add">Add photos</span></Button></Row>
        <LoadState booth={booth} />
      </PanelSection>
      <PanelSection title="Slideshow">
        <Segmented label="Layout" value={layout} onChange={to => change({ layout: to })} options={LAYOUTS} />
        {layout !== 'one' && !booth.tall && photos.some(p => p.w > p.h) && <p className="text-sm" style={muted}>Wide photos always get the screen to themselves.</p>}
        <RangeRow id="booth-seconds" label="Every" min={3} max={30} value={s.seconds} onChange={seconds => change({ seconds })} format={v => `${v} sec`} />
        <Toggle checked={s.shuffle} onChange={shuffle => change({ shuffle })} label="Shuffle" testId="booth-shuffle" />
      </PanelSection>
      <PanelSection title="Order code and prices">
        {info && !info.code ? (
          <p className="text-sm" style={muted}>Set up your <Link to="/tools/orders" style={{ color: 'var(--accent-ink, var(--accent))' }}>order page</Link> to show its code and prices here.</p>
        ) : (
          <>
            <Toggle checked={s.code} onChange={code => change({ code })} label="Show the order code" testId="booth-code" />
            {s.code && info && !info.open && <p className="text-sm rounded-lg px-3 py-2.5" style={{ margin: 0, background: 'var(--surface-raised)', color: 'var(--text)' }}>Your <Link to="/tools/orders" style={{ color: 'var(--accent-ink, var(--accent))' }}>order page</Link> isn&rsquo;t taking orders right now.</p>}
            {s.code && (
              <>
                <label className="flex flex-col gap-1.5 text-sm" style={{ color: 'var(--text)' }}>Headline<input value={s.headline} maxLength={40} placeholder="Scan to order" onChange={e => change({ headline: e.target.value })} style={fieldStyle} data-testid="booth-headline" /></label>
                {info?.items.length > 0 && (
                  <Row label="Show prices after every" htmlFor="booth-prices">
                    <select id="booth-prices" value={s.prices} onChange={e => change({ prices: Number(e.target.value) })} style={{ ...fieldStyle, width: 118 }}>
                      {[5, 10, 15, 20, 30].map(v => <option key={v} value={v}>{v} photos</option>)}<option value={0}>Never</option>
                    </select>
                  </Row>
                )}
                <Row label="Colors and font"><Link to="/tools/orders?tab=sign" style={{ color: 'var(--accent-ink, var(--accent))' }}>Same as your sign</Link></Row>
              </>
            )}
          </>
        )}
      </PanelSection>
    </>
  )
}

export default function BoothScreen({ session }) {
  const navigate = useNavigate()
  const phone = useMediaQuery('(max-width: 899px)')
  const booth = useBooth(session.user.id)
  const [picking, setPicking] = useState(false)
  const setup = useMemo(() => pickSetup(booth.settings, booth.info), [booth.settings, booth.info])
  const pick = usePicking(session.user.id, booth.screen, setup)
  const [params, setParams] = useSearchParams()
  const [checking, setChecking] = useState(false)
  const narrow = useMediaQuery('(max-width: 1239px)')
  const choosing = params.get('tab') === 'pick' && !(phone && pick.link === 'unsupported')
  const setTab = to => setParams(to === 'pick' ? { tab: 'pick' } : {}, { replace: true })
  const { settings, screen, slides, message } = booth
  useAppHeight()
  useDocumentTitle(pick.problems.length ? `(!) ${pick.problems[0].title}` : 'Booth screen')
  useSignFont(booth.info)
  const slide = slides[booth.at]
  const on = !!screen
  const addPhotos = () => setPicking(true)

  const tabs = (
    <div className={phone ? '' : 'shrink-0'} style={phone ? undefined : { width: narrow ? 230 : 290 }} data-testid="booth-tabs">
      <Segmented label="What to do" value={choosing ? 'pick' : 'show'} onChange={setTab} options={[['show', 'Slideshow'], ['pick', 'Pick photos']]} />
    </div>
  )

  const taken = message && (
    <div role={message.bad ? 'alert' : 'status'} data-testid="booth-message" className="absolute z-20 flex items-center gap-3 rounded-xl text-sm shadow-lg"
      style={{ left: '50%', bottom: 14, transform: 'translateX(-50%)', width: 'max-content', maxWidth: 'calc(100% - 24px)', padding: '4px 4px 4px 14px', background: message.bad ? '#92400e' : 'var(--fill-pop, #111827)', color: '#fff' }}>
      <span style={{ padding: '6px 0' }}>{message.text}</span>
      {message.undo && <button type="button" onClick={message.undo} className="font-semibold underline" style={{ background: 'none', border: 'none', padding: '8px 4px', color: 'inherit', cursor: 'pointer' }}>Undo</button>}
      <button type="button" aria-label="Close message" onClick={() => booth.setMessage(null)} className="flex items-center justify-center shrink-0" style={{ width: 32, height: 32, padding: 0, background: 'none', border: 'none', color: 'inherit', cursor: 'pointer' }}><X size={15} /></button>
    </div>
  )

  return (
    <div className="fv-tool flex flex-col" style={{ height: APP_HEIGHT, background: 'var(--bg)' }}>
      <header className="flex items-center gap-2 shrink-0" style={{ height: phone ? 56 : 64, padding: phone ? '0 12px 0 4px' : '0 24px 0 12px', background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
        <IconButton icon={ArrowLeft} iconSize={18} size={phone ? 44 : 36} label="Back to Tools" onClick={() => navigate('/tools')} />
        <h1 className="text-base font-semibold whitespace-nowrap" style={{ margin: narrow ? '0 8px 0 0' : '0 16px 0 0', color: 'var(--text)' }}>Booth screen</h1>
        {!phone && tabs}
        <span className="mr-auto" />
        {pick.link === 'on' && (!phone || choosing) && (
          <button type="button" aria-expanded={choosing && checking} onClick={() => { setChecking(!(choosing && checking)); setTab('pick') }} data-testid="pick-lightroom" aria-label={pick.problems.length ? undefined : 'Lightroom connected'} className="fv-ghost inline-flex items-center gap-2 rounded-lg text-sm font-medium whitespace-nowrap px-3.5 py-2 mr-2"
            style={pick.problems.length ? { background: 'var(--warning-subtle)', border: '1px solid var(--line-amber, var(--warning))', color: 'var(--text)' } : { background: 'var(--surface)', border: '1px solid var(--border-strong)', color: 'var(--text)' }}>
            <span className="rounded-full" style={{ width: 9, height: 9, background: pick.problems.length ? 'var(--warning)' : '#16a34a' }} />{pick.problems.length ? `${phone ? '' : 'Lightroom: '}${pick.problems.length === 1 ? '1 problem' : `${pick.problems.length} problems`}` : phone ? 'Lr' : narrow ? 'Lightroom' : 'Lightroom connected'}
          </button>
        )}
        {on && !narrow && <span className="text-sm whitespace-nowrap inline-flex items-center gap-2 mr-2" style={{ color: 'var(--text)' }} data-testid="booth-on"><span className="rounded-full" style={{ width: 9, height: 9, background: '#16a34a' }} />{screen.full ? 'On the monitor' : 'Monitor window is open'}</span>}
        {on && !phone && !screen.full && booth.ownsWindow && <Button variant="secondary" onClick={booth.fill}><Maximize size={15} /><span className="whitespace-nowrap">{narrow ? 'Fill' : 'Fill the monitor'}</span></Button>}
        {on ? <Button variant="secondary" onClick={booth.stop}><Square size={14} /><span data-testid="booth-stop">Stop</span></Button>
          : ((settings?.ids.length > 0 && slides.length > 0) || (choosing && pick.link === 'on')) && <Button onClick={booth.start}><Monitor size={15} /><span data-testid="booth-start">{narrow ? 'Start' : 'Start on the monitor'}</span></Button>}
      </header>
      {phone && pick.link !== 'unsupported' && <div className="shrink-0 px-3 py-2" style={{ background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>{tabs}</div>}

      {choosing ? <PickView pick={pick} booth={booth} setup={setup} checking={checking} setChecking={setChecking} /> : !settings ? (
        <div className="flex-1 flex items-center justify-center"><div className="w-6 h-6 border-2 rounded-full animate-spin" style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} /></div>
      ) : !settings.ids.length ? (
        <div className="relative flex-1 min-h-0 overflow-y-auto flex p-4">
          <div className="m-auto w-full rounded-2xl p-6 md:p-10 text-center flex flex-col items-center gap-3" style={{ maxWidth: 560, background: 'var(--surface)', border: '1px solid var(--border)' }} data-testid="booth-welcome">
            <Monitor size={34} strokeWidth={1.5} style={{ color: 'var(--accent-ink, var(--accent))' }} />
            <h2 className="text-xl font-semibold" style={{ margin: 0, color: 'var(--text)' }}>A slideshow for your booth</h2>
            <p className="text-sm" style={{ ...muted, maxWidth: 420 }}>Shows your photos, order code and prices on your booth’s monitor. Add the photos while you have internet. After that it runs without.</p>
            <Button onClick={addPhotos} size="lg"><Images size={16} /><span data-testid="booth-first">Choose photos</span></Button>
          </div>
          {taken}
        </div>
      ) : (
        <div className={`relative flex-1 min-h-0 flex ${phone ? 'flex-col overflow-y-auto' : ''}`}>
          <div className={`relative flex flex-col min-w-0 ${phone ? 'shrink-0' : 'flex-1 min-h-0'}`}>
            <div className="flex flex-col gap-4 p-4 md:p-7" style={{ background: 'var(--surface-raised)', ...(phone ? {} : { flex: 1, minHeight: 0 }) }}>
              <h2 className="text-sm font-semibold shrink-0" style={{ margin: 0, color: 'var(--text)' }}>{pick.picture ? 'A customer is picking photos. The slideshow goes on after that.' : on ? (screen.paused ? 'Paused on the monitor' : 'On the monitor now') : 'Preview'}</h2>
              <Preview booth={booth} phone={phone} />
              <div className="flex flex-wrap items-center justify-center gap-2.5 shrink-0">
                <Button variant="secondary" size="lg" onClick={() => booth.step(-1)}><ChevronLeft size={16} />Back</Button>
                {on && <Button size="lg" onClick={() => booth.pause(!screen.paused)}>{screen.paused ? <Play size={15} /> : <Pause size={15} />}<span data-testid="booth-pause">{screen.paused ? 'Play' : 'Pause'}</span></Button>}
                <Button variant="secondary" size="lg" onClick={() => booth.step(1)}>Next<ChevronRight size={16} /></Button>
                {slide?.ids.length > 0 && <Button variant="secondary" size="lg" className="md:ml-6" onClick={() => booth.remove(slide.ids)}><EyeOff size={15} /><span data-testid="booth-off">{slide.ids.length === 1 ? 'Take this off' : 'Take these off'}</span></Button>}
              </div>
            </div>
            <Strip booth={booth} onAdd={addPhotos} />
            {!phone && taken}
          </div>
          <aside aria-label="Settings" className={phone ? '' : 'overflow-y-auto shrink-0'} style={{ background: 'var(--surface)', ...(phone ? { borderTop: '1px solid var(--border)' } : { width: 340, borderLeft: '1px solid var(--border)' }) }} data-testid="booth-panel"><Panel booth={booth} onAdd={addPhotos} /></aside>
        </div>
      )}
      {phone && settings?.ids.length > 0 && message && <div className="fixed inset-x-0 bottom-0 z-30" style={{ height: 0 }}>{taken}</div>}
      {picking && <GalleryPhotoPicker existing={new Set(settings?.ids)} onClose={() => setPicking(false)} onAdd={rows => { setPicking(false); booth.add(rows) }} />}
    </div>
  )
}
