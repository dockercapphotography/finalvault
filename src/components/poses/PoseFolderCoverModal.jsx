import { useEffect, useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import Modal from '../ui/Modal.jsx'
import Button from '../ui/Button.jsx'
import { usePosePreviews } from '../../hooks/usePosePreviews.js'

// Choose a folder's cover: one of the folder's own poses or a photo from this
// device, then drag the circle to the part that should stay in view when the
// card crops it. Same two steps as a gallery folder's cover.
//
// poses: the folder's poses, newest first (only the first 60 are offered).
// onSave({ poseId | file, focusX, focusY }) and onRemove() do the saving.

const OFFERED = 60

export default function PoseFolderCoverModal({ folder, poses, hasCover, onSave, onRemove, onClose }) {
  const offered = poses.slice(0, OFFERED)
  const { previewUrls } = usePosePreviews(offered)
  const [stage, setStage] = useState('pick') // 'pick' | 'focal'
  const [chosen, setChosen] = useState(null) // { poseId } | { file }, plus url
  const [focusX, setFocusX] = useState(0.5)
  const [focusY, setFocusY] = useState(0.5)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const fileRef = useRef(null)
  const focalRef = useRef(null)
  const dragging = useRef(false)
  const ownedUrl = useRef(null)

  useEffect(() => () => { if (ownedUrl.current) URL.revokeObjectURL(ownedUrl.current) }, [])

  function pickPose(pose) {
    setChosen({ poseId: pose.id, url: previewUrls[pose.id] })
    setFocusX(0.5); setFocusY(0.5)
    setStage('focal')
  }

  function browse(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (ownedUrl.current) URL.revokeObjectURL(ownedUrl.current)
    ownedUrl.current = URL.createObjectURL(file)
    setChosen({ file, url: ownedUrl.current })
    setFocusX(0.5); setFocusY(0.5)
    setStage('focal')
  }

  function updateFocal(e) {
    const rect = focalRef.current?.getBoundingClientRect()
    if (!rect || !rect.width || !rect.height) return
    setFocusX(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)))
    setFocusY(Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)))
  }

  async function run(action) {
    setSaving(true)
    setError(null)
    try { await action(); onClose() }
    catch (err) { setError(err?.message || 'Could not save the cover'); setSaving(false) }
  }

  return (
    <Modal title={stage === 'pick' ? `Cover for “${folder.name}”` : 'Adjust focus point'} onClose={onClose} size="lg">
      <div className="space-y-4" data-testid="pose-cover-modal">
        {stage === 'pick' && (
          <>
            <div className="rounded-xl border-2 border-dashed flex flex-col items-center justify-center py-6 gap-3"
              style={{ borderColor: 'var(--border)' }}>
              <Upload size={22} style={{ color: 'var(--text-muted)' }} />
              <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>Use a photo from this device</p>
              <Button onClick={() => fileRef.current?.click()}>Browse files</Button>
              <input ref={fileRef} type="file" accept="image/*" className="sr-only" onChange={browse} data-testid="pose-cover-file" />
            </div>

            {offered.length > 0 ? (
              <div>
                <p className="text-xs font-medium mb-3 uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                  Or pick one of this folder’s poses
                </p>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {offered.map(pose => (
                    <button key={pose.id} type="button" onClick={() => previewUrls[pose.id] && pickPose(pose)}
                      data-testid="pose-cover-option"
                      className="rounded-lg overflow-hidden"
                      style={{ aspectRatio: '4 / 5', background: 'var(--surface-raised)', cursor: 'pointer', padding: 0, border: '2px solid transparent' }}
                      onMouseEnter={e => { e.currentTarget.style.borderColor = '#6366f1' }}
                      onMouseLeave={e => { e.currentTarget.style.borderColor = 'transparent' }}>
                      {previewUrls[pose.id]
                        ? <img src={previewUrls[pose.id]} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                        : <div className="w-full h-full flex items-center justify-center">
                            <div className="w-4 h-4 border-2 border-t-transparent rounded-full animate-spin"
                              style={{ borderColor: '#6366f1', borderTopColor: 'transparent' }} />
                          </div>}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-sm text-center py-2" style={{ color: 'var(--text-secondary)', margin: 0 }}>
                No poses in this folder yet. Upload a photo, or add poses first.
              </p>
            )}

            {hasCover && (
              <button type="button" disabled={saving} onClick={() => run(onRemove)}
                className="w-full text-sm py-2 rounded-lg" data-testid="pose-cover-remove"
                style={{ color: 'var(--danger)', background: 'transparent', border: '1px solid var(--border)', cursor: 'pointer' }}>
                Remove cover (show the newest poses)
              </button>
            )}
          </>
        )}

        {stage === 'focal' && chosen && (
          <>
            <p className="text-sm" style={{ color: 'var(--text-secondary)', margin: 0 }}>
              Drag the circle to the part that should always show on the folder card.
            </p>
            <div ref={focalRef} className="relative rounded-xl overflow-hidden mx-auto"
              style={{ cursor: 'crosshair', touchAction: 'none', userSelect: 'none', maxWidth: 420 }}
              onPointerDown={e => { e.preventDefault(); dragging.current = true; focalRef.current?.setPointerCapture?.(e.pointerId); updateFocal(e) }}
              onPointerMove={e => { if (dragging.current) { e.preventDefault(); updateFocal(e) } }}
              onPointerUp={() => { dragging.current = false }}
              onPointerCancel={() => { dragging.current = false }}>
              <img src={chosen.url} alt="Cover preview" draggable={false}
                style={{ display: 'block', width: '100%', height: 'auto', maxHeight: '55vh', objectFit: 'contain', pointerEvents: 'none' }} />
              <div className="absolute pointer-events-none"
                style={{
                  left: `${focusX * 100}%`, top: `${focusY * 100}%`, transform: 'translate(-50%, -50%)',
                  width: 28, height: 28, borderRadius: '50%', border: '3px solid white',
                  background: 'rgba(var(--tint, 99,102,241),0.5)', boxShadow: '0 0 0 1px #6366f1, 0 2px 8px rgba(0,0,0,0.5)',
                }} />
            </div>
            <div className="flex items-center justify-between gap-2">
              <button type="button" onClick={() => { setStage('pick'); setChosen(null) }}
                className="text-sm font-medium"
                style={{ color: 'var(--text-muted)', cursor: 'pointer', background: 'none', border: 'none' }}>
                ← Change image
              </button>
              <Button disabled={saving} onClick={() => run(() => onSave({ poseId: chosen.poseId, file: chosen.file, focusX, focusY }))}
                >{saving ? 'Saving…' : 'Set cover'}</Button>
            </div>
          </>
        )}

        {error && <p className="text-sm" style={{ color: 'var(--danger)', margin: 0 }}>{error}</p>}
      </div>
    </Modal>
  )
}
