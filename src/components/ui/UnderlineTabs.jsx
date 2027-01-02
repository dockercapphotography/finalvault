// The views of a page, on a line under its title. Same look as the tabs of
// Bookmarked and the Pose Library.
export default function UnderlineTabs({ tabs, active, onChange, label }) {
  return (
    <div role="tablist" aria-label={label} className="flex items-center gap-1 overflow-x-auto" style={{ boxShadow: 'inset 0 -1px 0 var(--border)' }}>
      {tabs.map(t => {
        const on = t.id === active
        return (
          <button key={t.id} type="button" role="tab" aria-selected={on} onClick={() => onChange(t.id)} className="px-3 sm:px-4 py-2.5 text-sm font-medium whitespace-nowrap"
            style={{ color: on ? 'var(--ink-accent, #6366f1)' : 'var(--text-muted)', background: 'none', border: 'none', borderBottom: `2px solid ${on ? '#6366f1' : 'transparent'}`, cursor: 'pointer' }}>{t.label}</button>
        )
      })}
    </div>
  )
}
