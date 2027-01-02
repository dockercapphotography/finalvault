import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Bookmark, Clapperboard, EyeOff, Images, Palette, Pencil, Plus, RotateCcw, Trash2, Type, X } from 'lucide-react'
import Button from '../ui/Button.jsx'
import Toggle from '../ui/Toggle.jsx'
import PhotoThumb from '../collage/PhotoThumb.jsx'
import { ColorRow, IconButton, PanelSection, PanelTabs, RangeRow, Segmented, SelectRow, fieldStyle } from '../tools/controls.jsx'
import AdThumb from './AdThumb.jsx'
import CutoutEditor from './CutoutEditor.jsx'
import { MIN_TEXT, contrast } from './engine.js'
import { listReviews, listSources, openSpots, readSource } from './fill.js'
import { FONTS } from './fonts.js'
import { CHANGES, MOTIONS, RAYS, raysOf } from './motion.js'
import { STYLES, styleColors, styleFonts } from './styles.js'
import { deleteLook, getEventLogos, listLooks, saveLook } from './store.js'
import { goalOf } from './words.js'

// The settings on the right. They follow the selection: click a piece and
// only that piece's settings show.

const note = { margin: 0, color: 'var(--text-secondary)', fontSize: 13, lineHeight: '19px' }
const area = { ...fieldStyle, height: 'auto', padding: '8px 10px', lineHeight: '20px', resize: 'vertical' }
const FONT_LIST = Object.entries(FONTS).map(([id, f]) => [id, f.label])

function Field({ label, value, onChange, lines = 1, id, testId, placeholder }) {
  const Tag = lines > 1 ? 'textarea' : 'input'
  return (
    <label className="flex flex-col gap-1.5 text-sm" style={{ color: 'var(--text)' }}>{label}
      <Tag id={id} type={lines > 1 ? undefined : 'text'} rows={lines > 1 ? lines : undefined} value={value || ''} maxLength={lines > 1 ? 600 : 90} placeholder={placeholder} data-testid={testId}
        onChange={e => onChange(e.target.value)} style={lines > 1 ? area : fieldStyle} />
    </label>
  )
}

// ── One selected piece ────────────────────────────────────────────────────

const NAMES = { title: 'Headline', sub: 'Second line', note: 'Small print', cta: 'How to book', close: 'Headline', quote: 'Review', author: 'Name', spots: 'Spots left', before: 'Left label', after: 'Right label', logo: 'Your logo', event: 'Event logo' }

function OfferFields({ editor, offer }) {
  const set = (k, v) => editor.setOffer(offer.id, { [k]: v }, k)
  return (
    <>
      <Field label="Large text" id="ad-text" value={offer.big} onChange={v => set('big', v)} />
      <Field label="Label" value={offer.label} onChange={v => set('label', v)} />
      <Field label="Details" value={offer.detail} onChange={v => set('detail', v)} />
    </>
  )
}

function Swatches({ editor, value, onPick }) {
  const c = styleColors(editor.S), list = [...new Set(['#ffffff', '#000000', c.head, c.text, c.accent, ...editor.photoColors])].slice(0, 9)
  return (
    <div className="flex flex-wrap items-center gap-2">
      {list.map(x => <button key={x} type="button" aria-label={`Color ${x}`} aria-pressed={value === x} onClick={() => onPick(x)} style={{ width: 28, height: 28, padding: 0, borderRadius: '50%', background: x, border: '1px solid rgba(128,128,128,0.5)', boxShadow: value === x ? '0 0 0 2px var(--surface), 0 0 0 4px var(--accent)' : 'none' }} />)}
      <input type="color" aria-label="Another color" value={value} onChange={e => onPick(e.target.value, true)} style={{ width: 34, height: 30, padding: 2, border: '1px solid var(--border)', borderRadius: 8, background: 'var(--surface)' }} />
    </div>
  )
}

function Selected({ editor, el, onPick, onFix }) {
  const own = editor.own[el.key] || {}, S = editor.S
  const isPhoto = el.photo !== undefined, pic = isPhoto && el.photo ? editor.pics.get(el.photo) : null
  const offer = el.role === 'offer' && /^offer\d/.test(el.key) ? editor.offerAt(Number(el.key.slice(5))) : null
  const textual = el.type === 'text'
  const handleOf = el.role === 'handle' ? editor.elements().find(x => x.key === `photo${el.key.slice(6)}`)?.photo : null
  const word = el.word && el.word !== 'spots' ? el.word : null
  const name = isPhoto ? 'Photo' : offer ? 'Price or detail' : el.key === 'offers' ? 'Prices' : handleOf ? 'Cosplayer' : el.extra ? 'Text' : NAMES[el.word || el.key] || 'Text'
  const set = (patch, tag) => editor.adjust(el.key, patch, tag)
  const changed = Object.keys(own).length > 0 || (isPhoto && editor.env.frame(el, el.photo))

  return (
    <div data-testid="ad-selected">
      <div className="sticky top-0 z-10 flex items-center justify-between" style={{ height: 52, padding: '0 8px 0 20px', background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
        <h2 className="text-sm font-semibold" style={{ margin: 0, color: 'var(--text)' }}>{name}</h2>
        <button type="button" onClick={() => editor.select(null)} className="text-sm font-medium" style={{ background: 'none', border: 'none', padding: '8px 12px', color: 'var(--accent-ink, var(--accent))' }}>Done</button>
      </div>

      {(word || offer || el.extra || handleOf || el.key === 'offers') && (
        <PanelSection>
          {offer ? <OfferFields editor={editor} offer={offer} />
            : el.key === 'offers' ? <p style={note}>Change the prices under Words.</p>
              : handleOf ? <Field label="Name or handle" id="ad-text" value={S.handles[handleOf]} onChange={v => editor.edit(s => { s.handles = { ...s.handles, [handleOf]: v } }, 'handle')} />
                : el.extra ? <Field label="Text" id="ad-text" lines={3} value={S.extras[editor.extraKey]?.find(x => x.id === el.key)?.t} onChange={v => editor.setExtra(el.key, v)} />
                  : <Field label="Text" id="ad-text" lines={word === 'quote' ? 5 : 2} value={S.words[word]} onChange={v => editor.setWord(word, v)} testId="ad-text" />}
          {textual && el.size * (own.s || 1) < MIN_TEXT && <p style={{ ...note, color: 'var(--danger)' }} data-testid="ad-small">Too small to read on a phone. Use fewer words or make it bigger.</p>}
        </PanelSection>
      )}

      {isPhoto ? (
        <>
          <PanelSection>
            <RangeRow label="Zoom" id="ad-zoom" min={100} max={500} value={(editor.env.frame(el, el.photo)?.z || 1) * 100} disabled={!pic} onChange={v => editor.frame(el, { z: v / 100 }, 'zoom')} format={v => `${Math.round(v)}%`} />
            <p style={note}>Drag the photo to move it. Scroll over it to zoom.</p>
          </PanelSection>
          {editor.scene ? <PanelSection><p style={note}>{editor.scene.count > 1 ? 'This moves one photo. Use the arrows under the picture for the others. ' : ''}Change the order under Photos.</p></PanelSection> : <PanelSection title="Use another photo" action={<Button size="sm" variant="secondary" onClick={() => onPick(el.key)}>Add</Button>}>
            <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }}>
              {S.photos.map(id => editor.pics.get(id)).filter(Boolean).map(p => (
                <button key={p.id} type="button" aria-label={`Use ${p.name}`} aria-pressed={p.id === el.photo} onClick={() => editor.usePhoto(el.key, p.id)} className="rounded-lg overflow-hidden" style={{ aspectRatio: 1, padding: 0, border: 'none', background: 'var(--surface-raised)', boxShadow: p.id === el.photo ? '0 0 0 2px var(--surface), 0 0 0 4px var(--accent)' : 'none' }}><PhotoThumb photo={p} /></button>
              ))}
            </div>
          </PanelSection>}
          {pic && STYLES[S.style].cut && !editor.scene?.flash && <PanelSection><Cutout editor={editor} pic={pic} onFix={onFix} /></PanelSection>}
          {pic && <PanelSection><Field label="Cosplayer" placeholder="@name" value={S.handles[pic.id]} onChange={v => editor.edit(s => { s.handles = { ...s.handles, [pic.id]: v } }, 'handle')} /></PanelSection>}
        </>
      ) : (
        <PanelSection>
          <RangeRow label="Size" id="ad-size" min={30} max={300} value={(own.s || 1) * 100} onChange={v => set({ s: Math.abs(v - 100) < 1.5 ? undefined : v / 100 }, 'size')} format={v => `${Math.round(v)}%`} />
          <RangeRow label="Turn" id="ad-turn" min={-45} max={45} value={own.r || 0} onChange={v => set({ r: Math.round(v) || undefined }, 'turn')} format={v => `${Math.round(v)}°`} />
        </PanelSection>
      )}

      {textual && (
        <PanelSection>
          <SelectRow label="Font" id="ad-font" value={own.font || ''} options={[['', 'From the style'], ...FONT_LIST]} onChange={v => set({ font: v || undefined })} />
          <Swatches editor={editor} value={el.color?.startsWith('#') ? el.color : '#ffffff'} onPick={(c, live) => set({ color: c }, live && 'color')} />
          <Segmented label="Line up" options={[['left', 'Left'], ['center', 'Center'], ['right', 'Right']]} value={el.al} onChange={v => set({ al: v })} />
        </PanelSection>
      )}
      {el.key === 'event' && <PanelSection><EventBack editor={editor} /></PanelSection>}
      {el.key === 'logo' && <PanelSection title="Color"><LogoColor editor={editor} /></PanelSection>}

      <PanelSection last>
        {changed && <Button variant="secondary" onClick={() => { if (isPhoto) editor.resetFrame(el); else editor.putBack(el.key) }}><RotateCcw size={15} />Put it back</Button>}
        {!isPhoto && <Button variant="secondary" onClick={() => editor.hide(el)}>{el.extra ? <Trash2 size={15} /> : <EyeOff size={15} />}{el.extra ? 'Delete' : 'Hide on this picture'}</Button>}
      </PanelSection>
    </div>
  )
}

const LogoColor = ({ editor }) => <Segmented label="Logo color" options={[['auto', 'Auto'], ['white', 'White'], ['black', 'Black'], ['original', 'As is']]} value={editor.S.logoColor} onChange={v => editor.edit(S => { S.logoColor = v })} />

// The event's logo stays as it is; this only helps it stand out.
const EventBack = ({ editor }) => (
  <div className="flex flex-col gap-2" data-testid="ad-event-back">
    <span className="text-sm" style={{ color: 'var(--text)' }}>Behind the event logo</span>
    <Segmented label="Behind the event logo" options={[['', 'Nothing'], ['shadow', 'Shadow'], ['glow', 'Glow'], ['box', 'White box']]} value={editor.S.event?.back || ''} onChange={v => editor.setEventBack(v)} />
  </div>
)

function Cutout({ editor, pic, onFix }) {
  const busy = editor.cutting.has(pic.id), on = !!pic.mask && editor.S.cut[pic.id] !== false
  return (
    <div className="flex flex-col gap-3">
      <Toggle checked={on} disabled={busy} testId="ad-cutout" onChange={v => editor.setCut(pic.id, v)} label="Cut out the person" description={busy ? 'Removing the background…' : STYLES[editor.S.style].cut} />
      {on && !busy && <Button size="sm" variant="secondary" onClick={() => onFix(pic.id)}><Pencil size={14} />Fix the cutout</Button>}
    </div>
  )
}

// ── Words ─────────────────────────────────────────────────────────────────

function Source({ editor }) {
  const [list, setList] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { listSources().then(setList).catch(() => setList([])) }, [])
  const S = editor.S
  async function use(source) {
    if (!source) { editor.edit(s => { s.source = ''; s.spots = { ...s.spots, on: false, n: null } }); return }
    setBusy(true)
    try {
      const [got, logos] = await Promise.all([readSource(source), source.startsWith('page:') ? getEventLogos().catch(() => ({})) : {}])
      editor.edit(s => {
        s.source = source
        s.caption = undefined // it was about the event before
        s.words = { ...s.words, ...(got.title && (s.goal === 'last' ? { sub: got.title } : { title: got.title })), ...(got.offers?.length && s.goal !== 'find' ? { offers: got.offers } : {}) }
        s.spots = { on: s.spots.on && got.spots != null, n: got.spots ?? null }
        if (logos[source.slice(5)]) s.event = logos[source.slice(5)]
      })
      editor.loadEventLogo()
    } catch {
      editor.say("That couldn't be loaded. Check your connection and try again.", { bad: true })
    }
    setBusy(false)
  }
  if (!list?.length) return null
  return (
    <PanelSection>
      <label className="flex flex-col gap-1.5 text-sm" style={{ color: 'var(--text)' }}>Fill it in from
        <select value={list.some(x => x.id === S.source) ? S.source : ''} disabled={busy} onChange={e => use(e.target.value)} style={fieldStyle} data-testid="ad-source">
          <option value="">Nothing, I&rsquo;ll type it</option>
          {list.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </label>
    </PanelSection>
  )
}

function Offers({ editor }) {
  const { words, goal } = editor.S
  return (
    <PanelSection title={goal === 'giveaway' ? 'Steps' : goal === 'find' ? 'Details' : 'Prices'} action={words.offers.length < 8 && <Button size="sm" variant="secondary" onClick={() => editor.addOffer()}><Plus size={14} />Add</Button>}>
      {words.offers.map(o => (
        <div key={o.id} className="grid gap-1.5 items-center" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr) 32px 30px' }} data-testid="ad-offer">
          <input aria-label="Large text" value={o.big} maxLength={40} onChange={e => editor.setOffer(o.id, { big: e.target.value }, 'big')} style={{ ...fieldStyle, fontWeight: 600, opacity: o.on ? 1 : 0.5 }} />
          <input aria-label="Label" value={o.label} maxLength={40} placeholder="Label" onChange={e => editor.setOffer(o.id, { label: e.target.value }, 'label')} style={{ ...fieldStyle, opacity: o.on ? 1 : 0.5 }} />
          <Toggle checked={o.on} onChange={v => editor.setOffer(o.id, { on: v })} />
          <IconButton icon={X} size={30} iconSize={14} label={`Remove ${o.big}`} onClick={() => editor.removeOffer(o.id)} />
          <input aria-label="Details" value={o.detail} maxLength={60} placeholder="Details" onChange={e => editor.setOffer(o.id, { detail: e.target.value }, 'detail')} style={{ ...fieldStyle, gridColumn: '1 / 3', opacity: o.on ? 1 : 0.5 }} />
        </div>
      ))}
      {words.offers.filter(o => o.on).length > 4 && <p style={note}>The first 4 are shown.</p>}
    </PanelSection>
  )
}

function Review({ editor }) {
  const [list, setList] = useState([])
  useEffect(() => { listReviews().then(setList).catch(() => {}) }, [])
  const { words } = editor.S
  return (
    <PanelSection title="Review">
      {list.length > 0 && (
        <select aria-label="Pick one of your reviews" value="" onChange={e => { const t = list[e.target.value]; editor.edit(S => { S.words = { ...S.words, quote: t.quote, author: t.name } }) }} style={fieldStyle}>
          <option value="">Pick one from your website</option>
          {list.map((t, i) => <option key={t.id || i} value={i}>{t.name}: {t.quote.slice(0, 50)}</option>)}
        </select>
      )}
      <Field label="What they said" lines={5} value={words.quote} onChange={v => editor.setWord('quote', v)} />
      <Field label="Name" value={words.author} onChange={v => editor.setWord('author', v)} />
    </PanelSection>
  )
}

function Words({ editor }) {
  const S = editor.S, goal = goalOf(S.goal), w = S.words, kinds = new Set([goal.kind, ...(S.format === 'slides' ? S.pages.map(p => p.kind) : [])])
  const fileRef = useRef(null)
  const set = k => v => editor.setWord(k, v)
  const show = (k, v) => editor.edit(s => { s.show = { ...s.show, [k]: v } })
  return (
    <>
      {goal.kind !== 'quote' && goal.kind !== 'pair' && <Source editor={editor} />}
      {kinds.has('quote') && <Review editor={editor} />}
      <PanelSection>
        {goal.kind !== 'quote' && <Field label="Headline" value={w.title} onChange={set('title')} testId="ad-title" />}
        {goal.kind !== 'quote' && goal.kind !== 'pair' && <Field label="Second line" value={w.sub} onChange={set('sub')} testId="ad-sub" />}
        {kinds.has('pair') && <div className="grid grid-cols-2 gap-2"><Field label="Left label" value={w.before} onChange={set('before')} /><Field label="Right label" value={w.after} onChange={set('after')} /></div>}
        <Field label="How to book" value={w.cta} onChange={set('cta')} testId="ad-cta" />
        {kinds.has('close') && <Field label="Headline on the last slide" value={w.close} onChange={set('close')} />}
      </PanelSection>
      {goal.kind !== 'quote' && goal.kind !== 'pair' && (
        <>
          <Offers editor={editor} />
          <PanelSection><Field label="Small print" value={w.note} onChange={set('note')} /></PanelSection>
          {S.source.startsWith('page:') && S.spots.n != null && (
            <PanelSection><Toggle checked={S.spots.on} testId="ad-spots" onChange={async v => { const n = v ? await openSpots(S.source).catch(() => S.spots.n) : S.spots.n; editor.edit(s => { s.spots = { on: v, n } }) }} label="Spots left" description={`${S.spots.n} open now. Checked again when you download.`} /></PanelSection>
          )}
        </>
      )}
      <PanelSection title="Logos" last>
        <Toggle checked={S.show.logo !== false} onChange={v => show('logo', v)} label="Your logo" />
        {S.show.logo !== false && <LogoColor editor={editor} />}
        {S.event && <Toggle checked={S.show.event !== false} onChange={v => show('event', v)} label="Event logo" />}
        {S.event && S.show.event !== false && <EventBack editor={editor} />}
        <Button size="sm" variant="secondary" onClick={() => fileRef.current.click()}>{S.event ? 'Change event logo' : 'Add event logo'}</Button>
        {S.source.startsWith('page:') && <p style={note}>It&rsquo;s remembered for this signup page.</p>}
        <input ref={fileRef} type="file" accept="image/*" className="hidden" data-testid="ad-event-file" onChange={e => { const f = e.target.files[0]; e.target.value = ''; if (f) editor.setEventLogo(f) }} />
        <Toggle checked={S.show.handles !== false} onChange={v => show('handles', v)} label="Cosplayer names on photos" />
      </PanelSection>
      {editor.hidden.length > 0 && (
        <PanelSection last>
          <Button variant="secondary" onClick={() => editor.edit(s => { const all = { ...s.ov[editor.placeKey] }; for (const k of editor.hidden) { all[k] = { ...all[k] }; delete all[k].hide } s.ov = { ...s.ov, [editor.placeKey]: all } })}>Show what I hid on this picture</Button>
        </PanelSection>
      )}
    </>
  )
}

// ── Photos ────────────────────────────────────────────────────────────────

const CUTS = Object.values(STYLES).filter(s => s.cut).map(s => s.name)

function Photos({ editor, onPick, onFix }) {
  const S = editor.S, list = S.photos.map(id => editor.pics.get(id)).filter(Boolean)
  return (
    <>
      <PanelSection title={list.length ? 'Photos' : ''} action={list.length > 0 && <Button size="sm" variant="secondary" onClick={() => onPick()}><Plus size={14} />Add</Button>}>
        {!list.length && <><p style={note}>Add a few photos. The first one is the main one; some styles and the videos use more.</p><Button onClick={() => onPick()}><Images size={15} />Add photos</Button></>}
        {list.map((p, i) => (
          <div key={p.id} className="flex flex-col gap-2.5 rounded-xl p-2.5" style={{ border: '1px solid var(--border)' }} data-testid="ad-photo">
            <div className="flex items-center gap-2.5">
              <span className="rounded-lg overflow-hidden shrink-0" style={{ width: 52, height: 52, background: 'var(--surface-raised)' }}><PhotoThumb photo={p} /></span>
              <input aria-label={`Cosplayer in ${p.name}`} placeholder="@cosplayer" value={S.handles[p.id] || ''} maxLength={60} onChange={e => editor.edit(s => { s.handles = { ...s.handles, [p.id]: e.target.value } }, `handle-${p.id}`)} style={fieldStyle} />
              <span className="flex shrink-0">
                <IconButton icon={ArrowUp} size={28} iconSize={14} label="Move up" disabled={i === 0} onClick={() => editor.movePhoto(p.id, -1)} />
                <IconButton icon={ArrowDown} size={28} iconSize={14} label="Move down" disabled={i === list.length - 1} onClick={() => editor.movePhoto(p.id, 1)} />
                <IconButton icon={X} size={28} iconSize={14} label={`Remove ${p.name}`} onClick={() => editor.removePhoto(p.id)} />
              </span>
            </div>
            {p.status === 'missing' ? <p style={note}>This photo can&rsquo;t be loaded right now.</p> : STYLES[editor.S.style].cut && <Cutout editor={editor} pic={p} onFix={onFix} />}
          </div>
        ))}
        {list.length > 0 && !STYLES[S.style].cut && <p style={note} data-testid="ad-no-cut">{STYLES[S.style].name} uses the whole photo. {CUTS.slice(0, -1).join(', ')} and {CUTS[CUTS.length - 1]} can cut the person out.</p>}
      </PanelSection>
    </>
  )
}

// ── Style ─────────────────────────────────────────────────────────────────

function Style({ editor, version }) {
  const S = editor.S, colors = styleColors(S), fonts = styleFonts(S)
  const [looks, setLooks] = useState([])
  const [name, setName] = useState(null)
  useEffect(() => { listLooks().then(setLooks).catch(() => {}) }, [])
  const size = editor.size, page = editor.current
  const weak = contrast(colors.bg, colors.head) < 2.2 && S.style !== 'comic'
  async function save(e) {
    e.preventDefault()
    const n = name.trim()
    if (!n) return
    try { await saveLook(n, editor.look); setName(null); setLooks(await listLooks()); editor.say(`Saved “${n}”.`) } catch { editor.say("It couldn't be saved. Check your connection and try again.", { bad: true }) }
  }
  return (
    <>
      <PanelSection title="Your ad in each style">
        <div className="grid grid-cols-2 gap-2.5">
          {Object.entries(STYLES).map(([id, s]) => (
            <button key={id} type="button" aria-pressed={S.style === id} onClick={() => editor.setStyle(id)} data-testid={`ad-style-${id}`} className="flex flex-col items-center gap-2 rounded-xl text-xs font-medium"
              style={{ padding: '8px 4px 9px', background: S.style === id ? 'rgba(var(--tint, 99,102,241),0.08)' : 'var(--surface)', border: `1px solid ${S.style === id ? 'var(--accent)' : 'var(--border)'}`, boxShadow: S.style === id ? '0 0 0 1px var(--accent)' : 'none', color: 'var(--text)' }}>
              <AdThumb editor={editor} version={version} page={page} size={size} style={id} width={size === 'post' ? 118 : 90} />{s.name}
            </button>
          ))}
        </div>
      </PanelSection>
      <PanelSection title="Colors" action={editor.lookChanged && <button type="button" onClick={() => editor.resetLook()} className="text-sm" style={{ background: 'none', border: 'none', padding: '4px 0', color: 'var(--text-secondary)' }}>Reset</button>}>
        <ColorRow label="Background" id="ad-c-bg" value={colors.bg} onChange={v => editor.setColor('bg', v)} />
        <ColorRow label="Headline" id="ad-c-head" value={colors.head} onChange={v => editor.setColor('head', v)} />
        <ColorRow label={STYLES[S.style].labels?.text || 'Text'} id="ad-c-text" value={colors.text} onChange={v => editor.setColor('text', v)} />
        <ColorRow label="Accent" id="ad-c-accent" value={colors.accent} onChange={v => editor.setColor('accent', v)} />
        {weak && <p style={{ ...note, color: 'var(--danger)' }}>The headline is hard to read on this background.</p>}
        {editor.photoColors.length > 0 && (
          <div className="flex items-center justify-between gap-3 text-sm" style={{ color: 'var(--text)' }}>
            <span>From your photos</span>
            <span className="flex gap-2">{editor.photoColors.slice(0, 5).map(c => <button key={c} type="button" aria-label={`Use ${c}`} title="Use as the accent color" onClick={() => editor.setColor(S.style === 'studio' || S.style === 'blocks' ? 'bg' : 'accent', c)} style={{ width: 26, height: 26, padding: 0, borderRadius: '50%', border: '1px solid rgba(128,128,128,0.5)', background: c }} />)}</span>
          </div>
        )}
      </PanelSection>
      <PanelSection title="Fonts">
        <SelectRow label="Headlines" id="ad-f-head" value={fonts.head} options={FONT_LIST} onChange={v => editor.setFont('head', v)} />
        <SelectRow label="Other text" id="ad-f-body" value={fonts.body} options={FONT_LIST} onChange={v => editor.setFont('body', v)} />
      </PanelSection>
      <PanelSection title="My styles" last>
        {looks.map(l => (
          <div key={l.name} className="flex items-center gap-1">
            <button type="button" onClick={() => editor.setStyle(l.style, l)} className="fv-ghost flex-1 min-w-0 text-left text-sm truncate rounded-lg" style={{ height: 36, padding: '0 10px', border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)' }}>{l.name}</button>
            <IconButton icon={X} iconSize={15} label={`Delete ${l.name}`} onClick={() => deleteLook(l.name).then(() => setLooks(looks.filter(x => x !== l))).catch(() => editor.say("It couldn't be deleted. Try again.", { bad: true }))} />
          </div>
        ))}
        {name === null ? <Button variant="secondary" onClick={() => setName('')}><Bookmark size={15} />Save these colors and fonts</Button> : (
          <form onSubmit={save} className="flex gap-2"><input autoFocus type="text" aria-label="Name" placeholder="Name it" maxLength={40} value={name} onChange={e => setName(e.target.value)} style={fieldStyle} /><Button type="submit">Save</Button></form>
        )}
      </PanelSection>
    </>
  )
}

// ── Video ─────────────────────────────────────────────────────────────────

const ABOUT = { swap: 'The photos change, the rest stays still.', zoom: 'The photo moves slowly while the words come in.', pop: 'Everything lands piece by piece.', cuts: 'One photo and one word at a time, then the whole ad.' }

function VideoTab({ editor }) {
  const v = editor.S.video, set = (patch, tag) => editor.edit(S => { S.video = { ...S.video, ...patch } }, tag), n = editor.S.photos.length
  return (
    <>
      <PanelSection title="How it moves">
        {Object.entries(MOTIONS).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={v.motion === id} onClick={() => editor.setMotion({ motion: id })} data-testid={`ad-motion-${id}`} className="text-left rounded-xl"
            style={{ padding: '10px 14px', background: v.motion === id ? 'rgba(var(--tint, 99,102,241),0.08)' : 'var(--surface)', border: `1px solid ${v.motion === id ? 'var(--accent)' : 'var(--border)'}`, boxShadow: v.motion === id ? '0 0 0 1px var(--accent)' : 'none', color: 'var(--text)' }}>
            <span className="block text-sm font-medium">{label}</span><span className="block text-xs" style={{ color: 'var(--text-secondary)' }}>{ABOUT[id]}</span>
          </button>
        ))}
      </PanelSection>
      <PanelSection>
        {v.motion === 'swap' ? (
          <>
            <Segmented label="How photos change" options={CHANGES} value={v.change} onChange={change => editor.setMotion({ change })} />
            <RangeRow label="Each photo" id="ad-v-sec" min={1} max={5} step={0.5} value={v.sec} onChange={sec => set({ sec }, 'sec')} format={x => `${x} s`} />
            {n < 2 && <p style={note}>Add at least two photos.</p>}
          </>
        ) : <RangeRow label="Length" id="ad-v-len" min={5} max={15} value={v.len} onChange={len => set({ len }, 'len')} format={x => `${x} s`} />}
      </PanelSection>
      {editor.S.style === 'comic' && (
        <PanelSection title="Spinning rays">
          <Segmented label="Spinning rays" options={RAYS} value={raysOf(v)} onChange={rays => set({ rays })} />
        </PanelSection>
      )}
      <PanelSection last>
        <p style={note}>{editor.as === 'story' ? 'In a story, the video looks like your story picture. Move something on one and it moves on the other.'
          : 'A reel has its own arrangement, apart from your story, and keeps words clear of the buttons. Words, photos and style are shared. Use Move things to change where things are.'}</p>
        {editor.movedAny && <Button variant="secondary" onClick={() => editor.putAllBack()}><RotateCcw size={15} /><span data-testid="ad-put-all-back">Put everything back</span></Button>}
        <p style={note}>It has no sound. Add music in Instagram when you post it.</p>
      </PanelSection>
    </>
  )
}

export default function AdPanel({ editor, version, onPick }) {
  const [fixing, setFixing] = useState(null)
  const el = editor.selected
  const tabs = [{ id: 'words', label: 'Words', icon: Type }, { id: 'photos', label: 'Photos', icon: Images }, { id: 'style', label: 'Style', icon: Palette }, ...(editor.view === 'video' ? [{ id: 'video', label: 'Video', icon: Clapperboard }] : [])]
  return (
    <>
      {el && !editor.moving ? <Selected key={el.key} editor={editor} el={el} onPick={onPick} onFix={setFixing} /> : (
        <>
          <PanelTabs tabs={tabs} active={editor.tab} onChange={t => editor.setTab(t)} />
          {editor.tab === 'words' && <Words editor={editor} />}
          {editor.tab === 'photos' && <Photos editor={editor} onPick={onPick} onFix={setFixing} />}
          {editor.tab === 'style' && <Style editor={editor} version={version} />}
          {editor.tab === 'video' && <VideoTab editor={editor} />}
        </>
      )}
      {fixing && <CutoutEditor editor={editor} photo={editor.pics.get(fixing)} onClose={() => setFixing(null)} />}
    </>
  )
}
