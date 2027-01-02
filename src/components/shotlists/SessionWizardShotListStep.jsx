import { useState } from 'react'
import { ImageOff, Plus, X } from 'lucide-react'
import ShotListPosePicker from './ShotListPosePicker.jsx'
import { usePosePreviews } from '../../hooks/usePosePreviews.js'

// The optional last step of the New Session wizard: pick poses from the
// Pose Library for the session's shot list. Nothing is saved here; the
// wizard creates the list with these poses after the session is created.
// Sections, notes and settings are on the Shot List card on Session Detail.
//
// value    : the chosen poses (pose objects, in order)
// onChange : (poses) => void
export default function SessionWizardShotListStep({ value, onChange }) {
  const [picking, setPicking] = useState(false)
  const { previewUrls, previewFailed } = usePosePreviews(value)

  function handleAdd(_ids, _sectionId, poses) {
    onChange([...value, ...poses])
    setPicking(false)
  }

  return (
    <div className="space-y-3" data-testid="wizard-shot-list-step">
      <div>
        <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>
          Shot list <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>(optional)</span>
        </p>
        <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
          Pick poses from your Pose Library to plan the shoot. You can add sections and notes, or change it later, on the session page.
        </p>
      </div>

      {value.length > 0 && (
        <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
          {value.map(p => {
            const name = p.title?.trim() || 'Untitled pose'
            return (
              <div key={p.id} className="relative rounded-lg overflow-hidden" data-testid="wizard-shot-list-pose"
                style={{ aspectRatio: '4 / 5', background: 'var(--surface-raised)' }}>
                {previewUrls[p.id] ? (
                  <img src={previewUrls[p.id]} alt={name} className="w-full h-full" style={{ objectFit: 'cover' }} />
                ) : previewFailed[p.id] ? (
                  <div className="w-full h-full flex items-center justify-center" style={{ color: 'var(--text-muted)' }}><ImageOff size={16} /></div>
                ) : null}
                <button type="button" onClick={() => onChange(value.filter(x => x.id !== p.id))}
                  aria-label={`Remove ${name}`}
                  className="absolute top-1 right-1 flex items-center justify-center rounded-full"
                  style={{ width: 22, height: 22, background: 'rgba(255,255,255,0.9)', border: 'none', color: '#374151', cursor: 'pointer' }}>
                  <X size={12} />
                </button>
              </div>
            )
          })}
        </div>
      )}

      <div className="flex items-center gap-3">
        <button type="button" onClick={() => setPicking(true)}
          className="flex items-center gap-1.5 text-sm px-3 py-2 rounded-lg font-medium"
          style={{ background: 'rgba(var(--tint, 99,102,241),0.1)', color: 'var(--ink-accent, #6366f1)', border: 'none', cursor: 'pointer' }}>
          <Plus size={14} />{value.length ? 'Add more poses' : 'Choose poses'}
        </button>
        {value.length > 0 && (
          <span className="text-xs" style={{ color: 'var(--text-muted)' }} data-testid="wizard-shot-list-count">
            {value.length} {value.length === 1 ? 'pose' : 'poses'}
          </span>
        )}
      </div>

      {picking && (
        <ShotListPosePicker
          excludeIds={value.map(p => p.id)}
          onAdd={handleAdd}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  )
}
