import { useRef, useState } from 'react'
import { Check, ImageOff } from 'lucide-react'

// One pose in the Pose Library grid.
//
// Click opens it in the detail panel; once anything is selected, a click
// toggles selection instead (same as Gallery Detail). The round check in the
// corner selects directly on desktop. On touch screens a long press starts
// selecting, so a normal tap still just opens the pose.
const LONG_PRESS_MS = 450

export default function PoseCard({ pose, previewUrl, previewFailed, active, selected, selectionMode, onOpen, onToggleSelect }) {
  const [hovered, setHovered] = useState(false)
  const pressTimer = useRef(null)
  const longPressed = useRef(false)
  const start = useRef(null)

  function clearPress() {
    if (pressTimer.current) clearTimeout(pressTimer.current)
    pressTimer.current = null
  }

  function handlePointerDown(e) {
    longPressed.current = false
    if (e.pointerType !== 'touch') return
    start.current = { x: e.clientX, y: e.clientY }
    clearPress()
    pressTimer.current = setTimeout(() => {
      longPressed.current = true
      onToggleSelect(pose.id)
      if (navigator.vibrate) navigator.vibrate(10)
    }, LONG_PRESS_MS)
  }

  function handlePointerMove(e) {
    if (!pressTimer.current || !start.current) return
    if (Math.abs(e.clientX - start.current.x) > 10 || Math.abs(e.clientY - start.current.y) > 10) clearPress()
  }

  function handleClick() {
    if (longPressed.current) { longPressed.current = false; return }
    if (selectionMode) onToggleSelect(pose.id)
    else onOpen(pose.id)
  }

  const untagged = pose.tags.length === 0
  const suggestions = (pose.suggested_tags?.length || 0) + (pose.suggested_new_tags?.length || 0)
  const outline = selected ? '3px solid #6366f1' : active ? '3px solid rgba(var(--tint, 99,102,241),0.55)' : hovered ? '3px solid rgba(var(--tint, 99,102,241),0.3)' : '3px solid transparent'
  const shownTags = pose.tags.slice(0, 3)

  return (
    <div
      data-testid="pose-card"
      data-pose-id={pose.id}
      className="relative"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        onClick={handleClick}
        onPointerDown={handlePointerDown}
        onPointerUp={clearPress}
        onPointerCancel={clearPress}
        onPointerLeave={clearPress}
        onPointerMove={handlePointerMove}
        onContextMenu={e => { if (pressTimer.current || longPressed.current) e.preventDefault() }}
        aria-label={untagged ? 'Untagged pose' : `Pose: ${pose.tags.join(', ')}`}
        aria-pressed={selectionMode ? selected : undefined}
        className="w-full text-left"
        style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', WebkitTouchCallout: 'none', userSelect: 'none' }}
      >
        <div className="relative rounded-lg overflow-hidden"
          style={{ aspectRatio: '4 / 5', background: 'var(--surface-raised)', outline, outlineOffset: 2 }}>
          {previewUrl ? (
            <img src={previewUrl} alt="" className="w-full h-full" draggable={false}
              style={{ objectFit: 'cover', pointerEvents: 'none' }} />
          ) : previewFailed ? (
            <div className="w-full h-full flex items-center justify-center" style={{ color: 'var(--text-muted)' }}>
              <ImageOff size={20} />
            </div>
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <div className="w-4 h-4 border-2 border-t-transparent rounded-full animate-spin"
                style={{ borderColor: 'var(--border-strong)', borderTopColor: 'transparent' }} />
            </div>
          )}
          {untagged && (
            <span className="absolute top-2 left-2 text-xs font-medium px-2 py-0.5 rounded-full"
              style={{ background: 'var(--warning-subtle)', color: 'var(--ink-amber, #92400e)', border: '1px solid var(--line-amber, #fcd34d)' }}>
              Untagged
            </span>
          )}
          {!untagged && suggestions > 0 && (
            <span className="absolute top-2 left-2 text-xs font-medium px-2 py-0.5 rounded-full"
              style={{ background: 'var(--fill-indigo, #eef2ff)', color: 'var(--ink-indigo, #4338ca)', border: '1px solid var(--line-indigo, #c7d2fe)' }}>
              {suggestions} suggested
            </span>
          )}
          {pose.archived_at && (
            <span className="absolute bottom-2 left-2 text-xs font-medium px-2 py-0.5 rounded-full"
              style={{ background: 'rgba(17,24,39,0.7)', color: '#fff' }}>
              Archived
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-1 pt-2 px-0.5" style={{ minHeight: 26 }}>
          {shownTags.map(t => (
            <span key={t} className="text-xs px-1.5 py-0.5 rounded-full truncate"
              style={{ background: 'var(--surface-raised)', color: 'var(--text-secondary)', maxWidth: '100%' }}>{t}</span>
          ))}
          {pose.tags.length > 3 && (
            <span className="text-xs px-1 py-0.5" style={{ color: 'var(--text-muted)' }}>+{pose.tags.length - 3}</span>
          )}
        </div>
      </button>

      {/* Select circle: always shown while selecting, on hover otherwise */}
      {(selectionMode || hovered || selected) && (
        <button
          type="button"
          onClick={e => { e.stopPropagation(); onToggleSelect(pose.id) }}
          aria-label={selected ? 'Deselect pose' : 'Select pose'}
          data-testid="pose-select"
          className="absolute top-2 right-2 flex items-center justify-center rounded-full"
          style={{
            width: 26, height: 26, cursor: 'pointer',
            background: selected ? '#6366f1' : 'rgba(255,255,255,0.9)',
            border: `1.5px solid ${selected ? '#6366f1' : 'rgba(17,24,39,0.45)'}`,
          }}
        >
          {selected && <Check size={14} style={{ color: '#fff' }} />}
        </button>
      )}
    </div>
  )
}
