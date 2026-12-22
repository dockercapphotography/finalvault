import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Upload, FolderPlus, ListPlus, Sparkles, Wand2, FolderInput, FolderMinus, Tag, Archive, ArchiveRestore, Folder, MoreVertical, Pencil, Trash2 } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader.jsx'
import Button from '../components/ui/Button.jsx'
import Modal from '../components/ui/Modal.jsx'
import RenameModal from '../components/ui/RenameModal.jsx'
import TagInput from '../components/ui/TagInput.jsx'
import Input from '../components/ui/Input.jsx'
import Toast from '../components/ui/Toast.jsx'
import BottomSheet from '../components/layout/BottomSheet.jsx'
import BulkActionBar from '../components/images/BulkActionBar.jsx'
import PoseCard from '../components/poses/PoseCard.jsx'
import PoseDetail from '../components/poses/PoseDetail.jsx'
import PoseUploadModal from '../components/poses/PoseUploadModal.jsx'
import FolderPickerDialog from '../components/poses/FolderPickerDialog.jsx'
import PoseTagList from '../components/poses/PoseTagList.jsx'
import PoseTagTidy from '../components/poses/PoseTagTidy.jsx'
import PortalMenu from '../components/ui/PortalMenu.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useMediaQuery } from '../hooks/useMediaQuery.js'
import { usePosePreviews } from '../hooks/usePosePreviews.js'
import {
  getPoses, getPoseFolders, getPoseVocabulary,
  setPoseTags, updatePose, setPoseArchived, deletePose,
  addTagsToPoses, setPosesArchived,
  createPoseFolder, renamePoseFolder, deletePoseFolder,
  getAiTaggingAccess, suggestPoseTags, rotatePose,
  addPosesToFolder, removePosesFromFolder,
} from '../utils/poseApi.js'

// ── Pose Library (v1.7.0 step 3) ─────────────────────────────────────────
// The photographer's pose references, organised with tags and folders.
// Layout follows the rest of the app: PageHeader (search, Filters & sort,
// create actions), underline tabs like Bookmarked, the shared bulk bar from
// Gallery Detail. A pose opens beside the grid on desktop and in a bottom
// sheet on phones. Folders are private; tags are what clients will see on a
// shot list.

const NO_FOLDER = '__none'

const SORT_OPTIONS = [
  { value: 'newest', label: 'Newest' },
  { value: 'oldest', label: 'Oldest' },
  { value: 'most_tags', label: 'Most tags' },
  { value: 'fewest_tags', label: 'Fewest tags' },
]

function TabButton({ active, label, count, onClick, testId }) {
  return (
    <button type="button" role="tab" aria-selected={active} onClick={onClick} data-testid={testId}
      className="flex items-center gap-1.5 px-3 sm:px-4 py-2.5 text-sm font-medium -mb-px whitespace-nowrap"
      style={{
        color: active ? '#6366f1' : 'var(--text-muted)',
        borderTop: 'none', borderLeft: 'none', borderRight: 'none',
        borderBottom: active ? '2px solid #6366f1' : '2px solid transparent',
        background: 'none', cursor: 'pointer',
      }}>
      {label}
      {count > 0 && (
        <span className="hidden sm:inline text-xs px-1.5 py-0.5 rounded-full"
          style={{ background: active ? 'rgba(99,102,241,0.1)' : 'var(--surface-raised)', color: active ? '#6366f1' : 'var(--text-muted)' }}>
          {count}
        </span>
      )}
    </button>
  )
}

function FolderRow({ folder, count, onOpen, onRename, onDelete }) {
  return (
    <div className="flex items-center gap-3 pl-4 pr-2" data-testid="pose-folder-row"
      style={{ minHeight: 52, borderBottom: '1px solid var(--border)' }}>
      <Folder size={16} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
      <button type="button" onClick={onOpen} className="flex-1 min-w-0 text-left text-sm font-medium truncate"
        style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text)', padding: '14px 0' }}>
        {folder.name}
      </button>
      <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>{count} {count === 1 ? 'pose' : 'poses'}</span>
      <PortalMenu
        trigger={<MoreVertical size={16} />}
        triggerLabel={`More actions for ${folder.name}`}
        triggerClassName="flex items-center justify-center rounded-lg shrink-0"
        triggerStyle={{ width: 40, height: 40, color: 'var(--text-secondary)', cursor: 'pointer' }}
        items={[
          { label: 'Rename', icon: <Pencil size={13} />, onClick: onRename },
          { label: 'Delete', icon: <Trash2 size={13} />, onClick: onDelete, danger: true },
        ]}
      />
    </div>
  )
}

export default function PoseLibrary() {
  useDocumentTitle('Pose Library')
  const [searchParams, setSearchParams] = useSearchParams()
  const isMobile = useMediaQuery('(max-width: 767px)')

  const tab = ['archived', 'folders', 'tags'].includes(searchParams.get('tab')) ? searchParams.get('tab') : 'library'
  const folderFilter = searchParams.get('folder') || null

  const [poses, setPoses] = useState([])
  const [folders, setFolders] = useState([])
  const [vocabulary, setVocabulary] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)

  const [search, setSearch] = useState('')
  const [folderSearch, setFolderSearch] = useState('')
  const [hasTags, setHasTags] = useState([])
  const [hideTags, setHideTags] = useState([])
  const [show, setShow] = useState(null)
  const [sort, setSort] = useState('newest')

  const [openId, setOpenId] = useState(null)
  const [selectedIds, setSelectedIds] = useState(new Set())
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState(null)

  const [uploadOpen, setUploadOpen] = useState(false)
  const [folderNameDialog, setFolderNameDialog] = useState(null) // { mode: 'new' | 'rename', folder?, then? }
  const [deleteFolderTarget, setDeleteFolderTarget] = useState(null)
  const [bulkFolderOpen, setBulkFolderOpen] = useState(false)
  const [bulkTagsOpen, setBulkTagsOpen] = useState(false)
  const [bulkTags, setBulkTags] = useState([])
  const [confirmDeletePose, setConfirmDeletePose] = useState(null)
  const [newGroupOpen, setNewGroupOpen] = useState(false)
  const [tidyOpen, setTidyOpen] = useState(false)
  const [tagSearch, setTagSearch] = useState('')
  const [tagShow, setTagShow] = useState(null)
  const [aiAllowed, setAiAllowed] = useState(false)
  const [suggestingIds, setSuggestingIds] = useState(new Set())
  const [suggestProgress, setSuggestProgress] = useState(null) // { done, total } for a bulk run
  const [renamingPose, setRenamingPose] = useState(null)
  const [descriptionDraft, setDescriptionDraft] = useState(null) // { pose, value }
  const [rotation, setRotation] = useState({ poseId: null, turns: 0, saving: false })

  const showError = useCallback(err => setToast({ message: err?.message || 'Something went wrong', type: 'error' }), [])

  // Same loading shape as Financials: fetch, then set state in the promise
  // callbacks. load() is also what the page calls to resync after a failed
  // change.
  const applyLoaded = useCallback(([p, f, v]) => {
    setLoadError(null)
    setPoses(p)
    setFolders(f)
    setVocabulary(v)
    setLoading(false)
  }, [])
  const applyLoadError = useCallback(err => {
    setLoadError(err.message || 'Could not load your poses')
    setLoading(false)
  }, [])
  const load = useCallback(() => {
    Promise.all([getPoses(), getPoseFolders(), getPoseVocabulary()]).then(applyLoaded).catch(applyLoadError)
  }, [applyLoaded, applyLoadError])

  useEffect(() => {
    let cancelled = false
    Promise.all([getPoses(), getPoseFolders(), getPoseVocabulary()])
      .then(r => { if (!cancelled) applyLoaded(r) })
      .catch(err => { if (!cancelled) applyLoadError(err) })
    return () => { cancelled = true }
  }, [applyLoaded, applyLoadError])

  // AI tag suggestions: premium plan + the admin switch (sql/128).
  useEffect(() => {
    let cancelled = false
    getAiTaggingAccess()
      .then(access => { if (!cancelled) setAiAllowed(!!access?.allowed) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  function setParam(key, value) {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      if (value) next.set(key, value); else next.delete(key)
      return next
    }, { replace: true })
  }

  function switchTab(next) {
    setSelectedIds(new Set())
    setOpenId(null)
    setParam('tab', next === 'library' ? null : next)
    // Tags typed on poses join the list in the database (129); reload so
    // they show up, with fresh pose counts.
    if (next === 'tags') load()
  }

  // ── Derived lists ──────────────────────────────────────────────────────
  const allTags = useMemo(() => {
    const set = new Set()
    vocabulary.forEach(g => g.tags.forEach(t => set.add(t.tag)))
    poses.forEach(p => p.tags.forEach(t => set.add(t)))
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [vocabulary, poses])

  const activePoses = useMemo(() => poses.filter(p => !p.archived_at), [poses])
  const archivedPoses = useMemo(() => poses.filter(p => p.archived_at), [poses])
  const tabPoses = tab === 'archived' ? archivedPoses : activePoses

  const folderById = useMemo(() => Object.fromEntries(folders.map(f => [f.id, f])), [folders])
  const currentFolder = folderFilter && folderFilter !== NO_FOLDER ? folderById[folderFilter] || null : null

  const visiblePoses = useMemo(() => {
    const q = search.trim().toLowerCase()
    let list = tabPoses.filter(p => {
      if (folderFilter === NO_FOLDER && p.folderIds.length > 0) return false
      if (folderFilter && folderFilter !== NO_FOLDER && !p.folderIds.includes(folderFilter)) return false
      if (hasTags.length && !hasTags.every(t => p.tags.includes(t))) return false
      if (hideTags.length && hideTags.some(t => p.tags.includes(t))) return false
      if (show === 'untagged' && p.tags.length > 0) return false
      if (show === 'suggested' && !((p.suggested_tags?.length || 0) + (p.suggested_new_tags?.length || 0))) return false
      if (q) {
        const hay = [...p.tags, p.title || '', p.notes || '', p.ai_description || ''].join(' ').toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
    const byDate = (a, b) => new Date(b.created_at) - new Date(a.created_at)
    if (sort === 'oldest') list = [...list].sort((a, b) => -byDate(a, b))
    else if (sort === 'most_tags') list = [...list].sort((a, b) => b.tags.length - a.tags.length || byDate(a, b))
    else if (sort === 'fewest_tags') list = [...list].sort((a, b) => a.tags.length - b.tags.length || byDate(a, b))
    else list = [...list].sort(byDate)
    return list
  }, [tabPoses, folderFilter, hasTags, hideTags, show, search, sort])

  const { previewUrls, previewFailed } = usePosePreviews(tab === 'folders' || tab === 'tags' ? null : visiblePoses)

  const openIndex = visiblePoses.findIndex(p => p.id === openId)
  const openPose = openIndex >= 0 ? visiblePoses[openIndex] : null

  // If the open pose drops out of view (filtered out, archived...) the panel
  // simply closes: openPose is null while it isn't in the list.

  const untaggedCount = activePoses.filter(p => p.tags.length === 0).length
  const tagFilterCount = hasTags.length + hideTags.length
  const filtersActive = !!folderFilter || tagFilterCount > 0 || !!show || !!search.trim()

  const subtitleParts = []
  if (folderFilter === NO_FOLDER) subtitleParts.push('Not in a folder')
  else if (currentFolder) subtitleParts.push(currentFolder.name)
  if (tagFilterCount) subtitleParts.push(`${tagFilterCount} tag filter${tagFilterCount === 1 ? '' : 's'}`)
  if (tab === 'folders') subtitleParts.push(`${folders.length} folder${folders.length === 1 ? '' : 's'}`)
  else if (filtersActive) subtitleParts.push(`${visiblePoses.length} of ${tabPoses.length} poses`)
  else if (tab === 'archived') subtitleParts.push(`${archivedPoses.length} archived`)
  else subtitleParts.push(`${activePoses.length} pose${activePoses.length === 1 ? '' : 's'}${untaggedCount ? ` · ${untaggedCount} untagged` : ''}`)
  if (suggestProgress) subtitleParts.push(`Suggesting tags… ${suggestProgress.done} of ${suggestProgress.total}`)

  function clearFilters() {
    setHasTags([])
    setHideTags([])
    setShow(null)
    setSearch('')
    setParam('folder', null)
  }

  const tagOptions = allTags.map(t => ({ value: t, label: t }))
  const filterSections = [
    {
      key: 'folder', label: 'Folder', type: 'select', value: folderFilter, placeholder: 'All poses',
      onChange: v => setParam('folder', v),
      options: [{ value: NO_FOLDER, label: 'Not in a folder' }, ...folders.map(f => ({ value: f.id, label: f.name }))],
    },
    { key: 'has', label: 'Has tags', type: 'multiSelect', value: hasTags, onChange: setHasTags, options: tagOptions },
    { key: 'hide', label: 'Hide poses tagged', type: 'multiSelect', value: hideTags, onChange: setHideTags, options: tagOptions },
    {
      key: 'show', label: 'Show', type: 'select', value: show, onChange: setShow, placeholder: 'Any',
      options: [{ value: 'untagged', label: 'Untagged only' }, { value: 'suggested', label: 'Has suggested tags' }],
    },
    { key: 'sort', label: 'Sort by', type: 'sort', value: sort, onChange: setSort, options: SORT_OPTIONS },
  ]

  // ── Local state helpers ────────────────────────────────────────────────
  function patchPose(id, fields) {
    setPoses(prev => prev.map(p => p.id === id ? { ...p, ...fields } : p))
  }
  function patchPoses(ids, fn) {
    const set = new Set(ids)
    setPoses(prev => prev.map(p => set.has(p.id) ? fn(p) : p))
  }

  // v1.7.1: a suggested new tag's group is remembered while the tag is
  // suggested. The database reads it from the pose as it was before the
  // save, so accepting a tag clears it in the same save that adds the tag.
  function dropGroups(groups, tags) {
    const next = { ...(groups || {}) }
    for (const t of tags) delete next[t]
    return next
  }

  // ── Single pose actions ────────────────────────────────────────────────
  async function handleChangeTags(pose, tags) {
    const before = pose.tags
    patchPose(pose.id, { tags })
    try { await setPoseTags(pose.id, tags) }
    catch (err) { patchPose(pose.id, { tags: before }); showError(err) }
  }

  async function handleAcceptSuggested(pose, toAdd) {
    const tags = [...pose.tags, ...toAdd.filter(t => !pose.tags.includes(t))]
    const suggested_tags = (pose.suggested_tags || []).filter(t => !toAdd.includes(t))
    const suggested_new_tags = (pose.suggested_new_tags || []).filter(t => !toAdd.includes(t))
    const suggested_new_tag_groups = dropGroups(pose.suggested_new_tag_groups, toAdd)
    const before = { tags: pose.tags, suggested_tags: pose.suggested_tags, suggested_new_tags: pose.suggested_new_tags, suggested_new_tag_groups: pose.suggested_new_tag_groups }
    patchPose(pose.id, { tags, suggested_tags, suggested_new_tags, suggested_new_tag_groups })
    try { await updatePose(pose.id, { tags, suggested_tags, suggested_new_tags, suggested_new_tag_groups, tagged_at: new Date().toISOString() }) }
    catch (err) { patchPose(pose.id, before); showError(err) }
  }

  // "Use bridal instead": the pose gets the tag you already have, and the
  // suggested new one is dropped.
  async function handleUseExistingTag(pose, newTag, existing) {
    const tags = pose.tags.includes(existing) ? pose.tags : [...pose.tags, existing]
    const suggested_tags = (pose.suggested_tags || []).filter(t => t !== existing)
    const suggested_new_tags = (pose.suggested_new_tags || []).filter(t => t !== newTag && t !== existing)
    const suggested_new_tag_groups = dropGroups(pose.suggested_new_tag_groups, [newTag, existing])
    await savePoseFields(pose, { tags, suggested_tags, suggested_new_tags, suggested_new_tag_groups, tagged_at: new Date().toISOString() })
  }

  // Everything in the Suggestions box at once: tags, name and description.
  async function handleAcceptAll(pose) {
    const toAdd = [...(pose.suggested_tags || []), ...(pose.suggested_new_tags || [])]
    await savePoseFields(pose, {
      tags: [...pose.tags, ...toAdd.filter(t => !pose.tags.includes(t))],
      suggested_tags: [],
      suggested_new_tags: [],
      suggested_new_tag_groups: {},
      ...(toAdd.length ? { tagged_at: new Date().toISOString() } : {}),
      ...(pose.suggested_title ? { title: pose.suggested_title, suggested_title: null } : {}),
      ...(pose.suggested_description ? { ai_description: pose.suggested_description, suggested_description: null } : {}),
    })
  }

  // tag = one suggestion to dismiss; null = dismiss them all, name and
  // description included.
  async function handleDismissSuggested(pose, tag) {
    const fields = {
      suggested_tags: tag ? (pose.suggested_tags || []).filter(t => t !== tag) : [],
      suggested_new_tags: tag ? (pose.suggested_new_tags || []).filter(t => t !== tag) : [],
      suggested_new_tag_groups: tag ? dropGroups(pose.suggested_new_tag_groups, [tag]) : {},
      ...(tag ? {} : { suggested_title: null, suggested_description: null }),
    }
    await savePoseFields(pose, fields)
  }

  // Saves plain fields on a pose (name, description, name suggestion),
  // showing the change at once and undoing it if the save fails.
  async function savePoseFields(pose, fields) {
    const before = Object.fromEntries(Object.keys(fields).map(k => [k, pose[k] ?? null]))
    patchPose(pose.id, fields)
    try { await updatePose(pose.id, fields) }
    catch (err) { patchPose(pose.id, before); showError(err) }
  }

  async function handleAddToFolder(poseIds, folderId) {
    patchPoses(poseIds, p => p.folderIds.includes(folderId) ? p : { ...p, folderIds: [...p.folderIds, folderId] })
    try {
      const added = await addPosesToFolder(folderId, poseIds)
      if (poseIds.length > 1) setToast({ message: `Added ${added} to ${folderById[folderId]?.name || 'the folder'}`, type: 'success' })
    } catch (err) { showError(err); load() }
  }

  async function handleRemoveFromFolder(poseIds, folderId) {
    patchPoses(poseIds, p => ({ ...p, folderIds: p.folderIds.filter(id => id !== folderId) }))
    try { await removePosesFromFolder(folderId, poseIds) }
    catch (err) { showError(err); load() }
  }

  async function handleArchive(ids, archived) {
    const stamp = archived ? new Date().toISOString() : null
    patchPoses(ids, p => ({ ...p, archived_at: stamp }))
    setSelectedIds(new Set())
    try {
      if (ids.length === 1) await setPoseArchived(ids[0], archived)
      else await setPosesArchived(ids, archived)
      setToast({ message: `${ids.length === 1 ? 'Pose' : `${ids.length} poses`} ${archived ? 'archived' : 'restored'}`, type: 'success' })
    } catch (err) { showError(err); load() }
  }

  // ── AI suggestions ─────────────────────────────────────────────────────
  // Two at a time. Suggestions are saved on the pose by the worker and
  // only become tags when accepted. A 403 (not allowed / daily limit) or
  // 409 (empty tag list) stops the run.
  async function handleSuggestTags(targets) {
    const ids = targets.filter(p => !suggestingIds.has(p.id)).map(p => p.id)
    if (!ids.length) return
    const bulk = ids.length > 1
    setSuggestingIds(prev => new Set([...prev, ...ids]))
    if (bulk) setSuggestProgress({ done: 0, total: ids.length })
    const queue = [...ids]
    let done = 0
    let withSuggestions = 0
    let failed = 0
    let stopped = null
    const finish = id => setSuggestingIds(prev => { const next = new Set(prev); next.delete(id); return next })
    async function runQueue() {
      while (queue.length && !stopped) {
        const id = queue.shift()
        try {
          const result = await suggestPoseTags(id)
          patchPose(id, result)
          if (result.suggested_tags.length + result.suggested_new_tags.length) withSuggestions++
        } catch (err) {
          if (!bulk || err.status === 403 || err.status === 409) stopped = err
          else failed++
        } finally {
          done++
          finish(id)
          if (bulk) setSuggestProgress({ done, total: ids.length })
        }
      }
    }
    await Promise.all([runQueue(), runQueue()])
    queue.forEach(finish)
    setSuggestProgress(null)
    if (stopped) showError(stopped)
    else if (bulk) {
      setToast({
        message: `Suggestions for ${withSuggestions} of ${ids.length} poses${failed ? ` · ${failed} couldn’t be checked` : ''}`,
        type: failed ? 'error' : 'success',
      })
    } else if (!withSuggestions) setToast({ message: 'Nothing new to suggest for this pose', type: 'success' })
  }

  // ── Rotate ───────────────────────────────────────────────────────────
  // Turns are shown at once and only saved on "Save rotation".
  function handleRotate(pose, delta) {
    setRotation(r => ({
      poseId: pose.id, saving: false,
      turns: (((r.poseId === pose.id ? r.turns : 0) + delta) % 4 + 4) % 4,
    }))
  }

  async function handleSaveRotation(pose) {
    const turns = rotation.poseId === pose.id ? rotation.turns : 0
    if (!turns) return
    setRotation(r => ({ ...r, saving: true }))
    try {
      const fields = await rotatePose(pose, turns, previewUrls[pose.id])
      patchPose(pose.id, fields)
      setRotation({ poseId: null, turns: 0, saving: false })
      setToast({ message: 'Image rotated', type: 'success' })
    } catch (err) {
      setRotation(r => ({ ...r, saving: false }))
      showError(err)
    }
  }

  async function handleDeletePose(pose) {
    setBusy(true)
    try {
      await deletePose(pose)
      setPoses(prev => prev.filter(p => p.id !== pose.id))
      setToast({ message: 'Pose deleted', type: 'success' })
    } catch (err) { showError(err) }
    finally { setBusy(false); setConfirmDeletePose(null) }
  }

  // ── Folders ────────────────────────────────────────────────────────────
  async function handleSaveFolderName(name) {
    const dialog = folderNameDialog
    try {
      if (dialog.mode === 'rename') {
        await renamePoseFolder(dialog.folder.id, name)
        setFolders(prev => prev.map(f => f.id === dialog.folder.id ? { ...f, name } : f).sort((a, b) => a.name.localeCompare(b.name)))
      } else {
        const folder = await createPoseFolder(name)
        setFolders(prev => [...prev, folder].sort((a, b) => a.name.localeCompare(b.name)))
        if (dialog.then) await dialog.then(folder)
        else setToast({ message: `Folder “${folder.name}” created`, type: 'success' })
      }
    } catch (err) { showError(err) }
  }

  // Makes a folder from a name typed into a folder picker. A name that is
  // already taken throws a readable error, which the picker shows.
  async function handleCreateFolder(name) {
    const folder = await createPoseFolder(name)
    setFolders(prev => [...prev, folder].sort((a, b) => a.name.localeCompare(b.name)))
    return folder
  }

  async function handleDeleteFolder(folder) {
    try {
      await deletePoseFolder(folder.id)
      setFolders(prev => prev.filter(f => f.id !== folder.id))
      setPoses(prev => prev.map(p => ({ ...p, folderIds: p.folderIds.filter(id => id !== folder.id) })))
      if (folderFilter === folder.id) setParam('folder', null)
      setToast({ message: `Folder “${folder.name}” deleted`, type: 'success' })
    } catch (err) { showError(err) }
    finally { setDeleteFolderTarget(null) }
  }

  // ── Selection ──────────────────────────────────────────────────────────
  function toggleSelect(id) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }
  const selectedList = poses.filter(p => selectedIds.has(p.id))
  const selectionMode = selectedIds.size > 0

  async function handleBulkAddTags() {
    const tags = bulkTags
    setBulkTagsOpen(false)
    setBulkTags([])
    if (!tags.length) return
    const targets = selectedList
    patchPoses(targets.map(p => p.id), p => ({ ...p, tags: [...p.tags, ...tags.filter(t => !p.tags.includes(t))] }))
    try {
      const n = await addTagsToPoses(targets, tags)
      setToast({ message: `Tagged ${n} pose${n === 1 ? '' : 's'}`, type: 'success' })
    } catch (err) { showError(err); load() }
  }

  const bulkActions = []
  if (tab === 'library') {
    bulkActions.push({
      key: 'add-folder', label: 'Add to folder', icon: FolderInput,
      onClick: () => setBulkFolderOpen(true),
    })
    if (currentFolder) {
      bulkActions.push({ key: 'remove-folder', label: `Remove from ${currentFolder.name}`, icon: FolderMinus,
        onClick: () => { handleRemoveFromFolder([...selectedIds], currentFolder.id); setSelectedIds(new Set()) } })
    }
    bulkActions.push({ key: 'tags', label: 'Tags', icon: Tag, onClick: () => setBulkTagsOpen(true) })
    if (aiAllowed) {
      bulkActions.push({ key: 'suggest', label: 'Suggest tags', icon: Sparkles,
        onClick: () => { const targets = selectedList.filter(p => !p.archived_at); setSelectedIds(new Set()); handleSuggestTags(targets) } })
    }
    bulkActions.push({ key: 'archive', label: 'Archive', icon: Archive, onClick: () => handleArchive([...selectedIds], true) })
  } else if (tab === 'archived') {
    bulkActions.push({ key: 'restore', label: 'Restore', icon: ArchiveRestore, onClick: () => handleArchive([...selectedIds], false) })
  }

  // ── Detail panel ───────────────────────────────────────────────────────
  const detail = openPose && (
    <PoseDetail
      pose={openPose}
      previewUrl={previewUrls[openPose.id]}
      previewFailed={previewFailed[openPose.id]}
      folders={folders}
      allTags={allTags}
      busy={busy}
      positionLabel={`${openIndex + 1} of ${visiblePoses.length}`}
      onClose={() => setOpenId(null)}
      onPrev={openIndex > 0 ? () => setOpenId(visiblePoses[openIndex - 1].id) : null}
      onNext={openIndex < visiblePoses.length - 1 ? () => setOpenId(visiblePoses[openIndex + 1].id) : null}
      onChangeTags={tags => handleChangeTags(openPose, tags)}
      onAddToFolder={folderId => handleAddToFolder([openPose.id], folderId)}
      onRemoveFromFolder={folderId => handleRemoveFromFolder([openPose.id], folderId)}
      onCreateFolder={handleCreateFolder}
      onAcceptSuggested={tags => handleAcceptSuggested(openPose, tags)}
      onDismissSuggested={tag => handleDismissSuggested(openPose, tag)}
      onUseExistingTag={(newTag, existing) => handleUseExistingTag(openPose, newTag, existing)}
      onArchive={() => handleArchive([openPose.id], true)}
      onUnarchive={() => handleArchive([openPose.id], false)}
      onDelete={() => setConfirmDeletePose(openPose)}
      aiAllowed={aiAllowed}
      suggesting={suggestingIds.has(openPose.id)}
      onSuggestTags={() => handleSuggestTags([openPose])}
      onRename={() => setRenamingPose(openPose)}
      onEditDescription={() => setDescriptionDraft({ pose: openPose, value: openPose.ai_description || '' })}
      onAcceptTitle={() => savePoseFields(openPose, { title: openPose.suggested_title, suggested_title: null })}
      onDismissTitle={() => savePoseFields(openPose, { suggested_title: null })}
      onAcceptDescription={() => savePoseFields(openPose, { ai_description: openPose.suggested_description, suggested_description: null })}
      onDismissDescription={() => savePoseFields(openPose, { suggested_description: null })}
      onAcceptAll={() => handleAcceptAll(openPose)}
      rotationTurns={rotation.poseId === openPose.id ? rotation.turns : 0}
      rotationSaving={rotation.poseId === openPose.id && rotation.saving}
      onRotate={delta => handleRotate(openPose, delta)}
      onSaveRotation={() => handleSaveRotation(openPose)}
      onCancelRotation={() => setRotation({ poseId: null, turns: 0, saving: false })}
    />
  )

  const shownFolders = folderSearch.trim()
    ? folders.filter(f => f.name.toLowerCase().includes(folderSearch.trim().toLowerCase()))
    : folders

  const folderCounts = useMemo(() => {
    const counts = {}
    poses.forEach(p => p.folderIds.forEach(id => { counts[id] = (counts[id] || 0) + 1 }))
    return counts
  }, [poses])

  // ── Tag list tab ──
  const tagCounts = useMemo(() => {
    const counts = {}
    poses.forEach(p => p.tags.forEach(t => { counts[t] = (counts[t] || 0) + 1 }))
    return counts
  }, [poses])
  const tagTotal = vocabulary.reduce((n, g) => n + g.tags.length, 0)
  const tagSubtitle = `${tagTotal} tag${tagTotal === 1 ? '' : 's'} in ${vocabulary.length} group${vocabulary.length === 1 ? '' : 's'}`
  const tagFilterSections = [{
    key: 'show', label: 'Show', type: 'select', value: tagShow, onChange: setTagShow, placeholder: 'All tags',
    options: [
      { value: 'unused', label: 'Unused tags' },
      { value: 'manual', label: 'Manual only' },
      { value: 'no_definition', label: 'No definition' },
    ],
  }]
  function showPosesTagged(tag) {
    setHideTags([])
    setShow(null)
    setSearch('')
    setHasTags([tag])
    setSelectedIds(new Set())
    setSearchParams({}, { replace: true })
  }

  return (
    <div className="space-y-5" data-testid="pose-library">
      <PageHeader
        title="Pose Library"
        subtitle={loading ? undefined : tab === 'tags' ? tagSubtitle : subtitleParts.join(' · ')}
        search={tab === 'folders'
          ? { value: folderSearch, onChange: setFolderSearch, placeholder: 'Search folders…' }
          : tab === 'tags'
            ? { value: tagSearch, onChange: setTagSearch, placeholder: 'Search tags or definitions…' }
            : { value: search, onChange: setSearch, placeholder: 'Search tags or descriptions…' }}
        filterSections={tab === 'folders' ? undefined : tab === 'tags' ? tagFilterSections : filterSections}
        onClearAllFilters={tab === 'tags' ? () => { setTagShow(null); setTagSearch('') } : clearFilters}
        primaryAction={{ label: 'Upload poses', icon: Upload, onClick: () => setUploadOpen(true) }}
        secondaryActions={tab === 'tags'
          ? [
            { label: 'Tidy up', icon: Wand2, onClick: () => setTidyOpen(true) },
            { label: 'New Group', icon: ListPlus, onClick: () => setNewGroupOpen(true), iconOnly: true },
          ]
          : [{ label: 'New Folder', icon: FolderPlus, onClick: () => setFolderNameDialog({ mode: 'new' }), iconOnly: true }]}
      />

      <div className="flex items-center gap-1" role="tablist" style={{ borderBottom: '1px solid var(--border)' }}>
        <TabButton active={tab === 'library'} label="Library" count={activePoses.length} onClick={() => switchTab('library')} testId="pose-tab-library" />
        <TabButton active={tab === 'archived'} label="Archived" count={archivedPoses.length} onClick={() => switchTab('archived')} testId="pose-tab-archived" />
        <TabButton active={tab === 'folders'} label="Folders" count={folders.length} onClick={() => switchTab('folders')} testId="pose-tab-folders" />
        <TabButton active={tab === 'tags'} label="Tags" count={tagTotal} onClick={() => switchTab('tags')} testId="pose-tab-tags" />
      </div>

      {loading && (
        <div className="flex items-center justify-center py-24">
          <div className="w-5 h-5 border-2 border-t-transparent rounded-full animate-spin"
            style={{ borderColor: '#6366f1', borderTopColor: 'transparent' }} />
        </div>
      )}

      {!loading && loadError && (
        <div className="text-center py-16 space-y-3">
          <p className="text-sm" style={{ color: 'var(--danger)' }}>{loadError}</p>
          <Button variant="secondary" onClick={() => { setLoadError(null); setLoading(true); load() }}>Try again</Button>
        </div>
      )}

      {/* ── Folders tab ── */}
      {!loading && !loadError && tab === 'folders' && (
        folders.length === 0 ? (
          <div className="text-center py-16 space-y-3">
            <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>No folders yet</p>
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Folders are just for you, like “Engagement” or “Cosplay”. A pose can be in more than one.</p>
            <Button onClick={() => setFolderNameDialog({ mode: 'new' })}><FolderPlus size={15} />New Folder</Button>
          </div>
        ) : (
          <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--border)', maxWidth: 720 }}>
            {shownFolders.length === 0 && (
              <p className="text-sm px-4 py-4" style={{ color: 'var(--text-secondary)', margin: 0 }}>No folders match “{folderSearch.trim()}”.</p>
            )}
            {shownFolders.map(f => (
              <FolderRow key={f.id} folder={f} count={folderCounts[f.id] || 0}
                onOpen={() => setSearchParams({ folder: f.id }, { replace: true })}
                onRename={() => setFolderNameDialog({ mode: 'rename', folder: f })}
                onDelete={() => setDeleteFolderTarget(f)} />
            ))}
          </div>
        )
      )}

      {/* ── Tags tab ── */}
      {!loading && !loadError && tab === 'tags' && (
        <PoseTagList
          vocabulary={vocabulary}
          onVocabularyChange={setVocabulary}
          tagCounts={tagCounts}
          search={tagSearch}
          show={tagShow}
          newGroupOpen={newGroupOpen}
          onNewGroupClose={() => setNewGroupOpen(false)}
          onPosesChanged={load}
          onShowPoses={showPosesTagged}
          onToast={setToast}
        />
      )}

      {tidyOpen && (
        <PoseTagTidy
          vocabulary={vocabulary}
          tagCounts={tagCounts}
          aiAllowed={aiAllowed}
          onChanged={load}
          onClose={() => setTidyOpen(false)}
          onToast={setToast}
        />
      )}

      {/* ── Library / Archived ── */}
      {!loading && !loadError && (tab === 'library' || tab === 'archived') && (
        tabPoses.length === 0 ? (
          <div className="text-center py-16 space-y-3">
            {tab === 'archived' ? (
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Nothing archived.</p>
            ) : (
              <>
                <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>Your pose library is empty</p>
                <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Upload reference photos, tag them, and add them to shot lists for your sessions.</p>
                <Button onClick={() => setUploadOpen(true)}><Upload size={15} />Upload poses</Button>
              </>
            )}
          </div>
        ) : visiblePoses.length === 0 ? (
          <div className="text-center py-16 space-y-3">
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>No poses match these filters.</p>
            <Button variant="secondary" onClick={clearFilters}>Clear filters</Button>
          </div>
        ) : (
          <div className="flex items-start gap-6">
            <div className="flex-1 min-w-0 grid gap-3"
              style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${isMobile ? 140 : 150}px, 1fr))` }}>
              {visiblePoses.map(p => (
                <PoseCard key={p.id} pose={p}
                  previewUrl={previewUrls[p.id]} previewFailed={previewFailed[p.id]}
                  active={p.id === openId} selected={selectedIds.has(p.id)} selectionMode={selectionMode}
                  onOpen={setOpenId} onToggleSelect={toggleSelect} />
              ))}
            </div>
            {!isMobile && openPose && (
              <aside className="shrink-0 rounded-xl overflow-hidden sticky top-0"
                style={{ width: 360, border: '1px solid var(--border)', background: 'var(--surface)', maxHeight: 'calc(100dvh - 140px)', overflowY: 'auto' }}>
                {detail}
              </aside>
            )}
          </div>
        )
      )}

      {isMobile && openPose && (
        <BottomSheet open onClose={() => setOpenId(null)} maxHeight="92dvh">
          {/* BottomSheet scrolls its own content; no extra scroll box here */}
          {detail}
        </BottomSheet>
      )}

      {selectionMode && (tab === 'library' || tab === 'archived') && (
        <BulkActionBar
          count={selectedIds.size}
          totalCount={visiblePoses.length}
          onClearSelection={() => setSelectedIds(new Set())}
          onSelectAll={() => setSelectedIds(new Set(visiblePoses.map(p => p.id)))}
          extraActions={bulkActions}
        />
      )}

      {uploadOpen && (
        <PoseUploadModal
          folders={folders}
          initialFolderIds={currentFolder ? [currentFolder.id] : []}
          allTags={allTags}
          onCreateFolder={handleCreateFolder}
          onUploaded={pose => setPoses(prev => prev.some(p => p.id === pose.id) ? prev : [pose, ...prev])}
          onClose={() => setUploadOpen(false)}
        />
      )}

      {bulkFolderOpen && (
        <FolderPickerDialog
          title={`Add ${selectedIds.size} pose${selectedIds.size === 1 ? '' : 's'} to a folder`}
          folders={folders}
          onPick={folder => handleAddToFolder([...selectedIds], folder.id)}
          onCreate={handleCreateFolder}
          onClose={() => setBulkFolderOpen(false)}
        />
      )}

      <RenameModal
        open={!!folderNameDialog}
        value={folderNameDialog?.mode === 'rename' ? folderNameDialog.folder.name : ''}
        title={folderNameDialog?.mode === 'rename' ? 'Rename folder' : 'New folder'}
        label="Folder name"
        onSave={handleSaveFolderName}
        onClose={() => setFolderNameDialog(null)}
      />

      <RenameModal
        open={!!renamingPose}
        value={renamingPose?.title || ''}
        title="Rename pose"
        label="Name"
        onSave={name => savePoseFields(renamingPose, { title: name.slice(0, 120) })}
        onClose={() => setRenamingPose(null)}
      />

      {descriptionDraft && (
        <Modal title="Description" onClose={() => setDescriptionDraft(null)} size="sm">
          <div className="space-y-4" data-testid="pose-description-edit">
            <Input type="textarea" value={descriptionDraft.value}
              onChange={v => setDescriptionDraft(d => ({ ...d, value: v }))}
              placeholder="What’s happening in this pose"
              hint="Searchable. AI descriptions show under Suggestions; they only land here when you use one." />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDescriptionDraft(null)}>Cancel</Button>
              <Button onClick={() => {
                const draft = descriptionDraft
                setDescriptionDraft(null)
                savePoseFields(draft.pose, { ai_description: draft.value.trim().slice(0, 500) || null })
              }}>Save</Button>
            </div>
          </div>
        </Modal>
      )}

      {deleteFolderTarget && (
        <Modal title={`Delete “${deleteFolderTarget.name}”?`} onClose={() => setDeleteFolderTarget(null)} size="sm">
          <div className="space-y-4">
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              {folderCounts[deleteFolderTarget.id]
                ? `The ${folderCounts[deleteFolderTarget.id]} pose${folderCounts[deleteFolderTarget.id] === 1 ? '' : 's'} in it stay in your library and in any other folders. Only the folder goes.`
                : 'This folder is empty.'}
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDeleteFolderTarget(null)}>Cancel</Button>
              <Button variant="danger" onClick={() => handleDeleteFolder(deleteFolderTarget)}>Delete folder</Button>
            </div>
          </div>
        </Modal>
      )}

      {confirmDeletePose && (
        <Modal title="Delete this pose permanently?" onClose={() => setConfirmDeletePose(null)} size="sm">
          <div className="space-y-4">
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>The photo is removed from your storage. This can’t be undone.</p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setConfirmDeletePose(null)} disabled={busy}>Cancel</Button>
              <Button variant="danger" onClick={() => handleDeletePose(confirmDeletePose)} disabled={busy}>Delete pose</Button>
            </div>
          </div>
        </Modal>
      )}

      {bulkTagsOpen && (
        <Modal title={`Add tags to ${selectedIds.size} pose${selectedIds.size === 1 ? '' : 's'}`} onClose={() => { setBulkTagsOpen(false); setBulkTags([]) }} size="sm">
          <div className="space-y-4">
            <TagInput value={bulkTags} onChange={setBulkTags} allTags={allTags} placeholder="Add a tag…" floating suggestSimilar />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => { setBulkTagsOpen(false); setBulkTags([]) }}>Cancel</Button>
              <Button onClick={handleBulkAddTags} disabled={!bulkTags.length}>Add tags</Button>
            </div>
          </div>
        </Modal>
      )}

      {toast && (
        <div className="fixed bottom-24 md:bottom-6 right-4 md:right-6 z-50">
          <Toast message={toast.message} type={toast.type} onDismiss={() => setToast(null)} />
        </div>
      )}
    </div>
  )
}
