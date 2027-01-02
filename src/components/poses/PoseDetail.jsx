import { useState } from 'react'
import { X, Check, Archive, ArchiveRestore, Trash2, ChevronLeft, ChevronRight, Sparkles, ImageOff, Pencil, RotateCcw, RotateCw } from 'lucide-react'
import TagInput from '../ui/TagInput.jsx'
import FolderCombobox from './FolderCombobox.jsx'
import { similarExisting } from '../../utils/poseTagTidy.js'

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

export default function PoseDetail({
  pose, previewUrl, previewFailed, folders, allTags, busy,
  onClose, onPrev, onNext, positionLabel,
  onChangeTags, onAddToFolder, onRemoveFromFolder, onCreateFolder,
  onAcceptSuggested, onDismissSuggested, onUseExistingTag,
  onArchive, onUnarchive, onDelete,
  aiAllowed = false, suggesting = false, onSuggestTags,
  onRename, onEditDescription, onAcceptTitle, onDismissTitle,
  onAcceptDescription, onDismissDescription, onAcceptAll,
  rotationTurns = 0, rotationSaving = false, onRotate, onSaveRotation, onCancelRotation,
}) {
  // A suggested new tag that looks like one already on the list: ask first.
  const [similar, setSimilar] = useState(null) // { tag, options }
  if (!pose) return null
  function acceptNewTag(t) {
    const options = similarExisting(t, allTags.filter(x => !pose.tags.includes(x)))
    if (options.length && !allTags.includes(t)) setSimilar({ tag: t, options })
    else onAcceptSuggested([t])
  }
  const inFolders = folders.filter(f => pose.folderIds.includes(f.id))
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
          style={{ background: 'rgba(var(--tint, 99,102,241),0.06)', borderBottom: '1px solid var(--line-indigo, #c7d2fe)' }}>
          <span className="text-xs" style={{ color: 'var(--ink-indigo, #3730a3)' }}>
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

        {/* Folders: built like Tags. The ones it's in are chips in the box. */}
        <div className="space-y-2">
          <SectionLabel>Folders</SectionLabel>
          <FolderCombobox folders={folders} selected={inFolders} onRemove={onRemoveFromFolder}
            onCreate={onCreateFolder} onPick={folder => onAddToFolder(folder.id)} />
        </div>

        {/* Tags */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <SectionLabel>Tags</SectionLabel>
            {aiAllowed && !pose.archived_at && (
              <button type="button" onClick={onSuggestTags} disabled={suggesting} data-testid="pose-suggest-tags"
                className="flex items-center gap-1.5 text-xs font-medium px-2 rounded-md disabled:opacity-70"
                style={{ minHeight: 28, border: '1px solid var(--line-indigo, #c7d2fe)', background: 'var(--surface)', color: 'var(--ink-indigo, #3730a3)', cursor: suggesting ? 'default' : 'pointer' }}>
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
          <TagInput value={pose.tags} onChange={onChangeTags} allTags={allTags} placeholder="Add a tag…" floating suggestSimilar />
        </div>

        {/* Suggested tags (from the AI; applied only when accepted) */}
        {hasSuggestions && (
          <div className="rounded-xl p-3 space-y-2.5" style={{ border: '1px solid var(--line-indigo, #c7d2fe)', background: 'rgba(var(--tint, 99,102,241),0.05)' }}>
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--ink-indigo, #3730a3)', margin: 0 }}>
                <Sparkles size={13} />Suggestions
              </p>
              <div className="flex gap-1.5">
                <button type="button" onClick={() => onDismissSuggested(null)}
                  className="text-xs px-2 rounded-md" style={{ minHeight: 28, border: '1px solid var(--line-indigo, #c7d2fe)', background: 'var(--surface)', color: 'var(--ink-indigo, #3730a3)', cursor: 'pointer' }}>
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
                  style={{ padding: '2px 2px 2px 9px', border: '1px dashed #818cf8', background: 'var(--surface)', color: 'var(--ink-indigo, #3730a3)' }}>
                  {titleIdea}
                  <button type="button" onClick={onAcceptTitle} aria-label={`Use name ${titleIdea}`}
                    style={{ width: 24, height: 24, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--ink-indigo, #4338ca)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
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
                  <p className="flex-1 text-xs" style={{ color: 'var(--ink-indigo, #3730a3)', margin: '3px 0', lineHeight: 1.5 }}>{descIdea}</p>
                  <button type="button" onClick={onAcceptDescription} aria-label="Use description"
                    style={{ width: 24, height: 24, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--ink-indigo, #4338ca)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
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
                    style={{ padding: '2px 2px 2px 9px', border: '1px dashed #818cf8', background: 'var(--surface)', color: 'var(--ink-indigo, #3730a3)' }}>
                    {t}
                    <button type="button" onClick={() => onAcceptSuggested([t])} aria-label={`Add ${t}`}
                      style={{ width: 24, height: 24, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--ink-indigo, #4338ca)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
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
                      <button type="button" onClick={() => acceptNewTag(t)} aria-label={`Add ${t}`}
                        style={{ width: 24, height: 24, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--ink-indigo, #4338ca)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                        <Check size={12} />
                      </button>
                      <button type="button" onClick={() => onDismissSuggested(t)} aria-label={`Dismiss ${t}`}
                        style={{ width: 24, height: 24, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                </div>
                {similar && suggestedNew.includes(similar.tag) && (
                  <div data-testid="suggested-tag-similar" className="rounded-lg space-y-2"
                    style={{ padding: '8px 10px', border: '1px solid var(--line-indigo, #c7d2fe)', background: 'rgba(var(--tint, 99,102,241),0.08)' }}>
                    <p className="text-xs" style={{ color: 'var(--text)', margin: 0 }}>
                      “{similar.tag}” looks like {similar.options.length === 1 ? 'a tag you already have' : 'tags you already have'}. Use {similar.options.length === 1 ? 'that one' : 'one of them'} instead?
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {similar.options.map(o => (
                        <button key={o} type="button" data-testid="suggested-tag-use"
                          onClick={() => { onUseExistingTag(similar.tag, o); setSimilar(null) }}
                          style={{ minHeight: 34, padding: '4px 12px', borderRadius: 8, border: '1px solid #6366f1', background: '#6366f1', color: '#fff', fontSize: 13, cursor: 'pointer' }}>
                          Use “{o}”
                        </button>
                      ))}
                      <button type="button" data-testid="suggested-tag-keep"
                        onClick={() => { onAcceptSuggested([similar.tag]); setSimilar(null) }}
                        style={{ minHeight: 34, padding: '4px 12px', borderRadius: 8, border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text)', fontSize: 13, cursor: 'pointer' }}>
                        Keep “{similar.tag}” as new
                      </button>
                      <button type="button" onClick={() => setSimilar(null)}
                        style={{ minHeight: 34, padding: '4px 10px', background: 'none', border: 'none', color: 'var(--text-secondary)', fontSize: 13, cursor: 'pointer' }}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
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
              style={{ minHeight: 28, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--ink-accent, #6366f1)' }}>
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
                  style={{ minHeight: 36, border: '1px solid var(--line-red, var(--danger))', background: 'var(--danger-subtle)', color: 'var(--danger)', cursor: 'pointer' }}>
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
