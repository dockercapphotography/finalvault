import Toggle from '../ui/Toggle.jsx'
import Button from '../ui/Button.jsx'
import { ColorRow, Segmented } from '../tools/controls.jsx'
import { readable, SIGN_FONTS, SIGN_SETS, signStyle, styleToSave } from './signStyle.js'

// Fonts, sizes, colors and what to show on the printed sign.
export default function SignStyle({ saved, onChange }) {
  const s = signStyle(saved)
  const set = (patch, soon) => onChange(styleToSave({ ...s, ...patch }), soon)
  const heading = { margin: '0 0 8px', color: 'var(--text)' }
  const same = c => ['bg', 'ink', 'block', 'block_ink'].every(k => c[k] === s[k])
  const hard = [!readable(s.ink, s.bg) && 'the text on the background', !readable(s.block_ink, s.block) && 'the text on the bottom block'].filter(Boolean)
  return (
    <div className="flex flex-col gap-5" data-testid="sign-style">
      <div><h3 className="text-sm font-medium" style={heading}>Font</h3><Segmented label="Font" value={s.font} onChange={font => set({ font })} options={Object.entries(SIGN_FONTS).map(([id, f]) => [id, f.label])} /></div>
      <div><h3 className="text-sm font-medium" style={heading}>Text size</h3><Segmented label="Text size" value={s.size} onChange={size => set({ size })} options={[['s', 'Small'], ['m', 'Medium'], ['l', 'Large']]} /></div>
      <div>
        <h3 className="text-sm font-medium" style={heading}>Colors</h3>
        <div className="flex flex-wrap gap-2 mb-4" role="group" aria-label="Color sets">
          {SIGN_SETS.map(c => (
            <button key={c.name} type="button" aria-pressed={same(c)} onClick={() => set({ bg: c.bg, ink: c.ink, block: c.block, block_ink: c.block_ink })} className="flex flex-col items-center gap-1 text-xs rounded-lg"
              style={{ padding: 6, width: 62, background: 'none', cursor: 'pointer', color: 'var(--text)', border: `1px solid ${same(c) ? 'var(--accent)' : 'transparent'}`, fontWeight: same(c) ? 600 : 400 }}>
              <span aria-hidden="true" className="block rounded overflow-hidden" style={{ width: 32, height: 42, background: c.bg, border: '1px solid var(--border-strong)' }}><span className="block" style={{ margin: '5px 4px 0', height: 4, background: c.ink }} /><span className="block" style={{ marginTop: 13, height: 20, background: c.block }} /></span>
              {c.name}
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-2.5">
          <ColorRow id="sign-bg" label="Background" value={s.bg} onChange={bg => set({ bg }, true)} />
          <ColorRow id="sign-ink" label="Text" value={s.ink} onChange={ink => set({ ink }, true)} />
          <ColorRow id="sign-block" label="Bottom block" value={s.block} onChange={block => set({ block }, true)} />
          <ColorRow id="sign-block-ink" label="Text on the block" value={s.block_ink} onChange={block_ink => set({ block_ink }, true)} />
        </div>
        {hard.length > 0 && <p role="alert" className="text-xs rounded-lg px-3 py-2.5" style={{ margin: '10px 0 0', background: 'var(--surface-raised)', color: 'var(--text)' }}>Hard to read from a distance: {hard.join(' and ')}. Pick colors that differ more.</p>}
      </div>
      <div className="flex flex-col gap-3">
        <h3 className="text-sm font-medium" style={{ ...heading, margin: 0 }}>Show</h3>
        <Toggle checked={s.logo} onChange={logo => set({ logo })} label="Logo" />
        <Toggle checked={s.blurbs} onChange={blurbs => set({ blurbs })} label="Item descriptions" />
        <Toggle checked={s.pay} onChange={pay => set({ pay })} label="Ways to pay" />
      </div>
      {Object.keys(styleToSave(s)).length > 0 && <div><Button variant="secondary" onClick={() => onChange({})}>Back to the standard look</Button></div>}
    </div>
  )
}
