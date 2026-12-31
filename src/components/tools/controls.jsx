import { useState } from 'react'
import { ChevronRight, Minus, Plus } from 'lucide-react'
import './tools.css'

// Shared controls for the Tools editors (collage first; the price sheet and
// ad maker will use the same ones).

export const fieldStyle = {
  width: '100%', height: 36, boxSizing: 'border-box', padding: '0 10px', borderRadius: 8, fontSize: 14,
  background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)',
}

export function IconButton({ icon: Icon, label, size = 36, iconSize = 17, active = false, className = '', style, ...rest }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={active || undefined}
      className={`fv-ghost inline-flex items-center justify-center rounded-lg shrink-0 disabled:opacity-30 ${className}`}
      style={{ width: size, height: size, border: 'none', background: active ? 'var(--accent)' : 'transparent', color: active ? 'var(--accent-fg)' : 'var(--text)', ...style }}
      {...rest}>
      <Icon size={iconSize} />
    </button>
  )
}

export function PanelTabs({ tabs, active, onChange }) {
  return (
    <div role="tablist" className="sticky top-0 z-10 grid px-3 shrink-0"
      style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))`, background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
      {tabs.map(({ id, label, icon: Icon }) => (
        <button key={id} type="button" role="tab" aria-selected={active === id} onClick={() => onChange(id)} data-testid={`tool-tab-${id}`}
          className="flex flex-col items-center gap-1 text-xs font-medium"
          style={{
            padding: '10px 0 9px', marginBottom: -1, background: 'none', border: 'none',
            borderBottom: `2px solid ${active === id ? 'var(--accent)' : 'transparent'}`,
            color: active === id ? 'var(--text)' : 'var(--text-secondary)',
          }}>
          <Icon size={17} />{label}
        </button>
      ))}
    </div>
  )
}

export function PanelSection({ title, action, children, last = false }) {
  return (
    <section className="flex flex-col gap-3 px-5 py-4" style={{ borderBottom: last ? 'none' : '1px solid var(--border)' }}>
      {(title || action) && (
        <div className="flex items-center justify-between" style={{ minHeight: 24 }}>
          <h2 className="text-sm font-semibold" style={{ color: 'var(--text)', margin: 0 }}>{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function Row({ label, children, htmlFor }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm" style={{ color: 'var(--text)' }}>
      <label htmlFor={htmlFor}>{label}</label>
      {children}
    </div>
  )
}

export function SelectRow({ label, value, options, onChange, id }) {
  return (
    <Row label={label} htmlFor={id}>
      <select id={id} value={value} onChange={e => onChange(e.target.value)} style={{ ...fieldStyle, width: 160 }}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </Row>
  )
}

export function ColorRow({ label, value, onChange, id }) {
  return (
    <Row label={label} htmlFor={id}>
      <input id={id} type="color" value={value} onChange={e => onChange(e.target.value)} style={{ ...fieldStyle, width: 160, padding: 4, cursor: 'pointer' }} />
    </Row>
  )
}

// A slider with a number box. format: show text instead of the number box.
export function RangeRow({ label, value, min, max, step = 1, onChange, format, disabled = false, id }) {
  const [draft, setDraft] = useState(null)
  const pct = v => (max > min ? ((v - min) / (max - min)) * 100 : 0)
  const zero = min < 0 ? pct(0) : 0
  const at = pct(Math.min(max, Math.max(min, value)))
  const commit = text => {
    const n = Number(text)
    if (text !== '' && Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)))
  }
  return (
    <div className="grid items-center gap-3 text-sm" style={{ gridTemplateColumns: '80px minmax(0, 1fr) 52px', color: 'var(--text)' }}>
      <label htmlFor={id}>{label}</label>
      <input id={id} type="range" className="fv-range" min={min} max={max} step={step} value={value} disabled={disabled}
        onChange={e => onChange(Number(e.target.value))}
        style={{ '--a': `${Math.min(zero, at)}%`, '--b': `${Math.max(zero, at)}%` }} />
      {format ? (
        <output className="text-right" style={{ color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>{format(value)}</output>
      ) : (
        <input type="number" className="fv-num" aria-label={label} min={min} max={max} disabled={disabled}
          value={draft ?? Math.round(value)}
          onChange={e => { setDraft(e.target.value); commit(e.target.value) }}
          onBlur={() => setDraft(null)}
          style={{ ...fieldStyle, height: 30, padding: '0 6px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }} />
      )}
    </div>
  )
}

export function StepperRow({ label, value, onStep, testId }) {
  return (
    <Row label={label}>
      <span className="grid items-center text-center rounded-lg" style={{ gridTemplateColumns: '36px 32px 36px', background: 'var(--surface-raised)' }}>
        <IconButton icon={Minus} iconSize={14} label={`${label}: less`} onClick={() => onStep(-1)} data-testid={testId && `${testId}-less`} />
        <span className="font-semibold" data-testid={testId}>{value}</span>
        <IconButton icon={Plus} iconSize={14} label={`${label}: more`} onClick={() => onStep(1)} data-testid={testId && `${testId}-more`} />
      </span>
    </Row>
  )
}

export function Segmented({ options, value, onChange, label }) {
  return (
    <div role="group" aria-label={label} className="grid gap-0.5 p-1 rounded-xl"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`, background: 'var(--surface-raised)' }}>
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className="rounded-lg text-sm font-medium"
          style={{
            height: 32, border: 'none', background: value === v ? 'var(--surface)' : 'transparent',
            color: value === v ? 'var(--text)' : 'var(--text-secondary)', boxShadow: value === v ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
          }}>
          {text}
        </button>
      ))}
    </div>
  )
}

export function Disclosure({ label, children, testId }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex flex-col gap-3">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} data-testid={testId}
        className="flex items-center gap-1.5 text-sm text-left" style={{ background: 'none', border: 'none', padding: '4px 0', color: 'var(--text-secondary)' }}>
        <ChevronRight size={14} style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 0.12s' }} />{label}
      </button>
      {open && children}
    </div>
  )
}
