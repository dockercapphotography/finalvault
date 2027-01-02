import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors,
} from '@dnd-kit/core'
import {
  arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, rectSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  Plus, MoreVertical, GripVertical, ImageOff, Pencil, Trash2, StickyNote, FolderInput, MessageCircle, Heart,
  ArrowUp, ArrowDown, Settings, ListPlus, Lock, LinkIcon, ExternalLink, Check, X, Clock, ListChecks, ChevronDown, Mail, FileDown,
} from 'lucide-react'
import PortalMenu from '../ui/PortalMenu.jsx'
import Modal from '../ui/Modal.jsx'
import Button from '../ui/Button.jsx'
import Input from '../ui/Input.jsx'
import RenameModal from '../ui/RenameModal.jsx'
import ShotListPosePicker from './ShotListPosePicker.jsx'
import ShotListSettingsModal from './ShotListSettingsModal.jsx'
import ShotListComments from './ShotListComments.jsx'
import ShotListPoseDetail from './ShotListPoseDetail.jsx'
import SessionSection from '../sessions/SessionSection.jsx'
import ShotListInbox from './ShotListInbox.jsx'
import SendShotListModal from './SendShotListModal.jsx'
import ShotListPdfModal from './ShotListPdfModal.jsx'
import { fetchPreviewObjectUrl } from '../../utils/r2.js'
import { useNewUi } from '../../hooks/useNewUi.js'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import { usePosePreviews } from '../../hooks/usePosePreviews.js'
import { usePoseUnlock } from '../../hooks/usePoseUnlock.js'
import PinDialog from '../poses/PoseUnlock.jsx'
import { getPublicBaseUrl } from '../../utils/publicBaseUrl.js'
import { supabase } from '../../supabaseClient.js'
import { markShotListRead } from '../../utils/messagesApi.js'
import {
  getShotList, createShotList, updateShotList, deleteShotList,
  createShotListSection, updateShotListSection, deleteShotListSection,
  addPosesToShotList, updateShotListItem, removeShotListItem, saveShotListOrder,
  approveShotListUpload, removeClientUpload,
} from '../../utils/shotListApi.js'

// Session Detail → Shot List (v1.7.0 step 5a).
//
// One shot list per session: poses from the Pose Library, in optional
// sections. Poses with no section sit at the top. Within a group, poses are
// reordered by dragging the handle; "Move to" moves them between groups.
// Each pose can carry a note for this shoot. Each thumbnail shows how many
// clients favorited it and how many comments it has; clicking it opens the
// pose detail panel (ShotListPoseDetail) with who favorited it and its
// comments. Comments on the whole list sit at the bottom of the card.
//
// Step 7a: photos clients upload wait in "Waiting for your approval" at the
// top (Approve / Reject -- rejecting deletes the photo) when the list asks
// for approval; approved ones sit in their own "From clients" group, named
// after who shared them. Comments read like the client page's chat.

// The Session page's shared section card (current look, or the New UI's
// header with icon and summary).
function SectionCard(props) {
  return <SessionSection id="shot-list" icon={ListChecks} testId="shot-list-card" {...props} />
}

const menuTriggerStyle = { width: 32, height: 32, color: 'var(--text-secondary)', cursor: 'pointer' }

// v1.7.1 item 6: a locked pose comes back from the database without its
// picture while the pose is locked (pose is null, library_image_id is set).
// Once the photographer unlocks, the pose arrives and is_locked is true.
const isLockedItem = item => item.source !== 'client' && !!item.library_image_id && (!item.pose || !!item.pose.is_locked)

function poseName(item) {
  if (item.source !== 'client' && item.library_image_id && !item.pose) return 'Locked pose'
  if (item.source === 'client') return `${item.uploader?.display_name?.trim() || 'A client'}'s idea`
  return item.pose?.title?.trim() || 'Untitled pose'
}

// Previews are looked up by the pose for library items and by the item
// itself for a client's photo.
const previewId = item => item.pose?.id || item.id

function ShotListItem({ item, previewUrl, previewFailed, menuItems, commentCount, favoriteCount, selected, onOpen }) {
  const hidden = item.source !== 'client' && !!item.library_image_id && !item.pose
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id })
  const name = poseName(item)
  return (
    <div ref={setNodeRef} data-testid="shot-list-item" data-item-id={item.id}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1, zIndex: isDragging ? 2 : undefined, position: 'relative' }}>
      <div className="relative rounded-lg overflow-hidden"
        style={{ aspectRatio: '4 / 5', background: 'var(--surface-raised)', boxShadow: selected ? '0 0 0 3px var(--accent)' : 'none' }}>
        <button type="button" onClick={() => onOpen(item)} aria-label={`Open ${name}`} aria-pressed={selected}
          className="absolute inset-0 w-full h-full" style={{ padding: 0, border: 'none', background: 'none', cursor: 'pointer' }}>
          {hidden ? (
            <span className="w-full h-full flex flex-col items-center justify-center gap-1.5" data-testid="shot-list-locked-item"
              style={{ color: 'var(--text-muted)', background: 'repeating-linear-gradient(45deg, var(--surface-raised), var(--surface-raised) 8px, var(--surface) 8px, var(--surface) 16px)' }}>
              <Lock size={20} /><span className="text-xs font-medium">Locked</span>
            </span>
          ) : previewUrl ? (
            <img src={previewUrl} alt="" className="w-full h-full" draggable={false} style={{ objectFit: 'cover' }} />
          ) : previewFailed ? (
            <span className="w-full h-full flex items-center justify-center" style={{ color: 'var(--text-muted)' }}><ImageOff size={18} /></span>
          ) : (
            <span className="w-full h-full flex items-center justify-center">
              <span className="w-4 h-4 border-2 border-t-transparent rounded-full animate-spin"
                style={{ borderColor: 'var(--border-strong)', borderTopColor: 'transparent' }} />
            </span>
          )}
        </button>
        <button ref={setActivatorNodeRef} {...attributes} {...listeners} type="button"
          aria-label={`Drag to reorder ${name}`}
          className="absolute top-1.5 left-1.5 flex items-center justify-center rounded-md"
          style={{ width: 28, height: 28, background: 'rgba(255,255,255,0.9)', border: 'none', color: '#374151', cursor: 'grab', touchAction: 'none' }}>
          <GripVertical size={14} />
        </button>
        <div className="absolute top-1.5 right-1.5 rounded-md" style={{ background: 'rgba(255,255,255,0.9)' }}>
          <PortalMenu
            trigger={<MoreVertical size={14} />}
            triggerLabel={`More actions for ${name}`}
            triggerClassName="flex items-center justify-center rounded-md"
            triggerStyle={{ width: 28, height: 28, color: 'var(--ink-strong, #374151)', cursor: 'pointer' }}
            items={menuItems}
          />
        </div>
        {item.pose?.archived_at && (
          <span className="absolute bottom-1.5 left-1.5 text-xs font-medium px-2 py-0.5 rounded-full"
            style={{ background: 'rgba(17,24,39,0.7)', color: '#fff' }}>Archived</span>
        )}
        {(favoriteCount > 0 || commentCount > 0) && (
          <span className="absolute bottom-1.5 right-1.5 flex items-center gap-2 text-xs font-semibold px-2 py-0.5 rounded-full pointer-events-none"
            style={{ background: 'rgba(17,24,39,0.72)', color: '#fff' }}>
            {favoriteCount > 0 && (
              <span className="flex items-center gap-1" data-testid="shot-list-item-favorite-count"
                title={`${favoriteCount} ${favoriteCount === 1 ? 'favorite' : 'favorites'}`}>
                <Heart size={11} fill="#fda4af" style={{ color: '#fda4af' }} />{favoriteCount}
              </span>
            )}
            {commentCount > 0 && (
              <span className="flex items-center gap-1" data-testid="shot-list-item-comment-count"
                title={`${commentCount} ${commentCount === 1 ? 'comment' : 'comments'}`}>
                <MessageCircle size={11} />{commentCount}
              </span>
            )}
          </span>
        )}
      </div>
      <p className="text-xs font-medium mt-1.5 truncate" style={{ color: 'var(--text)' }}>{name}</p>
      {item.note && (
        <p className="text-xs mt-0.5" data-testid="shot-list-item-note"
          style={{ color: 'var(--text-muted)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
          {item.note}
        </p>
      )}
    </div>
  )
}

function ShotListGroup({ group, sensors, previewUrls, previewFailed, itemMenu, onReorder, commentCounts, favoritesByItem, openId, onOpen }) {
  function handleDragEnd({ active, over }) {
    if (!over || active.id === over.id) return
    const from = group.items.findIndex(i => i.id === active.id)
    const to = group.items.findIndex(i => i.id === over.id)
    if (from < 0 || to < 0) return
    onReorder(arrayMove(group.items, from, to))
  }
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={group.items.map(i => i.id)} strategy={rectSortingStrategy}>
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
          {group.items.map(item => (
            <ShotListItem key={item.id} item={item}
              previewUrl={previewUrls[previewId(item)]} previewFailed={previewFailed[previewId(item)]}
              menuItems={itemMenu(item)} commentCount={commentCounts[item.id] || 0}
              favoriteCount={favoritesByItem[item.id]?.length || 0}
              selected={openId === item.id} onOpen={onOpen} />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  )
}

export default function SessionShotListCard({ session, onToast }) {
  const [list, setListState] = useState(undefined) // undefined loading, null none
  // Every change made here (settings, poses, approvals, replies) goes
  // through setList, which notes the time. A live refresh that started
  // before such a change is dropped when it lands, so a slow refresh can't
  // put back what was just changed (e.g. the access code just turned off).
  const lastLocalChange = useRef(0)
  const setList = useCallback(value => {
    lastLocalChange.current = Date.now()
    setListState(value)
  }, [])
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [picker, setPicker] = useState(null)          // { sectionId }
  const [showSettings, setShowSettings] = useState(false)
  const [showSend, setShowSend] = useState(false)
  const [showPdf, setShowPdf] = useState(false)
  const [noteDraft, setNoteDraft] = useState(null)    // { item, value }
  const [sectionDialog, setSectionDialog] = useState(null) // { mode: 'new' } | { mode: 'rename', section }
  const [confirm, setConfirm] = useState(null)        // { kind: 'list' } | { kind: 'section', section }
  const [openId, setOpenId] = useState(null)          // pose open in the detail panel
  const [baseUrl, setBaseUrl] = useState(window.location.origin)
  const [copied, setCopied] = useState(false)
  // Locked poses (v1.7.1 item 6): the client link, the access code and the
  // email button stay behind the pose PIN while the list holds a locked
  // pose. The clients themselves still see these poses behind the code.
  const { unlocked } = usePoseUnlock()
  const [pinAsk, setPinAsk] = useState(null) // { then }
  const listHasLocked = !!list && list.items.some(isLockedItem)
  const gated = listHasLocked && !unlocked
  const askPin = then => (gated ? setPinAsk({ then }) : then())
  const openSettings = () => askPin(() => setShowSettings(true))
  const openSend = () => askPin(() => setShowSend(true))
  const codeText = gated ? '••••••' : list?.access_code
  const newUi = useNewUi()
  const phone = useMediaQuery('(max-width: 767px)')
  const [tab, setTab] = useState('poses')            // New UI: poses | clients | comments

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  useEffect(() => {
    let cancelled = false
    getShotList(session.id)
      .then(l => { if (!cancelled) setList(l) })
      .catch(err => { if (!cancelled) { setList(null); setLoadError(err.message || 'Couldn’t load the shot list.') } })
    return () => { cancelled = true }
  }, [session.id])

  // Live updates (Dec 15): clients' comments, favorites and photos show up
  // without a refresh. Supabase Realtime on the three shot list tables
  // (added to the publication by sql/139; row security means only this
  // photographer's rows arrive), with a slow check as a fallback. A burst
  // of changes loads the list once.
  const listId = list?.id
  // Looking at the shot list reads its comments in Messages (sql/163).
  const commentTotal = list?.comments?.length || 0
  useEffect(() => {
    if (listId && document.visibilityState === 'visible') markShotListRead(listId).catch(() => {})
  }, [listId, commentTotal])
  useEffect(() => {
    if (!listId) return
    let timer = null, stopped = false
    const refresh = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (document.visibilityState !== 'visible') return
        const started = Date.now()
        getShotList(session.id).then(l => {
          if (stopped || !l || lastLocalChange.current >= started) return
          setListState(l)
        }).catch(() => {})
      }, 400)
    }
    const filter = `shot_list_id=eq.${listId}`
    const channel = supabase.channel(`shot_list_${listId}`)
    for (const table of ['shot_list_comments', 'shot_list_favorites', 'shot_list_items']) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table, filter }, refresh)
    }
    channel.subscribe()
    const fallback = setInterval(refresh, 30_000)
    return () => {
      stopped = true
      clearTimeout(timer)
      clearInterval(fallback)
      supabase.removeChannel(channel)
    }
  }, [listId, session.id])

  // Unlocking (or the unlock running out) changes which poses come back, so
  // the list is loaded again when it flips.
  const prevUnlocked = useRef(unlocked)
  useEffect(() => {
    if (prevUnlocked.current === unlocked) return
    prevUnlocked.current = unlocked
    if (!listId) return
    getShotList(session.id).then(l => { if (l) setListState(l) }).catch(() => {})
  }, [unlocked, listId, session.id])

  // /sessions/:id#shot-list (bell and push, sql/141) scrolls here once the
  // list has loaded.
  const scrolledToCard = useRef(false)
  useEffect(() => {
    if (list === undefined || scrolledToCard.current || window.location.hash !== '#shot-list') return
    scrolledToCard.current = true
    requestAnimationFrame(() => document.getElementById('shot-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }, [list])

  // Client links use the photographer's custom domain when there is one.
  useEffect(() => {
    let cancelled = false
    getPublicBaseUrl().then(url => { if (!cancelled) setBaseUrl(url) }).catch(() => {})
    return () => { cancelled = true }
  }, [])
  const shareUrl = list ? `${baseUrl}/poses/${list.share_token}` : null

  async function handleCopyLink() {
    if (gated) { askPin(handleCopyLink); return }
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      window.prompt('Copy this link:', shareUrl)
    }
  }

  const [codeCopied, setCodeCopied] = useState(false)
  async function handleCopyCode() {
    if (gated) { askPin(handleCopyCode); return }
    try {
      await navigator.clipboard.writeText(list.access_code)
      setCodeCopied(true)
      setTimeout(() => setCodeCopied(false), 2000)
    } catch {
      window.prompt('Copy this code:', list.access_code)
    }
  }

  const commentCounts = useMemo(() => {
    const counts = {}
    for (const c of list?.comments || []) if (c.item_id) counts[c.item_id] = (counts[c.item_id] || 0) + 1
    return counts
  }, [list])

  // Names of the clients who favorited each pose.
  const favoritesByItem = useMemo(() => {
    const by = {}
    for (const f of list?.favorites || []) (by[f.item_id] ||= []).push(f.viewer?.display_name || 'Client')
    return by
  }, [list])

  const poses = useMemo(() => (list?.items || [])
    .map(i => i.pose || (i.source === 'client' ? { id: i.id, r2_key: i.r2_key } : null)).filter(Boolean), [list])
  const { previewUrls, previewFailed } = usePosePreviews(poses)

  // Library poses: the top group, then each section. Clients' approved
  // photos: their own group at the end. Pending ones: the approval queue.
  const groups = useMemo(() => {
    if (!list) return []
    const library = list.items.filter(i => i.source !== 'client')
    const top = { id: null, title: null, items: library.filter(i => !i.section_id) }
    const fromClients = list.items.filter(i => i.source === 'client' && i.status === 'approved')
    return [
      top,
      ...list.sections.map(s => ({ ...s, items: library.filter(i => i.section_id === s.id) })),
      ...(fromClients.length ? [{ id: 'clients', title: 'From clients', clients: true, items: fromClients }] : []),
    ]
  }, [list])
  const pending = useMemo(() => (list?.items || []).filter(i => i.source === 'client' && i.status === 'pending'), [list])

  // The PDF (step 10): the card's groups in order, each pose with its
  // name, note and who favorited it. imageUrl() uses the preview already on
  // screen, or fetches it for poses the card hasn't loaded yet.
  const pdfGroups = useMemo(() => groups
    .filter(g => g.items.length)
    .map(g => ({
      title: g.clients ? 'From clients' : g.title,
      items: g.items.map(item => ({
        id: item.id,
        name: poseName(item),
        note: item.note || '',
        addedBy: item.source === 'client' ? (item.uploader?.display_name || 'a client') : '',
        favoritedBy: favoritesByItem[item.id] || [],
        imageUrl: async () => {
          const ready = previewUrls[previewId(item)]
          if (ready) return ready
          const key = item.pose?.r2_key || item.r2_key
          if (!key) return null
          const { data: { session: auth } } = await supabase.auth.getSession()
          return fetchPreviewObjectUrl({ key, token: auth?.access_token, cacheBust: 'pose' })
        },
      })),
    })), [groups, favoritesByItem, previewUrls])

  // Clients show as initials: an email typed on the list proves nothing
  // about who someone is (decided Dec 15, sql/138).

  function toast(message, type = 'success') { onToast?.({ message, type }) }

  async function run(fn, failMessage) {
    setBusy(true)
    try { await fn() }
    catch (err) { toast(err.message || failMessage, 'error') }
    finally { setBusy(false) }
  }

  // ── List ───────────────────────────────────────────────────────────────
  function handleCreate() {
    run(async () => {
      const created = await createShotList(session.id)
      setList(created)
      setPicker({ sectionId: null })
    }, 'Couldn’t create the shot list.')
  }

  async function handleSaveSettings(fields) {
    const saved = await updateShotList(list.id, fields)
    setList(l => ({ ...l, ...saved }))
    // The New UI panel slides itself closed after saving.
    if (!newUi) setShowSettings(false)
    toast('Shot list settings saved')
  }

  function handleDeleteList() {
    run(async () => {
      await deleteShotList(list.id)
      setList(null)
      setConfirm(null)
      toast('Shot list deleted')
    }, 'Couldn’t delete the shot list.')
  }

  // ── Poses ──────────────────────────────────────────────────────────────
  async function handleAddPoses(poseIds, sectionId) {
    const added = await addPosesToShotList(list, poseIds, sectionId)
    setList(l => ({ ...l, items: [...l.items, ...added] }))
    setPicker(null)
    if (added.length) toast(`Added ${added.length} ${added.length === 1 ? 'pose' : 'poses'}`)
  }

  function patchItem(id, fields) {
    setList(l => ({ ...l, items: l.items.map(i => i.id === id ? { ...i, ...fields } : i) }))
  }

  function handleRemove(item) {
    run(async () => {
      if (item.source === 'client') await removeClientUpload(item)
      else await removeShotListItem(item.id)
      setList(l => ({ ...l, items: l.items.filter(i => i.id !== item.id) }))
      if (openId === item.id) setOpenId(null)
    }, 'Couldn’t remove the pose.')
  }

  function handleApprove(item) {
    run(async () => {
      await approveShotListUpload(item.id)
      patchItem(item.id, { status: 'approved' })
      toast(`Approved ${poseName(item)}`)
    }, 'Couldn’t approve the photo.')
  }

  function handleReject(item) {
    run(async () => {
      await removeClientUpload(item)
      setList(l => ({ ...l, items: l.items.filter(i => i.id !== item.id) }))
      toast(`Rejected ${poseName(item)}`)
    }, 'Couldn’t reject the photo.')
  }

  function handleMove(item, sectionId) {
    run(async () => {
      const inTarget = list.items.filter(i => (i.section_id || null) === sectionId)
      const sortOrder = inTarget.reduce((m, i) => Math.max(m, i.sort_order), -1) + 1
      await updateShotListItem(item.id, { section_id: sectionId, sort_order: sortOrder })
      setList(l => ({ ...l, items: l.items.filter(i => i.id !== item.id).concat({ ...item, section_id: sectionId, sort_order: sortOrder }) }))
    }, 'Couldn’t move the pose.')
  }

  function handleSaveNote() {
    const { item, value } = noteDraft
    const note = value.trim().slice(0, 1000) || null
    run(async () => {
      await updateShotListItem(item.id, { note })
      patchItem(item.id, { note })
      setNoteDraft(null)
    }, 'Couldn’t save the note.')
  }

  // Saves the new order of one group; only rows whose position changed.
  function handleReorder(ordered) {
    const changed = ordered.map((i, n) => ({ id: i.id, sort_order: n })).filter((r, n) => ordered[n].sort_order !== r.sort_order)
    const orderById = Object.fromEntries(ordered.map((i, n) => [i.id, n]))
    const before = list.items
    setList(l => ({
      ...l,
      items: l.items.map(i => i.id in orderById ? { ...i, sort_order: orderById[i.id] } : i)
        .sort((a, b) => a.sort_order - b.sort_order),
    }))
    if (!changed.length) return
    saveShotListOrder('shot_list_items', changed).catch(err => {
      setList(l => ({ ...l, items: before }))
      toast(err.message || 'Couldn’t save the new order.', 'error')
    })
  }

  function itemMenu(item) {
    if (item.source === 'client') {
      return [
        { label: item.note ? 'Edit note' : 'Add note', icon: <StickyNote size={13} />, onClick: () => setNoteDraft({ item, value: item.note || '' }) },
        { label: 'Remove and delete photo', icon: <Trash2 size={13} />, onClick: () => handleRemove(item), danger: true },
      ]
    }
    const moveTargets = [
      ...(item.section_id ? [{ label: 'No section', onClick: () => handleMove(item, null) }] : []),
      ...list.sections.filter(s => s.id !== item.section_id).map(s => ({ label: s.title, onClick: () => handleMove(item, s.id) })),
    ]
    return [
      { label: item.note ? 'Edit note' : 'Add note', icon: <StickyNote size={13} />, onClick: () => setNoteDraft({ item, value: item.note || '' }) },
      ...(moveTargets.length ? [{ label: 'Move to', icon: <FolderInput size={13} />, children: moveTargets }] : []),
      { label: 'Remove from list', icon: <Trash2 size={13} />, onClick: () => handleRemove(item), danger: true },
    ]
  }

  // ── Sections ───────────────────────────────────────────────────────────
  async function handleSaveSectionName(title) {
    const name = title.trim().slice(0, 120)
    if (!name) return
    if (sectionDialog.mode === 'rename') {
      await updateShotListSection(sectionDialog.section.id, { title: name })
      setList(l => ({ ...l, sections: l.sections.map(s => s.id === sectionDialog.section.id ? { ...s, title: name } : s) }))
    } else {
      const sortOrder = list.sections.reduce((m, s) => Math.max(m, s.sort_order), -1) + 1
      const created = await createShotListSection(list.id, name, sortOrder)
      setList(l => ({ ...l, sections: [...l.sections, created] }))
    }
    setSectionDialog(null)
  }

  function handleMoveSection(section, dir) {
    const ordered = [...list.sections]
    const from = ordered.findIndex(s => s.id === section.id)
    const to = from + dir
    if (to < 0 || to >= ordered.length) return
    const next = arrayMove(ordered, from, to).map((s, n) => ({ ...s, sort_order: n }))
    const changed = next.filter(s => list.sections.find(o => o.id === s.id).sort_order !== s.sort_order)
    run(async () => {
      await saveShotListOrder('shot_list_sections', changed.map(s => ({ id: s.id, sort_order: s.sort_order })))
      setList(l => ({ ...l, sections: next }))
    }, 'Couldn’t move the section.')
  }

  function handleDeleteSection(section) {
    run(async () => {
      await deleteShotListSection(section.id)
      // Its poses move to the top group, after the ones already there.
      setList(l => {
        const topMax = l.items.filter(i => !i.section_id).reduce((m, i) => Math.max(m, i.sort_order), -1)
        let n = topMax
        return {
          ...l,
          sections: l.sections.filter(s => s.id !== section.id),
          items: l.items.map(i => i.section_id === section.id ? { ...i, section_id: null, sort_order: ++n } : i),
        }
      })
      setConfirm(null)
    }, 'Couldn’t delete the section.')
  }

  // ── Render ─────────────────────────────────────────────────────────────
  if (list === undefined) {
    return (
      <SectionCard title="Shot List">
        <div className="flex justify-center py-6">
          <div className="w-4 h-4 border-2 border-t-transparent rounded-full animate-spin"
            style={{ borderColor: 'var(--border-strong)', borderTopColor: 'transparent' }} />
        </div>
      </SectionCard>
    )
  }

  if (!list) {
    return (
      <SectionCard title="Shot List"
        action={!loadError && (
          <button onClick={handleCreate} disabled={busy}
            className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg font-medium"
            style={{ background: '#6366f1', color: '#fff', border: 'none', cursor: 'pointer', opacity: busy ? 0.6 : 1 }}>
            <Plus size={12} />Create shot list
          </button>
        )}>
        <div className="px-5 py-5 text-center">
          {loadError ? (
            <p className="text-sm" style={{ color: 'var(--danger)' }}>{loadError}</p>
          ) : (
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              No shot list yet. Plan the shoot with poses from your Pose Library.
            </p>
          )}
        </div>
      </SectionCard>
    )
  }

  const total = list.items.filter(i => i.source !== 'client').length
  const clientCount = list.items.filter(i => i.source === 'client' && i.status === 'approved').length
  const sectionCount = list.sections.length
  const listComments = list.comments.filter(c => !c.item_id)
  // Poses in the order the card shows them (top group, then each section),
  // for Previous / Next in the detail panel.
  const ordered = [...pending, ...groups.flatMap(g => g.items)]
  const openIndex = ordered.findIndex(i => i.id === openId)
  const openItem = openIndex >= 0 ? ordered[openIndex] : null

  const approvalsEl = pending.length > 0 && (
        <div className="px-5 py-4" data-testid="shot-list-approvals"
          style={{ borderBottom: '1px solid var(--border)', background: 'rgba(245, 158, 11, 0.06)' }}>
          <p className="text-sm font-semibold flex items-center gap-1.5 mb-3" style={{ color: 'var(--text)' }}>
            <Clock size={14} style={{ color: 'var(--ink-amber, #d97706)' }} />Waiting for your approval
            <span className="font-normal text-xs" style={{ color: 'var(--text-muted)' }}>{pending.length}</span>
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {pending.map(item => {
              const name = poseName(item)
              const url = previewUrls[previewId(item)]
              return (
                <div key={item.id} data-testid="shot-list-pending" data-item-id={item.id}>
                  <button type="button" onClick={() => setOpenId(item.id)} aria-label={`Open ${name}`}
                    className="block w-full rounded-lg overflow-hidden"
                    style={{ aspectRatio: '4 / 5', background: 'var(--surface-raised)', border: 'none', padding: 0, cursor: 'pointer' }}>
                    {url ? <img src={url} alt="" className="w-full h-full" style={{ objectFit: 'cover' }} />
                      : previewFailed[previewId(item)] ? <span className="w-full h-full flex items-center justify-center" style={{ color: 'var(--text-muted)' }}><ImageOff size={18} /></span> : null}
                  </button>
                  <p className="text-xs font-medium mt-1.5 truncate" style={{ color: 'var(--text)' }}>{name}</p>
                  <div className="flex gap-1.5 mt-1.5">
                    <button type="button" onClick={() => handleApprove(item)} disabled={busy} aria-label={`Approve ${name}`}
                      className="flex-1 flex items-center justify-center gap-1 text-xs font-medium rounded-lg py-1.5"
                      style={{ background: '#10b981', color: '#fff', border: 'none', cursor: 'pointer' }}>
                      <Check size={12} />Approve
                    </button>
                    <button type="button" onClick={() => handleReject(item)} disabled={busy} aria-label={`Reject ${name}`}
                      className="flex-1 flex items-center justify-center gap-1 text-xs font-medium rounded-lg py-1.5"
                      style={{ background: 'var(--surface-raised)', color: 'var(--text-secondary)', border: 'none', cursor: 'pointer' }}>
                      <X size={12} />Reject
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )

  const renderGroups = gs => gs.filter(g => g.id !== null || g.items.length > 0 || sectionCount === 0).map((group, n) => {
        const isTop = group.id === null
        const index = isTop || group.clients ? -1 : list.sections.findIndex(s => s.id === group.id)
        return (
          <div key={group.id || 'top'} className="px-5 py-4" style={{ borderTop: n > 0 ? '1px solid var(--border)' : 'none' }}
            data-testid={isTop ? 'shot-list-top' : group.clients ? 'shot-list-from-clients' : 'shot-list-section'} data-section-title={group.title || undefined}>
            {group.clients && (
              <p className="text-sm font-semibold mb-3" style={{ color: 'var(--text)' }}>
                From clients
                <span className="font-normal text-xs ml-2" style={{ color: 'var(--text-muted)' }}>{group.items.length}</span>
              </p>
            )}
            {!isTop && !group.clients && (
              <div className="flex items-center justify-between gap-2 mb-3">
                <p className="text-sm font-semibold truncate" style={{ color: 'var(--text)' }}>
                  {group.title}
                  <span className="font-normal text-xs ml-2" style={{ color: 'var(--text-muted)' }}>{group.items.length}</span>
                </p>
                <PortalMenu
                  trigger={<MoreVertical size={15} />}
                  triggerLabel={`More actions for section ${group.title}`}
                  triggerClassName="flex items-center justify-center rounded-lg shrink-0"
                  triggerStyle={menuTriggerStyle}
                  items={[
                    { label: 'Add poses here', icon: <Plus size={13} />, onClick: () => setPicker({ sectionId: group.id }) },
                    { label: 'Rename', icon: <Pencil size={13} />, onClick: () => setSectionDialog({ mode: 'rename', section: group }) },
                    ...(index > 0 ? [{ label: 'Move up', icon: <ArrowUp size={13} />, onClick: () => handleMoveSection(group, -1) }] : []),
                    ...(index < sectionCount - 1 ? [{ label: 'Move down', icon: <ArrowDown size={13} />, onClick: () => handleMoveSection(group, 1) }] : []),
                    { label: 'Delete section', icon: <Trash2 size={13} />, onClick: () => setConfirm({ kind: 'section', section: group }), danger: true },
                  ]}
                />
              </div>
            )}
            {group.items.length === 0 ? (
              isTop ? (
                <p className="text-sm text-center py-2" style={{ color: 'var(--text-muted)' }}>
                  No poses yet. Use Add poses to pick some from your Pose Library.
                </p>
              ) : (
                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                  No poses in this section yet.
                </p>
              )
            ) : (
              <ShotListGroup group={group} sensors={sensors}
                previewUrls={previewUrls} previewFailed={previewFailed}
                itemMenu={itemMenu} onReorder={handleReorder} commentCounts={commentCounts}
                favoritesByItem={favoritesByItem} openId={openId} onOpen={it => (it.source !== 'client' && it.library_image_id && !it.pose ? setPinAsk({ then: () => {} }) : setOpenId(it.id))} />
            )}
          </div>
        )
      })

  const overlaysEl = (
    <>
      {openItem && (
        <ShotListPoseDetail
          list={list} item={openItem} name={poseName(openItem)}
          previewUrl={previewUrls[previewId(openItem)]} previewFailed={previewFailed[previewId(openItem)]}
         
          favoritedBy={favoritesByItem[openItem.id] || []}
          comments={list.comments.filter(c => c.item_id === openItem.id)}
          onChangeComments={comments => setList(l => ({ ...l, comments }))}
          onEditNote={() => setNoteDraft({ item: openItem, value: openItem.note || '' })}
          onPrev={openIndex > 0 ? () => setOpenId(ordered[openIndex - 1].id) : null}
          onNext={openIndex < ordered.length - 1 ? () => setOpenId(ordered[openIndex + 1].id) : null}
          onClose={() => setOpenId(null)} onToast={onToast} />
      )}

      {picker && (
        <ShotListPosePicker
          excludeIds={list.items.map(i => i.library_image_id).filter(Boolean)}
          sections={list.sections}
          defaultSectionId={picker.sectionId}
          onAdd={handleAddPoses}
          onClose={() => setPicker(null)}
        />
      )}

      {pinAsk && (
        <PinDialog mode="enter" title="Enter your pose PIN"
          description="This shot list uses locked poses. The PIN unlocks them, and the client link and access code."
          onClose={() => setPinAsk(null)} onDone={() => { const t = pinAsk.then; setPinAsk(null); t?.() }} />
      )}

      {showPdf && (
        <ShotListPdfModal session={session} groups={pdfGroups} onClose={() => setShowPdf(false)} onToast={onToast} />
      )}

      {showSend && (
        <SendShotListModal list={list} session={session} onClose={() => setShowSend(false)}
          onSent={({ sent, failed }) => toast(failed?.length
            ? `Emailed ${sent.length}; couldn't send to ${failed.join(', ')}`
            : `Shot list emailed to ${sent.length === 1 ? sent[0] : `${sent.length} people`}`)} />
      )}

      {showSettings && (
        <ShotListSettingsModal list={list} onSave={handleSaveSettings} onClose={() => setShowSettings(false)}
          shareUrl={shareUrl} codeRequired={listHasLocked} onDelete={() => { setShowSettings(false); setConfirm({ kind: 'list' }) }} />
      )}

      <RenameModal
        open={!!sectionDialog}
        value={sectionDialog?.mode === 'rename' ? sectionDialog.section.title : ''}
        title={sectionDialog?.mode === 'rename' ? 'Rename section' : 'New section'}
        label="Section name"
        onSave={handleSaveSectionName}
        onClose={() => setSectionDialog(null)}
      />

      {noteDraft && (
        <Modal title={`Note for ${poseName(noteDraft.item)}`} onClose={() => setNoteDraft(null)} size="sm">
          <div className="space-y-4" data-testid="shot-list-note-edit">
            <Input type="textarea" value={noteDraft.value} onChange={value => setNoteDraft(d => ({ ...d, value }))}
              placeholder="e.g. Do this one by the window" hint="Clients will see this note." />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setNoteDraft(null)} disabled={busy}>Cancel</Button>
              <Button onClick={handleSaveNote} disabled={busy}>Save note</Button>
            </div>
          </div>
        </Modal>
      )}

      {confirm?.kind === 'list' && (
        <Modal title="Delete this shot list?" onClose={() => setConfirm(null)} size="sm">
          <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)' }}>
            Its sections, notes, and any favorites, comments and client uploads are deleted. Your poses stay in the Pose Library.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirm(null)} disabled={busy}>Cancel</Button>
            <Button variant="danger" onClick={handleDeleteList} disabled={busy}>Delete shot list</Button>
          </div>
        </Modal>
      )}

      {confirm?.kind === 'section' && (
        <Modal title={`Delete “${confirm.section.title}”?`} onClose={() => setConfirm(null)} size="sm">
          <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)' }}>
            Its poses stay on the list and move to the top, outside any section.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirm(null)} disabled={busy}>Cancel</Button>
            <Button variant="danger" onClick={() => handleDeleteSection(confirm.section)} disabled={busy}>Delete section</Button>
          </div>
        </Modal>
      )}
    </>
  )

  // ── New UI (Dec 15 mockups) ──────────────────────────────────────────
  // Header: a Share menu showing whether the link is on and the access
  // code, a Settings button and Add poses. Below: Poses / From clients /
  // Comments tabs; comments read like a messaging app (ShotListInbox).
  function renderNewUi() {
    const clientItems = list.items.filter(i => i.source === 'client' && i.status === 'approved')
    const poseGroups = groups.filter(g => !g.clients)
    const hasCode = list.require_access_code && list.access_code
    const tabs = [
      { key: 'poses', label: 'Poses', count: total },
      { key: 'clients', label: 'From clients', count: clientItems.length + pending.length, waiting: pending.length },
      { key: 'comments', label: 'Comments', count: list.comments.length },
    ]
    const shareMenu = (wide) => (
      <PortalMenu
        triggerLabel="Share the shot list"
        triggerClassName={wide ? 'flex-1 min-w-0 flex items-center rounded-lg pl-3 pr-2' : 'inline-flex items-center gap-2 rounded-lg pl-3 pr-1'}
        triggerStyle={{ height: wide ? 38 : 34, border: '1px solid var(--border)', background: 'var(--surface)', cursor: 'pointer' }}
        trigger={(
          <span className={wide ? 'flex flex-1 min-w-0 items-center gap-2.5 text-xs' : 'inline-flex items-center gap-2 text-xs'} data-testid="shot-list-share">
            {list.is_active ? (
              <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--ink-green, #047857)' }}>
                <span style={{ width: 7, height: 7, borderRadius: 999, background: '#10b981' }} />{copied ? 'Copied' : 'Link on'}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--text-muted)' }}><LinkIcon size={12} />Link off</span>
            )}
            {hasCode && (
              <span className="inline-flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
                <Lock size={11} /><b style={{ color: 'var(--text)', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', letterSpacing: '0.06em' }}>{codeCopied ? 'Copied' : codeText}</b>
              </span>
            )}
            {wide
              ? <span className="ml-auto inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--text)' }}>Share<ChevronDown size={14} /></span>
              : <span className="inline-flex items-center gap-1 font-semibold rounded-md px-2" style={{ height: 26, background: 'var(--surface-raised)', color: 'var(--text)' }}>Share</span>}
          </span>
        )}
        items={list.is_active ? [
          { label: 'Email to clients', icon: <Mail size={13} />, onClick: openSend },
          { label: 'Copy client link', icon: <LinkIcon size={13} />, onClick: handleCopyLink },
          ...(hasCode ? [{ label: 'Copy access code', icon: <Lock size={13} />, onClick: handleCopyCode }] : []),
          { label: 'Open client page', icon: <ExternalLink size={13} />, onClick: () => askPin(() => window.open(shareUrl, '_blank', 'noopener')) },
        ] : [
          { label: 'Turn the link on', icon: <Settings size={13} />, onClick: openSettings },
        ]}
      />
    )
    const iconButton = { width: 38, height: 38, borderRadius: 10, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, cursor: 'pointer' }
    const moreMenu = (
      <PortalMenu
        trigger={<MoreVertical size={16} />}
        triggerLabel="Shot list actions"
        triggerClassName="flex items-center justify-center rounded-lg shrink-0"
        triggerStyle={menuTriggerStyle}
        items={[
          { label: 'Add section', icon: <ListPlus size={13} />, onClick: () => setSectionDialog({ mode: 'new' }) },
          { label: 'Download PDF', icon: <FileDown size={13} />, onClick: () => setShowPdf(true) },
        ]}
      />
    )
    // Phones: one row -- the Share menu (link status and code) fills it,
    // then Settings, Add poses and more as icon buttons.
    const phoneBar = (
      <div className="flex items-center gap-2" data-testid="shot-list-phone-bar">
        {shareMenu(true)}
        <button type="button" onClick={openSettings} data-testid="shot-list-settings-button" aria-label="Settings"
          style={{ ...iconButton, background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)' }}>
          <Settings size={17} />
        </button>
        <button type="button" onClick={() => setPicker({ sectionId: null })} disabled={busy} aria-label="Add poses"
          style={{ ...iconButton, background: '#6366f1', color: '#fff', border: 'none' }}>
          <Plus size={18} />
        </button>
        {moreMenu}
      </div>
    )
    const actions = (
      <>
        {shareMenu(false)}
        <button type="button" onClick={openSettings} data-testid="shot-list-settings-button"
          className="inline-flex items-center gap-1.5 text-xs font-medium rounded-lg px-2.5"
          style={{ height: 34, background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', cursor: 'pointer' }}>
          <Settings size={13} />Settings
        </button>
        <button type="button" onClick={() => setPicker({ sectionId: null })} disabled={busy}
          className="inline-flex items-center gap-1.5 text-xs font-medium rounded-lg px-2.5"
          style={{ height: 34, background: '#6366f1', color: '#fff', border: 'none', cursor: 'pointer' }}>
          <Plus size={13} />Add poses
        </button>
        {moreMenu}
      </>
    )
    return (
      <SectionCard title="Shot list" action={actions} phoneAction={phoneBar}
        badge={pending.length ? `${pending.length} waiting` : null}
        summary={[`${total} ${total === 1 ? 'pose' : 'poses'}`, list.favorites.length ? `${list.favorites.length} ${list.favorites.length === 1 ? 'favorite' : 'favorites'}` : null, list.is_locked ? 'locked' : null].filter(Boolean).join(' · ')}>
        <div role="tablist" aria-label="Shot list" className={`flex flex-wrap ${phone ? 'px-4 mt-1' : 'px-5'}`} style={{ borderBottom: '1px solid var(--border)' }}>
          {tabs.map(t => {
            const active = tab === t.key
            return (
              <button key={t.key} type="button" role="tab" aria-selected={active} onClick={() => setTab(t.key)} data-testid={`shot-list-tab-${t.key}`}
                className={`inline-flex items-center gap-1.5 text-[13px] ${phone ? 'mr-4' : 'mr-5'}`}
                style={{ height: 42, background: 'none', border: 'none', borderBottom: `2px solid ${active ? 'var(--accent)' : 'transparent'}`, color: active ? 'var(--text)' : 'var(--text-secondary)', fontWeight: active ? 600 : 500, cursor: 'pointer' }}>
                {t.label}
                {/* Phones: the waiting number in amber stands in for the count, so the tabs fit on one line. */}
                {phone && t.waiting > 0
                  ? <span className="text-[11px] font-bold rounded-full px-1.5" style={{ background: 'var(--fill-amber, #fef3c7)', color: 'var(--ink-amber, #92400e)' }} aria-label={`${t.waiting} waiting`}>{t.waiting}</span>
                  : <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>{t.count}</span>}
                {!phone && t.waiting > 0 && <span className="text-[11px] font-bold rounded-full px-1.5" style={{ background: 'var(--fill-amber, #fef3c7)', color: 'var(--ink-amber, #92400e)' }}>{t.waiting} waiting</span>}
              </button>
            )
          })}
        </div>

        {tab === 'poses' && (
          <>
            {pending.length > 0 && (
              <button type="button" onClick={() => setTab('clients')} className="w-full flex items-center gap-2 px-5 py-2.5 text-sm text-left"
                style={{ background: 'rgba(245, 158, 11, 0.08)', border: 'none', borderBottom: '1px solid var(--border)', color: 'var(--text)', cursor: 'pointer' }}>
                <Clock size={14} style={{ color: 'var(--ink-amber, #b45309)' }} />
                <span className="flex-1">{pending.length === 1 ? '1 photo from a client is' : `${pending.length} photos from clients are`} waiting for your approval</span>
                <span className="text-xs font-semibold" style={{ color: 'var(--accent-ink, var(--accent))' }}>Review</span>
              </button>
            )}
            {renderGroups(poseGroups)}
          </>
        )}

        {tab === 'clients' && (
          <>
            {approvalsEl}
            {clientItems.length > 0
              ? renderGroups([{ id: 'clients', title: 'From clients', clients: true, items: clientItems }])
              : !pending.length && (
                <p className="px-5 py-6 text-sm text-center" style={{ color: 'var(--text-muted)', margin: 0 }}>
                  {list.allow_uploads ? 'Nothing from clients yet. Their own reference photos show up here.' : 'Clients can’t add photos. Turn it on in Settings.'}
                </p>
              )}
          </>
        )}

        {tab === 'comments' && (
          <ShotListInbox list={list} items={[...pending, ...groups.flatMap(g => g.items)]} nameOf={poseName}
            previewOf={item => ({ url: previewUrls[previewId(item)], failed: previewFailed[previewId(item)] })}
            onChangeComments={comments => setList(l => ({ ...l, comments }))}
            onOpenPose={item => setOpenId(item.id)} onToast={onToast} />
        )}

        {overlaysEl}
      </SectionCard>
    )
  }

  if (newUi) return renderNewUi()

  return (
    <SectionCard title="Shot List"
      summary={[`${total} ${total === 1 ? 'pose' : 'poses'}`, clientCount ? `${clientCount} from clients` : null, pending.length ? `${pending.length} waiting for approval` : null, list.is_active ? null : 'link off'].filter(Boolean).join(' · ')}
      action={(
        <div className="flex items-center gap-1">
          <button onClick={() => setPicker({ sectionId: null })} disabled={busy}
            className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg font-medium"
            style={{ background: '#6366f1', color: '#fff', border: 'none', cursor: 'pointer' }}>
            <Plus size={12} />Add poses
          </button>
          <PortalMenu
            trigger={<MoreVertical size={16} />}
            triggerLabel="Shot list actions"
            triggerClassName="flex items-center justify-center rounded-lg"
            triggerStyle={menuTriggerStyle}
            items={[
              { label: 'Add section', icon: <ListPlus size={13} />, onClick: () => setSectionDialog({ mode: 'new' }) },
              { label: 'Email to clients', icon: <Mail size={13} />, onClick: openSend },
              { label: 'Download PDF', icon: <FileDown size={13} />, onClick: () => setShowPdf(true) },
              { label: 'Settings', icon: <Settings size={13} />, onClick: openSettings },
              { type: 'divider' },
              { label: 'Delete shot list', icon: <Trash2 size={13} />, onClick: () => setConfirm({ kind: 'list' }), danger: true },
            ]}
          />
        </div>
      )}>
      {/* Counts and status on the left; the client link on the right. */}
      <div className="px-5 py-3 flex flex-wrap items-center gap-x-3 gap-y-2" style={{ borderBottom: '1px solid var(--border)' }}>
        {(total > 0 || clientCount > 0) && (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }} data-testid="shot-list-summary">
          {total} {total === 1 ? 'pose' : 'poses'}
          {sectionCount > 0 && ` · ${sectionCount} ${sectionCount === 1 ? 'section' : 'sections'}`}
          {clientCount > 0 && ` · ${clientCount} from clients`}
        </p>
        )}
        {(list.favorites.length > 0 || list.comments.length > 0) && (
          <span className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }} data-testid="shot-list-activity">
            {list.favorites.length > 0 && <span className="flex items-center gap-1"><Heart size={11} fill="var(--ink-rose, #f43f5e)" style={{ color: 'var(--ink-rose, #f43f5e)' }} />{list.favorites.length} {list.favorites.length === 1 ? 'favorite' : 'favorites'}</span>}
            {list.comments.length > 0 && <span className="flex items-center gap-1"><MessageCircle size={11} />{list.comments.length} {list.comments.length === 1 ? 'comment' : 'comments'}</span>}
          </span>
        )}
        {list.is_locked && (
          <span className="flex items-center gap-1 text-xs" style={{ color: 'var(--text-muted)' }}><Lock size={11} />Locked</span>
        )}
        {list.is_active ? (
          <div className="flex items-center gap-1.5 ml-auto">
            <span className="text-xs mr-1" style={{ color: 'var(--text-muted)' }}>Client link</span>
            <button type="button" onClick={handleCopyLink} data-testid="shot-list-copy-link"
              className="text-xs px-2.5 py-1.5 rounded-lg"
              style={{ background: copied ? 'rgba(var(--tint-green, 16,185,129),0.1)' : 'var(--surface-raised)', border: 'none', cursor: 'pointer', color: copied ? 'var(--ink-green, #10b981)' : 'var(--text-muted)', transition: 'all 0.15s' }}>
              {copied ? '✓ Copied' : 'Copy link'}
            </button>
            <a href={shareUrl} target="_blank" rel="noopener noreferrer" data-testid="shot-list-open-link"
              onClick={e => { if (gated) { e.preventDefault(); askPin(() => window.open(shareUrl, '_blank', 'noopener')) } }}
              className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg"
              style={{ background: 'var(--surface-raised)', color: 'var(--text-muted)', textDecoration: 'none' }}>
              <ExternalLink size={11} />Open
            </a>
            {list.require_access_code && list.access_code && (
              <>
                <span className="text-xs ml-2 mr-1 flex items-center gap-1" style={{ color: 'var(--text-muted)' }}><Lock size={11} />Code</span>
                <button type="button" onClick={handleCopyCode} data-testid="shot-list-copy-code" title="Copy the access code"
                  className="text-xs px-2.5 py-1.5 rounded-lg"
                  style={{ background: codeCopied ? 'rgba(var(--tint-green, 16,185,129),0.1)' : 'var(--surface-raised)', border: 'none', cursor: 'pointer', color: codeCopied ? 'var(--ink-green, #10b981)' : 'var(--text)', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', letterSpacing: '0.06em', transition: 'all 0.15s' }}>
                  {codeCopied ? '✓ Copied' : codeText}
                </button>
              </>
            )}
          </div>
        ) : (
          <span className="flex items-center gap-1 text-xs ml-auto" style={{ color: 'var(--text-muted)' }}>
            <LinkIcon size={11} />Link off (turn it on in Settings)
          </span>
        )}
      </div>

      {approvalsEl}

      {renderGroups(groups)}

      {(list.allow_comments || listComments.length > 0) && (
        <div className="px-5 py-4 space-y-3" style={{ borderTop: '1px solid var(--border)' }}>
          <p className="text-sm font-semibold flex items-center gap-1.5" style={{ color: 'var(--text)' }}>
            <MessageCircle size={14} />Comments on the whole list
            <span className="font-normal text-xs" style={{ color: 'var(--text-muted)' }}>{listComments.length}</span>
          </p>
          <ShotListComments listId={list.id} comments={listComments} allComments={list.comments}
            onChange={comments => setList(l => ({ ...l, comments }))} onToast={onToast}
            testId="shot-list-list-comments" placeholder="Write to everyone on the list…"
            emptyText={list.allow_comments ? 'Nothing yet. Comments on a single pose are in its details (click the pose).' : 'Comments are turned off in Settings.'} />
        </div>
      )}

      {overlaysEl}
    </SectionCard>
  )

}
