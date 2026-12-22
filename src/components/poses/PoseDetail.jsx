import { useEffect, useRef, useState } from 'react'
import { X, Check, Folder, FolderPlus, Archive, ArchiveRestore, Trash2, ChevronLeft, ChevronRight, Sparkles, ImageOff, Pencil, RotateCcw, RotateCw } from 'lucide-react'
import TagInput from '../ui/TagInput.jsx'

// Everything about one pose: its folders, its tags, any suggested tags
// waiting for a decision, and archive/delete. Used in the panel beside the
// grid on desktop and inside a full-height bottom sheet on phones.

function SectionLabel({ children }) {
  return <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)', margin: 0 }}>{children}</p>
}

function formatBytes(n) {
  if (!n) return '0 KB'
  return n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`
}

function AddToFolderButton({ folders, onPick, onNewFolder }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const h = e => { if (!ref.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen(o => !o)}
        className="text-xs px-2.5 rounded-lg"
        style={{ minHeight: 28, border: '1px dashed var(--border-strong)', background: 'var(--surface)', color: '#4f46e5', cursor: 'pointer' }}>
        Add to folder
      </button>
      {open && (
        <div className="absolute left-0 top-full mt-1 rounded-xl shadow-lg z-30 overflow-hidden"
          style={{ background: 'var(--surface)', border: '1px solid var(--border)', minWidth: 200, maxHeight: 260, overflowY: 'auto' }}>
          {folders.length === 0 && (
            <p className="text-xs px-3 py-2" style={{ color: 'var(--text-muted)', margin: 0 }}>No other folders yet</p>
          )}
          {folders.map(f => (
            <button key={f.id} type="button" onClick={() => { setOpen(false); onPick(f.id) }}
              className="w-full flex items-center gap-2 px-3 py-2 text-sm text-left"
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text)' }}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-raised)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
              <Folder size={14} style={{ color: 'var(--text-muted)' }} />{f.name}
            </button>
          ))}
          <button type="button" onClick={() => { setOpen(false); onNewFolder() }}
            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-left"
            style={{ background: 'var(--bg-subtle)', border: 'none', borderTop: '1px solid var(--border)', cursor: 'pointer', color: '#4f46e5' }}>
            <FolderPlus size={14} />New folder…
          </button>
        </div>
      )}
    </div>
  )
}

export default function PoseDetail({
  pose, previewUrl, previewFailed, folders, allTags, busy,
  onClose, onPrev, onNext, positionLabel,
  onChangeTags, onAddToFolder, onRemoveFromFolder, onNewFolder,
  onAcceptSuggested, onDismissSuggested,
  onArchive, onUnarchive, onDelete,
  aiAllowed = false, suggesting = false, onSuggestTags,
  onRename, onEditDescription, onAcceptTitle, onDismissTitle,
  onAcceptDescription, onDismissDescription, onAcceptAll,
  rotationTurns = 0, rotationSaving = false, onRotate, onSaveRotation, onCancelRotation,
}) {
  if (!pose) return null
  const inFolders = folders.filter(f => pose.folderIds.includes(f.id))
  const otherFolders = folders.filter(f => !pose.folderIds.includes(f.id))
  const suggested = (pose.suggested_tags || []).filter(t => !pose.tags.includes(t))
  const suggestedNew = (pose.suggested_new_tags || []).filter(t => !pose.tags.includes(t))
  const titleIdea = pose.suggested_title && pose.suggested_title !== pose.title ? pose.suggested_title : null
  const hasTagSuggestions = suggested.length + suggestedNew.length > 0
  const descIdea = pose.suggested_description && pose.suggested_description !== pose.ai_description ? pose.suggested_description : null
  const hasSuggestions = hasTagSuggestions || !!titleIdea || !!descIdea
  const added = new Date(pose.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

  return (
    <div className="flex flex-col" data-testid="pose-detail">
      {/* Top bar: close, and prev/next for stepping through the grid */}
      <div className="flex items-center gap-1 px-2 py-1.5" style={{ borderBottom: '1px solid var(--border)' }}>
        <button type="button" onClick={onClose} aria-label="Close pose details"
          className="flex items-center justify-center rounded-lg"
          style={{ width: 40, height: 40, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}>
          <X size={18} />
        </button>
        <p className="flex-1 text-center text-sm" style={{ color: 'var(--text-secondary)', margin: 0 }}>{positionLabel}</p>
        <button type="button" onClick={onPrev} disabled={!onPrev} aria-label="Previous pose"
          className="flex items-center justify-center rounded-lg disabled:opacity-30"
          style={{ width: 40, height: 40, background: 'none', border: 'none', cursor: onPrev ? 'pointer' : 'default', color: 'var(--text-secondary)' }}>
          <ChevronLeft size={18} />
        </button>
        <button type="button" onClick={onNext} disabled={!onNext} aria-label="Next pose"
          className="flex items-center justify-center rounded-lg disabled:opacity-30"
          style={{ width: 40, height: 40, background: 'none', border: 'none', cursor: onNext ? 'pointer' : 'default', color: 'var(--text-secondary)' }}>
          <ChevronRight size={18} />
        </button>
      </div>

      <div className="relative flex items-center justify-center overflow-hidden" style={{ background: 'var(--surface-raised)', height: 300 }}>
        {previewUrl ? (
          <img src={previewUrl} alt="" data-testid="pose-detail-image"
            style={{
              maxWidth: '100%', maxHeight: 300, objectFit: 'contain',
              // Turned on screen until saved; scaled when sideways so it still fits.
              transform: rotationTurns
                ? `rotate(${rotationTurns * 90}deg) scale(${rotationTurns % 2 && pose.width && pose.height ? Math.min(pose.width, pose.height) / Math.max(pose.width, pose.height) : 1})`
                : undefined,
              transition: 'transform 0.2s ease',
            }} />
        ) : previewFailed ? (
          <ImageOff size={24} style={{ color: 'var(--text-muted)' }} />
        ) : (
          <div className="w-5 h-5 border-2 border-t-transparent rounded-full animate-spin"
            style={{ borderColor: 'var(--border-strong)', borderTopColor: 'transparent' }} />
        )}
        {previewUrl && onRotate && !rotationSaving && (
          <div className="absolute flex gap-1.5" style={{ right: 10, bottom: 10 }}>
            <button type="button" onClick={() => onRotate(-1)} aria-label="Rotate left"
              className="flex items-center justify-center"
              style={{ width: 36, height: 36, borderRadius: 999, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', cursor: 'pointer', boxShadow: '0 1px 3px rgba(0,0,0,0.15)' }}>
              <RotateCcw size={15} />
            </button>
            <button type="button" onClick={() => onRotate(1)} aria-label="Rotate right"
              className="flex items-center justify-center"
              style={{ width: 36, height: 36, borderRadius: 999, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', cursor: 'pointer', boxShadow: '0 1px 3px rgba(0,0,0,0.15)' }}>
              <RotateCw size={15} />
            </button>
          </div>
        )}
      </div>

      {/* Rotation not saved yet */}
      {rotationTurns !== 0 && (
        <div className="flex items-center justify-between gap-2 px-4 py-2" data-testid="pose-rotate-bar"
          style={{ background: 'rgba(99,102,241,0.06)', borderBottom: '1px solid #c7d2fe' }}>
          <span className="text-xs" style={{ color: '#3730a3' }}>
            {rotationSaving ? 'Saving the rotated image…' : `Turned ${rotationTurns === 3 ? '90° left' : rotationTurns === 1 ? '90° right' : '180°'}`}
          </span>
          {!rotationSaving && (
            <div className="flex gap-1.5">
              <button type="button" onClick={onCancelRotation} className="text-xs px-2 rounded-md"
                style={{ minHeight: 28, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', cursor: 'pointer' }}>
                Cancel
              </button>
              <button type="button" onClick={onSaveRotation} className="text-xs px-2 rounded-md font-medium"
                style={{ minHeight: 28, border: 'none', background: '#6366f1', color: '#fff', cursor: 'pointer' }}>
                Save rotation
              </button>
            </div>
          )}
        </div>
      )}

      <div className="p-4 space-y-5">
        <div className="flex items-start gap-2">
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium" data-testid="pose-name"
              style={{ color: pose.title ? 'var(--text)' : 'var(--text-muted)', margin: 0, overflowWrap: 'anywhere' }}>
              {pose.title || 'Untitled pose'}
            </p>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)', margin: 0 }}>
              Added {added} · {pose.width && pose.height ? `${pose.width} × ${pose.height} · ` : ''}{formatBytes(pose.file_size)}
            </p>
          </div>
          <button type="button" onClick={onRename} aria-label="Rename pose"
            className="flex items-center justify-center rounded-lg shrink-0"
            style={{ width: 32, height: 32, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', marginTop: -6 }}>
            <Pencil size={14} />
          </button>
        </div>

        {/* Folders */}
        <div className="space-y-2">
          <SectionLabel>In folders</SectionLabel>
          <div className="flex flex-wrap items-center gap-1.5">
            {inFolders.map(f => (
              <span key={f.id} className="inline-flex items-center gap-0.5 text-xs rounded-lg"
                style={{ padding: '3px 3px 3px 9px', background: 'rgba(99,102,241,0.08)', border: '1px solid #c7d2fe', color: '#3730a3' }}>
                {f.name}
                <button type="button" onClick={() => onRemoveFromFolder(f.id)} aria-label={`Remove from ${f.name}`}
                  className="flex items-center justify-center"
                  style={{ width: 22, height: 22, background: 'none', border: 'none', cursor: 'pointer', color: '#4338ca' }}>
                  <X size={11} />
                </button>
              </span>
            ))}
            {inFolders.length === 0 && (
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Not in a folder</span>
            )}
            <AddToFolderButton folders={otherFolders} onPick={onAddToFolder} onNewFolder={onNewFolder} />
          </div>
        </div>

        {/* Tags */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <SectionLabel>Tags</SectionLabel>
            {aiAllowed && !pose.archived_at && (
              <button type="button" onClick={onSuggestTags} disabled={suggesting} data-testid="pose-suggest-tags"
                className="flex items-center gap-1.5 text-xs font-medium px-2 rounded-md disabled:opacity-70"
                style={{ minHeight: 28, border: '1px solid #c7d2fe', background: 'var(--surface)', color: '#3730a3', cursor: suggesting ? 'default' : 'pointer' }}>
                {suggesting ? (
                  <>
                    <span className="w-3 h-3 border-2 border-t-transparent rounded-full animate-spin"
                      style={{ borderColor: '#6366f1', borderTopColor: 'transparent' }} />
                    Suggesting…
                  </>
                ) : (
                  <><Sparkles size={12} />{hasSuggestions ? 'Suggest again' : 'Suggest tags'}</>
                )}
              </button>
            )}
          </div>
          <TagInput value={pose.tags} onChange={onChangeTags} allTags={allTags} placeholder="Add a tag…" />
        </div>

        {/* Suggested tags (from the AI; applied only when accepted) */}
        {hasSuggestions && (
          <div className="rounded-xl p-3 space-y-2.5" style={{ border: '1px solid #c7d2fe', background: 'rgba(99,102,241,0.05)' }}>
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: '#3730a3', margin: 0 }}>
                <Sparkles size={13} />Suggestions
              </p>
              <div className="flex gap-1.5">
                <button type="button" onClick={() => onDismissSuggested(null)}
                  className="text-xs px-2 rounded-md" style={{ minHeight: 28, border: '1px solid #c7d2fe', background: 'var(--surface)', color: '#3730a3', cursor: 'pointer' }}>
                  Dismiss
                </button>
                <button type="button" onClick={onAcceptAll}
                  className="text-xs px-2 rounded-md font-medium" style={{ minHeight: 28, border: 'none', background: '#6366f1', color: '#fff', cursor: 'pointer' }}>
                  Add all suggestions
                </button>
              </div>
            </div>
            {titleIdea && (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Name:</span>
                <span className="inline-flex items-center gap-0.5 text-xs rounded-full"
                  style={{ padding: '2px 2px 2px 9px', border: '1px dashed #818cf8', background: 'var(--surface)', color: '#3730a3' }}>
                  {titleIdea}
                  <button type="button" onClick={onAcceptTitle} aria-label={`Use name ${titleIdea}`}
                    style={{ width: 24, height: 24, background: 'none', border: 'none', cursor: 'pointer', color: '#4338ca', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Check size={12} />
                  </button>
                  <button type="button" onClick={onDismissTitle} aria-label={`Dismiss name ${titleIdea}`}
                    style={{ width: 24, height: 24, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                    <X size={11} />
                  </button>
                </span>
              </div>
            )}
            {descIdea && (
              <div className="space-y-1" data-testid="pose-description-idea">
                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Description:</span>
                <div className="flex items-start gap-0.5 rounded-lg"
                  style={{ padding: '4px 2px 4px 10px', border: '1px dashed #818cf8', background: 'var(--surface)' }}>
                  <p className="flex-1 text-xs" style={{ color: '#3730a3', margin: '3px 0', lineHeight: 1.5 }}>{descIdea}</p>
                  <button type="button" onClick={onAcceptDescription} aria-label="Use description"
                    style={{ width: 24, height: 24, background: 'none', border: 'none', cursor: 'pointer', color: '#4338ca', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <Check size={12} />
                  </button>
                  <button type="button" onClick={onDismissDescription} aria-label="Dismiss description"
                    style={{ width: 24, height: 24, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <X size={11} />
                  </button>
                </div>
              </div>
            )}
            {suggested.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {suggested.map(t => (
                  <span key={t} className="inline-flex items-center gap-0.5 text-xs rounded-full"
                    style={{ padding: '2px 2px 2px 9px', border: '1px dashed #818cf8', background: 'var(--surface)', color: '#3730a3' }}>
                    {t}
                    <button type="button" onClick={() => onAcceptSuggested([t])} aria-label={`Add ${t}`}
                      style={{ width: 24, height: 24, background: 'none', border: 'none', cursor: 'pointer', color: '#4338ca', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                      <Check size={12} />
                    </button>
                    <button type="button" onClick={() => onDismissSuggested(t)} aria-label={`Dismiss ${t}`}
                      style={{ width: 24, height: 24, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                      <X size={11} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            {suggestedNew.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs" style={{ color: 'var(--text-secondary)', margin: 0 }}>Not on your tag list yet. Each joins the group shown:</p>
                <div className="flex flex-wrap gap-1.5">
                  {suggestedNew.map(t => (
                    <span key={t} className="inline-flex items-center gap-0.5 text-xs rounded-full"
                      style={{ padding: '2px 2px 2px 9px', border: '1px dashed var(--border-strong)', background: 'var(--surface)', color: 'var(--text)' }}>
                      {t}
                      <span data-testid="suggested-tag-group" style={{ color: 'var(--text-muted)', marginLeft: 4 }}>
                        in {pose.suggested_new_tag_groups?.[t] || 'Other'}
                      </span>
                      <button type="button" onClick={() => onAcceptSuggested([t])} aria-label={`Add ${t}`}
                        style={{ width: 24, height: 24, background: 'none', border: 'none', cursor: 'pointer', color: '#4338ca', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                        <Check size={12} />
                      </button>
                      <button type="button" onClick={() => onDismissSuggested(t)} aria-label={`Dismiss ${t}`}
                        style={{ width: 24, height: 24, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Description: the AI writes one when there is none; editable;
            searchable. */}
        <div className="space-y-1.5" data-testid="pose-description">
          <div className="flex items-center justify-between gap-2">
            <SectionLabel>Description</SectionLabel>
            <button type="button" onClick={onEditDescription} className="text-xs font-medium"
              style={{ minHeight: 28, background: 'none', border: 'none', cursor: 'pointer', color: '#6366f1' }}>
              {pose.ai_description ? 'Edit' : 'Add'}
            </button>
          </div>
          {pose.ai_description ? (
            <p className="text-sm" style={{ color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5 }}>{pose.ai_description}</p>
          ) : (
            <p className="text-xs" style={{ color: 'var(--text-muted)', margin: 0 }}>No description yet.</p>
          )}
        </div>

        {/* Archive / delete */}
        <div className="space-y-2 pt-4" style={{ borderTop: '1px solid var(--border)' }}>
          <div className="flex flex-wrap gap-2">
            {pose.archived_at ? (
              <>
                <button type="button" onClick={onUnarchive} disabled={busy}
                  className="flex items-center gap-1.5 text-sm px-3 rounded-lg disabled:opacity-40"
                  style={{ minHeight: 36, border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text)', cursor: 'pointer' }}>
                  <ArchiveRestore size={14} />Restore
                </button>
                <button type="button" onClick={onDelete} disabled={busy}
                  className="flex items-center gap-1.5 text-sm px-3 rounded-lg disabled:opacity-40"
                  style={{ minHeight: 36, border: '1px solid var(--danger)', background: 'var(--danger-subtle)', color: 'var(--danger)', cursor: 'pointer' }}>
                  <Trash2 size={14} />Delete permanently
                </button>
              </>
            ) : (
              <button type="button" onClick={onArchive} disabled={busy}
                className="flex items-center gap-1.5 text-sm px-3 rounded-lg disabled:opacity-40"
                style={{ minHeight: 36, border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text)', cursor: 'pointer' }}>
                <Archive size={14} />Archive
              </button>
            )}
          </div>
          <p className="text-xs" style={{ color: 'var(--text-secondary)', margin: 0 }}>
            {pose.archived_at
              ? 'Archived poses are hidden from your library. Poses on a shot list can only stay archived, not be deleted.'
              : 'Archiving hides a pose from your library. It stays on any shot lists it’s already on.'}
          </p>
        </div>
      </div>
    </div>
  )
}
