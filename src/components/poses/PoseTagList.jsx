import { useState } from 'react'
import { MoreVertical, Pencil, Trash2, ArrowUp, ArrowDown, Check, Plus } from 'lucide-react'
import Button from '../ui/Button.jsx'
import Modal from '../ui/Modal.jsx'
import RenameModal from '../ui/RenameModal.jsx'
import Input from '../ui/Input.jsx'
import Toggle from '../ui/Toggle.jsx'
import Badge from '../ui/Badge.jsx'
import PortalMenu from '../ui/PortalMenu.jsx'
import {
  normalizeTag, createPoseTagGroup, updatePoseTagGroup, deletePoseTagGroup,
  createPoseTag, updatePoseTag, renamePoseTag, deletePoseTag,
} from '../../utils/poseApi.js'

// ── Tag list (v1.7.0 step 3d) ────────────────────────────────────────────
// The photographer's tags, by group. Edit a tag's name (renaming onto an
// existing tag merges them), definition, group and "manual only"; add,
// rename, reorder and delete groups. Tags typed on a pose join the list on
// their own, in "Other".

const selectStyle = {
  width: '100%', background: 'var(--surface)', border: '1px solid var(--border)',
  color: 'var(--text)', borderRadius: '8px', padding: '9px 12px', fontSize: '14px', outline: 'none',
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

// Same ⋮ trigger shape as the rest of the app's PortalMenus.
const menuTrigger = {
  trigger: <MoreVertical size={16} />,
  triggerClassName: 'flex items-center justify-center rounded-lg shrink-0',
  triggerStyle: { width: 40, height: 40, color: 'var(--text-secondary)', cursor: 'pointer' },
}

function TagRow({ tag, count, onEdit, onDelete, onShowPoses }) {
  return (
    <div className="flex items-center gap-3 pl-4 pr-2" data-testid="pose-tag-row"
      style={{ minHeight: 52, borderTop: '1px solid var(--border)' }}>
      <button type="button" onClick={onEdit} className="flex-1 min-w-0 text-left"
        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '10px 0' }}>
        <span className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-medium" style={{ color: 'var(--text)' }}>{tag.tag}</span>
          {tag.manual_only && <Badge>Manual only</Badge>}
        </span>
        {tag.definition && (
          <span className="block text-xs mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>{tag.definition}</span>
        )}
      </button>
      {count > 0 ? (
        <button type="button" onClick={onShowPoses} className="text-sm shrink-0"
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--ink-accent, #6366f1)', padding: '8px 4px' }}>
          {plural(count, 'pose')}
        </button>
      ) : (
        <span className="text-sm shrink-0" style={{ color: 'var(--text-muted)' }}>Unused</span>
      )}
      <PortalMenu {...menuTrigger} triggerLabel={`More actions for ${tag.tag}`} items={[
        { label: 'Edit', icon: <Pencil size={13} />, onClick: onEdit },
        { label: 'Delete', icon: <Trash2 size={13} />, onClick: onDelete, danger: true },
      ]} />
    </div>
  )
}

export default function PoseTagList({
  vocabulary, onVocabularyChange, tagCounts, search, show,
  newGroupOpen, onNewGroupClose, onPosesChanged, onShowPoses, onToast,
}) {
  const [groupNameDialog, setGroupNameDialog] = useState(null) // { group } to rename
  const [newTagGroup, setNewTagGroup] = useState(null)
  const [editing, setEditing] = useState(null) // { tag, name, definition, groupId, manualOnly }
  const [saving, setSaving] = useState(false)
  const [deleteTagTarget, setDeleteTagTarget] = useState(null)
  const [deleteGroup, setDeleteGroup] = useState(null) // { group, moveTo }

  const showError = err => onToast({ message: err?.message || 'Something went wrong', type: 'error' })
  const groups = [...vocabulary].sort((a, b) => a.sort_order - b.sort_order)
  const count = tag => tagCounts[tag] || 0

  // ── Filtering (search box + Show) ──
  const q = search.trim().toLowerCase()
  const matches = t => {
    if (q && !t.tag.includes(q) && !(t.definition || '').toLowerCase().includes(q)) return false
    if (show === 'unused' && count(t.tag) > 0) return false
    if (show === 'manual' && !t.manual_only) return false
    if (show === 'no_definition' && (t.definition || '').trim()) return false
    return true
  }
  const filtering = !!q || !!show
  const shownGroups = groups
    .map(g => ({ ...g, shownTags: [...g.tags].sort((a, b) => a.sort_order - b.sort_order).filter(matches) }))
    .filter(g => !filtering || g.shownTags.length > 0 || (q && g.name.toLowerCase().includes(q)))

  function replaceGroup(id, fn) {
    onVocabularyChange(vocabulary.map(g => g.id === id ? fn(g) : g))
  }

  // ── Groups ──
  async function handleNewGroup(name) {
    try {
      const next = Math.max(0, ...vocabulary.map(g => g.sort_order)) + 1
      const group = await createPoseTagGroup(name, next)
      onVocabularyChange([...vocabulary, group])
      onToast({ message: `Group “${group.name}” added`, type: 'success' })
    } catch (err) { showError(err) }
  }

  async function handleRenameGroup(name) {
    const group = groupNameDialog.group
    try {
      await updatePoseTagGroup(group.id, { name: name.trim() })
      replaceGroup(group.id, g => ({ ...g, name: name.trim() }))
    } catch (err) { showError(err) }
  }

  async function handleToggleSingle(group) {
    const single_choice = !group.single_choice
    replaceGroup(group.id, g => ({ ...g, single_choice }))
    try { await updatePoseTagGroup(group.id, { single_choice }) }
    catch (err) { replaceGroup(group.id, g => ({ ...g, single_choice: !single_choice })); showError(err) }
  }

  async function handleMoveGroup(group, dir) {
    const i = groups.findIndex(g => g.id === group.id)
    const other = groups[i + dir]
    if (!other) return
    const a = group.sort_order === other.sort_order ? i : group.sort_order
    const b = group.sort_order === other.sort_order ? i + dir : other.sort_order
    onVocabularyChange(vocabulary.map(g => g.id === group.id ? { ...g, sort_order: b } : g.id === other.id ? { ...g, sort_order: a } : g))
    try {
      await Promise.all([updatePoseTagGroup(group.id, { sort_order: b }), updatePoseTagGroup(other.id, { sort_order: a })])
    } catch (err) { showError(err); onPosesChanged() }
  }

  function openDeleteGroup(group) {
    const others = groups.filter(g => g.id !== group.id)
    const fallback = others.find(g => g.name.trim().toLowerCase() === 'other') || others[0]
    setDeleteGroup({ group, moveTo: group.tags.length ? fallback?.id || '' : '' })
  }

  async function handleDeleteGroup() {
    const { group, moveTo } = deleteGroup
    setSaving(true)
    try {
      await deletePoseTagGroup(group.id, moveTo || null)
      setDeleteGroup(null)
      onToast({ message: `Group “${group.name}” deleted`, type: 'success' })
      onPosesChanged()
    } catch (err) { showError(err) }
    finally { setSaving(false) }
  }

  // ── Tags ──
  async function handleNewTag(value) {
    const group = newTagGroup
    try {
      const next = Math.max(0, ...group.tags.map(t => t.sort_order)) + 1
      const tag = await createPoseTag({ tag: value, groupId: group.id, sortOrder: next })
      replaceGroup(group.id, g => ({ ...g, tags: [...g.tags, tag] }))
    } catch (err) { showError(err) }
  }

  function openEdit(tag) {
    setEditing({ tag, name: tag.tag, definition: tag.definition || '', groupId: tag.group_id, manualOnly: tag.manual_only })
  }

  const allTagRows = vocabulary.flatMap(g => g.tags)
  const editName = editing ? normalizeTag(editing.name) : ''
  const mergeTarget = editing && editName !== editing.tag.tag ? allTagRows.find(t => t.tag === editName) : null

  async function handleSaveEdit() {
    const { tag, definition, groupId, manualOnly } = editing
    setSaving(true)
    try {
      if (editName !== tag.tag) {
        await renamePoseTag(tag.tag, editName)
        if (mergeTarget) {
          setEditing(null)
          onToast({ message: `Merged “${tag.tag}” into “${editName}”`, type: 'success' })
          onPosesChanged()
          return
        }
      }
      const fields = {}
      const def = definition.trim() || null
      if (def !== (tag.definition || null)) fields.definition = def
      if (manualOnly !== tag.manual_only) fields.manual_only = manualOnly
      if (groupId !== tag.group_id) {
        fields.group_id = groupId
        const target = vocabulary.find(g => g.id === groupId)
        fields.sort_order = Math.max(0, ...(target?.tags || []).map(t => t.sort_order)) + 1
      }
      if (Object.keys(fields).length) await updatePoseTag(tag.id, fields)
      setEditing(null)
      onPosesChanged()
    } catch (err) { showError(err) }
    finally { setSaving(false) }
  }

  async function handleDeleteTag() {
    const tag = deleteTagTarget
    setSaving(true)
    try {
      await deletePoseTag(tag.tag)
      setDeleteTagTarget(null)
      onToast({ message: `“${tag.tag}” deleted`, type: 'success' })
      onPosesChanged()
    } catch (err) { showError(err) }
    finally { setSaving(false) }
  }

  // ── Render ──
  return (
    <div className="space-y-4" style={{ maxWidth: 720 }} data-testid="pose-tag-list">
      {shownGroups.length === 0 && (
        <p className="text-sm py-8 text-center" style={{ color: 'var(--text-secondary)' }}>
          {filtering ? 'No tags match.' : 'No tag groups yet.'}
        </p>
      )}

      {shownGroups.map((g, i) => (
        <section key={g.id} className="rounded-xl overflow-hidden" data-testid="pose-tag-group"
          style={{ border: '1px solid var(--border)', background: 'var(--surface)' }}>
          <div className="flex items-center gap-3 pl-4 pr-2" style={{ minHeight: 48, background: 'var(--surface-raised)' }}>
            <div className="flex-1 min-w-0 flex items-center gap-2 flex-wrap py-2">
              <h3 className="text-sm font-semibold capitalize" style={{ color: 'var(--text)', margin: 0 }}>{g.name}</h3>
              {g.single_choice && <Badge>One per pose</Badge>}
            </div>
            <span className="text-sm shrink-0" style={{ color: 'var(--text-secondary)' }}>{plural(g.tags.length, 'tag')}</span>
            <PortalMenu {...menuTrigger} triggerLabel={`More actions for group ${g.name}`} items={[
              { label: 'Rename', icon: <Pencil size={13} />, onClick: () => setGroupNameDialog({ group: g }) },
              { label: 'One tag per pose', icon: g.single_choice ? <Check size={13} /> : <span style={{ width: 13, display: 'inline-block' }} />, onClick: () => handleToggleSingle(g) },
              ...(!filtering && i > 0 ? [{ label: 'Move up', icon: <ArrowUp size={13} />, onClick: () => handleMoveGroup(g, -1) }] : []),
              ...(!filtering && i < shownGroups.length - 1 ? [{ label: 'Move down', icon: <ArrowDown size={13} />, onClick: () => handleMoveGroup(g, 1) }] : []),
              { type: 'divider' },
              { label: 'Delete group', icon: <Trash2 size={13} />, onClick: () => openDeleteGroup(g), danger: true },
            ]} />
          </div>

          {g.shownTags.map(t => (
            <TagRow key={t.id} tag={t} count={count(t.tag)}
              onEdit={() => openEdit(t)}
              onDelete={() => setDeleteTagTarget(t)}
              onShowPoses={() => onShowPoses(t.tag)} />
          ))}

          {!filtering && (
            <div style={{ borderTop: g.tags.length ? '1px solid var(--border)' : 'none' }}>
              <button type="button" onClick={() => setNewTagGroup(g)} data-testid="pose-tag-add"
                className="flex items-center gap-1.5 px-4 text-sm font-medium"
                style={{ minHeight: 44, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--ink-accent, #6366f1)' }}>
                <Plus size={14} />Add tag
              </button>
            </div>
          )}
        </section>
      ))}

      {/* New group (header action) / rename group */}
      <RenameModal
        open={newGroupOpen || !!groupNameDialog}
        value={groupNameDialog ? groupNameDialog.group.name : ''}
        title={groupNameDialog ? 'Rename group' : 'New tag group'}
        label="Group name"
        onSave={groupNameDialog ? handleRenameGroup : handleNewGroup}
        onClose={() => { setGroupNameDialog(null); onNewGroupClose() }}
      />

      {/* New tag in a group */}
      <RenameModal
        open={!!newTagGroup}
        value=""
        title={newTagGroup ? `New tag in ${newTagGroup.name}` : 'New tag'}
        label="Tag"
        onSave={handleNewTag}
        onClose={() => setNewTagGroup(null)}
      />

      {editing && (
        <Modal title={`Edit “${editing.tag.tag}”`} onClose={() => !saving && setEditing(null)} size="sm">
          <div className="space-y-4" data-testid="pose-tag-edit">
            <Input label="Name" value={editing.name} onChange={v => setEditing(e => ({ ...e, name: v }))}
              error={editName.length > 60 ? 'Tags can be up to 60 characters.' : ''}
              hint={mergeTarget
                ? `“${editName}” is already a tag. Saving merges the two on every pose.`
                : count(editing.tag.tag) ? `Renaming changes it on ${plural(count(editing.tag.tag), 'pose')}.` : ''} />
            {!mergeTarget && (
              <>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium" style={{ color: 'var(--text)' }}>Group</label>
                  <select value={editing.groupId} onChange={e => setEditing(x => ({ ...x, groupId: e.target.value }))}
                    style={selectStyle} data-testid="pose-tag-edit-group">
                    {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </select>
                </div>
                <Input label="Definition" type="textarea" value={editing.definition}
                  onChange={v => setEditing(e => ({ ...e, definition: v }))}
                  placeholder="What this tag means, e.g. “one person wraps their arms around the other from behind”"
                  hint="Helps AI suggestions tell similar tags apart." />
                <Toggle checked={editing.manualOnly} onChange={v => setEditing(e => ({ ...e, manualOnly: v }))}
                  label="Manual only" description="AI never suggests this tag. You add it yourself."
                  testId="pose-tag-edit-manual" />
              </>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setEditing(null)} disabled={saving}>Cancel</Button>
              <Button onClick={handleSaveEdit} disabled={saving || !editName || editName.length > 60}>
                {mergeTarget ? 'Merge' : 'Save'}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {deleteTagTarget && (
        <Modal title={`Delete “${deleteTagTarget.tag}”?`} onClose={() => !saving && setDeleteTagTarget(null)} size="sm">
          <div className="space-y-4">
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              {count(deleteTagTarget.tag)
                ? `It comes off your tag list and off the ${count(deleteTagTarget.tag) === 1 ? '1 pose that has' : `${count(deleteTagTarget.tag)} poses that have`} it. The poses stay.`
                : 'It comes off your tag list. No poses use it.'}
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDeleteTagTarget(null)} disabled={saving}>Cancel</Button>
              <Button variant="danger" onClick={handleDeleteTag} disabled={saving}>Delete tag</Button>
            </div>
          </div>
        </Modal>
      )}

      {deleteGroup && (
        <Modal title={`Delete group “${deleteGroup.group.name}”?`} onClose={() => !saving && setDeleteGroup(null)} size="sm">
          <div className="space-y-4" data-testid="pose-tag-group-delete">
            {groups.length <= 1 ? (
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>This is your only group. Add another before deleting it.</p>
            ) : deleteGroup.group.tags.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>This group has no tags.</p>
            ) : (
              <div className="space-y-1.5">
                <label className="text-sm font-medium" style={{ color: 'var(--text)' }}>
                  Its {plural(deleteGroup.group.tags.length, 'tag')}
                </label>
                <select value={deleteGroup.moveTo} onChange={e => setDeleteGroup(d => ({ ...d, moveTo: e.target.value }))}
                  style={selectStyle} data-testid="pose-tag-group-delete-target">
                  {groups.filter(g => g.id !== deleteGroup.group.id).map(g => (
                    <option key={g.id} value={g.id}>Move to {g.name}</option>
                  ))}
                  <option value="">Delete them from every pose</option>
                </select>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDeleteGroup(null)} disabled={saving}>Cancel</Button>
              <Button variant="danger" onClick={handleDeleteGroup} disabled={saving || groups.length <= 1}>Delete group</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
