import FromSession from '../components/people/FromSession.jsx'
import { useState, useEffect, useRef } from 'react'
import BottomSheet from '../components/layout/BottomSheet.jsx'
import { useScrollLock } from '../hooks/useScrollLock.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useNewUi } from '../hooks/useNewUi.js'
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom'
import {ArrowLeft, BarChart2, Check, ChevronLeft, ChevronRight, Copy, Download, Droplets, ExternalLink, ImageIcon, LayoutGrid, LayoutDashboard, Link as LinkIcon, Lock, LockOpen, Mail, Megaphone, MoreVertical, Pencil, Plus, QrCode, Settings, SlidersHorizontal, Trash2, Upload, Users, X} from 'lucide-react'
import PortalMenu from '../components/ui/PortalMenu.jsx'
import RenameModal from '../components/ui/RenameModal.jsx'
import { getGallery, updateGallery, getFolderAncestors, buildGalleryCrumbs, queueZipAsPhotographer, shouldQueueZip } from '../utils/galleryApi.js'
import { getImages, deleteImage, saveImageOrder, updateImageName, replaceImageFiles, setImagesAllowDownloads } from '../utils/imageApi.js'
import { getBookmarkedImageIds } from '../utils/bookmarkApi.js'
import { deleteFromR2, uploadToR2, buildOriginalKey, buildPreviewKey, buildWebKey } from '../utils/r2.js'
import { deleteFiles, photoFileKeys } from '../utils/fileCleanup.js'
import { supabase } from '../supabaseClient.js'
import { useImageUpload } from '../hooks/useImageUpload.js'
import { usePreviewUrls } from '../hooks/usePreviewUrls.js'
import { rewatermarkImages, NO_WATERMARK } from '../utils/rewatermark.js'
import { usePageDrop } from '../hooks/usePageDrop.js'
import ImageUploader from '../components/images/ImageUploader.jsx'
import ImageGrid from '../components/images/ImageGrid.jsx'
import UploadProgress from '../components/images/UploadProgress.jsx'
import BulkActionBar from '../components/images/BulkActionBar.jsx'
import SortDropdown, { sortImages } from '../components/images/SortDropdown.jsx'
import Button from '../components/ui/Button.jsx'
import ConfirmDialog from '../components/ui/ConfirmDialog.jsx'
import Badge from '../components/ui/Badge.jsx'
import Toast from '../components/ui/Toast.jsx'
import { UnlockBar, LockedGalleryScreen } from '../components/poses/PoseUnlock.jsx'
import { formatDate } from '../utils/formatters.js'
import CoverPickerModal from '../components/galleries/CoverPickerModal.jsx'
import QuickEditGalleryModal from '../components/galleries/QuickEditGalleryModal.jsx'
import ShareButton from '../components/galleries/ShareButton.jsx'
import { darkTwin, getActiveWatermark, getWatermarkUrl, getWatermarks } from '../utils/watermarkApi.js'
import { getSets, createSet, updateSet, deleteSet, saveSetOrder, moveImageToSet, moveImagesToSet } from '../utils/gallerySetApi.js'
import PageBreadcrumb from '../components/ui/PageBreadcrumb.jsx'
import { poseUnlockHeaders } from '../utils/poseUnlockStore.js'

export default function GalleryDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const [gallery, setGallery] = useState(null)
  const [lockedGate, setLockedGate] = useState(null)   // set while the gallery is locked and hidden
  const [folderAncestors, setFolderAncestors] = useState([])
  const [images, setImages] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [toast, setToast] = useState(null)
  useDocumentTitle(gallery?.title)
  const [photographerId, setPhotographerId] = useState(null)
  const [selectedIds, setSelectedIds] = useState(new Set())
  const [sortBy, setSortBy] = useState('custom')
  const [savingOrder, setSavingOrder] = useState(false)
  const [coverId, setCoverId] = useState(null)
  const [activeWatermark, setActiveWatermark] = useState(null)
  const [showCoverPicker, setShowCoverPicker] = useState(false)
  const [showQuickEdit, setShowQuickEdit] = useState(false)
  const [coverPickerImage, setCoverPickerImage] = useState(null)
  const [lightboxImage, setLightboxImage] = useState(null)
  const [lightboxIndex, setLightboxIndex] = useState(null)
  const lightboxTouchStartX = useRef(null)
  const lightboxTouchStartY = useRef(null)
  const lightboxWheelLock = useRef(false)
  const [sets, setSets] = useState([])
  const [activeSetId, setActiveSetId] = useState(null)
  const [showAddSet, setShowAddSet] = useState(false)
  const [newSetName, setNewSetName] = useState('')
  const [editingSet, setEditingSet] = useState(null)
  const [editSetName, setEditSetName] = useState('')
  const [confirmDeleteSetId, setConfirmDeleteSetId] = useState(null)
  const [dragSetId, setDragSetId] = useState(null)
  const [dragOverSetId, setDragOverSetId] = useState(null)
  const [showWatermark, setShowWatermark] = useState(false)
  const [watermarkTarget, setWatermarkTarget] = useState(null)
  const [watermarks, setWatermarks] = useState([])
  const [selectedWatermarkId, setSelectedWatermarkId] = useState(null)
  const [watermarking, setWatermarking] = useState(false)
  const [watermarkProgress, setWatermarkProgress] = useState({ current: 0, total: 0 })
  const [cacheBusts, setCacheBusts] = useState({})
  const [bookmarkedImageIds, setBookmarkedImageIds] = useState(new Set())

  function handleBookmarkImage(imageId) {
    setBookmarkedImageIds(prev => new Set(prev).add(imageId))
  }
  function handleUnbookmarkImage(imageId) {
    setBookmarkedImageIds(prev => {
      const next = new Set(prev)
      next.delete(imageId)
      return next
    })
  }
  const [viewSize, setViewSize] = useState('small')
  const [showFilename, setShowFilename] = useState(false)
  const [showGridMenu, setShowGridMenu] = useState(false)
  const [showGalleryFilters, setShowGalleryFilters] = useState(false)
  const [galleryFiltersSubScreen, setGalleryFiltersSubScreen] = useState(null)
  const [showActionSheet, setShowActionSheet] = useState(false)
  const [sheetVisible, setSheetVisible] = useState(false)
  const sheetTouchStartY = useRef(null)
  const [downloadingZip, setDownloadingZip] = useState(false)
  const [zipProgress, setZipProgress] = useState(null)  // { current, total, hires }

  function openSheet() { setShowActionSheet(true) }
  function closeSheet() { setShowActionSheet(false) }
  const [shareModal, setShareModal] = useState(null)

  const newUi = useNewUi()
  const [confirmDelete, setConfirmDelete] = useState(false) // the selected photos
  const anyModalOpen = showWatermark || showCoverPicker || showQuickEdit || showActionSheet || !!confirmDeleteSetId || lightboxIndex !== null
  useScrollLock(anyModalOpen)

  const activeSetImages = activeSetId ? images.filter(i => i.set_id === activeSetId) : images
  // A view-only set: its photos can't be switched on one by one (a photo
  // downloads only if its set allows it too), so those switches are hidden.
  const activeSetDownloadsOff = sets.find(s => s.id === activeSetId)?.allow_downloads === false
  const hasImages = images.length > 0
  const hasSetImages = activeSetImages.length > 0
  const { previewUrls, setPreviewUrls } = usePreviewUrls(images)

  const { uploadFiles, uploadItems, isUploading, storageError, reset: resetUpload } = useImageUpload({
    galleryId: id,
    photographerId,
    watermark: activeWatermark,
    setId: activeSetId,
    onComplete: async () => {
      const fresh = await getImages(id)
      setImages(fresh)
      resetUpload()
    },
  })

  const isDragOver = usePageDrop(uploadFiles, hasSetImages)

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => setPhotographerId(user?.id))
    load()
    loadWatermarks()
    getBookmarkedImageIds().then(setBookmarkedImageIds).catch(() => {})
  }, [id])

  async function loadWatermarks() {
    try {
      const wms = await getWatermarks()
      setWatermarks(wms)
    } catch (err) {
      console.warn('Could not load watermarks:', err)
    }
  }

  async function loadWatermarkForGallery(gallery) {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const workerUrl = import.meta.env.VITE_R2_WORKER_URL

      // Use gallery-specific watermark if set, otherwise fall back to active watermark
      let wm = null
      if (gallery.no_watermark) {
        // v1.7.0 (146): this gallery's photos go up without a watermark.
        setActiveWatermark(null)
        return
      }
      if (gallery.watermark_id) {
        const { data } = await supabase
          .from('watermarks')
          .select('*')
          .eq('id', gallery.watermark_id)
          .single()
        wm = data
      } else {
        wm = await getActiveWatermark()
      }

      if (wm) {
        const url = `${workerUrl}/watermark/${encodeURIComponent(wm.r2_key)}?token=${session.access_token}`
        // Include id so useImageUpload can save it to gallery_images.watermark_id
        const dark = darkTwin(wm.r2_key)
        const darkUrl = dark && `${workerUrl}/watermark/${encodeURIComponent(dark)}?token=${session.access_token}`
        setActiveWatermark({ id: wm.id, url, darkUrl, opacity: wm.opacity, position: wm.position, scale: wm.scale ?? 0.15 })
      }
    } catch (err) {
      console.warn('Could not load watermark:', err)
    }
  }

  async function load() {
    try {
      setLoading(true)
      const [g, imgs, setsData] = await Promise.all([getGallery(id), getImages(id), getSets(id)])
      setLockedGate(null)
      setGallery(g)
      // Folder context: use what was relayed via navigation state if present
      // (e.g. coming back from Settings/Activity), otherwise fetch fresh from
      // the gallery's folder_id. This keeps the breadcrumb correct even on a
      // direct link or hard refresh, where no state would be relayed.
      if (location.state?.folderAncestors) {
        setFolderAncestors(location.state.folderAncestors)
      } else {
        getFolderAncestors(g.folder_id).then(setFolderAncestors).catch(() => setFolderAncestors([]))
      }
      setImages(imgs)
      setCoverId(g.cover_image_id || null)
      setSets(setsData)
      if (setsData.length > 0 && !activeSetId) setActiveSetId(setsData[0].id)
      loadWatermarkForGallery(g)
    } catch (err) {
      if (err?.code === 'gallery_locked') setLockedGate(err.gallery)
      else setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  // v1.7.0 (145): downloads on/off for a set, or for some photos. Clients
  // can still view and favorite them; the image server refuses downloads.
  async function handleSetDownloads(set, allow) {
    try {
      const updated = await updateSet(set.id, { allow_downloads: allow })
      setSets(prev => prev.map(s => s.id === set.id ? { ...s, ...updated } : s))
      setToast({ message: allow ? `Downloads on for "${set.name}"` : `Downloads off for "${set.name}"`, type: 'success' })
    } catch {
      setToast({ message: 'Failed to update downloads', type: 'error' })
    }
  }

  async function handleImagesDownloads(imageIds, allow) {
    if (!imageIds.length) return
    try {
      await setImagesAllowDownloads(imageIds, allow)
      const ids = new Set(imageIds)
      setImages(prev => prev.map(i => ids.has(i.id) ? { ...i, allow_downloads: allow } : i))
      const n = imageIds.length
      setToast({ message: `Downloads ${allow ? 'on' : 'off'} for ${n} photo${n !== 1 ? 's' : ''}`, type: 'success' })
    } catch {
      setToast({ message: 'Failed to update downloads', type: 'error' })
    }
  }

  function handleSetDragStart(e, setId) {
    setDragSetId(setId)
    e.dataTransfer.effectAllowed = 'move'
  }

  function handleSetDragOver(e, setId) {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    setDragOverSetId(setId)
  }

  async function handleSetDrop(e, targetSetId) {
    e.preventDefault()
    if (!dragSetId || dragSetId === targetSetId) { setDragSetId(null); setDragOverSetId(null); return }
    const newOrder = [...sets]
    const fromIdx = newOrder.findIndex(s => s.id === dragSetId)
    const toIdx = newOrder.findIndex(s => s.id === targetSetId)
    const [moved] = newOrder.splice(fromIdx, 1)
    newOrder.splice(toIdx, 0, moved)
    setSets(newOrder)
    setDragSetId(null)
    setDragOverSetId(null)
    try { await saveSetOrder(newOrder.map(s => s.id)) } catch { /* silent */ }
  }

  async function handleAddSet() {
    if (!newSetName.trim()) return
    try {
      const s = await createSet(id, newSetName.trim())
      setSets(prev => [...prev, s])
      setActiveSetId(s.id)
      setNewSetName('')
      setShowAddSet(false)
    } catch (err) {
      console.error(err)
    }
  }

  async function handleUpdateSet(setId, name) {
    if (!name.trim()) return
    try {
      const updated = await updateSet(setId, { name: name.trim() })
      setSets(prev => prev.map(s => s.id === setId ? updated : s))
      setEditingSet(null)
    } catch (err) {
      console.error(err)
    }
  }

  async function handleDeleteSet(setId) {
    try {
      // Delete all images in this set first
      const imagesToDelete = images.filter(i => i.set_id === setId)
      const fileKeys = []
      await Promise.all(imagesToDelete.map(async img => {
        try {
          await deleteImage(img.id)
          fileKeys.push(...photoFileKeys(img))
        } catch (err) {
          console.warn('Failed to delete image', img.id, err)
        }
      }))
      await deleteFiles(fileKeys)
      // Remove images from state
      setImages(prev => prev.filter(i => i.set_id !== setId))
      // Delete the set
      await deleteSet(setId)
      setSets(prev => {
        const next = prev.filter(s => s.id !== setId)
        if (activeSetId === setId && next.length > 0) setActiveSetId(next[0].id)
        return next
      })
      setConfirmDeleteSetId(null)
      setToast({ message: `Set and ${imagesToDelete.length} image${imagesToDelete.length !== 1 ? 's' : ''} deleted`, type: 'success' })
    } catch (err) {
      console.error(err)
      setToast({ message: 'Failed to delete set', type: 'error' })
    }
  }

  async function handleMoveImage(imageId, targetSetId) {
    try {
      await moveImageToSet(imageId, targetSetId)
      setImages(prev => prev.map(i => i.id === imageId ? { ...i, set_id: targetSetId } : i))
      setToast({ message: 'Image moved', type: 'success' })
    } catch {
      setToast({ message: 'Failed to move image', type: 'error' })
    }
  }

  async function handleMoveSelected(targetSetId) {
    const toMove = [...selectedIds]
    try {
      await moveImagesToSet(toMove, targetSetId)
      setImages(prev => prev.map(i => selectedIds.has(i.id) ? { ...i, set_id: targetSetId } : i))
      setSelectedIds(new Set())
      setToast({ message: `${toMove.length} images moved`, type: 'success' })
    } catch {
      setToast({ message: 'Failed to move images', type: 'error' })
    }
  }

  async function handleDownloadImage(image, hires) {
    const { data: { session } } = await supabase.auth.getSession()
    const token = session?.access_token
    const workerUrl = import.meta.env.VITE_R2_WORKER_URL
    try {
      const params = new URLSearchParams({ size: hires ? 'hires' : 'web' })
      if (!hires && image.watermark_id) params.set('watermark_id', image.watermark_id)
      // Lets the Worker serve the pre-generated web-size JPEG directly
      // (fast path) instead of falling back to re-decoding the full-res
      // original via WASM on every single download -- matches the bulk
      // multi-select download loop further down in this file, which
      // already does this correctly.
      if (!hires && image.web_r2_key) params.set('web_key', encodeURIComponent(image.web_r2_key))
      const resp = await fetch(
        `${workerUrl}/download/${encodeURIComponent(image.original_r2_key)}?${params}`,
        { headers: { Authorization: `Bearer ${token}`, ...poseUnlockHeaders() } }
      )
      if (!resp.ok) {
        let detail = ''
        try { detail = (await resp.json())?.error || '' } catch { /* response wasn't JSON */ }
        throw new Error(detail || `Download failed (${resp.status})`)
      }
      const blob = await resp.blob()
      const objectUrl = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = objectUrl
      link.download = hires ? image.file_name : image.file_name.replace(/\.[^.]+$/, '_web.jpg')
      document.body.appendChild(link); link.click()
      document.body.removeChild(link); URL.revokeObjectURL(objectUrl)
    } catch (err) {
      setToast({ message: 'Download failed: ' + err.message, type: 'error' })
    }
  }

  async function doPhotographerZipDownload(selected, hires) {
    const total = selected.length
    const keys = selected.map(i => i.original_r2_key)
    const names = selected.map(i => hires ? i.file_name : i.file_name.replace(/\.[^.]+$/, '_web.jpg'))
    const size = hires ? 'hires' : 'web'

    // Downloads above the sync threshold (25 images AND 250MB, whichever
    // hits first) queue an async job instead of processing inline --
    // same threshold as the client-facing gallery view, see clientApi.js.
    // v1.5.8: extended from hi-res-only to cover web-size too, measured
    // against the same original file sizes either way.
    const estimatedTotalBytes = selected.reduce((sum, i) => sum + (i.file_size || 0), 0)
    if (shouldQueueZip(total, estimatedTotalBytes)) {
      setDownloadingZip(true)
      setZipProgress({ queued: true, hires })
      try {
        await queueZipAsPhotographer(id, keys, names, size)
      } catch (err) {
        console.error(err)
      } finally {
        await new Promise(r => setTimeout(r, 3000))
        setDownloadingZip(false); setZipProgress(null)
      }
      return
    }

    setDownloadingZip(true)
    setZipProgress({ current: 0, total, hires })
    try {

      if (hires) {
        // Hires: worker handles it — raw originals, no processing
        const { data: { session } } = await supabase.auth.getSession()
        const token = session.access_token
        const workerUrl = import.meta.env.VITE_R2_WORKER_URL
        const resp = await fetch(`${workerUrl}/download-zip`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...poseUnlockHeaders() },
          body: JSON.stringify({ galleryId: id, imageKeys: keys, fileNames: names, size: 'hires' }),
        })
        if (!resp.ok) throw new Error('ZIP failed')
        const blob = await resp.blob()
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a'); a.href = url
        a.download = `${gallery.title.replace(/[^a-z0-9]/gi, '_')}.zip`
        document.body.appendChild(a); a.click()
        document.body.removeChild(a); URL.revokeObjectURL(url)
      } else {
        // Web size: worker resizes + watermarks server-side (size=web,
        // same pipeline the single-image web-size download uses) -- we
        // just collect the finished bytes into a ZIP. No client-side
        // image processing needed anymore.
        const { default: JSZip } = await import('jszip')
        const zip = new JSZip()
        const { data: { session } } = await supabase.auth.getSession()
        const token = session.access_token
        const workerUrl = import.meta.env.VITE_R2_WORKER_URL

        // Worker allows 100 req/min/IP on /download/ -- 650ms between
        // requests keeps a full batch at ~92/min, under the limit with
        // margin. Same pacing/retry constants as the client-facing ZIP
        // loop in clientApi.js, kept consistent on purpose.
        const DOWNLOAD_PACE_MS = 650
        const MAX_429_RETRIES = 3
        let lastRequestAt = 0

        for (let i = 0; i < selected.length; i++) {
          const img = selected[i]
          const fileName = names[i]
          try {
            const params = new URLSearchParams({ size: 'web' })
            if (img.watermark_id) params.set('watermark_id', img.watermark_id)
            if (img.web_r2_key) params.set('web_key', encodeURIComponent(img.web_r2_key))
            const url = `${workerUrl}/download/${encodeURIComponent(img.original_r2_key)}?${params}`

            let resp
            for (let attempt = 0; attempt <= MAX_429_RETRIES; attempt++) {
              const waitMs = lastRequestAt + DOWNLOAD_PACE_MS - Date.now()
              if (waitMs > 0) await new Promise(r => setTimeout(r, waitMs))
              lastRequestAt = Date.now()

              resp = await fetch(url, { headers: { Authorization: `Bearer ${token}`, ...poseUnlockHeaders() } })
              if (resp.status !== 429) break
              if (attempt === MAX_429_RETRIES) break

              const retryAfterSec = parseInt(resp.headers.get('Retry-After'), 10)
              const backoffMs = Number.isFinite(retryAfterSec) ? retryAfterSec * 1000 : 5000
              await new Promise(r => setTimeout(r, backoffMs))
            }
            if (!resp.ok) continue

            const blob = await resp.blob()
            zip.file(fileName, blob)
          } catch (err) { console.error('Failed to fetch', fileName, err) }
          setZipProgress(prev => ({ ...prev, current: i + 1 }))
        }

        const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'STORE' })
        const url = URL.createObjectURL(zipBlob)
        const a = document.createElement('a'); a.href = url
        a.download = `${gallery.title.replace(/[^a-z0-9]/gi, '_')}.zip`
        document.body.appendChild(a); a.click()
        document.body.removeChild(a); URL.revokeObjectURL(url)
      }

      setZipProgress(prev => ({ ...prev, current: total }))
      await new Promise(r => setTimeout(r, 1200))
    } catch (err) {
      setToast({ message: 'ZIP download failed: ' + err.message, type: 'error' })
    } finally {
      setDownloadingZip(false); setZipProgress(null)
    }
  }

  async function handleSetAsCover(image) {
    // Open CoverPickerModal pre-seeded with this image for focal point selection
    setCoverPickerImage(image)
    setShowCoverPicker(true)
  }

  async function handleRename(imageId, newName) {
    try {
      const updated = await updateImageName(imageId, newName)
      setImages(prev => prev.map(i => i.id === imageId ? { ...i, file_name: updated.file_name } : i))
      setToast({ message: 'Renamed', type: 'success' })
    } catch {
      setToast({ message: 'Rename failed', type: 'error' })
    }
  }

  // v1.7.1: the new photo gets all three files (original, preview, web-size)
  // under a new name. The old ones are only removed once the photo's row
  // points at the new ones, so a failed replace leaves the photo as it was.
  async function handleReplace(image, file) {
    let token = null
    let newKeys = []
    try {
      const { data: { session } } = await supabase.auth.getSession()
      token = session.access_token
      const ext = file.name.split('.').pop().toLowerCase()
      const newImageId = crypto.randomUUID()
      const originalKey = buildOriginalKey(photographerId, id, newImageId, ext)
      const previewKey = buildPreviewKey(photographerId, id, newImageId)
      const webKey = buildWebKey(photographerId, id, newImageId)

      setToast({ message: 'Uploading replacement…', type: 'success' })

      // Preview and web-size copy with the gallery's current watermark
      const { generatePreview, generateWebJpeg, getImageDimensions } = await import('../utils/imageProcessor.js')
      const [previewBlob, webBlob, { width, height }] = await Promise.all([
        generatePreview(file, activeWatermark),
        generateWebJpeg(file, activeWatermark),
        getImageDimensions(file),
      ])

      newKeys = [originalKey, previewKey, webKey]
      await Promise.all([
        uploadToR2({ file, key: originalKey, token }),
        uploadToR2({ file: new File([previewBlob], `${newImageId}.webp`, { type: 'image/webp' }), key: previewKey, token }),
        uploadToR2({ file: new File([webBlob], `${newImageId}.jpg`, { type: 'image/jpeg' }), key: webKey, token }),
      ])

      // The photo keeps its name; only the extension follows the new file.
      const oldExt = (image.file_name.split('.').pop() || '').toLowerCase()
      const fileName = oldExt === ext ? image.file_name : image.file_name.replace(/\.[^.]+$/, '') + '.' + ext

      const updated = await replaceImageFiles(image.id, {
        file_name: fileName,
        original_r2_key: originalKey,
        preview_r2_key: previewKey,
        web_r2_key: webKey,
        file_size: file.size,
        preview_size: previewBlob.size,
        web_size: webBlob.size,
        file_type: file.type || 'application/octet-stream',
        width,
        height,
        watermark_id: activeWatermark ? activeWatermark.id : null,
      })
      newKeys = []
      setImages(prev => prev.map(i => i.id === image.id ? { ...i, ...updated } : i))
      setCacheBusts(prev => ({ ...prev, [image.id]: Date.now() }))
      setToast({ message: 'Photo replaced', type: 'success' })

      const oldKeys = [image.original_r2_key, image.preview_r2_key, image.web_r2_key].filter(Boolean)
      await Promise.allSettled(oldKeys.map(key => deleteFromR2({ key, token })))
    } catch (err) {
      // Remove whatever was uploaded for a replacement that didn't finish.
      await Promise.allSettled(newKeys.map(key => deleteFromR2({ key, token })))
      setToast({ message: 'Replace failed: ' + err.message, type: 'error' })
    }
  }

  function handleOpenWatermark(image = null) {
    setWatermarkTarget(image)
    setSelectedWatermarkId(watermarks[0]?.id || NO_WATERMARK)
    setShowWatermark(true)
  }

  // NO_WATERMARK in the dialog's list: take the watermark off.
  async function handleWatermark() {
    const none = selectedWatermarkId === NO_WATERMARK
    const wm = none ? null : watermarks.find(w => w.id === selectedWatermarkId)
    if (!none && !wm) return
    const targets = watermarkTarget === 'bulk'
      ? images.filter(i => selectedIds.has(i.id))
      : watermarkTarget
      ? [watermarkTarget]
      : images.filter(i => i.set_id === activeSetId)
    setWatermarking(true)
    setWatermarkProgress({ current: 0, total: targets.length })
    try {
      const { updated, failed } = await rewatermarkImages({
        images: targets,
        watermark: wm,
        onProgress: (current, total) => setWatermarkProgress({ current, total }),
        onImageDone: (img, { watermarkId, updatedAt, previewBlob }) => {
          setImages(prev => prev.map(i => i.id === img.id ? { ...i, watermark_id: watermarkId, updated_at: updatedAt } : i))
          setCacheBusts(prev => ({ ...prev, [img.id]: Date.now() }))
          const newBlobUrl = URL.createObjectURL(previewBlob)
          setPreviewUrls(prev => {
            if (prev[img.id]?.startsWith('blob:')) URL.revokeObjectURL(prev[img.id])
            return { ...prev, [img.id]: newBlobUrl }
          })
        },
      })
      setShowWatermark(false)
      const what = none ? 'Watermark removed from' : 'Watermark applied to'
      setToast(failed
        ? { message: `${what} ${updated} of ${targets.length} images; ${failed} failed`, type: 'error' }
        : { message: `${what} ${updated} image${updated !== 1 ? 's' : ''}`, type: 'success' })
    } catch (err) {
      setToast({ message: 'Watermark failed: ' + err.message, type: 'error' })
    } finally {
      setWatermarking(false)
    }
  }

  async function handleSortChange(newSort) {
    setSortBy(newSort)
    const sorted = sortImages(images, newSort)
    setImages(sorted)
    setSavingOrder(true)
    try {
      await saveImageOrder(sorted.map(i => i.id))
      setToast({ message: 'Image order saved', type: 'success' })
    } catch {
      setToast({ message: 'Failed to save order', type: 'error' })
    } finally {
      setSavingOrder(false)
    }
  }

  // Drag-to-reorder handler called by ImageGrid with the full reordered array
  async function handleImageReorder(reorderedSetImages) {
    // Merge reordered set images back into the full images array,
    // preserving images from other sets in their original positions
    const otherImages = images.filter(i => i.set_id !== activeSetId)
    const merged = [...otherImages, ...reorderedSetImages]
    setImages(merged)
    setSavingOrder(true)
    try {
      await saveImageOrder(reorderedSetImages.map(i => i.id))
    } catch {
      setToast({ message: 'Failed to save order', type: 'error' })
    } finally {
      setSavingOrder(false)
    }
  }

  async function handleSetCover(image, focusX = 0.5, focusY = 0.5, focusOnly = false) {
    try {
      if (focusOnly) {
        await updateGallery(id, { cover_focus_x: focusX, cover_focus_y: focusY })
      } else {
        await updateGallery(id, { cover_image_id: image.id, cover_r2_key: image.preview_r2_key, cover_focus_x: focusX, cover_focus_y: focusY })
        setCoverId(image.id)
      }
      // Keep local gallery state in sync so the modal re-opens with the correct focal point
      setGallery(prev => ({
        ...prev,
        cover_focus_x: focusX,
        cover_focus_y: focusY,
        ...(focusOnly ? {} : { cover_image_id: image.id, cover_r2_key: image.preview_r2_key }),
      }))
      setToast({ message: 'Cover updated', type: 'success' })
    } catch {
      setToast({ message: 'Failed to set cover', type: 'error' })
    }
  }

  async function handleCoverUpload(file, focusX = 0.5, focusY = 0.5) {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const ext = file.name.split('.').pop().toLowerCase()
      const key = `photographers/${photographerId}/galleries/${id}/preview/cover-${crypto.randomUUID()}.${ext}`
      const formData = new FormData()
      formData.append('file', file)
      formData.append('key', key)
      const resp = await fetch(`${import.meta.env.VITE_R2_WORKER_URL}/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}` },
        body: formData,
      })
      if (!resp.ok) throw new Error('Upload failed')
      await updateGallery(id, { cover_r2_key: key, cover_image_id: null, cover_focus_x: focusX, cover_focus_y: focusY })
      setCoverId(null)
      // Keep local gallery state in sync so the modal re-opens with the correct focal point
      setGallery(prev => ({
        ...prev,
        cover_r2_key: key,
        cover_image_id: null,
        cover_focus_x: focusX,
        cover_focus_y: focusY,
      }))
      setToast({ message: 'Cover image uploaded', type: 'success' })
    } catch {
      setToast({ message: 'Failed to upload cover', type: 'error' })
    }
  }

  function handleSelect(imageId) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      next.has(imageId) ? next.delete(imageId) : next.add(imageId)
      return next
    })
  }

  function handleSelectAll() { setSelectedIds(new Set(images.map(i => i.id))) }
  function handleClearSelection() { setSelectedIds(new Set()) }

  // New UI. One switch for all selected photos: as soon as one of them has
  // downloads off it reads "Allow", so a mix always ends up the same.
  const picked = [...selectedIds]
  const anyOff = images.some(i => selectedIds.has(i.id) && i.allow_downloads === false)
  const moreActions = [
    { key: 'collage', label: 'Make a collage', icon: LayoutDashboard, onClick: () => navigate(`/tools/collage/${crypto.randomUUID()}`, { state: { isNew: true, photos: picked } }) },
    { key: 'ad', label: 'Make an ad', icon: Megaphone, onClick: () => navigate('/tools/ads/new', { state: { photos: picked } }) },
    ...(activeSetDownloadsOff ? [] : [{ key: 'downloads', label: anyOff ? 'Allow downloads' : 'Turn off downloads', icon: anyOff ? LockOpen : Lock, onClick: () => { handleClearSelection(); handleImagesDownloads(picked, anyOff) } }]),
  ]

  async function handleDeleteSelected() {
    const toDelete = [...selectedIds]
    const deleted = new Set()
    const fileKeys = []
    let errors = 0
    await Promise.all(toDelete.map(async (imageId) => {
      const image = images.find(i => i.id === imageId)
      if (!image) return
      try {
        await deleteImage(imageId)
        deleted.add(imageId)
        fileKeys.push(...photoFileKeys(image))
      } catch { errors++ }
    }))
    setImages(prev => prev.filter(i => !deleted.has(i.id)))
    setSelectedIds(new Set())
    setToast({
      message: errors > 0 ? `Deleted with ${errors} error(s)` : `${toDelete.length} ${toDelete.length === 1 ? 'photo' : 'photos'} deleted`,
      type: errors > 0 ? 'error' : 'success'
    })
    await deleteFiles(fileKeys)
  }

  async function handleDeleteImage(imageId) {
    const image = images.find(i => i.id === imageId)
    if (!image) return
    try {
      await deleteImage(imageId)
      setImages(prev => prev.filter(i => i.id !== imageId))
      setToast({ message: 'Image deleted', type: 'success' })
      await deleteFiles(photoFileKeys(image))
    } catch (err) {
      setToast({ message: err.message, type: 'error' })
    }
  }

  if (loading) return (
    <div className="flex items-center justify-center py-24">
      <div className="w-5 h-5 border-2 border-t-transparent rounded-full animate-spin"
        style={{ borderColor: 'var(--border-strong)', borderTopColor: 'transparent' }} />
    </div>
  )

  if (lockedGate) return <LockedGalleryScreen name={lockedGate.title} onUnlocked={() => { setLoading(true); load() }} />

  if (error) return (
    <div className="px-4 py-3 rounded-xl text-sm"
      style={{ background: 'var(--danger-subtle)', color: 'var(--danger)' }}>
      {error}
    </div>
  )

  if (!gallery) return null

  const isExpired = gallery.expires_at && new Date(gallery.expires_at) < new Date()
  const status = !gallery.is_active ? 'inactive' : isExpired ? 'expired' : 'active'
  const statusBadge = {
    active:   <Badge variant="success">Active</Badge>,
    inactive: <Badge variant="default">Inactive</Badge>,
    expired:  <Badge variant="danger">Expired</Badge>,
  }

  return (
    <>
      {isDragOver && hasSetImages && (
        <div className="fixed inset-0 z-50 flex items-center justify-center"
          style={{ background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(2px)' }}>
          <div className="flex flex-col items-center justify-center w-72 h-48 rounded-2xl"
            style={{ background: 'var(--surface)', border: '2px dashed var(--accent)' }}>
            <Upload size={28} className="mb-3" style={{ color: 'var(--text-muted)' }} />
            <p className="font-semibold text-lg mb-1" style={{ color: 'var(--text)' }}>Drop to upload</p>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Release to add to this gallery</p>
          </div>
        </div>
      )}

      <div className="max-w-5xl space-y-6">
        {gallery.is_locked && <UnlockBar />}
        {/* ── Mobile top bar ── */}
        <div className="flex items-center gap-2 md:hidden -mx-0 mb-2">
          <button onClick={() => navigate(-1)} style={{ color: 'var(--text-muted)', cursor: 'pointer', padding: '4px', display: 'flex', alignItems: 'center', gap: 4, flex: 1, minWidth: 0 }}>
            <ArrowLeft size={18} style={{ flexShrink: 0 }} />
            <h1 className="text-sm font-semibold truncate" style={{ color: 'var(--text)' }}>{gallery.title}</h1>
          </button>
          {statusBadge[status]}
          <button onClick={openSheet} style={{ color: 'var(--text-muted)', cursor: 'pointer', padding: '4px' }}>
            <MoreVertical size={18} />
          </button>
        </div>

        {/* ── Desktop header ── */}
        <div className="hidden md:block">
          <PageBreadcrumb crumbs={buildGalleryCrumbs(gallery, folderAncestors)} />
        </div>

        <div className="hidden md:block">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <h1 className="text-xl font-semibold" style={{ color: 'var(--text)' }}>{gallery.title}</h1>
                {statusBadge[status]}
                <button onClick={() => setShowQuickEdit(true)} aria-label="Quick edit gallery info"
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', padding: 2 }}>
                  <Pencil size={14} />
                </button>
              </div>
              {/* Line 1: client name · event name */}
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                {[gallery.client_name, gallery.event_name].filter(Boolean).join(' · ')}
              </p>
              {/* Linked client CRM badges — driven by gallery_clients, the source of
                  truth for gallery↔client links (gallery.client_id is legacy/stale) */}
              {gallery.gallery_clients?.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap mt-1">
                  {gallery.gallery_clients.map(gc => gc.clients && (
                    <button
                      key={gc.client_id}
                      onClick={() => navigate(`/clients/${gc.client_id}`)}
                      className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-md"
                      style={{ background: 'rgba(var(--tint, 99,102,241),0.1)', color: 'var(--ink-accent, #6366f1)', border: 'none', cursor: 'pointer' }}
                      onMouseEnter={e => e.currentTarget.style.background = 'rgba(var(--tint, 99,102,241),0.18)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'rgba(var(--tint, 99,102,241),0.1)'}
                    >
                      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                      {gc.clients.first_name} {gc.clients.last_name}
                    </button>
                  ))}
                </div>
              )}
              {/* Line 2: dates */}
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                {[
                  gallery.event_date && `Event ${formatDate(gallery.event_date)}`,
                  `Created ${formatDate(gallery.created_at)}`,
                  gallery.expires_at && `Expires ${formatDate(gallery.expires_at)}`,
                ].filter(Boolean).join(' · ')}
              </p>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <ShareButton gallery={gallery} />
              <Button variant="secondary" onClick={() => setShowCoverPicker(true)}>
                <ImageIcon size={14} />Cover Image
              </Button>
              <Button variant="secondary" onClick={() => window.open(`/g/${gallery.share_token}?preview=1`, '_blank')}>
                <ExternalLink size={14} />Preview
              </Button>
              <Link to={`/galleries/${id}/people`}>
                <Button variant="secondary"><Users size={14} />Send to people</Button>
              </Link>
              <Link to={`/galleries/${id}/activity`} state={{ folderAncestors }}>
                <Button variant="secondary"><BarChart2 size={14} />Activity</Button>
              </Link>
              <Link to={`/galleries/${id}/settings`} state={{ folderAncestors }}>
                <Button variant="secondary"><Settings size={14} />Settings</Button>
              </Link>
            </div>
          </div>
        </div>

        <div style={{ borderTop: '1px solid var(--border)' }} />

        <FromSession galleryId={id} />

        <RenameModal
          open={!!editingSet}
          value={sets.find(s => s.id === editingSet)?.name || ''}
          label="Set name"
          onSave={trimmed => handleUpdateSet(editingSet, trimmed)}
          onClose={() => setEditingSet(null)}
        />

        {/* ── Set tabs — horizontally scrollable strip ── */}
        {sets.length > 0 && (
          <div className="overflow-x-auto -mx-1 px-1 pb-1" style={{ scrollbarWidth: 'none' }}>
            <div className="flex items-center gap-1 min-w-max">
              {sets.map(set => (
                <div key={set.id} className="relative shrink-0"
                  onDragOver={e => handleSetDragOver(e, set.id)}
                  onDrop={e => handleSetDrop(e, set.id)}
                  style={{ opacity: dragSetId === set.id ? 0.4 : 1 }}>

                  {editingSet === set.id ? null : (
                    <div className="flex items-center">
                      {/* Tab button */}
                      <button
                        onClick={() => setActiveSetId(set.id)}
                        draggable
                        onDragStart={e => handleSetDragStart(e, set.id)}
                        onDragEnd={() => { setDragSetId(null); setDragOverSetId(null) }}
                        className="flex items-center gap-1.5 pl-3 pr-2 text-sm font-medium transition-colors"
                        style={{
                          height: 32,
                          background: activeSetId === set.id ? '#6366f1' : 'var(--surface)',
                          color: activeSetId === set.id ? '#fff' : 'var(--text-muted)',
                          borderTop: `1px solid ${activeSetId === set.id ? '#6366f1' : 'var(--border)'}`,
                          borderBottom: `1px solid ${activeSetId === set.id ? '#6366f1' : 'var(--border)'}`,
                          borderLeft: `1px solid ${activeSetId === set.id ? '#6366f1' : 'var(--border)'}`,
                          borderRight: 'none',
                          cursor: 'pointer',
                          outline: dragOverSetId === set.id && dragSetId !== set.id ? '2px solid #6366f1' : 'none',
                          borderRadius: '8px 0 0 8px',
                        }}>
                        {set.name}
                        <span className="text-xs opacity-70">({images.filter(i => i.set_id === set.id).length})</span>
                        {set.allow_downloads === false && (
                          <span title="Downloads off: clients can view these photos but not download them" aria-label="Downloads off"
                            data-testid="set-downloads-off" style={{ display: 'inline-flex' }}>
                            <Lock size={11} />
                          </span>
                        )}
                      </button>

                      {/* ••• set menu button */}
                      <div className="relative">
                        <PortalMenu
                          trigger={<MoreVertical size={12} />}
                          triggerLabel={`${set.name} set options`}
                          triggerClassName="flex items-center justify-center px-1.5 transition-colors"
                          triggerStyle={{
                            height: 32,
                            background: activeSetId === set.id ? '#5558e3' : 'var(--surface-raised)',
                            color: activeSetId === set.id ? 'rgba(255,255,255,0.8)' : 'var(--text-muted)',
                            border: `1px solid ${activeSetId === set.id ? '#6366f1' : 'var(--border)'}`,
                            cursor: 'pointer',
                            borderRadius: '0 8px 8px 0',
                          }}
                          items={[
                            { label: 'Rename', icon: <Pencil size={13} />, onClick: () => setEditingSet(set.id) },
                            ...(activeSetImages.length > 0 ? [
                              { label: 'Watermark set', icon: <Droplets size={13} />, onClick: () => handleOpenWatermark(null) },
                            ] : []),
                            set.allow_downloads === false
                              ? { label: 'Allow downloads', icon: <Download size={13} />, testId: 'set-downloads-on', onClick: () => handleSetDownloads(set, true) }
                              : { label: 'Turn off downloads', icon: <Lock size={13} />, testId: 'set-downloads-off-item', onClick: () => handleSetDownloads(set, false) },
                            ...(sets.length > 1 ? [
                              { type: 'divider' },
                              {
                                label: 'Delete set', icon: <Trash2 size={13} />, danger: true,
                                onClick: () => setConfirmDeleteSetId(set.id),
                                confirm: {
                                  title: `Delete "${set.name}"?`,
                                  message: 'All images in this set will also be permanently deleted. This cannot be undone.',
                                  confirmLabel: 'Delete',
                                  onConfirm: () => handleDeleteSet(set.id),
                                },
                              },
                            ] : []),
                          ]}
                        />
                      </div>
                    </div>
                  )}
                </div>
              ))}

              {/* Add set */}
              {showAddSet ? (
                <div className="flex items-center gap-1 shrink-0">
                  <input
                    autoFocus
                    value={newSetName}
                    onChange={e => setNewSetName(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') handleAddSet(); if (e.key === 'Escape') { setShowAddSet(false); setNewSetName('') } }}
                    placeholder="Set name"
                    className="text-sm px-2 py-1.5 rounded-lg"
                    style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border-strong)', color: 'var(--text)', outline: 'none', minWidth: 100 }}
                  />
                  <button onClick={handleAddSet}
                    className="text-xs px-2.5 py-1.5 rounded-lg font-medium"
                    style={{ background: '#6366f1', color: '#fff', cursor: 'pointer' }}>Add</button>
                  <button onClick={() => { setShowAddSet(false); setNewSetName('') }}
                    className="text-xs px-2.5 py-1.5 rounded-lg"
                    style={{ color: 'var(--text-muted)', cursor: 'pointer' }}>Cancel</button>
                </div>
              ) : (
                <button onClick={() => setShowAddSet(true)}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs shrink-0"
                  style={{ color: 'var(--text-muted)', border: '1px dashed var(--border)', cursor: 'pointer' }}>
                  <Plus size={11} />New Set
                </button>
              )}
            </div>
          </div>
        )}

        {/* ── Images for active set ── */}
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="font-medium text-sm" style={{ color: 'var(--text)' }}>
              Images ({activeSetImages.length})
              {savingOrder && <span className="ml-2 text-xs font-normal" style={{ color: 'var(--text-muted)' }}>Saving order...</span>}
            </h2>
            <div className="flex items-center gap-2">
              {/* Desktop: sort + grid controls */}
              {hasSetImages && <div className="hidden md:block"><SortDropdown value={sortBy} onChange={handleSortChange} /></div>}
              {hasSetImages && (
                <div className="relative hidden md:block">
                  <button
                    onClick={() => setShowGridMenu(v => !v)}
                    className="flex items-center justify-center rounded-lg"
                    style={{
                      width: 32, height: 32,
                      background: showGridMenu ? 'var(--surface-raised)' : 'var(--surface)',
                      border: '1px solid var(--border)',
                      cursor: 'pointer',
                      color: 'var(--text-muted)',
                    }}>
                    <LayoutGrid size={14} />
                  </button>
                  {showGridMenu && (
                    <>
                      <div className="fixed inset-0 z-30" onClick={() => setShowGridMenu(false)} />
                      <div className="absolute right-0 top-full mt-1 rounded-xl shadow-lg z-40 overflow-hidden"
                        style={{ background: 'var(--surface)', border: '1px solid var(--border)', minWidth: 160 }}>
                        <div className="px-3 py-2" style={{ borderBottom: '1px solid var(--border)' }}>
                          <p className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>Grid Size</p>
                        </div>
                        {[['small', 'Small'], ['large', 'Large']].map(([val, label]) => (
                          <button key={val} onClick={() => setViewSize(val)}
                            className="w-full flex items-center justify-between px-3 py-2.5 text-sm"
                            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text)' }}
                            onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-raised)'}
                            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                            {label}
                            {viewSize === val && <Check size={13} style={{ color: 'var(--ink-accent, #6366f1)' }} />}
                          </button>
                        ))}
                        <div className="px-3 py-2" style={{ borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)' }}>
                          <p className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>Show</p>
                        </div>
                        <div className="flex items-center justify-between px-3 py-2.5">
                          <span className="text-sm" style={{ color: 'var(--text)' }}>Filename</span>
                          <button
                            onClick={() => setShowFilename(v => !v)}
                            style={{
                              width: 36, height: 20, borderRadius: 10, border: 'none', cursor: 'pointer',
                              background: showFilename ? '#6366f1' : 'var(--border)',
                              position: 'relative', transition: 'background 0.2s',
                            }}>
                            <span style={{
                              position: 'absolute', top: 2, left: showFilename ? 18 : 2,
                              width: 16, height: 16, borderRadius: '50%', background: '#fff',
                              transition: 'left 0.2s',
                            }} />
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}
              {/* Mobile: single Filters button */}
              {hasSetImages && (
                <button
                  onClick={() => { setShowGalleryFilters(true); setGalleryFiltersSubScreen(null) }}
                  className="flex items-center justify-center rounded-lg md:hidden"
                  style={{ width: 32, height: 32, background: 'var(--surface)', border: '1px solid var(--border)', cursor: 'pointer', color: 'var(--text-muted)' }}
                  aria-label="Sort and display options">
                  <SlidersHorizontal size={14} />
                </button>
              )}
              {hasImages && <ImageUploader onUpload={uploadFiles} compact />}
            </div>
          </div>

          {storageError && (
            <div className="px-4 py-3 rounded-xl text-sm" style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)', color: 'var(--ink-red, #ef4444)' }}>
              <span className="font-medium">Storage limit reached. </span>{storageError.replace('Not enough storage. ', '')}
            </div>
          )}
          {uploadItems.length > 0 && <UploadProgress items={uploadItems} />}

          {hasSetImages && (
            <ImageGrid
              images={activeSetImages}
              previewUrls={previewUrls}
              onDelete={handleDeleteImage}
              coverId={coverId}
              selectedIds={selectedIds}
              onSelect={handleSelect}
              selectionMode={selectedIds.size > 0}
              sets={sets}
              onMoveToSet={handleMoveImage}
              onReWatermark={handleOpenWatermark}
              onToggleDownloads={activeSetDownloadsOff ? undefined : (img, allow) => handleImagesDownloads([img.id], allow)}
              setDownloadsOff={activeSetDownloadsOff}
              onDownload={handleDownloadImage}
              onReorder={handleImageReorder}
              viewSize={viewSize}
              showFilename={showFilename}
              onSetAsCover={handleSetAsCover}
              onRename={handleRename}
              onReplace={handleReplace}
              onOpen={img => { const idx = activeSetImages.findIndex(i => i.id === img.id); setLightboxIndex(idx >= 0 ? idx : 0) }}
              bookmarkedImageIds={bookmarkedImageIds}
              onBookmark={handleBookmarkImage}
              onUnbookmark={handleUnbookmarkImage}
            />
          )}

          {!hasSetImages && !isUploading && activeSetId && (
            <ImageUploader onUpload={uploadFiles} />
          )}
        </div>


      </div>

      {selectedIds.size > 0 && (
        <BulkActionBar
          count={selectedIds.size}
          totalCount={activeSetImages.length}
          onClearSelection={handleClearSelection}
          onSelectAll={() => setSelectedIds(new Set(activeSetImages.map(i => i.id)))}
          onDeleteSelected={() => setConfirmDelete(true)}
          sets={sets.filter(s => s.id !== activeSetId)}
          onMoveToSet={handleMoveSelected}
          onWatermarkSelected={() => { setWatermarkTarget('bulk'); handleOpenWatermark('bulk') }}
          phoneBar={newUi}
          moreActions={newUi ? moreActions : []}
          extraActions={newUi || activeSetDownloadsOff ? [] : [{
            key: 'downloads', label: 'Downloads', icon: Lock,
            menu: [
              { key: 'downloads-off', label: 'Turn off downloads', onClick: () => { const ids = [...selectedIds]; setSelectedIds(new Set()); handleImagesDownloads(ids, false) } },
              { key: 'downloads-on', label: 'Allow downloads', onClick: () => { const ids = [...selectedIds]; setSelectedIds(new Set()); handleImagesDownloads(ids, true) } },
            ],
          }]}
          onDownloadSelected={async (hires) => {
            const selected = images.filter(i => selectedIds.has(i.id))
            setSelectedIds(new Set())
            await doPhotographerZipDownload(selected, hires)
          }}
        />
      )}

      {confirmDelete && (
        <ConfirmDialog title={`Delete ${selectedIds.size === 1 ? 'this photo' : `${selectedIds.size} photos`}?`}
          message={`${selectedIds.size === 1 ? 'It is' : 'They are'} removed from the gallery for you and your client. This cannot be undone.`} confirmLabel="Delete" busyLabel="Deleting…"
          onConfirm={handleDeleteSelected} onClose={() => setConfirmDelete(false)} />
      )}

      {showQuickEdit && (
        <QuickEditGalleryModal
          gallery={gallery}
          onClose={() => setShowQuickEdit(false)}
          onSaved={updated => setGallery(prev => ({ ...prev, ...updated }))}
        />
      )}

      {showCoverPicker && (
        <CoverPickerModal
          images={images}
          previewUrls={previewUrls}
          onSelect={handleSetCover}
          onUpload={handleCoverUpload}
          onClose={() => { setShowCoverPicker(false); setCoverPickerImage(null) }}
          preSelectedImage={coverPickerImage}
          existingCoverUrl={
            gallery.cover_r2_key
              ? `${import.meta.env.VITE_R2_WORKER_URL}/preview/${encodeURIComponent(gallery.cover_r2_key)}`
              : coverId && previewUrls[coverId]
                ? previewUrls[coverId]
                : null
          }
          existingFocusX={gallery.cover_focus_x ?? 0.5}
          existingFocusY={gallery.cover_focus_y ?? 0.5}
        />
      )}

      {/* ── Delete set confirm ── */}
      {confirmDeleteSetId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4"
          style={{ background: 'rgba(0,0,0,0.4)' }}
          onClick={() => setConfirmDeleteSetId(null)}>
          <div className="rounded-2xl p-5 space-y-3 max-w-xs w-full"
            style={{ background: 'var(--surface)', border: '1px solid var(--line-red, var(--danger))' }}
            onClick={e => e.stopPropagation()}>
            <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>
              Delete "{sets.find(s => s.id === confirmDeleteSetId)?.name}"?
            </p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>All images in this set will also be permanently deleted. This cannot be undone.</p>
            <div className="flex gap-2 pt-1">
              <button onClick={() => handleDeleteSet(confirmDeleteSetId)}
                className="text-sm px-4 py-2 rounded-xl font-medium"
                style={{ background: 'var(--fill-danger, var(--danger))', color: '#fff', cursor: 'pointer' }}>Delete</button>
              <button onClick={() => setConfirmDeleteSetId(null)}
                className="text-sm px-4 py-2 rounded-xl"
                style={{ background: 'var(--surface-raised)', color: 'var(--text)', cursor: 'pointer' }}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Watermark modal ── */}
      {showWatermark && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4"
          style={{ background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)' }}
          onClick={() => !watermarking && setShowWatermark(false)}>
          <div className="w-full max-w-sm rounded-2xl p-6 space-y-4"
            style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
            onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-sm" style={{ color: 'var(--text)' }}>Watermark</h3>
              {!watermarking && (
                <button onClick={() => setShowWatermark(false)} style={{ color: 'var(--text-muted)', cursor: 'pointer' }}><X size={16} /></button>
              )}
            </div>
            <div className="px-3 py-2.5 rounded-xl text-sm"
              style={{ background: 'var(--warning-subtle)', color: 'var(--warning)' }}>
              {watermarkTarget === 'bulk'
                ? `This will replace the preview for ${selectedIds.size} selected image${selectedIds.size !== 1 ? 's' : ''}.`
                : watermarkTarget
                ? 'This will replace the current preview for this image.'
                : `This will replace the preview for all ${activeSetImages.length} images in this set.`}
              {' '}It may take a moment.
            </div>
            <div>
              <label className="text-xs font-medium block mb-1.5" style={{ color: 'var(--text-muted)' }}>Select watermark</label>
              <select
                value={selectedWatermarkId || ''}
                onChange={e => setSelectedWatermarkId(e.target.value)}
                aria-label="Select watermark" data-testid="watermark-select"
                style={{
                  width: '100%', background: 'var(--surface)', border: '1px solid var(--border)',
                  color: 'var(--text)', borderRadius: '8px', padding: '9px 12px', fontSize: '14px',
                  outline: 'none', cursor: 'pointer', appearance: 'none',
                }}>
                {watermarks.map(wm => (
                  <option key={wm.id} value={wm.id}>{wm.label}</option>
                ))}
                <option value={NO_WATERMARK}>No watermark</option>
              </select>
            </div>
            {watermarking ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                  <span>Processing {watermarkProgress.current} of {watermarkProgress.total}...</span>
                  <span>{watermarkProgress.total > 0 ? Math.round((watermarkProgress.current / watermarkProgress.total) * 100) : 0}%</span>
                </div>
                <div className="w-full h-2 rounded-full overflow-hidden" style={{ background: 'var(--surface-raised)' }}>
                  <div className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${watermarkProgress.total > 0 ? (watermarkProgress.current / watermarkProgress.total) * 100 : 0}%`, background: '#6366f1' }} />
                </div>
                <p className="text-xs text-center" style={{ color: 'var(--text-muted)' }}>
                  Please keep this window open until complete.
                </p>
              </div>
            ) : (
              <div className="flex gap-2">
                <button onClick={handleWatermark} disabled={!selectedWatermarkId}
                  className="flex-1 py-2.5 rounded-xl text-sm font-medium"
                  style={{ background: '#6366f1', color: '#fff', cursor: 'pointer' }}>
                  {selectedWatermarkId === NO_WATERMARK ? 'Remove Watermark' : 'Apply Watermark'}
                </button>
                <button onClick={() => setShowWatermark(false)}
                  className="px-4 py-2.5 rounded-xl text-sm"
                  style={{ background: 'var(--surface-raised)', color: 'var(--text)', cursor: 'pointer' }}>
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {downloadingZip && zipProgress && (
        <div className="fixed inset-0 z-60 flex items-center justify-center px-4"
          style={{ background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(4px)' }}>
          <div className="w-full max-w-xs rounded-2xl p-6 space-y-5"
            style={{ background: '#1e1e1e', border: '1px solid #333' }}>
            {zipProgress.queued ? (
              <div className="flex flex-col items-center gap-3 pt-1">
                <div className="w-12 h-12 rounded-full flex items-center justify-center"
                  style={{ background: 'rgba(34,197,94,0.15)' }}>
                  <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                </div>
                <div className="text-center space-y-1">
                  <p className="font-semibold text-sm" style={{ color: '#f0f0f0' }}>
                    We're preparing your download
                  </p>
                  <p className="text-xs" style={{ color: 'var(--ink-faint, #9ca3af)' }}>
                    This gallery is large enough that we'll email you when it's ready. You can close this window.
                  </p>
                </div>
              </div>
            ) : (
            <>
            <div className="flex flex-col items-center gap-3 pt-1">
              <div className="w-12 h-12 rounded-full flex items-center justify-center"
                style={{ background: 'rgba(var(--tint, 99,102,241),0.1)' }}>
                {zipProgress.hires && zipProgress.current < zipProgress.total ? (
                  <div className="w-5 h-5 border-2 rounded-full animate-spin"
                    style={{ borderColor: '#6366f1', borderTopColor: 'transparent' }} />
                ) : (
                  <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--ink-accent, #6366f1)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                )}
              </div>
              <div className="text-center space-y-1">
                <p className="font-semibold text-sm" style={{ color: '#f0f0f0' }}>
                  {zipProgress.current >= zipProgress.total ? 'Download ready!' : zipProgress.hires ? 'Preparing your download…' : 'Processing photos…'}
                </p>
                <p className="text-xs" style={{ color: 'var(--ink-faint, #9ca3af)' }}>
                  {zipProgress.current >= zipProgress.total
                    ? 'Your ZIP file is downloading now.'
                    : zipProgress.hires
                    ? `Packaging ${zipProgress.total} photo${zipProgress.total !== 1 ? 's' : ''} — this may take a moment.`
                    : `Processing photo ${Math.min(zipProgress.current + 1, zipProgress.total)} of ${zipProgress.total}`}
                </p>
              </div>
            </div>
            {!zipProgress.hires && (
              <div className="space-y-1.5">
                <div className="w-full h-2 rounded-full overflow-hidden" style={{ background: '#2a2a2a' }}>
                  <div className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${zipProgress.total > 0 ? Math.round((zipProgress.current / zipProgress.total) * 100) : 0}%`, background: '#6366f1' }} />
                </div>
                <div className="flex justify-between text-xs" style={{ color: 'var(--ink-gray, #6b7280)' }}>
                  <span>{zipProgress.current} of {zipProgress.total} photos</span>
                  <span>{zipProgress.total > 0 ? Math.round((zipProgress.current / zipProgress.total) * 100) : 0}%</span>
                </div>
              </div>
            )}
            <p className="text-xs text-center" style={{ color: 'var(--ink-gray, #4b5563)' }}>Please keep this window open until complete.</p>
            </>
            )}
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-6 right-6 z-50">
          <Toast message={toast.message} type={toast.type} onDismiss={() => setToast(null)} />
        </div>
      )}

      {/* ── Mobile action sheet ── */}
      {/* ── Mobile gallery filters sheet ── */}
      <div className="md:hidden">
        <BottomSheet open={showGalleryFilters} onClose={() => setShowGalleryFilters(false)}>
          {galleryFiltersSubScreen === null && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 20px 12px', borderBottom: '0.5px solid var(--border)', flexShrink: 0 }}>
                <span style={{ fontSize: 15, fontWeight: 500, color: 'var(--text)' }}>Sort &amp; display</span>
              </div>
              <button style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 20px', borderBottom: '0.5px solid var(--border)', cursor: 'pointer', background: 'none', width: '100%', textAlign: 'left' }}
                onClick={() => setGalleryFiltersSubScreen('sort')}>
                <span style={{ fontSize: 15, color: 'var(--text)' }}>Sort</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 13, color: 'var(--text-muted)' }}>
                  {sortBy === 'custom' ? 'Custom order' : sortBy === 'name_asc' ? 'Name: A → Z' : sortBy === 'name_desc' ? 'Name: Z → A' : sortBy === 'date_asc' ? 'Date: Old → New' : 'Date: New → Old'}
                  <ChevronRight size={14} />
                </span>
              </button>
              <button style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 20px', borderBottom: '0.5px solid var(--border)', cursor: 'pointer', background: 'none', width: '100%', textAlign: 'left' }}
                onClick={() => setGalleryFiltersSubScreen('grid')}>
                <span style={{ fontSize: 15, color: 'var(--text)' }}>Grid size</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 13, color: 'var(--text-muted)' }}>
                  {viewSize === 'small' ? 'Small' : 'Large'}
                  <ChevronRight size={14} />
                </span>
              </button>
              <button style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 20px', cursor: 'pointer', background: 'none', width: '100%', textAlign: 'left' }}
                onClick={() => setShowFilename(v => !v)}>
                <span style={{ fontSize: 15, color: 'var(--text)' }}>Show filename</span>
                <div style={{ width: 36, height: 20, borderRadius: 10, background: showFilename ? '#6366f1' : 'var(--border)', position: 'relative', transition: 'background 0.2s', flexShrink: 0 }}>
                  <span style={{ position: 'absolute', top: 2, left: showFilename ? 18 : 2, width: 16, height: 16, borderRadius: '50%', background: '#fff', transition: 'left 0.2s' }} />
                </div>
              </button>
              <div style={{ padding: '12px 16px 24px' }}>
                <button onClick={() => setShowGalleryFilters(false)} style={{ width: '100%', padding: 13, borderRadius: 12, background: '#6366f1', color: '#fff', border: 'none', fontSize: 14, fontWeight: 500, cursor: 'pointer' }}>Done</button>
              </div>
            </>
          )}
          {galleryFiltersSubScreen === 'sort' && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', padding: '4px 20px 12px', borderBottom: '0.5px solid var(--border)', flexShrink: 0 }}>
                <button onClick={() => setGalleryFiltersSubScreen(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--ink-accent, #6366f1)', display: 'flex', alignItems: 'center', gap: 2, fontSize: 14, padding: 0, marginRight: 'auto' }}>
                  <ChevronLeft size={16} /> Back
                </button>
                <span style={{ fontSize: 15, fontWeight: 500, color: 'var(--text)', position: 'absolute', left: '50%', transform: 'translateX(-50%)' }}>Sort</span>
              </div>
              {[['date_desc', 'Date: New → Old'], ['date_asc', 'Date: Old → New'], ['name_asc', 'Name: A → Z'], ['name_desc', 'Name: Z → A'], ['custom', 'Custom order']].map(([val, label]) => (
                <button key={val}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 20px', borderBottom: '0.5px solid var(--border)', cursor: 'pointer', background: 'none', width: '100%', textAlign: 'left' }}
                  onClick={() => { handleSortChange(val); setGalleryFiltersSubScreen(null) }}>
                  <span style={{ fontSize: 15, color: 'var(--text)' }}>{label}</span>
                  {sortBy === val && <Check size={14} style={{ color: 'var(--ink-accent, #6366f1)' }} />}
                </button>
              ))}
            </>
          )}
          {galleryFiltersSubScreen === 'grid' && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', padding: '4px 20px 12px', borderBottom: '0.5px solid var(--border)', flexShrink: 0 }}>
                <button onClick={() => setGalleryFiltersSubScreen(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--ink-accent, #6366f1)', display: 'flex', alignItems: 'center', gap: 2, fontSize: 14, padding: 0, marginRight: 'auto' }}>
                  <ChevronLeft size={16} /> Back
                </button>
                <span style={{ fontSize: 15, fontWeight: 500, color: 'var(--text)', position: 'absolute', left: '50%', transform: 'translateX(-50%)' }}>Grid size</span>
              </div>
              {[['small', 'Small'], ['large', 'Large']].map(([val, label]) => (
                <button key={val}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 20px', borderBottom: '0.5px solid var(--border)', cursor: 'pointer', background: 'none', width: '100%', textAlign: 'left' }}
                  onClick={() => { setViewSize(val); setGalleryFiltersSubScreen(null) }}>
                  <span style={{ fontSize: 15, color: 'var(--text)' }}>{label}</span>
                  {viewSize === val && <Check size={14} style={{ color: 'var(--ink-accent, #6366f1)' }} />}
                </button>
              ))}
            </>
          )}
        </BottomSheet>
      </div>

      <div className="md:hidden">
        <BottomSheet open={showActionSheet} onClose={closeSheet} maxHeight="auto">
          <div className="p-4 space-y-3">
            {/* Gallery info strip */}
            <div className="px-1 pb-2" style={{ borderBottom: '1px solid var(--border)' }}>
              <div className="flex items-center gap-2 mb-0.5">
                <p className="text-sm font-semibold truncate" style={{ color: 'var(--text)' }}>{gallery.title}</p>
                {statusBadge[status]}
                <button onClick={() => { closeSheet(); setTimeout(() => setShowQuickEdit(true), 300) }} aria-label="Quick edit gallery info"
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', padding: 2, flexShrink: 0 }}>
                  <Pencil size={12} />
                </button>
              </div>
              {/* Line 1: client name · event name */}
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {[gallery.client_name, gallery.event_name].filter(Boolean).join(' · ')}
              </p>
              {/* Line 2: dates */}
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {[
                  gallery.event_date && `Event ${formatDate(gallery.event_date)}`,
                  `Created ${formatDate(gallery.created_at)}`,
                ].filter(Boolean).join(' · ')}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3">
              {[
                { icon: Mail, label: 'Email', action: () => { closeSheet(); setTimeout(() => setShareModal('email'), 300) } },
                { icon: LinkIcon, label: 'Get Link', action: () => { closeSheet(); setTimeout(() => setShareModal('link'), 300) } },
                { icon: QrCode, label: 'QR Code', action: () => { closeSheet(); setTimeout(() => setShareModal('qr'), 300) } },
                { icon: ImageIcon, label: 'Cover', action: () => { closeSheet(); setTimeout(() => setShowCoverPicker(true), 300) } },
                { icon: ExternalLink, label: 'Preview', action: () => { closeSheet(); window.open(`/g/${gallery.share_token}?preview=1`, '_blank') } },
                { icon: Users, label: 'Send to people', action: () => { closeSheet(); setTimeout(() => navigate(`/galleries/${id}/people`), 300) } },
                { icon: BarChart2, label: 'Activity', action: () => { closeSheet(); setTimeout(() => navigate(`/galleries/${id}/activity`, { state: { folderAncestors } }), 300) } },
                { icon: Settings, label: 'Settings', action: () => { closeSheet(); setTimeout(() => navigate(`/galleries/${id}/settings`, { state: { folderAncestors } }), 300) } },
              ].map(({ icon: Icon, label, action }) => (
                <button key={label} onClick={action}
                  className="flex flex-col items-center gap-2 py-4 rounded-xl"
                  style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border)', cursor: 'pointer' }}>
                  <Icon size={22} style={{ color: 'var(--text)' }} />
                  <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>{label}</span>
                </button>
              ))}
            </div>
          </div>
        </BottomSheet>
      </div>

      {/* Photographer lightbox */}
      {lightboxIndex !== null && (() => {
        const lbImg = activeSetImages[lightboxIndex]
        if (!lbImg) return null
        const total = activeSetImages.length
        const goPrev = () => setLightboxIndex(i => (i - 1 + total) % total)
        const goNext = () => setLightboxIndex(i => (i + 1) % total)
        function handleTouchStart(e) {
          lightboxTouchStartX.current = e.touches[0].clientX
          lightboxTouchStartY.current = e.touches[0].clientY
        }
        function handleTouchEnd(e) {
          if (lightboxTouchStartX.current === null) return
          const dx = e.changedTouches[0].clientX - lightboxTouchStartX.current
          const dy = Math.abs(e.changedTouches[0].clientY - lightboxTouchStartY.current)
          if (Math.abs(dx) > 50 && dy < 80) {
            if (dx < 0) goNext(); else goPrev()
          }
          lightboxTouchStartX.current = null
          lightboxTouchStartY.current = null
        }
        function handleWheel(e) {
          if (lightboxWheelLock.current) return
          const absX = Math.abs(e.deltaX)
          const absY = Math.abs(e.deltaY)
          // Mac trackpad two-finger horizontal swipe fires as wheel events
          // with deltaX, not touch events -- this is the desktop
          // equivalent of the touch handlers above. Locked briefly after
          // triggering since one physical swipe fires many wheel events
          // in a row, not a single one like touchend.
          if (absX > 30 && absX > absY * 1.5) {
            lightboxWheelLock.current = true
            if (e.deltaX > 0) goNext(); else goPrev()
            setTimeout(() => { lightboxWheelLock.current = false }, 400)
          }
        }
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center"
            style={{ background: 'rgba(0,0,0,0.95)' }}
            onClick={() => setLightboxIndex(null)}
            onKeyDown={e => { if (e.key === 'ArrowLeft') goPrev(); if (e.key === 'ArrowRight') goNext(); if (e.key === 'Escape') setLightboxIndex(null) }}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            onWheel={handleWheel}
            tabIndex={0}
            ref={el => el?.focus()}>
            {/* Close */}
            <button onClick={() => setLightboxIndex(null)}
              className="absolute top-4 right-4 w-9 h-9 rounded-full flex items-center justify-center z-10"
              style={{ background: 'rgba(255,255,255,0.1)', color: '#fff', border: 'none', cursor: 'pointer' }}>
              <X size={16} />
            </button>
            {/* Prev */}
            {total > 1 && (
              <button onClick={e => { e.stopPropagation(); goPrev() }}
                className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full flex items-center justify-center z-10"
                style={{ background: 'rgba(255,255,255,0.1)', color: '#fff', border: 'none', cursor: 'pointer' }}>
                <ChevronLeft size={20} />
              </button>
            )}
            {/* Next */}
            {total > 1 && (
              <button onClick={e => { e.stopPropagation(); goNext() }}
                className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full flex items-center justify-center z-10"
                style={{ background: 'rgba(255,255,255,0.1)', color: '#fff', border: 'none', cursor: 'pointer' }}>
                <ChevronRight size={20} />
              </button>
            )}
            <img
              src={previewUrls[lbImg.id]}
              alt={lbImg.file_name}
              draggable={false}
              onClick={e => e.stopPropagation()}
              style={{
                maxHeight: '90vh', maxWidth: '80vw',
                objectFit: 'contain', borderRadius: 4,
                userSelect: 'none', animation: 'lbFadeIn 0.18s ease',
              }}
            />
            {/* Footer */}
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1">
              <p className="text-xs px-3 py-1 rounded-full"
                style={{ color: 'rgba(255,255,255,0.6)', background: 'rgba(0,0,0,0.4)' }}>
                {lbImg.file_name}
              </p>
              {total > 1 && (
                <p className="text-xs" style={{ color: 'rgba(255,255,255,0.4)' }}>
                  {lightboxIndex + 1} of {total}
                </p>
              )}
            </div>
            <style>{`@keyframes lbFadeIn { from { opacity:0 } to { opacity:1 } }`}</style>
          </div>
        )
      })()}

      {/* Share modals triggered from mobile sheet */}
      {shareModal && (
        <ShareButton gallery={gallery} openModal={shareModal} onModalClose={() => setShareModal(null)} mobileOnly />
      )}
    </>
  )
}
