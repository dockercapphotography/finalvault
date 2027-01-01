import Toggle from '../ui/Toggle.jsx'
import Button from '../ui/Button.jsx'
import { ColorRow, PanelSection, Segmented, SelectRow } from '../tools/controls.jsx'
import { LOGO_COLORS, readable, SIGN_FONTS, SIGN_SETS, signStyle, styleToSave } from './signStyle.js'

// Order page setup, Sign: fonts, sizes, colors and what to show on it.
export default function SignStyle({ page, profile, onPage }) {
  const s = signStyle(page.sign_style)
  const save = (sign_style, soon) => onPage({ sign_style }, soon)
  const set = (patch, soon) => save(styleToSave({ ...s, ...patch }), soon)
  const same = c => ['bg', 'ink', 'block', 'block_ink'].every(k => c[k] === s[k])
  const hard = [!readable(s.ink, s.bg) && 'the text on the background', !readable(s.block_ink, s.block) && 'the text on the bottom block'].filter(Boolean)
  return (
    <div data-testid="sign-style">
      <PanelSection title="Font"><Segmented label="Font" value={s.font} onChange={font => set({ font })} options={Object.entries(SIGN_FONTS).map(([id, f]) => [id, f.label])} /></PanelSection>
      <PanelSection title="Text size"><Segmented label="Text size" value={s.size} onChange={size => set({ size })} options={[['s', 'Small'], ['m', 'Medium'], ['l', 'Large']]} /></PanelSection>
      <PanelSection title="Colors">
        <div className="grid grid-cols-6" role="group" aria-label="Color sets" style={{ margin: '0 -6px' }}>
          {SIGN_SETS.map(c => (
            <button key={c.name} type="button" aria-pressed={same(c)} onClick={() => set({ bg: c.bg, ink: c.ink, block: c.block, block_ink: c.block_ink })} className="flex flex-col items-center gap-1 text-xs rounded-lg"
              style={{ padding: '6px 0', background: 'none', cursor: 'pointer', color: 'var(--text)', border: `1px solid ${same(c) ? 'var(--accent)' : 'transparent'}`, fontWeight: same(c) ? 600 : 400 }}>
              <span aria-hidden="true" className="block rounded overflow-hidden" style={{ width: 30, height: 40, background: c.bg, border: '1px solid var(--border-strong)' }}><span className="block" style={{ margin: '5px 4px 0', height: 4, background: c.ink }} /><span className="block" style={{ marginTop: 11, height: 20, background: c.block }} /></span>
              {c.name}
            </button>
          ))}
        </div>
        <ColorRow id="sign-bg" label="Background" value={s.bg} onChange={bg => set({ bg }, true)} />
        <ColorRow id="sign-ink" label="Text" value={s.ink} onChange={ink => set({ ink }, true)} />
        <ColorRow id="sign-block" label="Bottom block" value={s.block} onChange={block => set({ block }, true)} />
        <ColorRow id="sign-block-ink" label="Text on the block" value={s.block_ink} onChange={block_ink => set({ block_ink }, true)} />
        {hard.length > 0 && <p role="alert" className="text-xs rounded-lg px-3 py-2.5" style={{ margin: 0, background: 'var(--surface-raised)', color: 'var(--text)' }}>Hard to read from a distance: {hard.join(' and ')}. Pick colors that differ more.</p>}
      </PanelSection>
      <PanelSection title="Show" last>
        <Toggle checked={s.logo} onChange={logo => set({ logo })} label="Logo" />
        {s.logo && profile.logo_r2_key && profile.logo_dark_r2_key && <SelectRow label="Which logo" id="sign-logo-file" value={s.logo_file} options={[['main', 'Main logo'], ['dark', 'Dark logo']]} onChange={logo_file => set({ logo_file })} />}
        {s.logo && (profile.logo_r2_key || profile.logo_dark_r2_key) && <SelectRow label="Logo color" id="sign-logo-color" value={s.logo_color} options={LOGO_COLORS} onChange={logo_color => set({ logo_color })} />}
        <Toggle checked={s.blurbs} onChange={blurbs => set({ blurbs })} label="Item descriptions" />
        <Toggle checked={s.pay} onChange={pay => set({ pay })} label="Ways to pay" />
        {page.tips_on && <Toggle checked={page.tip_on_sign} onChange={tip_on_sign => onPage({ tip_on_sign })} label="“Tips welcome”" testId="tips-sign" />}
        {Object.keys(styleToSave(s)).length > 0 && <div><Button size="sm" variant="secondary" onClick={() => save({})}>Back to the standard look</Button></div>}
      </PanelSection>
    </div>
  )
}
