import { useState, useEffect, useRef } from 'react'
import {
  DndContext, rectIntersection, PointerSensor, useSensor, useSensors,
  DragOverlay, useDroppable, useDraggable,
} from '@dnd-kit/core'

function KanbanColumn({ column, items, renderCard }) {
  const colId = column.id || column.value
  const { setNodeRef, isOver } = useDroppable({ id: colId })

  return (
    <div style={{ flex: 1, minWidth: 160, display: 'flex', flexDirection: 'column', gap: 0 }}>
      <div className="flex items-center justify-between px-3 py-2.5 rounded-xl mb-2"
        style={{ background: `color-mix(in srgb, ${column.color} 8.2%, transparent)`, border: `1px solid color-mix(in srgb, ${column.color} 18.8%, transparent)` }}>
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full" style={{ background: column.color }} />
          <span className="text-xs font-semibold" style={{ color: column.color }}>{column.label}</span>
        </div>
        <span className="text-xs font-medium px-1.5 py-0.5 rounded-full"
          style={{ background: `color-mix(in srgb, ${column.color} 12.5%, transparent)`, color: column.color }}>
          {items.length}
        </span>
      </div>
      <div ref={setNodeRef} style={{
        flex: 1, minHeight: 120, borderRadius: 12, padding: '6px',
        background: isOver ? `color-mix(in srgb, ${column.color} 3.1%, transparent)` : 'transparent',
        border: isOver ? `2px dashed color-mix(in srgb, ${column.color} 25%, transparent)` : '2px dashed transparent',
        transition: 'background 0.15s, border 0.15s',
        display: 'flex', flexDirection: 'column', gap: 8,
      }}>
        {items.map(item => (
          <div key={item.id}>
            <DraggableCard item={item} renderCard={renderCard} />
          </div>
        ))}
        {items.length === 0 && !isOver && (
          <div className="flex items-center justify-center py-6 rounded-lg"
            style={{ border: '1px dashed var(--border)' }}>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No sessions</p>
          </div>
        )}
      </div>
    </div>
  )
}

function DraggableCard({ item, renderCard }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: item.id })
  return (
    <div ref={setNodeRef} {...listeners} {...attributes}
      style={{
        transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
        opacity: isDragging ? 0 : 1,
        cursor: 'grab', touchAction: 'none', transition: 'none',
      }}>
      {renderCard(item)}
    </div>
  )
}

// pointerTargets: places outside the board a card can be dropped on, such as
// the Past tab on the Sessions page: [{ value, selector }]. A card dropped
// with the pointer over one of them gets that value as its new status.
// onDragStateChange({ dragging, over }) reports when a drag starts or ends and
// which target (if any) the pointer is over, so the page can light it up.
export default function KanbanBoard({ columns, pointerTargets = [], onDragStateChange, items, onStatusChange, renderCard }) {
  const [localItems, setLocalItems] = useState(items)
  const [activeItem, setActiveItem] = useState(null)
  const isDraggingRef = useRef(false)

  // Only sync from parent when NOT dragging
  useEffect(() => {
    if (!isDraggingRef.current) {
      setLocalItems(items)
    }
  }, [items])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } })
  )

  const overRef = useRef(null)

  // Where the pointer is now: where the drag began plus how far it has moved.
  function targetUnderPointer(event) {
    if (!pointerTargets.length) return null
    const start = event.activatorEvent
    const x0 = start?.clientX ?? start?.touches?.[0]?.clientX
    const y0 = start?.clientY ?? start?.touches?.[0]?.clientY
    if (typeof x0 !== 'number' || typeof y0 !== 'number') return null
    const x = x0 + event.delta.x
    const y = y0 + event.delta.y
    for (const t of pointerTargets) {
      const el = document.querySelector(t.selector)
      if (!el) continue
      const r = el.getBoundingClientRect()
      if (x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 6 && y <= r.bottom + 6) return t.value
    }
    return null
  }

  function handleDragMove(event) {
    if (!onDragStateChange) return
    const over = targetUnderPointer(event)
    if (over !== overRef.current) {
      overRef.current = over
      onDragStateChange({ dragging: true, over })
    }
  }

  function endDragState() {
    overRef.current = null
    onDragStateChange?.({ dragging: false, over: null })
  }

  function handleDragStart(event) {
    isDraggingRef.current = true
    onDragStateChange?.({ dragging: true, over: null })
    const item = localItems.find(i => i.id === event.active.id)
    setActiveItem(item || null)
  }

  function handleDragCancel() {
    isDraggingRef.current = false
    setActiveItem(null)
    endDragState()
  }

  function handleDragEnd(event) {
    const { active, over } = event
    const outside = targetUnderPointer(event)
    endDragState()

    if (!over && !outside) {
      isDraggingRef.current = false
      setActiveItem(null)
      return
    }

    const newStatus = outside || over.id
    const item = localItems.find(i => i.id === active.id)

    if (!item || item.status === newStatus || (!outside && !columns.find(c => (c.id || c.value) === newStatus))) {
      isDraggingRef.current = false
      setActiveItem(null)
      return
    }

    // Update local state optimistically first
    setLocalItems(prev => prev.map(i => i.id === active.id ? { ...i, status: newStatus } : i))
    setActiveItem(null)
    isDraggingRef.current = false

    // Persist to server
    onStatusChange(active.id, newStatus)
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={rectIntersection}
      onDragStart={handleDragStart}
      onDragMove={handleDragMove}
      onDragCancel={handleDragCancel}
      onDragEnd={handleDragEnd}>
      <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 16, paddingTop: 4 }}>
        {columns.map(column => {
          const colId = column.id || column.value
          return (
            <KanbanColumn
              key={colId}
              column={column}
              items={localItems.filter(i => i.status === colId)}
              renderCard={renderCard}
            />
          )
        })}
      </div>
      <DragOverlay dropAnimation={null}>
        {activeItem ? (
          <div style={{ opacity: 0.9, transform: 'rotate(1deg)', cursor: 'grabbing' }}>
            {renderCard(activeItem)}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  )
}
