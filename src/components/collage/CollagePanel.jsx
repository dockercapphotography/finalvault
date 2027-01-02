import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BringToFront, GalleryHorizontal, ImagePlus, LayoutGrid, Palette, Plus, SendToBack, Shuffle, Stamp, Trash2, Type, X } from 'lucide-react'
import Button from '../ui/Button.jsx'
import Toggle from '../ui/Toggle.jsx'
import {
  ColorRow, Disclosure, IconButton, PanelSection, PanelTabs, RangeRow, Row, Segmented, SelectRow, StepperRow, fieldStyle,
} from '../tools/controls.jsx'
import { SPLIT } from './editor.js'
import PhotoThumb from './PhotoThumb.jsx'
import { FONTS, MAX_ZOOM, PRESETS, SIZES, clamp } from './engine.js'
import { deleteLayout, listLayouts, saveLayout } from './store.js'

// The settings on the right. They follow the selection: click a photo and
// only that photo's settings show.

const FONT_OPTIONS = FONTS.map(f => [f[0], f[0]])
const EFFECTS = [['none', 'None'], ['shadow', 'Shadow'], ['outline', 'Outline']]
const linkButton = { background: 'none', border: 'none', padding: '4px 0', color: 'var(--text-secondary)', fontSize: 13 }
const note = { margin: 0, color: 'var(--text-secondary)', fontSize: 13, lineHeight: '19px' }

export function PresetIcon({ preset, active }) {
  const u = 32 / preset.cols, v = 40 / preset.rows
  return (
    <svg viewBox="0 0 34 42" width="34" height="42" aria-hidden="true" style={{ fill: active ? 'var(--accent)' : 'var(--text-muted)' }}>
      {preset.cells.map(([c, r, w, h]) => <rect key={`${c}.${r}`} x={2 + c * u} y={2 + r * v} width={w * u - 2} height={h * v - 2} rx="1.5" />)}
    </svg>
  )
}

export function PresetGrid({ editor, columns = 5, onUse }) {
  return (
    <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {PRESETS.map(p => {
        const on = editor.collage.isPreset(p)
        return (
          <button key={p.name} type="button" title={p.name} aria-label={p.name} aria-pressed={on} onClick={() => { editor.usePreset(p); onUse?.() }}
            className="fv-ghost flex justify-center rounded-lg" style={{ background: 'none', border: 'none', padding: '6px 0' }}>
            <PresetIcon preset={p} active={on} />
          </button>
        )
      })}
    </div>
  )
}

function SizePicker({ editor }) {
  const col = editor.collage
  const match = SIZES.findIndex(s => s.w === col.slideW && s.h === col.S.H)
  const [customOpen, setCustomOpen] = useState(false)
  const custom = customOpen || match < 0
  const item = (label, w, h, on, onClick, dashed) => {
    const k = 28 / Math.max(w, h)
    return (
      <button key={label} type="button" aria-pressed={on} onClick={onClick} title={dashed ? 'Custom size' : `${w} × ${h} px`}
        className="fv-ghost flex flex-col items-center justify-end gap-1.5 rounded-lg text-xs"
        style={{ height: 64, padding: '6px 0', background: 'none', border: 'none', color: on ? 'var(--accent-ink, var(--accent))' : 'var(--text-secondary)', fontWeight: on ? 600 : 400 }}>
        <span className="flex-1 flex items-center">
          <span style={{ width: Math.round(w * k), height: Math.round(h * k), border: `2px ${dashed ? 'dashed' : 'solid'} currentColor`, borderRadius: 3, boxSizing: 'border-box' }} />
        </span>
        {label}
      </button>
    )
  }
  const commit = key => e => {
    const v = Math.round(Number(e.target.value))
    if (!v) { e.target.value = key === 'w' ? col.slideW : col.S.H; return }
    const n = clamp(v, 100, 8000)
    e.target.value = n
    editor.setSize(key === 'w' ? n : col.slideW, key === 'h' ? n : col.S.H)
  }
  return (
    <>
      <div className="grid gap-1" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
        {SIZES.map((s, i) => item(s.short, s.w, s.h, !custom && i === match, () => { setCustomOpen(false); editor.setSize(s.w, s.h) }))}
        {item('Custom', 1, 1, custom, () => setCustomOpen(true), true)}
      </div>
      {custom && (
        <div className="grid grid-cols-2 gap-2">
          {[['w', 'Width, px', col.slideW], ['h', 'Height, px', col.S.H]].map(([key, label, value]) => (
            <label key={key + value} className="flex flex-col gap-1 text-sm" style={{ color: 'var(--text)' }}>
              {label}
              <input type="number" className="fv-num" min={100} max={8000} defaultValue={value} style={fieldStyle}
                onBlur={commit(key)} onKeyDown={e => { if (e.key === 'Enter') e.target.blur() }} />
            </label>
          ))}
        </div>
      )}
    </>
  )
}

function SavedLayouts({ editor }) {
  const [layouts, setLayouts] = useState([])
  const [name, setName] = useState('')
  const [sure, setSure] = useState(null)
  const refresh = () => listLayouts().then(setLayouts)
  useEffect(() => { listLayouts().then(setLayouts).catch(() => {}) }, [])

  async function save(e) {
    e.preventDefault()
    const n = name.trim()
    if (!n) return
    try {
      await saveLayout(n, editor.collage.layoutOnly())
      editor.say(`Saved “${n}”.`)
      setName('')
      await refresh()
    } catch {
      editor.say("The layout couldn't be saved. Check your connection and try again.", { bad: true })
    }
  }
  async function remove(n) {
    if (sure !== n) { setSure(n); setTimeout(() => setSure(s => (s === n ? null : s)), 3000); return }
    try {
      await deleteLayout(n)
      await refresh()
    } catch {
      editor.say("The layout couldn't be deleted. Check your connection and try again.", { bad: true })
    }
  }
  return (
    <div className="flex flex-col gap-2">
      {layouts.map(l => (
        <div key={l.name} className="flex items-center gap-1">
          <button type="button" onClick={() => editor.useLayout(l)} className="fv-ghost flex-1 min-w-0 text-left text-sm truncate rounded-lg"
            style={{ height: 36, padding: '0 10px', border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)' }}>{l.name}</button>
          {sure === l.name
            ? <Button size="sm" variant="danger" onClick={() => remove(l.name)}>Delete</Button>
            : <IconButton icon={X} iconSize={15} label={`Delete ${l.name}`} onClick={() => remove(l.name)} />}
        </div>
      ))}
      <form onSubmit={save} className="flex gap-2">
        <input value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder="Name this layout" aria-label="Layout name" style={fieldStyle} />
        <Button type="submit" variant="secondary" disabled={!name.trim()}>Save</Button>
      </form>
      <p style={note}>Keeps everything except the photos.</p>
    </div>
  )
}

// One wide photo cut into slides that line up when you swipe.
function SplitOnePhoto({ editor, onPickFor }) {
  const [choosing, setChoosing] = useState(false)
  const photos = [...editor.pics.values()].filter(p => p.status !== 'missing')
  if (!choosing) {
    return (
      <>
        <Button variant="secondary" onClick={() => (photos.length === 1 ? editor.splitPhoto(photos[0].id) : setChoosing(true))}><GalleryHorizontal size={15} />Split one photo</Button>
        <p style={note}>Cuts a wide photo into slides that line up when people swipe.</p>
      </>
    )
  }
  return (
    <>
      <p style={note}>Which photo?</p>
      <div className="grid grid-cols-5 gap-2">
        {photos.map(p => (
          <button key={p.id} type="button" title={p.name} aria-label={`Split ${p.name}`} onClick={() => editor.splitPhoto(p.id)}
            className="block rounded-lg overflow-hidden aspect-square" style={{ padding: 0, border: 'none', background: 'var(--surface-raised)' }}><PhotoThumb photo={p} /></button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={() => onPickFor(SPLIT)}>Add another</Button>
        <Button variant="secondary" onClick={() => setChoosing(false)}>Cancel</Button>
      </div>
    </>
  )
}

// How all prints lie together.
function PrintsLayout({ editor }) {
  const { pr } = editor.S, n = editor.collage.placed().length
  const set = key => v => editor.edit(s => { s.pr[key] = Math.round(v) }, `pr-${key}`)
  return (
    <PanelSection>
      <Button variant="secondary" disabled={!n} onClick={() => editor.shuffle()}><Shuffle size={15} /><span data-testid="collage-shuffle">Shuffle</span></Button>
      <RangeRow label="Size" id="pr-size" min={60} max={160} value={pr.size} onChange={set('size')} format={v => `${Math.round(v)}%`} />
      <RangeRow label="Tilt" id="pr-tilt" min={0} max={30} value={pr.tilt} onChange={set('tilt')} />
      <p style={note}>Drag a print to move it, and use its corners to resize or the handle below it to turn it. Fewer photos make larger prints.</p>
    </PanelSection>
  )
}

function LayoutTab({ editor, onPickFor }) {
  const S = editor.S, prints = editor.collage.isPrints
  return (
    <>
      <PanelSection>
        <Segmented label="Kind of collage" options={[['grid', 'Grid'], ['prints', 'Scattered prints']]} value={S.kind} onChange={v => editor.setKind(v)} />
      </PanelSection>
      {prints ? <PrintsLayout editor={editor} /> : <PanelSection>
        <PresetGrid editor={editor} />
        <StepperRow label="Columns" value={S.cols} onStep={d => editor.resizeGrid('cols', d)} testId="collage-cols" />
        <StepperRow label="Rows" value={S.rows} onStep={d => editor.resizeGrid('rows', d)} testId="collage-rows" />
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" disabled={editor.collage.placed().length < 2} onClick={() => editor.shuffle()}><Shuffle size={15} />Shuffle</Button>
          <Button variant="secondary" disabled={editor.collage.isEven} onClick={() => editor.edit(s => { s.cw.fill(1); s.rh.fill(1) })}>Even out</Button>
        </div>
      </PanelSection>}
      <PanelSection title="Size">
        <SizePicker editor={editor} />
      </PanelSection>
      <PanelSection title="Carousel">
        <StepperRow label="Slides" value={S.slides} onStep={d => editor.setSlides(d)} testId="collage-slides" />
        {prints ? <p style={note}>Prints run on from one slide to the next. Export can also make a video that scrolls past all of them.</p>
          : <SplitOnePhoto editor={editor} onPickFor={onPickFor} />}
      </PanelSection>
      <PanelSection last>
        <Disclosure label="Saved layouts"><SavedLayouts editor={editor} /></Disclosure>
      </PanelSection>
    </>
  )
}

function StyleTab({ editor }) {
  const S = editor.S
  const [hex, setHex] = useState(null)
  const most = f => Math.round(Math.min(editor.collage.slideW, S.H) * f)
  const swatches = [...new Set(['#ffffff', '#111111', '#808080', ...[...editor.pics.values()].slice(0, 10).map(p => p.tint).filter(Boolean)])]
  const setBg = (v, tag) => editor.edit(s => { s.bg = v }, tag)
  function commitHex() {
    let v = (hex ?? '').trim().replace(/^#?/, '#').toLowerCase()
    if (/^#[0-9a-f]{3}$/.test(v)) v = '#' + [...v.slice(1)].map(x => x + x).join('')
    if (/^#[0-9a-f]{6}$/.test(v)) setBg(v)
    setHex(null)
  }
  return (
    <>
      {editor.collage.isPrints ? (
        <PanelSection title="Paper edge">
          <RangeRow label="Width" id="pr-edge" min={0} max={15} step={0.5} value={S.pr.edge} onChange={v => editor.edit(s => { s.pr.edge = v }, 'pr-edge')} />
          {S.pr.edge > 0 && (
            <>
              <Toggle checked={S.pr.lip} onChange={v => editor.edit(s => { s.pr.lip = v })} label="Wider at the bottom" testId="collage-lip" />
              <ColorRow label="Color" id="pr-color" value={S.pr.color} onChange={v => editor.edit(s => { s.pr.color = v }, 'pr-color')} />
            </>
          )}
          <RangeRow label="Shadow" id="pr-shadow" min={0} max={100} value={S.pr.shadow} onChange={v => editor.edit(s => { s.pr.shadow = Math.round(v) }, 'pr-shadow')} />
        </PanelSection>
      ) : <PanelSection title="Spacing">
        <RangeRow label="Between" id="c-gap" min={0} max={Math.max(most(0.12), S.gap)} value={S.gap} onChange={v => editor.edit(s => { s.gap = Math.round(v) }, 'gap')} />
        <RangeRow label="Border" id="c-pad" min={0} max={Math.max(most(0.12), S.pad)} value={S.pad} onChange={v => editor.edit(s => { s.pad = Math.round(v) }, 'pad')} />
        <RangeRow label="Corners" id="c-rad" min={0} max={Math.max(most(0.35), S.rad)} value={S.rad} onChange={v => editor.edit(s => { s.rad = Math.round(v) }, 'rad')} />
      </PanelSection>}
      <PanelSection title="Background" last>
        <div className="grid grid-cols-2 gap-2">
          <input type="color" value={S.bg} onChange={e => setBg(e.target.value, 'bg')} aria-label="Background color" style={{ ...fieldStyle, padding: 4, cursor: 'pointer' }} />
          <input type="text" value={hex ?? S.bg} maxLength={7} spellCheck={false} aria-label="Background color code" style={fieldStyle}
            onChange={e => setHex(e.target.value)} onBlur={commitHex} onKeyDown={e => { if (e.key === 'Enter') e.target.blur() }} />
        </div>
        <div className="flex flex-wrap gap-2.5">
          {swatches.map(c => (
            <button key={c} type="button" aria-label={`Background ${c}`} title={c} aria-pressed={S.bg === c} onClick={() => setBg(c)} className="rounded-full"
              style={{ width: 28, height: 28, padding: 0, background: c, border: '1px solid rgba(128,128,128,0.5)', boxShadow: S.bg === c ? '0 0 0 2px var(--surface), 0 0 0 4px var(--accent)' : 'none' }} />
          ))}
        </div>
      </PanelSection>
    </>
  )
}

function TextTab({ editor }) {
  const t = editor.text
  const set = (key, tag) => v => editor.edit(() => { editor.text[key] = v }, tag)
  return (
    <>
      <PanelSection last={!t}>
        <Button variant="secondary" onClick={() => editor.addText()}><Plus size={15} />Add text</Button>
        {!t && <p style={note}>Good for an event name or date. Drag it on the collage to place it, or click it to edit.</p>}
      </PanelSection>
      {t && (
        <PanelSection last>
          <textarea id="collage-text" key={editor.overlay} rows={2} maxLength={300} aria-label="Text" value={t.t} autoFocus onFocus={e => { if (e.target.value === 'Your text') e.target.select() }}
            onChange={e => set('t', `text${editor.overlay}`)(e.target.value)} style={{ ...fieldStyle, height: 'auto', padding: '8px 10px', resize: 'vertical' }} />
          <SelectRow label="Font" id="t-font" value={t.font} options={FONT_OPTIONS} onChange={set('font')} />
          <ColorRow label="Color" id="t-color" value={t.color} onChange={set('color', 't-color')} />
          <SelectRow label="Effect" id="t-fx" value={t.fx} options={EFFECTS} onChange={set('fx')} />
          <SelectRow label="Align" id="t-al" value={t.al} options={[['left', 'Left'], ['center', 'Center'], ['right', 'Right']]} onChange={set('al')} />
          <RangeRow label="Size" id="t-size" min={8} max={600} value={t.size} onChange={set('size', 't-size')} />
          <RangeRow label="Opacity" id="t-op" min={5} max={100} value={t.op} onChange={set('op', 't-op')} />
          <Button variant="ghost" onClick={() => editor.deleteText()}><Trash2 size={15} />Delete text</Button>
        </PanelSection>
      )}
    </>
  )
}

const SPOTS = ['Top', 'Middle', 'Bottom'].flatMap((v, r) => ['left', 'center', 'right'].map((h, c) => ({ label: `${v} ${h}`, r, c })))

function LogoTab({ editor }) {
  const { collage, logos, S } = editor
  const wm = S.wm
  if (!collage.logo) {
    return (
      <PanelSection last>
        <p style={note}>Your logo from Account shows up here. Add one in <Link to="/account" style={{ color: 'var(--accent-ink, var(--accent))' }}>Account</Link> and it will be ready for every collage.</p>
      </PanelSection>
    )
  }
  const set = (key, tag) => v => editor.edit(s => { s.wm[key] = v }, tag)
  function moveTo({ r, c }) {
    const b = collage.overlayBox('logo'), margin = Math.min(collage.slideW, S.H) * 0.035 + S.pad
    const at = (n, size, all) => (n === 1 ? 0.5 : clamp(n === 0 ? (margin + size / 2) / all : 1 - (margin + size / 2) / all, 0, 1))
    editor.edit(s => { s.wm.x = at(c, b.w, collage.slideW); s.wm.y = at(r, b.h, S.H); s.wm.on = true })
  }
  return (
    <PanelSection last>
      <Toggle checked={wm.on} onChange={v => editor.edit(s => { s.wm.on = v })} label="Show my logo" testId="collage-logo-on" />
      {wm.on && (
        <>
          {logos.main && logos.dark && (
            <SelectRow label="Logo" id="w-src" value={wm.src} options={[['main', 'Main logo'], ['dark', 'Dark logo']]}
              onChange={v => editor.edit(s => { s.wm.src = v; editor.applyLogo() })} />
          )}
          <SelectRow label="Color" id="w-tint" value={wm.tint} options={[['none', 'Original'], ['#ffffff', 'All white'], ['#000000', 'All black']]} onChange={set('tint')} />
          <RangeRow label="Size, %" id="w-size" min={2} max={100} value={wm.size} onChange={set('size', 'w-size')} />
          <RangeRow label="Opacity" id="w-op" min={5} max={100} value={wm.op} onChange={set('op', 'w-op')} />
          <Row label="Position">
            <span role="group" aria-label="Logo position" className="grid gap-1" style={{ gridTemplateColumns: 'repeat(3, 40px)' }}>
              {SPOTS.map(s => (
                <button key={s.label} type="button" aria-label={s.label} title={s.label} onClick={() => moveTo(s)} className="flex items-center justify-center rounded-md"
                  style={{ height: 30, border: 'none', background: 'var(--surface-raised)', color: 'var(--text)' }}>
                  <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'currentColor' }} />
                </button>
              ))}
            </span>
          </Row>
          <p style={note}>Or drag it on the collage. In a carousel it shows on every slide.</p>
        </>
      )}
    </PanelSection>
  )
}

function PrintSettings({ editor }) {
  const { d } = editor.cell, angle = Math.round(editor.collage.turn(editor.cell)), long = Math.max(d.w, d.h)
  return (
    <PanelSection title="Print">
      <RangeRow label="Size" id="d-size" min={10} max={200} value={long * 100} format={v => `${Math.round(v)}%`}
        onChange={v => editor.movePrint({ w: (d.w * v) / 100 / long, h: (d.h * v) / 100 / long }, `d-size${editor.sel}`)} />
      <RangeRow label="Turn" id="d-turn" min={-90} max={90} value={angle} format={v => `${Math.round(v)}°`} onChange={v => editor.movePrint({ t: v - d.a * editor.S.pr.tilt }, `d-turn${editor.sel}`)} />
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={() => editor.pile(true)}><BringToFront size={15} />To front</Button>
        <Button variant="secondary" onClick={() => editor.pile(false)}><SendToBack size={15} />To back</Button>
      </div>
    </PanelSection>
  )
}

function PhotoSettings({ editor, onPickFor }) {
  const cell = editor.cell, col = editor.collage
  const pic = cell.p && editor.pics.get(cell.p)
  const spans = (
    <PanelSection title="Size in the grid" last>
      <StepperRow label="Columns wide" value={cell.w} onStep={d => editor.spanCell('w', d)} testId="collage-span-w" />
      <StepperRow label="Rows tall" value={cell.h} onStep={d => editor.spanCell('h', d)} testId="collage-span-h" />
    </PanelSection>
  )
  if (!pic) {
    return (
      <>
        <PanelSection><Button onClick={() => onPickFor(editor.sel)}><ImagePlus size={15} />Choose a photo</Button></PanelSection>
        {spans}
      </>
    )
  }
  const info = col.photo(cell.p), cap = editor.S.cap
  const low = col.minZoom(cell), enlarged = col.place(cell).s * editor.S.scale
  const adjust = key => v => editor.edit(() => { info.adj[key] = Math.round(v) }, `adj-${key}`)
  const setCap = (key, tag) => v => editor.edit(s => { s.cap[key] = v }, tag)
  const print = !!cell.d, onEdge = print && editor.S.pr.lip && editor.S.pr.edge > 0
  return (
    <>
      {print && <PrintSettings editor={editor} />}
      <PanelSection title={print ? 'Photo inside the print' : undefined}>
        <RangeRow label="Zoom" id="p-zoom" min={0} max={1000} value={(1000 * Math.log(cell.z / low)) / Math.log(MAX_ZOOM / low)}
          format={() => `${Math.round(cell.z * 100)}%`} onChange={v => editor.edit(() => col.zoomTo(cell, low * Math.pow(MAX_ZOOM / low, v / 1000)), `zoom${editor.sel}`)} />
        {print && <Button variant="secondary" onClick={() => editor.setFraming(!editor.framing)}><span data-testid="collage-framing">{editor.framing ? 'Done moving the photo' : 'Move the photo inside'}</span></Button>}
        {pic.cv && enlarged > 1.05 && <p style={{ ...note, color: 'var(--ink-amber, #92400e)' }}>Enlarged to {Math.round(enlarged * 100)}% of its real pixels, so it may look soft.</p>}
        <p className="truncate" style={note} title={pic.name}>{pic.galleryTitle ? `From ${pic.galleryTitle}` : 'Uploaded'}, {pic.name}</p>
      </PanelSection>
      {print ? null : col.isSplit ? (
        <PanelSection title="Carousel">
          <StepperRow label="Slides" value={editor.S.slides} onStep={d => editor.setSlides(d)} testId="collage-split-slides" />
          <p style={note}>The dashed lines are where one slide ends and the next begins. Export makes one image per slide, numbered in order.</p>
        </PanelSection>
      ) : (
        <PanelSection>
          <Button variant="secondary" onClick={() => editor.splitPhoto(cell.p)}><GalleryHorizontal size={15} />Split across slides</Button>
        </PanelSection>
      )}
      <PanelSection title="Caption">
        <input type="text" maxLength={120} placeholder="@handle or credit" aria-label="Caption" value={info.cap} style={fieldStyle} data-testid="collage-caption"
          onChange={e => editor.edit(() => { info.cap = e.target.value }, `cap${cell.p}`)} />
        <Disclosure label="Style for all captions">
          <SelectRow label="Font" id="cap-font" value={cap.font} options={FONT_OPTIONS} onChange={setCap('font')} />
          {onEdge ? <p style={note}>Captions are written on the paper edge, below the photo.</p> : <>
          <ColorRow label="Color" id="cap-color" value={cap.color} onChange={setCap('color', 'cap-color')} />
          <SelectRow label="Effect" id="cap-fx" value={cap.fx} options={EFFECTS} onChange={setCap('fx')} />
          <SelectRow label="Position" id="cap-pos" value={cap.pos} onChange={setCap('pos')}
            options={[['bl', 'Bottom left'], ['bc', 'Bottom center'], ['br', 'Bottom right'], ['tl', 'Top left'], ['tc', 'Top center'], ['tr', 'Top right']]} />
          <RangeRow label="Size" id="cap-size" min={8} max={300} value={cap.size} onChange={setCap('size', 'cap-size')} />
          </>}
          <Toggle checked={cap.on} onChange={setCap('on')} label="Show captions" />
        </Disclosure>
      </PanelSection>
      <PanelSection title="Adjust" action={<button type="button" style={linkButton} onClick={() => editor.edit(() => { info.adj = { b: 0, c: 0, w: 0 } })}>Reset</button>}>
        <RangeRow label="Brightness" id="p-b" min={-100} max={100} value={info.adj.b} onChange={adjust('b')} />
        <RangeRow label="Contrast" id="p-c" min={-100} max={100} value={info.adj.c} onChange={adjust('c')} />
        <RangeRow label="Warmth" id="p-w" min={-100} max={100} value={info.adj.w} onChange={adjust('w')} />
        <Button variant="secondary" onClick={() => {
          editor.edit(() => { for (const id of editor.pics.keys()) col.photo(id).adj = { ...info.adj } })
          editor.say('Used on every photo.', { undo: () => editor.undo() })
        }}>Use on all photos</Button>
      </PanelSection>
      {!col.isSplit && !print && spans}
    </>
  )
}

const TABS = [
  { id: 'layout', label: 'Layout', icon: LayoutGrid }, { id: 'style', label: 'Style', icon: Palette },
  { id: 'text', label: 'Text', icon: Type }, { id: 'logo', label: 'Logo', icon: Stamp },
]
const TAB_CONTENT = { layout: LayoutTab, style: StyleTab, text: TextTab, logo: LogoTab }

export default function CollagePanel({ editor, onPickFor }) {
  if (editor.cell) {
    return (
      <>
        <div className="sticky top-0 z-10 flex items-center justify-between shrink-0" style={{ height: 52, padding: '0 8px 0 20px', background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
          <h2 className="text-sm font-semibold" style={{ margin: 0, color: 'var(--text)' }}>{editor.cell.d ? 'Print' : editor.cell.p ? 'Photo' : 'Empty cell'}</h2>
          <Button variant="ghost" onClick={() => editor.clearSelection()}><span style={{ color: 'var(--accent-ink, var(--accent))' }}>Done</span></Button>
        </div>
        <PhotoSettings editor={editor} onPickFor={onPickFor} />
      </>
    )
  }
  const Tab = TAB_CONTENT[editor.tab]
  return (
    <>
      <PanelTabs tabs={TABS} active={editor.tab} onChange={t => editor.setTab(t)} />
      <Tab editor={editor} onPickFor={onPickFor} />
    </>
  )
}
