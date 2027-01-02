import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Upload, FolderPlus, ListPlus, Sparkles, Wand2, FolderInput, FolderMinus, Tag, Archive, ArchiveRestore, MoreVertical, Pencil, Trash2, Image as ImageIcon, ArrowLeft, Lock, LockOpen } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader.jsx'
import PageBreadcrumb from '../components/ui/PageBreadcrumb.jsx'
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
import { filesFromDrop, hasFiles } from '../utils/dropFiles.js'
import FolderPickerDialog from '../components/poses/FolderPickerDialog.jsx'
import PoseTagList from '../components/poses/PoseTagList.jsx'
import PoseFolderCard from '../components/poses/PoseFolderCard.jsx'
import PoseFolderCoverModal from '../components/poses/PoseFolderCoverModal.jsx'
import PoseTagTidy from '../components/poses/PoseTagTidy.jsx'
import PinDialog, { UnlockBar, LockedFolderScreen } from '../components/poses/PoseUnlock.jsx'
import { usePoseUnlock } from '../hooks/usePoseUnlock.js'
import { getPinStatus, setFolderLocked, lockNow, purgePoseCaches, purgePoseKeys } from '../utils/poseUnlock.js'
import PortalMenu from '../components/ui/PortalMenu.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useMediaQuery } from '../hooks/useMediaQuery.js'
import { usePosePreviews } from '../hooks/usePosePreviews.js'
import {
  getPoses, getPoseFolders, getPoseVocabulary,
  setPoseTags, updatePose, setPoseArchived, deletePose, deletePoses,
  addTagsToPoses, setPosesArchived,
  createPoseFolder, renamePoseFolder, deletePoseFolder, setPoseFolderCover, removePoseFolderCover,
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
//
// v1.7.1: the page opens on the Folders tab, a grid of folder cards with a
// cover of up to four poses, plus "All poses" and "Not in a folder" cards.
// A folder (?folder=<id>, or ?folder=__none) is its own page, laid out like a
// gallery: breadcrumb, title with a rename pencil, Upload / Cover Image /
// Delete buttons, then search and tag chips for the tags used in it. Folder
// cards look like the Gallery's folder cards and can have a cover (sql/150).
// Tabs: Folders (default), All poses (?tab=library), Tags, Archived.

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
        color: active ? 'var(--ink-accent, #6366f1)' : 'var(--text-muted)',
        borderTop: 'none', borderLeft: 'none', borderRight: 'none',
        borderBottom: active ? '2px solid #6366f1' : '2px solid transparent',
        background: 'none', cursor: 'pointer',
      }}>
      {label}
      {count > 0 && (
        <span className="hidden sm:inline text-xs px-1.5 py-0.5 rounded-full"
          style={{ background: active ? 'rgba(var(--tint, 99,102,241),0.1)' : 'var(--surface-raised)', color: active ? 'var(--ink-accent, #6366f1)' : 'var(--text-muted)' }}>
          {count}
        </span>
      )}
    </button>
  )
}

export default function PoseLibrary() {
  useDocumentTitle('Pose Library')
  const [searchParams, setSearchParams] = useSearchParams()
  const isMobile = useMediaQuery('(max-width: 767px)')

  // Folders is the home tab. ?tab=library is "All poses". A folder is a page
  // of its own (?folder=<id> or ?folder=__none) that shows the pose grid, so
  // it counts as the library tab and hides the tab row.
  const rawTab = searchParams.get('tab')
  const baseTab = ['archived', 'tags', 'library'].includes(rawTab) ? rawTab : 'folders'
  const folderParam = searchParams.get('folder') || null
  const folderFilter = baseTab === 'folders' || baseTab === 'library' ? folderParam : null
  const inFolderPage = !!folderFilter
  const tab = inFolderPage ? 'library' : baseTab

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
  const [droppedFiles, setDroppedFiles] = useState(null)
  const [dragDepth, setDragDepth] = useState(0)
  const [folderNameDialog, setFolderNameDialog] = useState(null) // { mode: 'new' | 'rename', folder?, then? }
  const [deleteFolderTarget, setDeleteFolderTarget] = useState(null)
  const [bulkFolderOpen, setBulkFolderOpen] = useState(false)
  const [bulkTagsOpen, setBulkTagsOpen] = useState(false)
  const [bulkTags, setBulkTags] = useState([])
  const [confirmDeletePose, setConfirmDeletePose] = useState(null)
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false)
  const [bulkDeleteProgress, setBulkDeleteProgress] = useState(null) // { done, total } while deleting
  const [newGroupOpen, setNewGroupOpen] = useState(false)
  const [tidyOpen, setTidyOpen] = useState(false)
  const [tagSearch, setTagSearch] = useState('')
  const [tagShow, setTagShow] = useState(null)
  const [coverFolderId, setCoverFolderId] = useState(null)
  const [folderSheetOpen, setFolderSheetOpen] = useState(false)
  // v1.7.1 item 6: locked folders
  const { unlocked } = usePoseUnlock()
  const [pinHas, setPinHas] = useState(false)
  const [pinDialog, setPinDialog] = useState(null) // { mode: 'set' | 'enter', title, description, then }
  const wasUnlocked = useRef(unlocked)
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
  const shownKeys = useRef(new Set())
  const applyLoaded = useCallback(([p, f, v]) => {
    // Pictures that dropped out of the lists (a lock closed, a pose removed)
    // are thrown away one by one; everything else on screen stays as it is.
    const now = new Set([...p.map(x => x.r2_key), ...f.map(x => x.cover_r2_key)].filter(Boolean))
    purgePoseKeys([...shownKeys.current].filter(k => !now.has(k)))
    shownKeys.current = now
    setLoadError(null)
    setPoses(p)
    setFolders(f)
    setVocabulary(v)
    setLoading(false)
  }, [])
  const applyLoadError = useCallback(err => {
    purgePoseCaches()   // could not check what is still allowed: drop every pose picture
    shownKeys.current = new Set()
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

  // Locked folders: whether a PIN exists, and a fresh load whenever the unlock
  // starts or ends (locked poses appear or disappear from every list).
  useEffect(() => {
    let cancelled = false
    getPinStatus().then(s => { if (!cancelled) setPinHas(!!s.has_pin) }).catch(() => {})
    return () => { cancelled = true }
  }, [])
  useEffect(() => {
    if (wasUnlocked.current === unlocked) return
    wasUnlocked.current = unlocked
    load()
  }, [unlocked, load])

  // Leaving the page throws every pose picture out of memory when any folder
  // is locked, so nothing from a locked folder outlives the unlock.
  const anyLockedRef = useRef(false)
  useEffect(() => { anyLockedRef.current = folders.some(f => f.is_locked) }, [folders])
  useEffect(() => () => { if (anyLockedRef.current) purgePoseCaches() }, [])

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
    setHasTags([])
    setHideTags([])
    setShow(null)
    setSearch('')
    setSearchParams(prev => {
      const params = new URLSearchParams(prev)
      params.delete('folder')
      if (next === 'folders') params.delete('tab'); else params.set('tab', next)
      return params
    }, { replace: true })
    // Tags typed on poses join the list in the database (129); reload so
    // they show up, with fresh pose counts.
    if (next === 'tags') load()
  }

  // A folder is a new page, so Back in the browser returns to the folders.
  function openFolder(id) {
    setSelectedIds(new Set())
    setOpenId(null)
    setHasTags([])
    setHideTags([])
    setShow(null)
    setSearch('')
    setSearchParams({ folder: id })
  }

  function closeFolder() {
    setSelectedIds(new Set())
    setOpenId(null)
    setHasTags([])
    setHideTags([])
    setShow(null)
    setSearch('')
    setSearchParams({}, { replace: true })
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

  // Folder covers: the four newest poses of each folder, of everything, and
  // of what is in no folder. Only these pictures are loaded on the Folders tab.
  const covers = useMemo(() => {
    const newest = [...activePoses].sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    const byFolder = {}
    const all = []
    const none = []
    for (const p of newest) {
      if (all.length < 4) all.push(p)
      if (p.folderIds.length === 0 && none.length < 4) none.push(p)
      for (const id of p.folderIds) {
        const list = byFolder[id] || (byFolder[id] = [])
        if (list.length < 4) list.push(p)
      }
    }
    return { all, none, byFolder }
  }, [activePoses])
  // A folder's own cover: one of its poses, or an uploaded photo (loaded like
  // a pose, under the id "cover-<folder id>"). A cover pose that is gone, or
  // a cover that is not set, leaves the collage.
  const poseById = useMemo(() => Object.fromEntries(poses.map(p => [p.id, p])), [poses])
  const coverPoses = useMemo(() => {
    const seen = new Map()
    for (const list of [covers.all, covers.none, ...Object.values(covers.byFolder)]) list.forEach(p => seen.set(p.id, p))
    for (const f of folders) {
      if (f.cover_r2_key) seen.set(`cover-${f.id}`, { id: `cover-${f.id}`, r2_key: f.cover_r2_key })
      else if (f.cover_pose_id && poseById[f.cover_pose_id]) seen.set(f.cover_pose_id, poseById[f.cover_pose_id])
    }
    return [...seen.values()]
  }, [covers, folders, poseById])
  const unfiledCount = useMemo(() => activePoses.filter(p => p.folderIds.length === 0).length, [activePoses])

  // The open folder's own poses, before any tag filter: what the tag chips
  // and counts on the folder page are built from.
  const folderPoseList = useMemo(() => {
    if (!inFolderPage) return []
    return activePoses.filter(p => folderFilter === NO_FOLDER ? p.folderIds.length === 0 : p.folderIds.includes(folderFilter))
  }, [activePoses, inFolderPage, folderFilter])
  const folderTagChips = useMemo(() => {
    const counts = {}
    folderPoseList.forEach(p => p.tags.forEach(t => { counts[t] = (counts[t] || 0) + 1 }))
    return Object.entries(counts).map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
  }, [folderPoseList])

  const folderById = useMemo(() => Object.fromEntries(folders.map(f => [f.id, f])), [folders])
  const currentFolder = folderFilter && folderFilter !== NO_FOLDER ? folderById[folderFilter] || null : null
  // A locked folder shows only the PIN screen until it is unlocked.
  const folderLockedNow = !!currentFolder?.is_locked && !unlocked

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

  const openIndex = visiblePoses.findIndex(p => p.id === openId)
  // A pose you are editing stays open when your own change moves it out of the
  // list (put in a folder while viewing "Not in a folder", a tag that no longer
  // matches the filter...). It just has no Previous / Next until you close it.
  // Archiving or deleting it still closes the panel.
  const heldPose = openIndex < 0 && openId
    ? poses.find(p => p.id === openId && !!p.archived_at === (tab === 'archived')) || null
    : null
  const openPose = openIndex >= 0 ? visiblePoses[openIndex] : heldPose
  // The held pose's picture is loaded too, so the panel keeps showing it.
  const listWithHeld = useMemo(() => heldPose ? [...visiblePoses, heldPose] : visiblePoses, [visiblePoses, heldPose])

  const { previewUrls, previewFailed } = usePosePreviews(tab === 'folders' ? coverPoses : tab === 'tags' ? null : listWithHeld)


  const untaggedCount = activePoses.filter(p => p.tags.length === 0).length
  const tagFilterCount = hasTags.length + hideTags.length
  const filtersActive = tagFilterCount > 0 || !!show || !!search.trim()
  const folderMissing = inFolderPage && folderFilter !== NO_FOLDER && !loading && !currentFolder

  const subtitleParts = []
  if (tagFilterCount) subtitleParts.push(`${tagFilterCount} tag filter${tagFilterCount === 1 ? '' : 's'}`)
  if (tab === 'folders') subtitleParts.push(`${activePoses.length} pose${activePoses.length === 1 ? '' : 's'} · ${folders.length} folder${folders.length === 1 ? '' : 's'}`)
  else if (inFolderPage) {
    const total = folderPoseList.length
    if (filtersActive) subtitleParts.push(`${visiblePoses.length} of ${total} poses`)
    else subtitleParts.push(`${total} pose${total === 1 ? '' : 's'}`)
  }
  else if (filtersActive) subtitleParts.push(`${visiblePoses.length} of ${tabPoses.length} poses`)
  else if (tab === 'archived') subtitleParts.push(`${archivedPoses.length} archived`)
  else subtitleParts.push(`${activePoses.length} pose${activePoses.length === 1 ? '' : 's'}${untaggedCount ? ` · ${untaggedCount} untagged` : ''}`)
  if (suggestProgress) subtitleParts.push(`Suggesting tags… ${suggestProgress.done} of ${suggestProgress.total}`)

  function clearFilters() {
    setHasTags([])
    setHideTags([])
    setShow(null)
    setSearch('')
  }

  // Inside a folder the tag filters list that folder's tags, with how many poses
  // use each (most used first), instead of every tag you have.
  const tagOptions = inFolderPage
    ? [...folderTagChips.map(({ tag, count }) => ({ value: tag, label: `${tag} (${count})` })),
       ...[...hasTags, ...hideTags].filter((t, i, a) => a.indexOf(t) === i && !folderTagChips.some(c => c.tag === t)).map(t => ({ value: t, label: t }))]
    : allTags.map(t => ({ value: t, label: t }))
  const filterSections = [
    ...(inFolderPage ? [] : [{
      key: 'folder', label: 'Folder', type: 'select', value: null, placeholder: 'All poses',
      onChange: v => { if (v) openFolder(v) },
      options: [{ value: NO_FOLDER, label: 'Not in a folder' }, ...folders.map(f => ({ value: f.id, label: f.name }))],
    }]),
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

  // ── Locking a folder (v1.7.1 item 6) ──
  async function doLockFolder(f) {
    try {
      await setFolderLocked(f.id, true)
      setPinHas(true)
      await lockNow()      // close the door; the reload below drops its pictures
      load()
      setToast({ message: `Locked “${f.name}”`, type: 'success' })
    } catch (err) { showError(err) }
  }
  function handleLockFolder(f) {
    if (pinHas) doLockFolder(f)
    else setPinDialog({ mode: 'set', title: `Lock “${f.name}”`, then: () => doLockFolder(f) })
  }
  async function doRemoveLock(f, relock = false) {
    try {
      await setFolderLocked(f.id, false)
      // Close the unlock window when it was opened just for this, or when no locked folder is left.
      if (relock || !folders.some(x => x.id !== f.id && x.is_locked)) await lockNow()
      load()
      setToast({ message: `“${f.name}” is no longer locked`, type: 'success' })
    } catch (err) { showError(err) }
  }
  function handleRemoveLock(f) {
    if (unlocked) doRemoveLock(f)
    else setPinDialog({ mode: 'enter', title: `Remove lock from “${f.name}”`, description: 'Enter your PIN to take the lock off this folder. Your other locked folders stay shut.', submitLabel: 'Remove lock', then: () => doRemoveLock(f, true) })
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
      // The database clears a folder cover that was this pose.
      setFolders(prev => prev.map(f => f.cover_pose_id === pose.id ? { ...f, cover_pose_id: null, cover_focus_x: 0.5, cover_focus_y: 0.5 } : f))
      setToast({ message: 'Pose deleted', type: 'success' })
    } catch (err) { showError(err) }
    finally { setBusy(false); setConfirmDeletePose(null) }
  }

  // v1.7.3: delete every selected pose. A pose on a shot list can't be
  // deleted (it can still be archived), so it is kept and counted.
  async function handleBulkDelete() {
    const targets = selectedList
    setBusy(true)
    setBulkDeleteProgress({ done: 0, total: targets.length })
    try {
      const { deleted, onShotList, failed } = await deletePoses(targets, (done, total) => setBulkDeleteProgress({ done, total }))
      const gone = new Set(deleted.map(p => p.id))
      setPoses(prev => prev.filter(p => !gone.has(p.id)))
      // The database clears a folder cover that was one of these poses.
      setFolders(prev => prev.map(f => gone.has(f.cover_pose_id) ? { ...f, cover_pose_id: null, cover_focus_x: 0.5, cover_focus_y: 0.5 } : f))
      setSelectedIds(new Set([...onShotList, ...failed].map(p => p.id)))
      const parts = []
      if (deleted.length) parts.push(`${deleted.length} pose${deleted.length === 1 ? '' : 's'} deleted`)
      if (onShotList.length) parts.push(`${onShotList.length} on a shot list ${onShotList.length === 1 ? 'was' : 'were'} kept (archive ${onShotList.length === 1 ? 'it' : 'them'} instead)`)
      if (failed.length) parts.push(`${failed.length} could not be deleted`)
      setToast({ message: parts.join('; '), type: deleted.length && !failed.length ? 'success' : 'error' })
    } catch (err) { showError(err) }
    finally { setBusy(false); setBulkDeleteProgress(null); setConfirmBulkDelete(false) }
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
      await deletePoseFolder(folder.id, folder.cover_r2_key)
      setFolders(prev => prev.filter(f => f.id !== folder.id))
      setPoses(prev => prev.map(p => ({ ...p, folderIds: p.folderIds.filter(id => id !== folder.id) })))
      if (folderFilter === folder.id) setParam('folder', null)
      setToast({ message: `Folder “${folder.name}” deleted`, type: 'success' })
    } catch (err) { showError(err) }
    finally { setDeleteFolderTarget(null) }
  }

  // The cover dialog shows its own error and stays open when these throw.
  async function handleSaveCover(folder, input) {
    const fields = await setPoseFolderCover(folder, input)
    setFolders(prev => prev.map(f => f.id === folder.id ? { ...f, ...fields } : f))
    setToast({ message: 'Folder cover updated', type: 'success' })
  }
  async function handleRemoveCover(folder) {
    const fields = await removePoseFolderCover(folder)
    setFolders(prev => prev.map(f => f.id === folder.id ? { ...f, ...fields } : f))
    setToast({ message: 'Folder cover removed', type: 'success' })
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
  if (tab === 'library' || tab === 'archived') {
    bulkActions.push({ key: 'delete', label: 'Delete', icon: Trash2, onClick: () => setConfirmBulkDelete(true) })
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
      positionLabel={openIndex >= 0 ? `${openIndex + 1} of ${visiblePoses.length}` : 'Moved out of this list'}
      onClose={() => setOpenId(null)}
      onPrev={openIndex > 0 ? () => setOpenId(visiblePoses[openIndex - 1].id) : null}
      onNext={openIndex >= 0 && openIndex < visiblePoses.length - 1 ? () => setOpenId(visiblePoses[openIndex + 1].id) : null}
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
    activePoses.forEach(p => p.folderIds.forEach(id => { counts[id] = (counts[id] || 0) + 1 }))
    return counts
  }, [activePoses])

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
    setSearchParams({ tab: 'library' }, { replace: true })
  }

  const folderTitle = folderFilter === NO_FOLDER ? 'Not in a folder' : currentFolder?.name || 'Folder'
  const homeQuery = folderSearch.trim().toLowerCase()
  const homeMatches = name => !homeQuery || name.toLowerCase().includes(homeQuery)
  const homeCards = {
    all: activePoses.length > 0 && homeMatches('All poses'),
    none: folders.length > 0 && unfiledCount > 0 && homeMatches('Not in a folder'),
  }
  const homeCardCount = (homeCards.all ? 1 : 0) + (homeCards.none ? 1 : 0) + shownFolders.length
  const poseCountLine = n => n === 0 ? 'Empty' : `${n} ${n === 1 ? 'pose' : 'poses'}`
  const folderMenu = f => {
    const shut = f.is_locked && !unlocked   // locked: only Rename and Remove lock
    return [
      { label: 'Rename', icon: <Pencil size={13} />, onClick: () => setFolderNameDialog({ mode: 'rename', folder: f }) },
      ...(shut ? [] : [{ label: 'Set Cover', icon: <ImageIcon size={13} />, onClick: () => setCoverFolderId(f.id) }]),
      f.is_locked
        ? { label: 'Remove lock', icon: <LockOpen size={13} />, onClick: () => handleRemoveLock(f) }
        : { label: 'Lock folder', icon: <Lock size={13} />, onClick: () => handleLockFolder(f) },
      ...(shut ? [] : [{ label: 'Delete', icon: <Trash2 size={13} />, onClick: () => setDeleteFolderTarget(f), danger: true }]),
    ]
  }
  function customCoverFor(f) {
    const focus = { focusX: f.cover_focus_x ?? 0.5, focusY: f.cover_focus_y ?? 0.5 }
    if (f.cover_r2_key) return { url: previewUrls[`cover-${f.id}`] || null, ...focus }
    if (f.cover_pose_id && poseById[f.cover_pose_id]) return { url: previewUrls[f.cover_pose_id] || null, ...focus }
    return null
  }
  const coverFolder = coverFolderId ? folderById[coverFolderId] || null : null

  // Title block of a folder page. On a phone it sits in the PageHeader's title row
  // (next to Filters, Upload and the folder menu); on desktop beside the buttons.
  const folderHeading = inFolderPage && !folderMissing && (
    <div className="min-w-0">
      <div className="flex items-center gap-2 mb-1">
        <h1 className="text-xl font-semibold truncate" style={{ color: 'var(--text)' }}>{folderTitle}</h1>
        {currentFolder && !isMobile && (
          <button type="button" onClick={() => setFolderNameDialog({ mode: 'rename', folder: currentFolder })}
            aria-label="Rename folder"
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', padding: 2 }}>
            <Pencil size={14} />
          </button>
        )}
      </div>
      <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{loading ? '' : subtitleParts.join(' · ')}</p>
      {currentFolder?.created_at && (
        <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
          Created {new Date(currentFolder.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} · Only you see folders
        </p>
      )}
    </div>
  )

  // Photos (or a whole folder of them) dropped anywhere on the page open the
  // upload dialog with them listed; inside a folder it starts ticked.
  const dropProps = {
    onDragEnter: e => { if (hasFiles(e.dataTransfer)) setDragDepth(d => d + 1) },
    onDragLeave: e => { if (hasFiles(e.dataTransfer)) setDragDepth(d => Math.max(0, d - 1)) },
    onDragOver: e => { if (hasFiles(e.dataTransfer)) e.preventDefault() },
    onDrop: async e => {
      if (!hasFiles(e.dataTransfer)) return
      e.preventDefault(); setDragDepth(0)
      if (uploadOpen) return
      const files = await filesFromDrop(e.dataTransfer)
      if (files.length) { setDroppedFiles(files); setUploadOpen(true) }
    },
  }

  return (
    <div className="space-y-5" data-testid="pose-library" {...dropProps}>
      {dragDepth > 0 && !uploadOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center pointer-events-none" data-testid="pose-drop-overlay"
          style={{ background: 'rgba(var(--tint, 99,102,241),0.12)', border: '3px dashed #6366f1' }}>
          <div className="rounded-xl px-5 py-3 text-sm font-medium" style={{ background: 'var(--surface)', color: 'var(--ink-indigo, #3730a3)', boxShadow: '0 4px 20px rgba(0,0,0,0.15)' }}>
            Drop photos to upload{currentFolder ? ` to ${currentFolder.name}` : ''}
          </div>
        </div>
      )}
      {inFolderPage && !folderMissing && (
        <>
          {isMobile ? (
            // Phone: the same top bar the Gallery uses (back, name, menu)
            <div className="flex items-center gap-2 pt-1" data-testid="pose-folder-topbar">
              <button type="button" onClick={closeFolder} aria-label="Back to Pose Library"
                style={{ color: 'var(--text-muted)', cursor: 'pointer', padding: 4, display: 'flex', alignItems: 'center', gap: 4, flex: 1, minWidth: 0, background: 'none', border: 'none' }}>
                <ArrowLeft size={18} style={{ flexShrink: 0 }} />
                <h1 className="text-sm font-semibold truncate" style={{ color: 'var(--text)' }}>{folderTitle}</h1>
              </button>
              <button type="button" onClick={() => setFolderSheetOpen(true)} aria-label="Folder actions"
                style={{ color: 'var(--text-muted)', cursor: 'pointer', padding: 4, background: 'none', border: 'none' }}>
                <MoreVertical size={18} />
              </button>
            </div>
          ) : (
            <PageBreadcrumb crumbs={[{ label: 'Pose Library', to: '/pose-library' }, { label: folderTitle }]} />
          )}
          {!isMobile && (
            <div className="flex items-start justify-between gap-4 flex-wrap" data-testid="pose-folder-header">
              {folderHeading}
              {!isMobile && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {!folderLockedNow && <Button onClick={() => setUploadOpen(true)}><Upload size={14} />Upload poses</Button>}
                  {currentFolder && (
                    <>
                      {!folderLockedNow && <Button variant="secondary" onClick={() => setCoverFolderId(currentFolder.id)}><ImageIcon size={14} />Cover Image</Button>}
                      <Button variant="secondary" onClick={() => currentFolder.is_locked ? handleRemoveLock(currentFolder) : handleLockFolder(currentFolder)}>
                        {currentFolder.is_locked ? <LockOpen size={14} /> : <Lock size={14} />}{currentFolder.is_locked ? 'Remove lock' : 'Lock folder'}
                      </Button>
                      {!folderLockedNow && <Button variant="secondary" onClick={() => setDeleteFolderTarget(currentFolder)}><Trash2 size={14} />Delete</Button>}
                    </>
                  )}
                </div>
              )}
            </div>
          )}
          <div style={{ borderTop: '1px solid var(--border)' }} />
        </>
      )}

      {!folderLockedNow && <PageHeader
        title={inFolderPage && !folderMissing ? null : 'Pose Library'}
        titleSlot={inFolderPage && !folderMissing && isMobile ? (
          <h2 className="font-medium text-sm" style={{ color: 'var(--text)' }} data-testid="pose-folder-count">
            Poses ({loading ? '…' : filtersActive ? `${visiblePoses.length} of ${folderPoseList.length}` : folderPoseList.length})
          </h2>
        ) : undefined}
        subtitle={loading || folderMissing ? undefined : tab === 'tags' ? tagSubtitle : subtitleParts.join(' · ')}
        search={tab === 'folders'
          ? { value: folderSearch, onChange: setFolderSearch, placeholder: 'Search folders…' }
          : tab === 'tags'
            ? { value: tagSearch, onChange: setTagSearch, placeholder: 'Search tags or definitions…' }
            : { value: search, onChange: setSearch, placeholder: 'Search tags or descriptions…' }}
        filterSections={tab === 'folders' ? undefined : tab === 'tags' ? tagFilterSections : filterSections}
        onClearAllFilters={tab === 'tags' ? () => { setTagShow(null); setTagSearch('') } : clearFilters}
        primaryAction={inFolderPage && !isMobile && !folderMissing ? undefined : { label: 'Upload poses', icon: Upload, onClick: () => setUploadOpen(true) }}
        secondaryActions={tab === 'tags'
          ? [
            { label: 'Tidy up', icon: Wand2, onClick: () => setTidyOpen(true) },
            { label: 'New Group', icon: ListPlus, onClick: () => setNewGroupOpen(true), iconOnly: true },
          ]
          : inFolderPage ? [] : [{ label: 'New Folder', icon: FolderPlus, onClick: () => setFolderNameDialog({ mode: 'new' }), iconOnly: true }]}
      />}

      {folders.some(f => f.is_locked) && <UnlockBar />}
      {!loading && !loadError && folderLockedNow && (
        <LockedFolderScreen name={currentFolder.name} />
      )}

      {!inFolderPage && (
        <div className="flex items-center gap-1" role="tablist" style={{ borderBottom: '1px solid var(--border)' }}>
          <TabButton active={tab === 'folders'} label="Folders" count={folders.length} onClick={() => switchTab('folders')} testId="pose-tab-folders" />
          <TabButton active={tab === 'library'} label="All poses" count={activePoses.length} onClick={() => switchTab('library')} testId="pose-tab-library" />
          <TabButton active={tab === 'tags'} label="Tags" count={tagTotal} onClick={() => switchTab('tags')} testId="pose-tab-tags" />
          <TabButton active={tab === 'archived'} label="Archived" count={archivedPoses.length} onClick={() => switchTab('archived')} testId="pose-tab-archived" />
        </div>
      )}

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

      {/* ── Folders tab: the home page ── */}
      {!loading && !loadError && tab === 'folders' && (
        activePoses.length === 0 && folders.length === 0 ? (
          <div className="text-center py-16 space-y-3">
            <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>Your pose library is empty</p>
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Upload reference photos, tag them, and add them to shot lists for your sessions. Folders are just for you, like “Engagement” or “Cosplay”.</p>
            <div className="flex justify-center gap-2">
              <Button onClick={() => setUploadOpen(true)}><Upload size={15} />Upload poses</Button>
              <Button variant="secondary" onClick={() => setFolderNameDialog({ mode: 'new' })}><FolderPlus size={15} />New Folder</Button>
            </div>
          </div>
        ) : (
          <div data-testid="pose-folders-home">
            {homeQuery && homeCardCount === 0 && (
              <p className="text-sm py-4" style={{ color: 'var(--text-secondary)', margin: 0 }}>No folders match “{folderSearch.trim()}”.</p>
            )}
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3 md:gap-4">
              {homeCards.all && (
                <PoseFolderCard name="All poses" countLine={poseCountLine(activePoses.length)}
                  poses={covers.all} previewUrls={previewUrls}
                  testId="pose-folder-card-all" onOpen={() => switchTab('library')} />
              )}
              {homeCards.none && (
                <PoseFolderCard name="Not in a folder" countLine={poseCountLine(unfiledCount)}
                  poses={covers.none} previewUrls={previewUrls}
                  testId="pose-folder-card-none" onOpen={() => openFolder(NO_FOLDER)} />
              )}
              {shownFolders.map(f => (
                <PoseFolderCard key={f.id} name={f.name}
                  countLine={f.is_locked && !unlocked ? 'Locked' : poseCountLine(folderCounts[f.id] || 0)}
                  lock={f.is_locked ? (unlocked ? 'open' : 'locked') : null}
                  createdAt={f.created_at} showTag
                  poses={covers.byFolder[f.id] || []} previewUrls={previewUrls} customCover={customCoverFor(f)}
                  menuItems={folderMenu(f)} menuLabel={`More actions for ${f.name}`}
                  onOpen={() => openFolder(f.id)} />
              ))}
            </div>
          </div>
        )
      )}

      {!loading && !loadError && folderMissing && (
        <div className="text-center py-16 space-y-3">
          <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>That folder isn’t here any more</p>
          <Button variant="secondary" onClick={closeFolder}>Back to folders</Button>
        </div>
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
      {!loading && !loadError && !folderMissing && !folderLockedNow && (tab === 'library' || tab === 'archived') && (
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
        ) : inFolderPage && folderPoseList.length === 0 && !openPose ? (
          <div className="text-center py-16 space-y-3" data-testid="pose-folder-empty">
            <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>{folderFilter === NO_FOLDER ? 'Every pose is in a folder' : 'Nothing in this folder yet'}</p>
            {folderFilter !== NO_FOLDER && (
              <>
                <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Upload poses straight into it, or select poses in All poses and use Add to folder.</p>
                <Button onClick={() => setUploadOpen(true)}><Upload size={15} />Upload poses</Button>
              </>
            )}
          </div>
        ) : visiblePoses.length === 0 && !openPose ? (
          <div className="text-center py-16 space-y-3">
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>No poses match these filters.</p>
            <Button variant="secondary" onClick={clearFilters}>Clear filters</Button>
          </div>
        ) : (
          <div className="flex items-start gap-6">
            <div className="flex-1 min-w-0 grid gap-3"
              style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${isMobile ? 140 : 150}px, 1fr))` }}>
              {visiblePoses.length === 0 && (
                <p className="text-sm py-10" style={{ gridColumn: '1 / -1', color: 'var(--text-secondary)' }}>
                  {inFolderPage && folderPoseList.length === 0 ? (folderFilter === NO_FOLDER ? 'Every pose is in a folder.' : 'Nothing in this folder yet.') : 'No other poses match these filters.'}
                </p>
              )}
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

      {isMobile && inFolderPage && !folderMissing && (
        <BottomSheet open={folderSheetOpen} onClose={() => setFolderSheetOpen(false)} maxHeight="auto">
          <div className="p-4 space-y-3" data-testid="pose-folder-sheet">
            <div className="px-1 pb-2" style={{ borderBottom: '1px solid var(--border)' }}>
              <div className="flex items-center gap-2 mb-0.5">
                <p className="text-sm font-semibold truncate" style={{ color: 'var(--text)' }}>{folderTitle}</p>
                {currentFolder && (
                  <button type="button" aria-label="Rename folder"
                    onClick={() => { setFolderSheetOpen(false); setTimeout(() => setFolderNameDialog({ mode: 'rename', folder: currentFolder }), 300) }}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', padding: 2, flexShrink: 0 }}>
                    <Pencil size={12} />
                  </button>
                )}
              </div>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{folderPoseList.length} pose{folderPoseList.length === 1 ? '' : 's'}</p>
              {currentFolder?.created_at && (
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Created {new Date(currentFolder.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} · Only you see folders
                </p>
              )}
            </div>
            <div className="grid grid-cols-3 gap-3">
              {[
                ...(folderLockedNow ? [] : [{ icon: Upload, label: 'Upload', action: () => { setFolderSheetOpen(false); setTimeout(() => setUploadOpen(true), 300) } }]),
                ...(currentFolder ? [
                  { icon: Pencil, label: 'Rename', action: () => { setFolderSheetOpen(false); setTimeout(() => setFolderNameDialog({ mode: 'rename', folder: currentFolder }), 300) } },
                  ...(folderLockedNow ? [] : [{ icon: ImageIcon, label: 'Cover', action: () => { setFolderSheetOpen(false); setTimeout(() => setCoverFolderId(currentFolder.id), 300) } }]),
                  currentFolder.is_locked
                    ? { icon: LockOpen, label: 'Remove lock', action: () => { setFolderSheetOpen(false); setTimeout(() => handleRemoveLock(currentFolder), 300) } }
                    : { icon: Lock, label: 'Lock', action: () => { setFolderSheetOpen(false); setTimeout(() => handleLockFolder(currentFolder), 300) } },
                  ...(folderLockedNow ? [] : [{ icon: Trash2, label: 'Delete', action: () => { setFolderSheetOpen(false); setTimeout(() => setDeleteFolderTarget(currentFolder), 300) } }]),
                ] : []),
              ].map(({ icon: Icon, label, action }) => (
                <button key={label} type="button" onClick={action}
                  className="flex flex-col items-center gap-2 py-4 rounded-xl"
                  style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border)', cursor: 'pointer' }}>
                  <Icon size={22} style={{ color: label === 'Delete' ? 'var(--danger)' : 'var(--text)' }} />
                  <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>{label}</span>
                </button>
              ))}
            </div>
          </div>
        </BottomSheet>
      )}

      {uploadOpen && (
        <PoseUploadModal
          folders={folders}
          initialFolderIds={currentFolder ? [currentFolder.id] : []}
          initialFiles={droppedFiles}
          allTags={allTags}
          onCreateFolder={handleCreateFolder}
          onUploaded={pose => setPoses(prev => prev.some(p => p.id === pose.id) ? prev : [pose, ...prev])}
          onClose={() => { setUploadOpen(false); setDroppedFiles(null) }}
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

      {coverFolder && (
        <PoseFolderCoverModal
          folder={coverFolder}
          poses={activePoses.filter(p => p.folderIds.includes(coverFolder.id))}
          hasCover={!!(coverFolder.cover_pose_id || coverFolder.cover_r2_key)}
          onSave={input => handleSaveCover(coverFolder, input)}
          onRemove={() => handleRemoveCover(coverFolder)}
          onClose={() => setCoverFolderId(null)}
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

      {confirmBulkDelete && (
        <Modal title={`Delete ${selectedIds.size} pose${selectedIds.size === 1 ? '' : 's'} permanently?`} onClose={() => { if (!busy) setConfirmBulkDelete(false) }} size="sm">
          <div className="space-y-4" data-testid="bulk-delete-dialog">
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              The photos are removed from your storage. This can’t be undone. Poses that are on a shot list are kept; archive those instead.
            </p>
            {bulkDeleteProgress && (
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Deleting {bulkDeleteProgress.done} of {bulkDeleteProgress.total}…</p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setConfirmBulkDelete(false)} disabled={busy}>Cancel</Button>
              <Button variant="danger" onClick={handleBulkDelete} disabled={busy}>Delete {selectedIds.size} pose{selectedIds.size === 1 ? '' : 's'}</Button>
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

      {pinDialog && (
        <PinDialog mode={pinDialog.mode} title={pinDialog.title} description={pinDialog.description} submitLabel={pinDialog.submitLabel}
          onClose={() => setPinDialog(null)} onDone={pinDialog.then} />
      )}

      {toast && (
        <div className="fixed bottom-24 md:bottom-6 right-4 md:right-6 z-50">
          <Toast message={toast.message} type={toast.type} onDismiss={() => setToast(null)} />
        </div>
      )}
    </div>
  )
}
