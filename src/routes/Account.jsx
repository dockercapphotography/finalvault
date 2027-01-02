import { useState, useEffect, useRef, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import {Camera, CheckCircle, Copy, Crosshair, Eye, ImageIcon, Pencil, Plus, Shield, Star, Tag, Trash2, Upload, X} from 'lucide-react'
import Cropper from 'react-easy-crop'
import PushNotificationsSection from '../components/account/PushNotificationsSection.jsx'
import BellNotificationsSection from '../components/account/BellNotificationsSection.jsx'
import EmailNotificationsSection from '../components/account/EmailNotificationsSection.jsx'
import CustomDomainSection from '../components/account/CustomDomainSection.jsx'
import MicrositeSection from '../components/account/MicrositeSection.jsx'
import WebImageBackfillSection from '../components/account/WebImageBackfillSection.jsx'
import ZipJobMonitorSection from '../components/account/ZipJobMonitorSection.jsx'
import StorageCheckSection from '../components/account/StorageCheckSection.jsx'
import PosePinSection from '../components/account/PosePinSection.jsx'
import InvoiceCatalogSection from '../components/account/InvoiceCatalogSection.jsx'
import DefaultInvoicePlatformSection from '../components/account/DefaultInvoicePlatformSection.jsx'
import InvoiceLogoSection from '../components/account/InvoiceLogoSection.jsx'
import InvoiceEmailTemplatesSection from '../components/account/InvoiceEmailTemplatesSection.jsx'
import InvoiceTemplatesSection from '../components/account/InvoiceTemplatesSection.jsx'
import { supabase } from '../supabaseClient.js'
import {
  getWatermarks, uploadWatermark, updateWatermark,
  deleteWatermark, setActiveWatermark
} from '../utils/watermarkApi.js'
import {
  getGalleryTemplates, createGalleryTemplate, updateGalleryTemplate,
  deleteGalleryTemplate, duplicateGalleryTemplate
} from '../utils/galleryTemplateApi.js'
import { getTags, createTag, updateTag, deleteTag } from '../utils/galleryApi.js'
import {
  getContractTemplates, createContractTemplate, updateContractTemplate,
  deleteContractTemplate, duplicateContractTemplate
} from '../utils/crmApi.js'
import {
  getReviewRequestTemplates, createReviewRequestTemplate, updateReviewRequestTemplate,
  deleteReviewRequestTemplate, duplicateReviewRequestTemplate, setDefaultReviewRequestTemplate,
  REVIEW_REQUEST_VARIABLES,
} from '../utils/reviewApi.js'
import {
  getShotListEmailTemplates, createShotListEmailTemplate, updateShotListEmailTemplate,
  deleteShotListEmailTemplate, duplicateShotListEmailTemplate, setDefaultShotListEmailTemplate,
  SHOT_LIST_EMAIL_VARIABLES,
} from '../utils/shotListEmailApi.js'
import { THEMES, getTheme } from '../utils/themes.js'
import Toggle from '../components/ui/Toggle.jsx'
import WatermarkCard from '../components/watermarks/WatermarkCard.jsx'
import SettingsSection from '../components/ui/SettingsSection.jsx'
import Tabs from '../components/ui/Tabs.jsx'
import Input from '../components/ui/Input.jsx'
import AddressAutocomplete from '../components/ui/AddressAutocomplete.jsx'
import Button from '../components/ui/Button.jsx'
import Admin from './Admin.jsx'
import MarkdownToolbar from '../components/ui/MarkdownToolbar.jsx'
import TemplateEditorModal from '../components/TemplateEditorModal.jsx'
import { useTemplateCollection } from '../hooks/useTemplateCollection.js'
import MicrositeImagePicker from '../components/microsite/MicrositeImagePicker.jsx'
import MicrositeFocalPointModal from '../components/microsite/MicrositeFocalPointModal.jsx'
import {
  getEmailTemplates, createEmailTemplate, updateEmailTemplate,
  deleteEmailTemplate, duplicateEmailTemplate
} from '../utils/emailTemplateApi.js'
import {
  getQuestionnaireTemplates, createQuestionnaireTemplate, updateQuestionnaireTemplate,
  deleteQuestionnaireTemplate, duplicateQuestionnaireTemplate,
  createQuestion, updateQuestion, deleteQuestion, reorderQuestions,
  getQuestionnaireTemplate,
} from '../utils/questionnaireApi.js'
import {
  DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors,
} from '@dnd-kit/core'
import {
  arrayMove, SortableContext, sortableKeyboardCoordinates,
  useSortable, verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical } from 'lucide-react'
import SetDownloadsToggle from '../components/galleries/SetDownloadsToggle.jsx'
import { NO_WATERMARK } from '../utils/rewatermark.js'
import SocialIcon from '../components/ui/SocialIcon.jsx'
import AccountPage from '../components/account/AccountPage.jsx'
import TemplateGroup from '../components/account/TemplateGroup.jsx'
import { useNewAccount } from '../components/account/newAccount.js'
import { useNewUi } from '../hooks/useNewUi.js'
import { PLATFORMS, platformsOf } from '../utils/socials.js'

async function getCroppedImg(imageSrc, croppedAreaPixels) {
  const image = await new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = imageSrc
  })
  const canvas = document.createElement('canvas')
  const size = 400
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  ctx.drawImage(image, croppedAreaPixels.x, croppedAreaPixels.y, croppedAreaPixels.width, croppedAreaPixels.height, 0, 0, size, size)
  return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.92))
}

async function svgToPngBlob(svgFile, targetWidth = 2000) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(svgFile)
    const img = new Image()
    img.onload = () => {
      const naturalW = img.naturalWidth || targetWidth
      const naturalH = img.naturalHeight || targetWidth
      const targetHeight = Math.round((naturalH / naturalW) * targetWidth)
      const canvas = document.createElement('canvas')
      canvas.width = targetWidth
      canvas.height = targetHeight
      const ctx = canvas.getContext('2d')
      ctx.clearRect(0, 0, targetWidth, targetHeight)
      ctx.drawImage(img, 0, 0, targetWidth, targetHeight)
      URL.revokeObjectURL(url)
      canvas.toBlob(blob => { if (blob) resolve(blob); else reject(new Error('SVG rasterization failed')) }, 'image/png')
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Failed to load SVG')) }
    img.src = url
  })
}

function AvatarCropModal({ imageSrc, onSave, onCancel, saving }) {
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [croppedAreaPixels, setCroppedAreaPixels] = useState(null)
  const onCropComplete = useCallback((_, cap) => setCroppedAreaPixels(cap), [])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4" style={{ background: 'rgba(0,0,0,0.7)' }}>
      <div className="w-full max-w-sm rounded-2xl overflow-hidden" style={{ background: 'var(--bg)', border: '1px solid var(--border)' }}>
        <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid var(--border)' }}>
          <h2 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Crop profile photo</h2>
          <button onClick={onCancel} style={{ cursor: 'pointer', color: 'var(--text-muted)', background: 'none', border: 'none' }}><X size={16} /></button>
        </div>
        <div style={{ position: 'relative', width: '100%', height: 300, background: '#000' }}>
          <Cropper image={imageSrc} crop={crop} zoom={zoom} aspect={1} cropShape="round" showGrid={false}
            onCropChange={setCrop} onZoomChange={setZoom} onCropComplete={onCropComplete} />
          <p style={{ position: 'absolute', bottom: 10, left: 0, right: 0, textAlign: 'center', fontSize: '12px', color: 'rgba(255,255,255,0.6)', pointerEvents: 'none' }}>Drag to reposition</p>
        </div>
        <div className="px-5 py-3 space-y-1.5" style={{ borderTop: '1px solid var(--border)' }}>
          <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Zoom</p>
          <input type="range" min={1} max={3} step={0.01} value={zoom} onChange={e => setZoom(Number(e.target.value))} style={{ width: '100%', cursor: 'pointer' }} />
        </div>
        <div className="flex gap-2 px-5 py-4" style={{ borderTop: '1px solid var(--border)' }}>
          <Button variant="secondary" onClick={onCancel} disabled={saving}>Cancel</Button>
          <Button onClick={() => onSave(croppedAreaPixels)} disabled={saving || !croppedAreaPixels}>{saving ? 'Saving...' : 'Save photo'}</Button>
        </div>
      </div>
    </div>
  )
}


// ── Tags Tab ──────────────────────────────────────────────────────────────────

const TAG_COLORS = [
  '#6366f1', '#8b5cf6', '#ec4899', '#ef4444',
  '#f97316', '#eab308', '#22c55e', '#14b8a6',
  '#3b82f6', '#6b7280',
]

function TagsTab({ onSaveState }) {
  const [tags, setTags] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [newName, setNewName] = useState('')
  const [newColor, setNewColor] = useState(TAG_COLORS[0])
  const [creating, setCreating] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [editName, setEditName] = useState('')
  const [editColor, setEditColor] = useState('')
  const [deletingId, setDeletingId] = useState(null)
  const inputRef = useRef(null)

  useEffect(() => { load() }, [])

  async function load() {
    try {
      const data = await getTags()
      setTags(data)
    } catch (err) {
      console.error(err)
    } finally {
      setLoaded(true)
    }
  }

  async function handleCreate(e) {
    e.preventDefault()
    if (!newName.trim()) return
    setCreating(true)
    try {
      const tag = await createTag({ name: newName.trim(), color: newColor })
      setTags(prev => [...prev, { ...tag, usage_count: 0 }].sort((a, b) => a.name.localeCompare(b.name)))
      setNewName('')
      setNewColor(TAG_COLORS[0])
      onSaveState('saved')
    } catch (err) {
      console.error(err)
      onSaveState('error')
    } finally {
      setCreating(false)
    }
  }

  function startEdit(tag) {
    setEditingId(tag.id)
    setEditName(tag.name)
    setEditColor(tag.color || TAG_COLORS[0])
    setDeletingId(null)
  }

  async function handleUpdate(id) {
    if (!editName.trim()) return
    try {
      const updated = await updateTag(id, { name: editName.trim(), color: editColor })
      setTags(prev => prev.map(t => t.id === id ? { ...t, ...updated } : t).sort((a, b) => a.name.localeCompare(b.name)))
      setEditingId(null)
      onSaveState('saved')
    } catch (err) {
      console.error(err)
      onSaveState('error')
    }
  }

  async function handleDelete(id) {
    try {
      await deleteTag(id)
      setTags(prev => prev.filter(t => t.id !== id))
      setDeletingId(null)
      onSaveState('saved')
    } catch (err) {
      console.error(err)
      onSaveState('error')
    }
  }

  if (!loaded) return (
    <div className="flex items-center justify-center py-16">
      <div className="w-5 h-5 border-2 border-t-transparent rounded-full animate-spin"
        style={{ borderColor: 'var(--border-strong)', borderTopColor: 'transparent' }} />
    </div>
  )

  return (
    <div className="space-y-4">
      <SettingsSection title="Gallery Tags" description="Create tags to categorize your galleries. Tags can be assigned per gallery and filtered on your dashboard.">

        {/* Create new tag */}
        <div className="px-5 py-4 space-y-3" style={{ background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
          <p className="text-xs font-medium" style={{ color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>New tag</p>
          <div className="flex items-center gap-1.5 flex-wrap">
            {TAG_COLORS.map(c => (
              <button
                key={c}
                onClick={() => setNewColor(c)}
                style={{
                  width: 20, height: 20, borderRadius: '50%', background: c, cursor: 'pointer',
                  border: newColor === c ? '2px solid var(--text)' : '2px solid transparent',
                  flexShrink: 0,
                }}
                aria-label={c}
              />
            ))}
          </div>
          <div className="flex gap-2">
            <input
              ref={inputRef}
              type="text"
              value={newName}
              onChange={e => setNewName(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') handleCreate(e) }}
              placeholder="Tag name (e.g. convention, wedding, portrait)"
              className="flex-1 text-sm rounded-lg px-3 py-2 outline-none"
              style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border)', color: 'var(--text)' }}
              onFocus={e => e.target.style.borderColor = 'var(--border-strong)'}
              onBlur={e => e.target.style.borderColor = 'var(--border)'}
            />
            <Button onClick={handleCreate} disabled={creating || !newName.trim()}>
              <Plus size={14} />
              {creating ? 'Creating...' : 'Create'}
            </Button>
          </div>
        </div>

        {/* Tag list */}
        {tags.length === 0 ? (
          <div className="px-5 py-10 text-center" style={{ background: 'var(--surface)' }}>
            <div className="w-10 h-10 rounded-xl flex items-center justify-center mx-auto mb-3"
              style={{ background: 'var(--surface-raised)' }}>
              <Tag size={18} style={{ color: 'var(--text-muted)' }} />
            </div>
            <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>No tags yet</p>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Create your first tag above to start categorizing galleries</p>
          </div>
        ) : (
          <div style={{ background: 'var(--surface)' }}>
            {tags.map((tag, i) => (
              <div key={tag.id}>
                {i > 0 && <div style={{ borderTop: '1px solid var(--border)' }} />}

                {editingId === tag.id ? (
                  <div className="px-5 py-3 space-y-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {TAG_COLORS.map(c => (
                        <button
                          key={c}
                          onClick={() => setEditColor(c)}
                          style={{
                            width: 20, height: 20, borderRadius: '50%', background: c, cursor: 'pointer',
                            border: editColor === c ? '2px solid var(--text)' : '2px solid transparent',
                            flexShrink: 0,
                          }}
                          aria-label={c}
                        />
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={editName}
                        onChange={e => setEditName(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') handleUpdate(tag.id); if (e.key === 'Escape') setEditingId(null) }}
                        autoFocus
                        className="flex-1 text-sm rounded-lg px-3 py-2 outline-none"
                        style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border-strong)', color: 'var(--text)' }}
                      />
                      <Button onClick={() => handleUpdate(tag.id)}>Save</Button>
                      <button onClick={() => setEditingId(null)} className="text-sm px-3 py-1.5 rounded-lg"
                        style={{ background: 'var(--surface-raised)', color: 'var(--text-muted)', cursor: 'pointer', border: 'none' }}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : deletingId === tag.id ? (
                  <div className="px-5 py-3">
                    <DeleteConfirmRow
                      label={`"${tag.name}"` + (tag.usage_count > 0 ? ` (used in ${tag.usage_count} ${tag.usage_count === 1 ? 'gallery' : 'galleries'})` : '')}
                      onConfirm={() => handleDelete(tag.id)}
                      onCancel={() => setDeletingId(null)}
                    />
                  </div>
                ) : (
                  <div className="flex items-center gap-3 px-5 py-3">
                    <div style={{ width: 10, height: 10, borderRadius: '50%', background: tag.color || '#6366f1', flexShrink: 0 }} />
                    <span className="text-sm flex-1" style={{ color: 'var(--text)' }}>{tag.name}</span>
                    <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      {tag.usage_count} {tag.usage_count === 1 ? 'gallery' : 'galleries'}
                    </span>
                    <button onClick={() => startEdit(tag)}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', alignItems: 'center' }}>
                      <Pencil size={13} />
                    </button>
                    <button onClick={() => { setDeletingId(tag.id); setEditingId(null) }}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', alignItems: 'center' }}>
                      <X size={13} />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </SettingsSection>
    </div>
  )
}


// ── Contract Templates Tab ────────────────────────────────────────────────────

const CONTRACT_TEMPLATE_VARIABLES = [
  { tag: '{{client_name}}',          desc: 'Full client name' },
  { tag: '{{client_first_name}}',    desc: 'Client first name' },
  { tag: '{{client_email}}',         desc: 'Client email address' },
  { tag: '{{client_address}}',       desc: 'Client full address' },
  { tag: '{{photographer_name}}',    desc: 'Your display name' },
  { tag: '{{studio_name}}',          desc: 'Your business name' },
  { tag: '{{photographer_email}}',   desc: 'Your business email' },
  { tag: '{{photographer_phone}}',   desc: 'Your business phone' },
  { tag: '{{photographer_address}}', desc: 'Your full business address' },
  { tag: '{{governing_state}}',      desc: 'Governing state for contracts' },
  { tag: '{{gallery_title}}',        desc: 'Gallery title' },
  { tag: '{{event_name}}',           desc: 'Event name' },
  { tag: '{{event_date}}',           desc: 'Event date' },
  { tag: '{{session_name}}',         desc: 'Session name (sent from a session)' },
  { tag: '{{session_type}}',         desc: 'Session type' },
  { tag: '{{session_date}}',         desc: 'Session date' },
  { tag: '{{session_time}}',         desc: 'Session start – end time' },
  { tag: '{{session_start_time}}',   desc: 'Session start time' },
  { tag: '{{session_end_time}}',     desc: 'Session end time' },
  { tag: '{{session_location}}',     desc: 'Session location' },
  { tag: '{{today_date}}',           desc: 'Date contract is sent' },
  { tag: '{{sign_date}}',            desc: 'Date client signs' },
  { tag: '{{invoice_number}}',        desc: 'Invoice number (from the invoice picked when sending)' },
  { tag: '{{invoice_total}}',         desc: 'Invoice total' },
  { tag: '{{invoice_first_payment}}', desc: 'First installment, e.g. the retainer' },
  { tag: '{{invoice_final_payment}}', desc: 'Last installment, e.g. the remaining balance' },
  { tag: '{{invoice_final_due_date}}', desc: 'When the last installment is due' },
  { tag: '{{invoice_balance_due}}',   desc: 'Balance left to pay' },
  { tag: '{{invoice_due_date}}',      desc: 'Next payment due date' },
  { tag: '{{invoice_summary}}',       desc: 'Invoice number, total, payments and balance, one per line' },
  { tag: '{{invoice_details}}',       desc: 'The summary with every line item listed, one per line' },
]

// v1.6.0: session money variables that no longer fill in (sessions don't
// store fees any more). sql/119 swapped the three with clean invoice
// equivalents; anything left is flagged on the template row.
const RETIRED_CONTRACT_VARIABLES = [
  { tag: '{{retainer_amount}}', use: '{{invoice_first_payment}}' },
  { tag: '{{session_fee}}', use: '{{invoice_total}}' },
  { tag: '{{balance_due}}', use: '{{invoice_final_payment}} (or {{invoice_balance_due}} for everything still owed)' },
  { tag: '{{balance_due_date}}', use: '{{invoice_final_due_date}}' },
]

function ContractTemplatesTab({ onSaveState }) {
  const fresh = useNewAccount()
  const [fields, setFields] = useState({ name: '', body: '' })
  const {
    templates, loaded, editing, confirmDeleteId, saving,
    startNew, startEdit, cancelEdit, save, handleDuplicate, handleDelete, setConfirmDeleteId,
  } = useTemplateCollection(
    {
      get: getContractTemplates,
      create: createContractTemplate,
      update: updateContractTemplate,
      remove: deleteContractTemplate,
      duplicate: duplicateContractTemplate,
    },
    onSaveState
  )

  useEffect(() => {
    if (editing) setFields({ name: editing.name || '', body: editing.body || '' })
  }, [editing])

  const FORM_FIELDS = [
    { key: 'name', label: 'Template name', placeholder: 'e.g. Portrait Session Agreement', required: true },
    { key: 'body', label: 'Contract body', type: 'markdown', placeholder: 'Enter your contract text. Use {{variable}} placeholders where values should be filled automatically.', rows: 15 },
  ]

  const canSave = fields.name.trim() && fields.body.trim()

  return (
    <>
      {fresh ? (
        <TemplateGroup kind="contract" title="Contracts" empty="No contracts yet. Make one to send it for a digital signature, with names, dates and prices filled in." loaded={loaded} templates={templates} onNew={startNew} onEdit={startEdit} onDuplicate={handleDuplicate} onDelete={handleDelete}
          line={t => `Updated ${new Date(t.updated_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`}
          warn={t => RETIRED_CONTRACT_VARIABLES.filter(v => t.body.includes(v.tag)).map(v => `${v.tag} no longer fills in. Use ${v.use} instead.`)} />
      ) : (
      <SettingsSection
        title="Contract Templates"
        description="Reusable contract templates with auto-filled variables. Sent to clients for digital signature."
        action={
          <button onClick={startNew} className="flex items-center gap-1.5 text-sm font-medium px-3 py-1.5 rounded-lg"
            style={{ background: '#6366f1', color: '#fff', cursor: 'pointer', border: 'none' }}>
            <Plus size={14} />New Template
          </button>
        }>
        {!loaded ? null : templates.length === 0 ? (
          <div className="py-12 text-center" style={{ background: 'var(--surface)' }}>
            <p className="text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>No contract templates yet</p>
            <p className="text-xs mb-4" style={{ color: 'var(--text-muted)' }}>Create templates to quickly send contracts to clients for signature.</p>
            <button onClick={startNew} className="text-sm font-medium px-4 py-2 rounded-lg"
              style={{ background: '#6366f1', color: '#fff', border: 'none', cursor: 'pointer' }}>
              Create your first template
            </button>
          </div>
        ) : (
          <div style={{ background: 'var(--surface)' }}>
            {templates.map((t, i) => (
              <div key={t.id}>
                <div className="flex items-center justify-between px-5 py-4"
                  style={{ borderTop: i > 0 ? '1px solid var(--border)' : 'none' }}>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate" style={{ color: 'var(--text)' }}>{t.name}</p>
                    {RETIRED_CONTRACT_VARIABLES.filter(v => t.body.includes(v.tag)).map(v => (
                      <p key={v.tag} className="text-xs mt-0.5" style={{ color: 'var(--warning, #d97706)' }} data-testid="contract-template-retired-variable">
                        Needs update: {v.tag} no longer fills in. Try {v.use} instead.
                      </p>
                    ))}
                    <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                      {t.body.split('\n').filter(Boolean).length} lines
                      {' · '}Updated {new Date(t.updated_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 ml-4 shrink-0">
                    <button onClick={() => handleDuplicate(t)} title="Duplicate" className="p-1.5 rounded-lg"
                      style={{ background: 'var(--surface-raised)', cursor: 'pointer', border: 'none' }}>
                      <Copy size={13} style={{ color: 'var(--text-muted)' }} />
                    </button>
                    <button onClick={() => startEdit(t)} title="Edit" className="p-1.5 rounded-lg"
                      style={{ background: 'var(--surface-raised)', cursor: 'pointer', border: 'none' }}>
                      <Pencil size={13} style={{ color: 'var(--text-muted)' }} />
                    </button>
                    <button onClick={() => setConfirmDeleteId(confirmDeleteId === t.id ? null : t.id)} title="Delete"
                      className="p-1.5 rounded-lg"
                      style={{ background: confirmDeleteId === t.id ? 'var(--danger-subtle)' : 'var(--surface-raised)', cursor: 'pointer', border: 'none' }}>
                      <Trash2 size={13} style={{ color: confirmDeleteId === t.id ? 'var(--danger)' : 'var(--text-muted)' }} />
                    </button>
                  </div>
                </div>
                {confirmDeleteId === t.id && (
                  <div className="px-5 py-4" style={{ borderTop: '1px solid var(--border)' }}>
                    <DeleteConfirmRow label={`"${t.name}"`} onConfirm={() => handleDelete(t.id)} onCancel={() => setConfirmDeleteId(null)} />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </SettingsSection>
      )}

      {editing !== null && (
        <TemplateEditorModal
          title={editing?.id ? 'Edit Contract Template' : 'New Contract Template'}
          fields={FORM_FIELDS}
          values={fields}
          onChange={(key, value) => setFields(f => ({ ...f, [key]: value }))}
          variables={CONTRACT_TEMPLATE_VARIABLES}
          saving={saving}
          canSave={canSave}
          onSave={() => save(fields)}
          onClose={cancelEdit}
        />
      )}
    </>
  )
}

const BASE_ACCOUNT_TABS = [
  { id: 'profile',         label: 'Profile' },
  { id: 'watermarks',      label: 'Watermarks' },
  { id: 'templates',       label: 'Templates' },
  { id: 'social',          label: 'Social' },
  { id: 'payment',         label: 'Invoicing' },
  { id: 'notifications',   label: 'Notifications' },
  { id: 'tags',            label: 'Tags' },
]

const TEMPLATE_VARIABLES = [
  { tag: '{{gallery_name}}',  desc: 'Gallery title' },
  { tag: '{{client_name}}',   desc: 'Client name' },
  { tag: '{{event_date}}',    desc: 'Event date' },
  { tag: '{{my_name}}',       desc: 'Your display name' },
  { tag: '{{business_name}}', desc: 'Your business name' },
  { tag: '{{gallery_url}}',   desc: 'Gallery link' },
  { tag: '{{password}}',      desc: 'Gallery password' },
  { tag: '{{download_pin}}',  desc: 'Download PIN' },
  { tag: '{{event_name}}',    desc: 'Event name' },
  { tag: '{{expiry_date}}',   desc: 'Gallery expiry date' },
]

function SaveIndicator({ state }) {
  if (state === 'idle') return null
  const config = {
    saved: { text: 'Changes saved', color: 'var(--success)', bg: 'var(--success-subtle)', border: 'var(--success)', icon: true },
    error: { text: 'Failed to save', color: 'var(--danger)', bg: 'var(--danger-subtle)', border: 'var(--danger)' },
  }
  const { text, color, bg, border, icon } = config[state]
  return (
    <div role="status" className="fixed bottom-24 md:bottom-6 right-6 flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium shadow-lg z-50"
      style={{ background: bg, color, border: `1px solid ${border}40` }}>
      {icon && <CheckCircle size={14} />}{text}
    </div>
  )
}

function DeleteConfirmRow({ label, onConfirm, onCancel }) {
  return (
    <div className="flex items-center gap-2 px-3 py-2 rounded-xl" style={{ background: 'var(--danger-subtle)', border: '1px solid var(--danger)' }}>
      <p className="text-xs flex-1 font-medium" style={{ color: 'var(--danger)' }}>Delete {label}?</p>
      <button onClick={onConfirm} className="text-xs px-2.5 py-1 rounded-lg font-medium" style={{ background: 'var(--danger)', color: '#fff', cursor: 'pointer' }}>Delete</button>
      <button onClick={onCancel} className="text-xs px-2.5 py-1 rounded-lg font-medium" style={{ background: 'var(--surface-raised)', color: 'var(--text)', cursor: 'pointer' }}>Cancel</button>
    </div>
  )
}

// ── Profile Tab ───────────────────────────────────────────────────────────────

// part: for the New UI, one of 'profile', 'business', 'logos', 'storage' or 'signin'.
function ProfileTab({ user, onSaveState, part }) {
  const [displayName, setDisplayName] = useState('')
  const [businessName, setBusinessName] = useState('')
  const [businessAddress, setBusinessAddress] = useState('')
  const [businessCity, setBusinessCity] = useState('')
  const [businessState, setBusinessState] = useState('')
  const [businessZip, setBusinessZip] = useState('')
  const [businessEmail, setBusinessEmail] = useState('')
  const [businessPhone, setBusinessPhone] = useState('')
  const [governingState, setGoverningState] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [newEmail, setNewEmail] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [securityMsg, setSecurityMsg] = useState(null)
  const [savingSecurity, setSavingSecurity] = useState(false)
  const [avatarUrl, setAvatarUrl] = useState(null)
  const [storageInfo, setStorageInfo] = useState(null)
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const [cropSrc, setCropSrc] = useState(null)
  const avatarInputRef = useRef(null)
  const logoInputRef = useRef(null)
  const [logoUrl, setLogoUrl] = useState(null)
  const [uploadingLogo, setUploadingLogo] = useState(false)
  const darkLogoInputRef = useRef(null)
  const [darkLogoUrl, setDarkLogoUrl] = useState(null)
  const [uploadingDarkLogo, setUploadingDarkLogo] = useState(false)
  const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL

  useEffect(() => {
    if (!user) return
    Promise.all([
      supabase.from('photographers').select('display_name, business_name, business_address, business_city, business_state, business_zip, business_email, business_phone, governing_state, avatar_r2_key, logo_r2_key, logo_dark_r2_key').eq('id', user.id).single(),
      supabase.from('photographer_storage').select('*, storage_tiers(name, storage_gb)').eq('photographer_id', user.id).single(),
      supabase.from('galleries').select('id').eq('photographer_id', user.id),
    ]).then(async ([{ data }, { data: storageRow }, { data: galleries }]) => {
      if (storageRow) {
        const galleryIds = (galleries || []).map(g => g.id)
        let bytesUsed = storageRow.bytes_used || 0
        if (galleryIds.length > 0) {
          const { data: imgs } = await supabase.from('gallery_images').select('file_size, preview_size').in('gallery_id', galleryIds).is('deleted_at', null)
          // Only count original file sizes — previews and web files are system infrastructure
          bytesUsed = (imgs || []).reduce((sum, img) => sum + (img.file_size || 0), 0)
        }
        setStorageInfo({ bytesUsed, tier: storageRow.storage_tiers })
      }
        setDisplayName(data?.display_name || '')
        setBusinessName(data?.business_name || '')
        setBusinessAddress(data?.business_address || '')
        setBusinessCity(data?.business_city || '')
        setBusinessState(data?.business_state || '')
        setBusinessZip(data?.business_zip || '')
        setBusinessEmail(data?.business_email || '')
        setBusinessPhone(data?.business_phone || '')
        setGoverningState(data?.governing_state || '')
        if (data?.avatar_r2_key) {
          const { data: { session } } = await supabase.auth.getSession()
          const resp = await fetch(`${WORKER_URL}/watermark/${encodeURIComponent(data.avatar_r2_key)}`, { headers: { Authorization: `Bearer ${session.access_token}` } })
          if (resp.ok) { const blob = await resp.blob(); setAvatarUrl(URL.createObjectURL(blob)) }
        }
        if (data?.logo_r2_key) {
          const { data: { session } } = await supabase.auth.getSession()
          const resp = await fetch(`${WORKER_URL}/watermark/${encodeURIComponent(data.logo_r2_key)}`, { headers: { Authorization: `Bearer ${session.access_token}` } })
          if (resp.ok) { const blob = await resp.blob(); setLogoUrl(URL.createObjectURL(blob)) }
        }
        if (data?.logo_dark_r2_key) {
          const { data: { session } } = await supabase.auth.getSession()
          const resp = await fetch(`${WORKER_URL}/watermark/${encodeURIComponent(data.logo_dark_r2_key)}`, { headers: { Authorization: `Bearer ${session.access_token}` } })
          if (resp.ok) { const blob = await resp.blob(); setDarkLogoUrl(URL.createObjectURL(blob)) }
        }
        setLoaded(true)
    })
  }, [user])

  function formatBytes(bytes) {
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
  }

  function handleFileSelect(e) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => setCropSrc(reader.result)
    reader.readAsDataURL(file)
    e.target.value = ''
  }

  async function handleCropSave(croppedAreaPixels) {
    setUploadingAvatar(true)
    try {
      const croppedBlob = await getCroppedImg(cropSrc, croppedAreaPixels)
      const { data: { session } } = await supabase.auth.getSession()
      const { data: existing } = await supabase.from('photographers').select('avatar_r2_key').eq('id', user.id).single()
      if (existing?.avatar_r2_key) {
        await fetch(`${WORKER_URL}/delete/${encodeURIComponent(existing.avatar_r2_key)}`, {
          method: 'DELETE', headers: { Authorization: `Bearer ${session.access_token}` }
        }).catch(() => {})
      }
      const r2Key = `photographers/${user.id}/watermarks/avatar-${crypto.randomUUID()}.jpg`
      const formData = new FormData()
      formData.append('file', new File([croppedBlob], 'avatar.jpg', { type: 'image/jpeg' }))
      formData.append('key', r2Key)
      const resp = await fetch(`${WORKER_URL}/watermark-upload`, { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}` }, body: formData })
      const result = await resp.json()
      if (!result.ok) throw new Error(result.error || 'Upload failed')
      await supabase.from('photographers').update({ avatar_r2_key: r2Key, updated_at: new Date().toISOString() }).eq('id', user.id)
      setAvatarUrl(URL.createObjectURL(croppedBlob))
      setCropSrc(null)
      window.dispatchEvent(new CustomEvent('fv-avatar-updated'))
      onSaveState('saved')
    } catch { onSaveState('error') }
    finally { setUploadingAvatar(false) }
  }

  async function convertSvgToPng(svgFile) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(svgFile)
      const img = new Image()
      img.onload = () => {
        const w = img.naturalWidth || 800
        const h = img.naturalHeight || 400
        const scale = Math.min(1, 1600 / Math.max(w, h))
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(w * scale)
        canvas.height = Math.round(h * scale)
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        URL.revokeObjectURL(url)
        canvas.toBlob(blob => {
          if (!blob || blob.size < 100) reject(new Error('SVG conversion produced blank image'))
          else resolve(blob)
        }, 'image/png')
      }
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Failed to load SVG')) }
      img.src = url
    })
  }

  async function handleLogoSelect(e) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''
    setUploadingLogo(true)
    try {
      let uploadFile = file
      if (file.type === 'image/svg+xml' || file.name.endsWith('.svg')) {
        const pngBlob = await convertSvgToPng(file)
        uploadFile = new File([pngBlob], file.name.replace(/\.svg$/i, '.png'), { type: 'image/png' })
      }
      const { data: { session } } = await supabase.auth.getSession()
      const { data: existing } = await supabase.from('photographers').select('logo_r2_key').eq('id', user.id).single()
      if (existing?.logo_r2_key) {
        await fetch(`${WORKER_URL}/delete/${encodeURIComponent(existing.logo_r2_key)}`, {
          method: 'DELETE', headers: { Authorization: `Bearer ${session.access_token}` }
        }).catch(() => {})
      }
      const ext = uploadFile.name.split('.').pop()
      const r2Key = `photographers/${user.id}/logos/logo-${crypto.randomUUID()}.${ext}`
      const formData = new FormData()
      formData.append('file', uploadFile)
      formData.append('key', r2Key)
      const resp = await fetch(`${WORKER_URL}/watermark-upload`, { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}` }, body: formData })
      const result = await resp.json()
      if (!result.ok) throw new Error(result.error || 'Upload failed')
      await supabase.from('photographers').update({ logo_r2_key: r2Key, updated_at: new Date().toISOString() }).eq('id', user.id)
      setLogoUrl(URL.createObjectURL(uploadFile))
      onSaveState('saved')
    } catch (err) {
      console.error('Logo upload error:', err)
      onSaveState('error')
    } finally { setUploadingLogo(false) }
  }

  async function handleDarkLogoSelect(e) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''
    setUploadingDarkLogo(true)
    try {
      let uploadFile = file
      if (file.type === 'image/svg+xml' || file.name.endsWith('.svg')) {
        const pngBlob = await convertSvgToPng(file)
        uploadFile = new File([pngBlob], file.name.replace(/\.svg$/i, '.png'), { type: 'image/png' })
      }
      const { data: { session } } = await supabase.auth.getSession()
      const { data: existing } = await supabase.from('photographers').select('logo_dark_r2_key').eq('id', user.id).single()
      if (existing?.logo_dark_r2_key) {
        await fetch(`${WORKER_URL}/delete/${encodeURIComponent(existing.logo_dark_r2_key)}`, {
          method: 'DELETE', headers: { Authorization: `Bearer ${session.access_token}` }
        }).catch(() => {})
      }
      const ext = uploadFile.name.split('.').pop()
      const r2Key = `photographers/${user.id}/logos/logo-dark-${crypto.randomUUID()}.${ext}`
      const formData = new FormData()
      formData.append('file', uploadFile)
      formData.append('key', r2Key)
      const resp = await fetch(`${WORKER_URL}/watermark-upload`, { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}` }, body: formData })
      const result = await resp.json()
      if (!result.ok) throw new Error(result.error || 'Upload failed')
      await supabase.from('photographers').update({ logo_dark_r2_key: r2Key, updated_at: new Date().toISOString() }).eq('id', user.id)
      setDarkLogoUrl(URL.createObjectURL(uploadFile))
      onSaveState('saved')
    } catch (err) {
      console.error('Dark logo upload error:', err)
      onSaveState('error')
    } finally { setUploadingDarkLogo(false) }
  }

  async function handleDarkLogoRemove() {
    setUploadingDarkLogo(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const { data: existing } = await supabase.from('photographers').select('logo_dark_r2_key').eq('id', user.id).single()
      if (existing?.logo_dark_r2_key) {
        await fetch(`${WORKER_URL}/delete/${encodeURIComponent(existing.logo_dark_r2_key)}`, {
          method: 'DELETE', headers: { Authorization: `Bearer ${session.access_token}` }
        }).catch(() => {})
      }
      await supabase.from('photographers').update({ logo_dark_r2_key: null, updated_at: new Date().toISOString() }).eq('id', user.id)
      setDarkLogoUrl(null)
      onSaveState('saved')
    } catch { onSaveState('error') }
    finally { setUploadingDarkLogo(false) }
  }

  async function handleLogoRemove() {
    setUploadingLogo(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const { data: existing } = await supabase.from('photographers').select('logo_r2_key').eq('id', user.id).single()
      if (existing?.logo_r2_key) {
        await fetch(`${WORKER_URL}/delete/${encodeURIComponent(existing.logo_r2_key)}`, {
          method: 'DELETE', headers: { Authorization: `Bearer ${session.access_token}` }
        }).catch(() => {})
      }
      await supabase.from('photographers').update({ logo_r2_key: null, updated_at: new Date().toISOString() }).eq('id', user.id)
      setLogoUrl(null)
      onSaveState('saved')
    } catch { onSaveState('error') }
    finally { setUploadingLogo(false) }
  }

  async function save() {
    try {
      const { error } = await supabase.from('photographers').update({
          display_name: displayName,
          business_name: businessName,
          business_address: businessAddress || null,
          business_city: businessCity || null,
          business_state: businessState || null,
          business_zip: businessZip || null,
          business_email: businessEmail || null,
          business_phone: businessPhone || null,
          governing_state: governingState || null,
          updated_at: new Date().toISOString()
        }).eq('id', user.id)
      if (error) throw error
      onSaveState('saved')
    } catch { onSaveState('error') }
  }

  // Saves directly with the values the autocomplete just returned, rather
  // than calling save() (which would read businessCity/State/Zip from this
  // render's closure -- still the pre-selection values, since setState
  // hasn't applied yet when this runs).
  async function handleAddressSelect({ address, city, state, zip }) {
    setBusinessAddress(address)
    if (city) setBusinessCity(city)
    if (state) setBusinessState(state)
    if (zip) setBusinessZip(zip)
    try {
      const { error } = await supabase.from('photographers').update({
          business_address: address || null,
          business_city: city || businessCity || null,
          business_state: state || businessState || null,
          business_zip: zip || businessZip || null,
          updated_at: new Date().toISOString()
        }).eq('id', user.id)
      if (error) throw error
      onSaveState('saved')
    } catch { onSaveState('error') }
  }

  async function handleEmailChange() {
    if (!newEmail.trim()) return
    setSavingSecurity(true); setSecurityMsg(null)
    try {
      const { error } = await supabase.auth.updateUser({ email: newEmail.trim() })
      if (error) throw error
      setSecurityMsg({ ok: true, text: 'Confirmation email sent. Check your inbox to confirm the new address.' })
      setNewEmail('')
    } catch (err) { setSecurityMsg({ ok: false, text: err.message }) }
    finally { setSavingSecurity(false) }
  }

  async function handlePasswordChange() {
    if (!newPassword || newPassword !== confirmPassword) { setSecurityMsg({ ok: false, text: 'Passwords do not match.' }); return }
    if (newPassword.length < 8) { setSecurityMsg({ ok: false, text: 'Password must be at least 8 characters.' }); return }
    setSavingSecurity(true); setSecurityMsg(null)
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword })
      if (error) throw error
      setSecurityMsg({ ok: true, text: 'Password updated successfully.' })
      setNewPassword(''); setConfirmPassword('')
    } catch (err) { setSecurityMsg({ ok: false, text: err.message }) }
    finally { setSavingSecurity(false) }
  }

  if (!loaded) return null
  const initials = (displayName || user?.email || '?')[0].toUpperCase()

  const avatarField = (
    <>
          <div className="flex items-center gap-4">
            <button onClick={() => avatarInputRef.current?.click()} style={{ cursor: 'pointer', background: 'none', border: 'none', padding: 0, position: 'relative' }} title="Change profile photo">
              <div className="w-16 h-16 rounded-full overflow-hidden flex items-center justify-center text-lg font-medium" style={{ background: 'var(--surface-raised)', color: 'var(--text)', flexShrink: 0 }}>
                {avatarUrl ? <img src={avatarUrl} alt="Avatar" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : initials}
              </div>
              {uploadingAvatar && (
                <div className="absolute inset-0 rounded-full flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.4)' }}>
                  <div className="w-4 h-4 border-2 border-t-transparent rounded-full animate-spin" style={{ borderColor: '#fff', borderTopColor: 'transparent' }} />
                </div>
              )}
            </button>
            <div>
              <button onClick={() => avatarInputRef.current?.click()} className="text-sm font-medium" style={{ color: 'var(--accent)', cursor: 'pointer', background: 'none', border: 'none', padding: 0 }}>
                {avatarUrl ? 'Change photo' : 'Upload photo'}
              </button>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>JPG or PNG, shown in the app header</p>
            </div>
            <input ref={avatarInputRef} type="file" accept="image/jpeg,image/png,image/webp" style={{ display: 'none' }} onChange={handleFileSelect} />
          </div>
          {cropSrc && <AvatarCropModal imageSrc={cropSrc} onSave={handleCropSave} onCancel={() => setCropSrc(null)} saving={uploadingAvatar} />}
    </>
  )
  const nameField = (
    <>
          <Input label="Display name" value={displayName} onChange={setDisplayName} onBlur={save} placeholder="Your name" />
    </>
  )
  const businessNameField = (
    <>
          <Input label="Business / Studio name" value={businessName} onChange={setBusinessName} onBlur={save} placeholder="e.g. Docker Cap Photography" hint="Used in gallery emails and client-facing communications" />
    </>
  )
  const logoFields = (
    <>
          {/* Logo upload */}
          <div>
            <label className="text-sm font-medium block mb-1.5" style={{ color: 'var(--text)' }}>Studio logo</label>
            <div className="flex items-center gap-4">
              <button onClick={() => logoInputRef.current?.click()} disabled={uploadingLogo} title="Upload logo" style={{ width: 120, height: 56, flexShrink: 0, background: 'var(--surface-raised)', border: '1px dashed var(--border)', borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', padding: 0, position: 'relative', overflow: 'hidden', transition: 'border-color 0.15s' }}
                onMouseEnter={e => e.currentTarget.style.borderColor = 'var(--accent)'}
                onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--border)'}>
                {logoUrl
                  ? <img src={logoUrl} alt="Studio logo" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', padding: 8 }} />
                  : <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                      <ImageIcon size={18} style={{ color: 'var(--text-muted)', opacity: 0.5 }} />
                      <span style={{ fontSize: 10, color: 'var(--text-muted)', opacity: 0.7 }}>Click to upload</span>
                    </div>}
                {uploadingLogo && (
                  <div className="absolute inset-0 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.3)', borderRadius: 12 }}>
                    <div className="w-4 h-4 border-2 rounded-full animate-spin" style={{ borderColor: '#fff', borderTopColor: 'transparent' }} />
                  </div>
                )}
              </button>
              <div className="space-y-1">
                <button onClick={() => logoInputRef.current?.click()} disabled={uploadingLogo} className="text-sm font-medium block" style={{ color: 'var(--accent)', cursor: 'pointer', background: 'none', border: 'none', padding: 0 }}>
                  {logoUrl ? 'Replace logo' : 'Upload logo'}
                </button>
                {logoUrl && (
                  <button onClick={handleLogoRemove} disabled={uploadingLogo} className="text-sm block" style={{ color: 'var(--text-muted)', cursor: 'pointer', background: 'none', border: 'none', padding: 0 }}>
                    Remove
                  </button>
                )}
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>PNG, JPG, or SVG · Shown in galleries and emails</p>
              </div>
            </div>
            <input ref={logoInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" style={{ display: 'none' }} onChange={handleLogoSelect} />
          </div>

          {/* Dark logo (v1.7.2): for light backgrounds. The Client Portal and the website use it. */}
          <div>
            <label className="text-sm font-medium block mb-1.5" style={{ color: 'var(--text)' }}>Dark logo <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(optional)</span></label>
            <div className="flex items-center gap-4">
              <button onClick={() => darkLogoInputRef.current?.click()} disabled={uploadingDarkLogo} title="Upload dark logo" data-testid="profile-dark-logo-tile" style={{ width: 120, height: 56, flexShrink: 0, background: '#f3f4f6', border: '1px dashed #c7cbd3', borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', position: 'relative', overflow: 'hidden' }}>
                {darkLogoUrl
                  ? <img src={darkLogoUrl} alt="Dark studio logo" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', padding: 8 }} />
                  : <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                      <ImageIcon size={18} style={{ color: '#6b7280', opacity: 0.6 }} />
                      <span style={{ fontSize: 10, color: '#6b7280' }}>Click to upload</span>
                    </div>}
                {uploadingDarkLogo && (
                  <div className="absolute inset-0 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.3)', borderRadius: 12 }}>
                    <div className="w-4 h-4 border-2 rounded-full animate-spin" style={{ borderColor: '#fff', borderTopColor: 'transparent' }} />
                  </div>
                )}
              </button>
              <div className="space-y-1">
                <button onClick={() => darkLogoInputRef.current?.click()} disabled={uploadingDarkLogo} className="text-sm font-medium block" style={{ color: 'var(--accent)', cursor: 'pointer', background: 'none', border: 'none', padding: 0 }}>
                  {darkLogoUrl ? 'Replace dark logo' : 'Upload dark logo'}
                </button>
                {darkLogoUrl && (
                  <button onClick={handleDarkLogoRemove} disabled={uploadingDarkLogo} className="text-sm block" style={{ color: 'var(--text-muted)', cursor: 'pointer', background: 'none', border: 'none', padding: 0 }}>
                    Remove
                  </button>
                )}
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>A dark-colored version for light backgrounds. Your studio logo above is the light-colored one for dark backgrounds. Used by the Client Portal and your website.</p>
              </div>
            </div>
            <input ref={darkLogoInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" style={{ display: 'none' }} onChange={handleDarkLogoSelect} />
          </div>
    </>
  )
  const contactFields = (
    <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Business email" value={businessEmail} onChange={setBusinessEmail} onBlur={save} placeholder="contact@yourstudio.com" type="email" />
            <Input label="Business phone" value={businessPhone} onChange={setBusinessPhone} onBlur={save} placeholder="(555) 000-0000" />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" style={{ color: 'var(--text)' }}>Street address</label>
            <AddressAutocomplete
              value={businessAddress}
              onChange={setBusinessAddress}
              onSelect={handleAddressSelect}
              onFocus={e => e.target.style.borderColor = 'var(--border-strong)'}
              onBlur={e => { e.target.style.borderColor = 'var(--border)'; save() }}
              style={{ width: '100%', background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 8, padding: '9px 12px', fontSize: 14, outline: 'none', transition: 'border-color 0.15s' }}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input label="City" value={businessCity} onChange={setBusinessCity} onBlur={save} placeholder="Columbus" />
            <Input label="State" value={businessState} onChange={setBusinessState} onBlur={save} placeholder="OH" />
            <Input label="ZIP" value={businessZip} onChange={setBusinessZip} onBlur={save} placeholder="43215" />
          </div>
          <Input label="Governing state (for contracts)" value={governingState} onChange={setGoverningState} onBlur={save} placeholder="e.g. Ohio" hint="The state whose laws govern your contracts." />
    </>
  )
  const accountEmail = (
    <>
          <div>
            <label className="text-sm font-medium block mb-1" style={{ color: 'var(--text)' }}>Account Email</label>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{user?.email}</p>
          </div>
    </>
  )
  const storageSection = (
    <>
      {storageInfo && (
        <SettingsSection title="Storage" description="Your current storage usage and plan.">
          <div className="px-5 py-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm" style={{ color: 'var(--text)' }}>{formatBytes(storageInfo.bytesUsed)} used</span>
              <span className="text-sm" style={{ color: 'var(--text-muted)' }}>{storageInfo.tier?.name || 'Free'} · {storageInfo.tier?.storage_gb ? `${storageInfo.tier.storage_gb} GB` : '—'}</span>
            </div>
            <div className="w-full h-2 rounded-full overflow-hidden" style={{ background: 'var(--surface-raised)' }}>
              <div className="h-full rounded-full transition-all" style={{
                width: storageInfo.tier?.storage_gb
                  ? `${Math.min((storageInfo.bytesUsed / (storageInfo.tier.storage_gb * 1024 * 1024 * 1024)) * 100, 100)}%`
                  : '0%',
                background: 'var(--accent)'
              }} />
            </div>
          </div>
        </SettingsSection>
      )}
    </>
  )
  const securitySection = (
    <>
      <SettingsSection title="Security" description="Update your email address and password.">
        <div className="px-5 py-4 space-y-4" style={{ background: 'var(--surface)' }}>
          <div className="space-y-2">
            <Input label="New email address" value={newEmail} onChange={setNewEmail} placeholder={user?.email} hint="A confirmation link will be sent to the new address." />
            <Button variant="secondary" onClick={handleEmailChange} disabled={!newEmail.trim() || savingSecurity}>Update Email</Button>
          </div>
          <div style={{ borderTop: '1px solid var(--border)' }} />
          <div className="space-y-2">
            <Input label="New password" value={newPassword} onChange={setNewPassword} type="password" placeholder="Min. 8 characters" />
            <Input label="Confirm new password" value={confirmPassword} onChange={setConfirmPassword} type="password" placeholder="Re-enter new password" />
            <Button variant="secondary" onClick={handlePasswordChange} disabled={!newPassword || !confirmPassword || savingSecurity}>Update Password</Button>
          </div>
          {securityMsg && <p className="text-sm" style={{ color: securityMsg.ok ? 'var(--success)' : 'var(--danger)' }}>{securityMsg.text}</p>}
        </div>
      </SettingsSection>
    </>
  )

  if (part) {
    const card = fields => <section className="rounded-2xl p-5 space-y-5" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>{fields}</section>
    return { profile: card(<>{avatarField}{nameField}{accountEmail}</>), business: card(<>{businessNameField}{contactFields}</>), logos: card(logoFields), storage: storageSection, signin: <>{securitySection}<PosePinSection /></> }[part]
  }

  return (
    <div className="space-y-4">
      <SettingsSection title="Personal Information" description="Your name, photo, and business details.">
        <div className="px-5 py-4 space-y-4" style={{ background: 'var(--surface)' }}>
          {avatarField}
          {nameField}
          {businessNameField}

          {logoFields}
          {contactFields}
          {accountEmail}
        </div>
      </SettingsSection>

      <CustomDomainSection photographerId={user?.id} />

      <MicrositeSection />

      {storageSection}

      {securitySection}

      <PosePinSection />
    </div>
  )
}

// ── Watermarks Tab ────────────────────────────────────────────────────────────

function WatermarksTab({ onSaveState }) {
  const [watermarks, setWatermarks] = useState([])
  const [activeId, setActiveId] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)
  const fileInputRef = useRef(null)

  useEffect(() => {
    getWatermarks().then(wms => { setWatermarks(wms); setLoaded(true) })
    supabase.auth.getUser().then(({ data: { user } }) => {
      supabase.from('photographers').select('active_watermark_id').eq('id', user.id).single()
        .then(({ data }) => setActiveId(data?.active_watermark_id || null))
    })
  }, [])

  async function handleUpload(e) {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      setUploading(true)
      const isSvg = file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')
      let uploadFile = file
      let label = file.name.replace(/\.[^.]+$/, '')
      if (isSvg) {
        const pngBlob = await svgToPngBlob(file, 2000)
        uploadFile = new File([pngBlob], label + '.png', { type: 'image/png' })
      }
      const wm = await uploadWatermark(uploadFile, label)
      setWatermarks(prev => [wm, ...prev])
      if (watermarks.length === 0) { await setActiveWatermark(wm.id); setActiveId(wm.id) }
      onSaveState('saved')
    } catch { onSaveState('error') }
    finally { setUploading(false); e.target.value = '' }
  }

  async function handleSetActive(id) {
    try { await setActiveWatermark(id); setActiveId(id); onSaveState('saved') }
    catch { onSaveState('error') }
  }

  async function handleUpdate(id, updates) {
    try {
      const updated = await updateWatermark(id, updates)
      setWatermarks(prev => prev.map(w => w.id === id ? updated : w))
      onSaveState('saved')
    } catch { onSaveState('error') }
  }

  async function handleDelete(id) {
    try {
      await deleteWatermark(id)
      setWatermarks(prev => prev.filter(w => w.id !== id))
      if (activeId === id) { await setActiveWatermark(null); setActiveId(null) }
      setConfirmDeleteId(null)
      onSaveState('saved')
    } catch { onSaveState('error') }
  }

  return (
    <SettingsSection title="Watermarks" description="Watermarks are applied to image previews. The active watermark is used for new uploads.">
      <div className="px-5 py-4" style={{ background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
        <input ref={fileInputRef} type="file" accept="image/*" onChange={handleUpload} className="sr-only" />
        <Button variant="secondary" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
          <Upload size={14} />{uploading ? 'Uploading…' : 'Upload watermark image'}
        </Button>
        <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>PNG or SVG with transparency recommended. Max 5 MB. SVGs are automatically converted to PNG.</p>
      </div>
      {watermarks.length === 0 ? (
        <div className="px-5 py-8 text-center" style={{ background: 'var(--surface)' }}>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No watermarks yet. Upload one above.</p>
        </div>
      ) : (
        <div className="p-5 grid grid-cols-1 gap-4" style={{ background: 'var(--surface)' }}>
          {watermarks.map(wm => (
            <div key={wm.id} className="space-y-2">
              <WatermarkCard watermark={wm} isActive={wm.id === activeId} onSetActive={handleSetActive} onUpdate={handleUpdate} onDelete={() => setConfirmDeleteId(wm.id)} />
              {confirmDeleteId === wm.id && <DeleteConfirmRow label="this watermark" onConfirm={() => handleDelete(wm.id)} onCancel={() => setConfirmDeleteId(null)} />}
            </div>
          ))}
        </div>
      )}
    </SettingsSection>
  )
}

// ── Gallery Templates Tab ─────────────────────────────────────────────────────

function GalleryTemplatesTab({ onSaveState }) {
  const fresh = useNewAccount()
  const [editName, setEditName] = useState('')
  const [editTheme, setEditTheme] = useState('light')
  const [editGridSize, setEditGridSize] = useState('medium')
  const [editGridSpacing, setEditGridSpacing] = useState('tight')
  const [editSets, setEditSets] = useState([''])
  const [editSetsNoDownloads, setEditSetsNoDownloads] = useState([false]) // parallel to editSets
  const [editAllowDownloads, setEditAllowDownloads] = useState(true)
  const [editDownloadWatermarked, setEditDownloadWatermarked] = useState(false)
  const [editAllowHiresDownload, setEditAllowHiresDownload] = useState(false)
  const [editAllowFavorites, setEditAllowFavorites] = useState(true)
  const [editAllowComments, setEditAllowComments] = useState(true)
  const [editRequirePassword, setEditRequirePassword] = useState(false)
  const [editRequireDownloadPin, setEditRequireDownloadPin] = useState(false)
  const [editWatermarkId, setEditWatermarkId] = useState(null)
  const [editNoWatermark, setEditNoWatermark] = useState(false)
  const [availableWatermarks, setAvailableWatermarks] = useState([])

  const {
    templates, loaded, editing, confirmDeleteId, saving,
    startNew, startEdit, cancelEdit, save, handleDuplicate, handleDelete, setConfirmDeleteId,
  } = useTemplateCollection(
    {
      get: getGalleryTemplates,
      create: createGalleryTemplate,
      update: updateGalleryTemplate,
      remove: deleteGalleryTemplate,
      duplicate: duplicateGalleryTemplate,
    },
    onSaveState
  )

  useEffect(() => {
    getWatermarks().then(setAvailableWatermarks).catch(() => {})
  }, [])

  // Sync local field state whenever a template is opened for editing (or
  // "New" opens editing = {}) -- same pattern as Email/Contract, just a
  // larger field set given Gallery's richer settings. Gallery renders its
  // own form via TemplateEditorModal's `children` escape hatch rather than
  // its generic `fields` config, since none of theme swatches / grid-size
  // toggle groups / dynamic sets list / access-toggle rows fit a flat
  // text-or-markdown field shape.
  useEffect(() => {
    if (!editing) return
    setEditName(editing.name || '')
    setEditTheme(editing.theme_color || 'light')
    setEditGridSize(editing.grid_size || 'medium')
    setEditGridSpacing(editing.grid_spacing || 'tight')
    setEditSets(editing.sets?.length ? [...editing.sets] : [''])
    setEditSetsNoDownloads(editing.sets?.length ? editing.sets.map(n => (editing.no_download_sets || []).includes(n)) : [false])
    setEditAllowDownloads(editing.allow_downloads ?? true)
    setEditDownloadWatermarked(editing.download_watermarked ?? false)
    setEditAllowHiresDownload(editing.allow_hires_download ?? false)
    setEditAllowFavorites(editing.allow_favorites ?? true)
    setEditAllowComments(editing.allow_comments ?? true)
    setEditRequirePassword(editing.require_password ?? false)
    setEditRequireDownloadPin(editing.require_download_pin ?? false)
    setEditWatermarkId(editing.watermark_id || null)
    setEditNoWatermark(editing.no_watermark ?? false)
  }, [editing])

  const validSets = editSets.filter(s => s.trim())
  const canSave = editName.trim() && validSets.length > 0

  function handleSaveClick() {
    save({
      name: editName,
      themeColor: editTheme,
      gridSize: editGridSize,
      gridSpacing: editGridSpacing,
      sets: validSets,
      noDownloadSets: editSets.filter((s, i) => s.trim() && editSetsNoDownloads[i]),
      allowDownloads: editAllowDownloads,
      downloadWatermarked: editDownloadWatermarked,
      allowHiresDownload: editAllowHiresDownload,
      allowFavorites: editAllowFavorites,
      allowComments: editAllowComments,
      requirePassword: editRequirePassword,
      requireDownloadPin: editRequireDownloadPin,
      watermarkId: editWatermarkId,
      noWatermark: editNoWatermark,
    })
  }

  return (
    <>
      {fresh ? (
        <TemplateGroup kind="gallery" title="Gallery settings" empty="No templates yet. Save the look, sets and access you use often, to start a gallery with them." loaded={loaded} templates={templates} onNew={startNew} onEdit={startEdit} onDuplicate={handleDuplicate} onDelete={handleDelete}
          line={t => [getTheme(t.theme_color).label, ...t.sets].join(', ')}
          before={t => <span className="shrink-0 flex gap-1" aria-hidden="true">{['bg', 'surface', 'accent'].map(c => <span key={c} className="w-3.5 h-3.5 rounded-full" style={{ background: getTheme(t.theme_color)[c], border: '1px solid var(--border)' }} />)}</span>} />
      ) : (
      <SettingsSection
        title="Gallery Templates"
        description="Pre-fill display settings and sets when creating a new gallery."
        action={
          <button onClick={startNew} className="flex items-center gap-1.5 text-sm font-medium px-3 py-1.5 rounded-lg"
            style={{ background: '#6366f1', color: '#fff', cursor: 'pointer', border: 'none' }}>
            <Plus size={14} />New
          </button>
        }>
        {!loaded ? null : templates.length === 0 ? (
          <div className="py-12 text-center" style={{ background: 'var(--surface)' }}>
            <p className="text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>No templates yet</p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Create your first template to speed up gallery creation</p>
          </div>
        ) : (
          <div style={{ background: 'var(--surface)' }}>
            {templates.map((t, i) => {
              const theme = getTheme(t.theme_color)
              return (
                <div key={t.id}>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 px-5 py-4" style={{ borderTop: i > 0 ? '1px solid var(--border)' : 'none', background: 'var(--surface)' }}>
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="shrink-0 flex gap-1 items-center">
                        <div className="w-3.5 h-3.5 rounded-full border" style={{ background: theme.bg, borderColor: 'var(--border)' }} />
                        <div className="w-3.5 h-3.5 rounded-full border" style={{ background: theme.surface, borderColor: 'var(--border)' }} />
                        <div className="w-3.5 h-3.5 rounded-full border" style={{ background: theme.accent, borderColor: 'var(--border)' }} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-medium truncate" style={{ color: 'var(--text)' }}>{t.name}</p>
                          {t.is_builtin && <span className="text-xs px-1.5 py-0.5 rounded shrink-0" style={{ background: 'rgba(99,102,241,0.1)', color: '#6366f1' }}>Built-in</span>}
                        </div>
                        <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>{theme.label} · {t.sets.join(', ')}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-auto">
                      <button onClick={() => handleDuplicate(t)} title="Duplicate" className="p-1.5 rounded-lg" style={{ background: 'var(--surface-raised)', cursor: 'pointer' }}><Copy size={13} style={{ color: 'var(--text-muted)' }} /></button>
                      <button onClick={() => startEdit(t)} title="Edit" className="p-1.5 rounded-lg" style={{ background: 'var(--surface-raised)', cursor: 'pointer' }}><Pencil size={13} style={{ color: 'var(--text-muted)' }} /></button>
                      <button onClick={() => setConfirmDeleteId(confirmDeleteId === t.id ? null : t.id)} title="Delete" className="p-1.5 rounded-lg"
                        style={{ background: confirmDeleteId === t.id ? 'var(--danger-subtle)' : 'var(--surface-raised)', cursor: 'pointer' }}>
                        <Trash2 size={13} style={{ color: confirmDeleteId === t.id ? 'var(--danger)' : 'var(--text-muted)' }} />
                      </button>
                    </div>
                  </div>
                  {confirmDeleteId === t.id && (
                    <div className="px-5 py-4" style={{ background: 'var(--surface)', borderTop: '1px solid var(--border)' }}>
                      <DeleteConfirmRow label={`"${t.name}"`} onConfirm={() => handleDelete(t.id)} onCancel={() => setConfirmDeleteId(null)} />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </SettingsSection>
      )}

      {editing !== null && (
        <TemplateEditorModal
          title={editing?.id ? 'Edit Template' : 'New Gallery Template'}
          saving={saving}
          canSave={canSave}
          onSave={handleSaveClick}
          onClose={cancelEdit}
        >
          <Input label="Template name" value={editName} onChange={setEditName} placeholder="e.g. Wedding Delivery" />
          <div>
            <label className="text-sm font-medium block mb-2" style={{ color: 'var(--text)' }}>Theme</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {THEMES.map(t => (
                <button key={t.id} onClick={() => setEditTheme(t.id)} className="flex flex-col items-center gap-1.5 p-2.5 rounded-xl"
                  style={{ background: editTheme === t.id ? 'rgba(99,102,241,0.05)' : 'var(--surface-raised)', border: editTheme === t.id ? '2px solid #6366f1' : '2px solid var(--border)', cursor: 'pointer' }}>
                  <div className="flex gap-1">
                    <div className="w-3.5 h-3.5 rounded-full border" style={{ background: t.bg, borderColor: 'var(--border)' }} />
                    <div className="w-3.5 h-3.5 rounded-full border" style={{ background: t.surface, borderColor: 'var(--border)' }} />
                    <div className="w-3.5 h-3.5 rounded-full border" style={{ background: t.accent, borderColor: 'var(--border)' }} />
                  </div>
                  <span className="text-xs font-medium" style={{ color: editTheme === t.id ? '#6366f1' : 'var(--text)' }}>{t.label}</span>
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="text-sm font-medium block mb-2" style={{ color: 'var(--text)' }}>Grid size</label>
            <div className="flex gap-2">
              {['medium', 'large'].map(v => (
                <button key={v} onClick={() => setEditGridSize(v)} className="px-3 py-1.5 rounded-lg text-sm capitalize"
                  style={{ background: editGridSize === v ? 'rgba(99,102,241,0.1)' : 'var(--surface-raised)', border: editGridSize === v ? '1px solid #6366f1' : '1px solid var(--border)', color: editGridSize === v ? '#6366f1' : 'var(--text)', cursor: 'pointer' }}>
                  {v}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="text-sm font-medium block mb-2" style={{ color: 'var(--text)' }}>Grid spacing</label>
            <div className="flex gap-2">
              {['tight', 'large'].map(v => (
                <button key={v} onClick={() => setEditGridSpacing(v)} className="px-3 py-1.5 rounded-lg text-sm capitalize"
                  style={{ background: editGridSpacing === v ? 'rgba(99,102,241,0.1)' : 'var(--surface-raised)', border: editGridSpacing === v ? '1px solid #6366f1' : '1px solid var(--border)', color: editGridSpacing === v ? '#6366f1' : 'var(--text)', cursor: 'pointer' }}>
                  {v === 'tight' ? 'Tight' : 'Spacious'}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="text-sm font-medium block mb-2" style={{ color: 'var(--text)' }}>Default sets</label>
            <div className="space-y-2">
              {editSets.map((s, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input type="text" value={s} onChange={e => setEditSets(prev => prev.map((v, idx) => idx === i ? e.target.value : v))} placeholder="Set name" className="flex-1 text-sm rounded-lg px-3 py-2"
                    style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border)', color: 'var(--text)', outline: 'none' }} />
                  <SetDownloadsToggle setName={s} allowed={!editSetsNoDownloads[i]}
                    onChange={allowed => setEditSetsNoDownloads(prev => prev.map((v, idx) => idx === i ? !allowed : v))} />
                  <button onClick={() => { if (editSets.length > 1) { setEditSets(prev => prev.filter((_, idx) => idx !== i)); setEditSetsNoDownloads(prev => prev.filter((_, idx) => idx !== i)) } }} disabled={editSets.length === 1}
                    style={{ color: editSets.length === 1 ? 'var(--border)' : 'var(--text-muted)', cursor: editSets.length === 1 ? 'not-allowed' : 'pointer' }}>
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
            <button onClick={() => { setEditSets(prev => [...prev, '']); setEditSetsNoDownloads(prev => [...prev, false]) }} className="flex items-center gap-1.5 text-sm font-medium mt-2" style={{ color: '#6366f1', cursor: 'pointer' }}>
              <Plus size={13} />Add set
            </button>
          </div>
          <div>
            <label className="text-sm font-medium block mb-1" style={{ color: 'var(--text)' }}>Default watermark</label>
            <select data-testid="template-watermark" value={editNoWatermark ? NO_WATERMARK : (editWatermarkId || '')}
              onChange={e => { const v = e.target.value; setEditNoWatermark(v === NO_WATERMARK); setEditWatermarkId(v && v !== NO_WATERMARK ? v : null) }}
              style={{ width: '100%', background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: '8px', padding: '9px 12px', fontSize: '14px', outline: 'none', cursor: 'pointer', appearance: 'none' }}>
              <option value="">My default watermark</option>
              <option value={NO_WATERMARK}>No watermark</option>
              {availableWatermarks.map(wm => <option key={wm.id} value={wm.id}>{wm.label}</option>)}
            </select>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Applied to new image uploads in galleries created from this template. "No watermark" turns it off for them.</p>
          </div>
          <div>
            <label className="text-sm font-medium block mb-2" style={{ color: 'var(--text)' }}>Default access settings</label>
            <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--border)' }}>
              {[
                { label: 'Require password', desc: 'Gallery requires a password to view', value: editRequirePassword, setter: setEditRequirePassword },
                { label: 'Require download PIN', desc: 'Downloads require a PIN', value: editRequireDownloadPin, setter: setEditRequireDownloadPin },
                { label: 'Allow downloads', desc: 'Clients can download images', value: editAllowDownloads, setter: setEditAllowDownloads },
                { label: 'Web size downloads', desc: 'Allow watermarked web-size downloads', value: editDownloadWatermarked, setter: setEditDownloadWatermarked },
                { label: 'High-res downloads', desc: 'Allow full-resolution downloads', value: editAllowHiresDownload, setter: setEditAllowHiresDownload },
                { label: 'Allow favorites', desc: 'Clients can heart images', value: editAllowFavorites, setter: setEditAllowFavorites },
                { label: 'Allow comments', desc: 'Clients can leave comments', value: editAllowComments, setter: setEditAllowComments },
              ].map((row, i) => (
                <div key={row.label} className="flex items-center justify-between px-4 py-3"
                  style={{ borderTop: i > 0 ? '1px solid var(--border)' : 'none', background: 'var(--surface)' }}>
                  <div>
                    <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>{row.label}</p>
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{row.desc}</p>
                  </div>
                  <Toggle checked={row.value} onChange={row.setter} />
                </div>
              ))}
            </div>
          </div>
        </TemplateEditorModal>
      )}
    </>
  )
}


// ── Template preview helpers ──────────────────────────────────────────────────

const PREVIEW_DATA = {
  '{{client_name}}':       'Jane Smith',
  '{{client_first_name}}': 'Jane',
  '{{client_email}}':      'jane.smith@example.com',
  '{{gallery_name}}':      'Spring Portrait Session',
  '{{gallery_title}}':     'Spring Portrait Session',
  '{{gallery_url}}':       'https://final-vault.app/g/example',
  '{{photographer_name}}': 'Nick Porterfield',
  '{{my_name}}':           'Nick Porterfield',
  '{{business_name}}':        'Docker Cap Photography',
  '{{photographer_email}}':   'contact@dockercapphotography.com',
  '{{photographer_phone}}':   '(614) 555-0123',
  '{{photographer_address}}': '123 Main St, Canal Winchester, OH 43110',
  '{{governing_state}}':      'Ohio',
  '{{client_address}}':       '456 Oak Ave, Columbus, OH 43201',
  '{{session_fee}}':          '$500',
  '{{retainer_amount}}':      '$250',
  '{{balance_due}}':          '$250',
  '{{balance_due_date}}':     'June 15, 2026',
  '{{session_name}}':         'Smith Wedding',
  '{{session_type}}':         'Wedding',
  '{{session_date}}':         'April 25, 2027',
  '{{session_time}}':         '10:00 AM – 9:00 PM',
  '{{session_start_time}}':   '10:00 AM',
  '{{session_end_time}}':     '9:00 PM',
  '{{session_location}}':     '123 Main St, Columbus, OH',
  '{{studio_name}}':       'Docker Cap Photography',
  '{{event_name}}':        'Spring Portrait Session',
  '{{event_date}}':        'June 15, 2026',
  '{{today_date}}':        new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
  '{{sign_date}}':         new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
  '{{password}}':          'gallery123',
  '{{download_pin}}':      '1234',
  '{{expiry_date}}':       'December 31, 2026',
}

function fillPreview(text) {
  if (!text) return ''
  return Object.entries(PREVIEW_DATA).reduce(
    (t, [key, val]) => t.replaceAll(key, val),
    text
  )
}

// ── Email Templates Tab ───────────────────────────────────────────────────────

function EmailTemplatesTab({ onSaveState }) {
  const fresh = useNewAccount()
  const [fields, setFields] = useState({ name: '', subject: '', body: '' })
  const {
    templates, loaded, editing, confirmDeleteId, saving,
    startNew, startEdit, cancelEdit, save, handleDuplicate, handleDelete, setConfirmDeleteId,
  } = useTemplateCollection(
    {
      get: getEmailTemplates,
      create: createEmailTemplate,
      update: updateEmailTemplate,
      remove: deleteEmailTemplate,
      duplicate: duplicateEmailTemplate,
    },
    onSaveState
  )

  // Sync local field state whenever a template is opened for editing (or
  // "New Template" opens editing = {}) -- values live here, not in the
  // hook, since the hook is agnostic to any one collection's field shape.
  useEffect(() => {
    if (editing) setFields({ name: editing.name || '', subject: editing.subject || '', body: editing.body || '' })
  }, [editing])

  const FORM_FIELDS = [
    { key: 'name', label: 'Template Name', placeholder: 'e.g. Wedding Delivery', required: true },
    { key: 'subject', label: 'Subject', placeholder: 'Your photos are ready!', required: true, acceptsVariables: true },
    { key: 'body', label: 'Message Body', type: 'markdown', placeholder: `Hi {{client_name}},\n\nYour gallery is ready to view!\n\n{{gallery_url}}`, rows: 8 },
  ]

  const canSave = fields.name.trim() && fields.subject.trim()

  return (
    <>
      {fresh ? (
        <TemplateGroup kind="gallery-email" title="Sharing a gallery" empty="No templates yet. Save one to reuse it when you share a gallery." loaded={loaded} templates={templates} onNew={startNew} onEdit={startEdit} onDuplicate={handleDuplicate} onDelete={handleDelete} line={t => t.subject} />
      ) : (
      <SettingsSection
        title="Email Templates"
        description="Save message templates to reuse when sharing galleries."
        action={
          <button onClick={startNew} className="flex items-center gap-1.5 text-sm font-medium px-3 py-1.5 rounded-lg"
            style={{ background: '#6366f1', color: '#fff', cursor: 'pointer', border: 'none' }}>
            <Plus size={14} />New Template
          </button>
        }>
        {!loaded ? null : templates.length === 0 ? (
          <div className="py-12 text-center" style={{ background: 'var(--surface)' }}>
            <p className="text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>No templates yet</p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Create your first template to save time when sharing galleries</p>
          </div>
        ) : (
          <div style={{ background: 'var(--surface)' }}>
            {templates.map((t, i) => (
              <div key={t.id}>
                <div className="flex items-center justify-between px-5 py-4" style={{ borderTop: i > 0 ? '1px solid var(--border)' : 'none', background: 'var(--surface)' }}>
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate" style={{ color: 'var(--text)' }}>{t.name}</p>
                    <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>{t.subject}</p>
                  </div>
                  <div className="flex items-center gap-2 ml-4 shrink-0">
                    <button onClick={() => handleDuplicate(t)} title="Duplicate" className="p-1.5 rounded-lg" style={{ background: 'var(--surface-raised)', cursor: 'pointer', border: 'none' }}>
                      <Copy size={13} style={{ color: 'var(--text-muted)' }} />
                    </button>
                    <button onClick={() => startEdit(t)} title="Edit" className="p-1.5 rounded-lg" style={{ background: 'var(--surface-raised)', cursor: 'pointer' }}><Pencil size={13} style={{ color: 'var(--text-muted)' }} /></button>
                    <button onClick={() => setConfirmDeleteId(confirmDeleteId === t.id ? null : t.id)} className="p-1.5 rounded-lg"
                      style={{ background: confirmDeleteId === t.id ? 'var(--danger-subtle)' : 'var(--surface-raised)', cursor: 'pointer' }}>
                      <Trash2 size={13} style={{ color: confirmDeleteId === t.id ? 'var(--danger)' : 'var(--text-muted)' }} />
                    </button>
                  </div>
                </div>
                {confirmDeleteId === t.id && (
                  <div className="px-5 py-4" style={{ background: 'var(--surface)', borderTop: '1px solid var(--border)' }}>
                    <DeleteConfirmRow label={`"${t.name}"`} onConfirm={() => handleDelete(t.id)} onCancel={() => setConfirmDeleteId(null)} />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </SettingsSection>
      )}

      {editing !== null && (
        <TemplateEditorModal
          title={editing?.id ? 'Edit Template' : 'New Email Template'}
          fields={FORM_FIELDS}
          values={fields}
          onChange={(key, value) => setFields(f => ({ ...f, [key]: value }))}
          variables={TEMPLATE_VARIABLES}
          saving={saving}
          canSave={canSave}
          onSave={() => save(fields)}
          onClose={cancelEdit}
        />
      )}
    </>
  )
}

// ── Brand Icons ───────────────────────────────────────────────────────────────

const BASE_ICON_URL = '/brand-icons'
const brandIcon = (id, label) => <img src={`${BASE_ICON_URL}/${id}.png`} alt={label} width="36" height="36" style={{ borderRadius: 8, display: 'block' }} />
const BRAND_ICONS = {
  instagram: <img src={`${BASE_ICON_URL}/instagram.png`} alt="Instagram" width="36" height="36" style={{ borderRadius: 8, display: 'block' }} />,
  facebook:  <img src={`${BASE_ICON_URL}/facebook.png`}  alt="Facebook"  width="36" height="36" style={{ borderRadius: 8, display: 'block' }} />,
  tiktok:    <img src={`${BASE_ICON_URL}/tiktok.png`}    alt="TikTok"    width="36" height="36" style={{ borderRadius: 8, display: 'block' }} />,
  x:         <img src={`${BASE_ICON_URL}/x.png`}         alt="X"         width="36" height="36" style={{ borderRadius: 8, display: 'block' }} />,
  youtube:   <img src={`${BASE_ICON_URL}/youtube.png`}   alt="YouTube"   width="36" height="36" style={{ borderRadius: 8, display: 'block' }} />,
  pinterest: <img src={`${BASE_ICON_URL}/pinterest.png`} alt="Pinterest" width="36" height="36" style={{ borderRadius: 8, display: 'block' }} />,
  threads:   brandIcon('threads', 'Threads'),
  bluesky:   brandIcon('bluesky', 'Bluesky'),
  twitch:    brandIcon('twitch', 'Twitch'),
  website:   brandIcon('website', 'Website'),
  venmo:     <img src={`${BASE_ICON_URL}/venmo.png`}     alt="Venmo"     width="36" height="36" style={{ borderRadius: 8, display: 'block' }} />,
  paypal:    <img src={`${BASE_ICON_URL}/paypal.png`}    alt="PayPal"    width="36" height="36" style={{ borderRadius: 8, display: 'block' }} />,
  kofi:      <img src={`${BASE_ICON_URL}/kofi.png`}      alt="Ko-Fi"     width="36" height="36" style={{ borderRadius: 8, display: 'block' }} />,
  cashapp:   <img src={`${BASE_ICON_URL}/cashapp.png`}   alt="Cash App"  width="36" height="36" style={{ borderRadius: 8, display: 'block' }} />,
  zelle:     <img src={`${BASE_ICON_URL}/zelle.png`}     alt="Zelle"     width="36" height="36" style={{ borderRadius: 8, display: 'block' }} />,
}

const SOCIAL_PLATFORMS = [
  { id: 'instagram', label: 'Instagram', placeholder: 'https://instagram.com/yourhandle' },
  { id: 'facebook',  label: 'Facebook',  placeholder: 'https://facebook.com/yourpage' },
  { id: 'tiktok',    label: 'TikTok',    placeholder: 'https://tiktok.com/@yourhandle' },
  { id: 'x',         label: 'X',         placeholder: 'https://x.com/yourhandle' },
  { id: 'threads',   label: 'Threads',   placeholder: 'https://threads.net/@yourhandle' },
  { id: 'bluesky',   label: 'Bluesky',   placeholder: 'https://bsky.app/profile/yourhandle.bsky.social' },
  { id: 'youtube',   label: 'YouTube',   placeholder: 'https://youtube.com/@yourchannel' },
  { id: 'twitch',    label: 'Twitch',    placeholder: 'https://twitch.tv/yourchannel' },
  { id: 'pinterest', label: 'Pinterest', placeholder: 'https://pinterest.com/yourhandle' },
  { id: 'website',   label: 'Website',   placeholder: 'https://yoursite.com' },
]

const PAYMENT_PLATFORMS = [
  { id: 'venmo',   label: 'Venmo',    placeholder: 'https://venmo.com/yourhandle' },
  { id: 'paypal',  label: 'PayPal',   placeholder: 'https://paypal.me/yourhandle' },
  { id: 'kofi',    label: 'Ko-Fi',    placeholder: 'https://ko-fi.com/yourhandle' },
  { id: 'cashapp', label: 'Cash App', placeholder: 'https://cash.app/$yourhandle' },
  { id: 'zelle',   label: 'Zelle',    placeholder: 'your-email@example.com or (555) 123-4567', inputType: 'text' },
]

// onLinksChange (optional): told the current links after loading and after
// each save -- the Invoicing tab's default-platform picker uses it.
function LinksTab({ platforms, dbColumn, onSaveState, onLinksChange }) {
  const fresh = useNewAccount()
  const [links, setLinks] = useState({})
  const [loaded, setLoaded] = useState(false)
  const [userId, setUserId] = useState(null)

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return
      setUserId(user.id)
      supabase.from('photographers').select(dbColumn).eq('id', user.id).single()
        .then(({ data }) => {
          const loadedLinks = data?.[dbColumn] || {}
          setLinks(loadedLinks)
          setLoaded(true)
          onLinksChange?.(loadedLinks)
        })
    })
  }, [dbColumn]) // eslint-disable-line react-hooks/exhaustive-deps -- onLinksChange is a fresh arrow each render

  async function handleSave(platformId, typed) {
    // Emails and websites leave out a link without https://
    const value = dbColumn === 'social_links' && typed && !/^https?:\/\//i.test(typed) ? `https://${typed}` : typed
    const updated = { ...links, [platformId]: value }
    if (!value.trim()) delete updated[platformId]
    setLinks(updated)
    onLinksChange?.(updated)
    try {
      await supabase.from('photographers').update({ [dbColumn]: updated }).eq('id', userId)
      onSaveState('saved')
    } catch { onSaveState('error') }
  }

  if (!loaded) return null

  if (fresh) return (
    <section className="rounded-2xl overflow-hidden" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
      {platforms.map((platform, i) => (
        <label key={platform.id} className="flex items-center gap-3.5 px-4 sm:px-5 py-2.5" style={{ borderTop: i ? '1px solid var(--border)' : undefined }}>
          <span className="shrink-0 rounded-lg overflow-hidden" style={{ width: 36, height: 36 }}>{BRAND_ICONS[platform.id]}</span>
          <span className="hidden sm:block shrink-0 text-sm font-medium" style={{ width: 84, color: 'var(--text)' }}>{platform.label}</span>
          <input type={platform.inputType || 'url'} aria-label={platform.label} defaultValue={links[platform.id] || ''} placeholder={platform.placeholder.replace(/^https:\/\//, '')} onBlur={e => { if (e.target.value.trim() !== (links[platform.id] || '')) handleSave(platform.id, e.target.value.trim()) }}
            className="flex-1 min-w-0 rounded-lg px-3 text-base sm:text-sm" style={{ height: 42, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)' }} />
        </label>
      ))}
    </section>
  )

  return (
    <div className="space-y-3">
      {platforms.map(platform => (
        <div key={platform.id} className="flex items-center gap-4 px-4 py-3 rounded-xl"
          style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
          <div className="shrink-0 rounded-lg overflow-hidden" style={{ width: 36, height: 36 }}>{BRAND_ICONS[platform.id]}</div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>{platform.label}</p>
            <input type={platform.inputType || 'url'} defaultValue={links[platform.id] || ''} placeholder={platform.placeholder}
              onBlur={e => handleSave(platform.id, e.target.value.trim())}
              className="w-full text-sm rounded-lg px-3 py-2"
              style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border)', color: 'var(--text)', outline: 'none' }}
              onFocus={e => e.target.style.borderColor = 'var(--border-strong)'} />
          </div>
        </div>
      ))}
    </div>
  )
}

// ── Invoicing Tab (v1.6.0) ───────────────────────────────────────────────────
// Was "Payment" (links only). The links feed the invoice Pay button, so they
// sit with the default platform for new invoices and the invoice catalog.

function InvoicingTab({ onSaveState }) {
  const [paymentLinks, setPaymentLinks] = useState({})
  // Bumped by the catalog section on every change; the templates section
  // reloads so it never shows (or saves) stale catalog prices.
  const [catalogVersion, setCatalogVersion] = useState(0)
  return (
    <div className="space-y-6">
      <SettingsSection title="Payment Links" description="Shown in the footer of gallery emails, and used for the Pay button on invoices.">
        <div className="px-5 py-4" style={{ background: 'var(--surface)' }}>
          <LinksTab platforms={PAYMENT_PLATFORMS} dbColumn="payment_links" onSaveState={onSaveState} onLinksChange={setPaymentLinks} />
        </div>
      </SettingsSection>
      <DefaultInvoicePlatformSection links={paymentLinks} platforms={PAYMENT_PLATFORMS} onSaveState={onSaveState} />
      <InvoiceLogoSection onSaveState={onSaveState} />
      <InvoiceCatalogSection onSaveState={onSaveState} onCatalogChange={() => setCatalogVersion(v => v + 1)} />
      <InvoiceTemplatesSection onSaveState={onSaveState} catalogVersion={catalogVersion} />
    </div>
  )
}

// ── Notifications Tab ─────────────────────────────────────────────────────────

function NotificationsTab({ user, onSaveState }) {
  const [prefs, setPrefs] = useState(null)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    if (!user) return
    supabase
      .from('notification_preferences')
      .select('notify_favorites, notify_comments, notify_downloads, digest_enabled')
      .eq('photographer_id', user.id)
      .single()
      .then(({ data }) => {
        setPrefs(data || { notify_favorites: true, notify_comments: true, notify_downloads: true, digest_enabled: true })
        setLoaded(true)
      })
  }, [user])

  async function handleToggle(field, value) {
    const updated = { ...prefs, [field]: value }
    setPrefs(updated)
    try {
      const { error } = await supabase
        .from('notification_preferences')
        .update({ [field]: value, updated_at: new Date().toISOString() })
        .eq('photographer_id', user.id)
      if (error) throw error
      onSaveState('saved')
    } catch { onSaveState('error') }
  }

  if (!loaded) return null

  const rows = [
    { field: 'notify_favorites', label: 'Client favorites an image',   desc: 'Get notified when a client hearts a photo' },
    { field: 'notify_comments',  label: 'Client leaves a comment',     desc: 'Get notified when a client writes a comment' },
    { field: 'notify_downloads',  label: 'Client downloads an image',        desc: 'Get notified when a client downloads a photo or full gallery' },
  ]

  return (
    <div className="space-y-4">
      <BellNotificationsSection photographerId={user?.id} onSaveState={onSaveState} />

      <PushNotificationsSection photographerId={user?.id} onSaveState={onSaveState} />

      <EmailNotificationsSection photographerId={user?.id} onSaveState={onSaveState} />

      <SettingsSection
        title="Activity Digest"
        description="Receive a daily email summary of client activity across your galleries. Only sent when there is new activity since the last digest."
        action={
          <Toggle
            checked={prefs.digest_enabled}
            onChange={val => handleToggle('digest_enabled', val)}
          />
        }>
        {prefs.digest_enabled && (
          <>
            {rows.map((row, i) => (
              <div key={row.field} className="flex items-center justify-between px-5 py-4"
                style={{ borderTop: i > 0 ? '1px solid var(--border)' : 'none', borderBottom: 'none', background: 'var(--surface)' }}>
                <div>
                  <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>{row.label}</p>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>{row.desc}</p>
                </div>
                <Toggle
                  checked={prefs[row.field]}
                  onChange={val => handleToggle(row.field, val)}
                />
              </div>
            ))}
            <div className="px-5 py-3" style={{ borderTop: '1px solid var(--border)', borderBottom: 'none', background: 'var(--surface)' }}>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {(() => {
                  const utc8 = new Date()
                  utc8.setUTCHours(8, 0, 0, 0)
                  const localTime = utc8.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
                  return <>Digests are sent daily at {localTime} to <span style={{ color: 'var(--text)' }}>{user?.email}</span>.</>
                })()}
              </p>
            </div>
          </>
        )}
      </SettingsSection>
    </div>
  )
}


// ── Questionnaires Tab ────────────────────────────────────────────────────────

const QUESTION_TYPES = [
  { value: 'short_text',    label: 'Short text' },
  { value: 'long_text',     label: 'Long text' },
  { value: 'yes_no',        label: 'Yes / No' },
  { value: 'single_choice', label: 'Single choice' },
  { value: 'multi_choice',  label: 'Multiple choice' },
  { value: 'date',          label: 'Date' },
  { value: 'socials',       label: 'Social media' },
]
const SOCIALS_LABEL = 'Where can we tag you?'

// Which platforms a question about social media offers.
function PlatformChoice({ value, onChange }) {
  return (
    <div data-testid="question-platforms">
      <span className="text-xs font-medium block mb-1.5" style={{ color: 'var(--text-muted)' }}>Platforms they can choose</span>
      <div className="flex flex-wrap gap-2">
        {PLATFORMS.map(p => {
          const on = value.includes(p.id)
          return <button key={p.id} type="button" aria-pressed={on} disabled={on && value.length === 1} onClick={() => onChange(PLATFORMS.map(x => x.id).filter(id => (id === p.id ? !on : value.includes(id))))} className="inline-flex items-center gap-2 px-3 rounded-lg text-sm" style={{ height: 36, cursor: 'pointer', border: `1px solid ${on ? 'var(--accent)' : 'var(--border)'}`, background: on ? 'rgba(99,102,241,0.1)' : 'var(--surface)', color: on ? 'var(--text)' : 'var(--text-secondary)' }}><SocialIcon platform={p.id} size={15} />{p.label}</button>
        })}
      </div>
      <p className="text-sm mt-2" style={{ margin: '8px 0 0', color: 'var(--text-secondary)' }}>What they enter is saved on their client page.</p>
    </div>
  )
}

function SortableQuestionCard({ question, onEdit, onDelete, editingId, editData, setEditData, onSaveEdit, onCancelEdit }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: question.id })
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }
  const isEditing = editingId === question.id
  const typeLabel = QUESTION_TYPES.find(t => t.value === question.type)?.label || question.type

  return (
    <div ref={setNodeRef} style={style}
      className="rounded-xl overflow-hidden"
      style2={{ border: '1px solid var(--border)', background: 'var(--surface)', ...style }}>
      <div className="flex items-start gap-3 px-4 py-3"
        style={{ border: '1px solid var(--border)', background: 'var(--surface)', borderRadius: isEditing ? '12px 12px 0 0' : 12 }}>
        <button {...attributes} {...listeners} style={{ cursor: 'grab', color: 'var(--text-muted)', background: 'none', border: 'none', padding: '2px 0', marginTop: 1, flexShrink: 0 }}>
          <GripVertical size={14} />
        </button>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>{question.label}</p>
          <div className="flex items-center gap-2 mt-0.5">
            <span className="text-xs px-1.5 py-0.5 rounded" style={{ background: 'var(--surface-raised)', color: 'var(--text-muted)' }}>{typeLabel}</span>
            {question.required && <span className="text-xs" style={{ color: 'var(--danger)' }}>Required</span>}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button onClick={() => onEdit(question)} className="p-1.5 rounded-lg" style={{ background: 'var(--surface-raised)', border: 'none', cursor: 'pointer' }}>
            <Pencil size={12} style={{ color: 'var(--text-muted)' }} />
          </button>
          <button onClick={() => onDelete(question.id)} className="p-1.5 rounded-lg" style={{ background: 'var(--surface-raised)', border: 'none', cursor: 'pointer' }}>
            <Trash2 size={12} style={{ color: 'var(--text-muted)' }} />
          </button>
        </div>
      </div>

      {isEditing && (
        <div className="px-4 py-3 space-y-3" style={{ border: '1px solid var(--border)', borderTop: 'none', borderRadius: '0 0 12px 12px', background: 'var(--bg-subtle)' }}>
          <div>
            <label className="text-xs font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>Question type</label>
            <select value={editData.type} onChange={e => setEditData(d => ({ ...d, type: e.target.value, options: e.target.value === 'socials' ? PLATFORMS.map(p => p.id) : d.type === 'socials' && ['single_choice','multi_choice'].includes(e.target.value) ? [''] : ['single_choice','multi_choice'].includes(e.target.value) ? (d.options?.length ? d.options : ['']) : null }))}
              style={{ width: '100%', background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 8, padding: '7px 10px', fontSize: 13, outline: 'none', cursor: 'pointer' }}>
              {QUESTION_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>Question label</label>
            <input type="text" value={editData.label} onChange={e => setEditData(d => ({ ...d, label: e.target.value }))}
              autoFocus
              style={{ width: '100%', background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 8, padding: '7px 10px', fontSize: 13, outline: 'none', boxSizing: 'border-box' }}
              onFocus={e => e.target.style.borderColor = 'var(--border-strong)'}
              onBlur={e => e.target.style.borderColor = 'var(--border)'} />
          </div>
          {editData.type === 'socials' && <PlatformChoice value={platformsOf(editData.options).map(p => p.id)} onChange={options => setEditData(d => ({ ...d, options }))} />}
          {['single_choice', 'multi_choice'].includes(editData.type) && (
            <div>
              <label className="text-xs font-medium block mb-1.5" style={{ color: 'var(--text-muted)' }}>Options</label>
              <div className="space-y-1.5">
                {(editData.options || ['']).map((opt, i) => (
                  <div key={i} className="flex gap-2">
                    <input type="text" value={opt} onChange={e => setEditData(d => { const opts = [...(d.options || [''])]; opts[i] = e.target.value; return { ...d, options: opts } })}
                      placeholder={`Option ${i + 1}`}
                      style={{ flex: 1, background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 8, padding: '6px 10px', fontSize: 13, outline: 'none' }} />
                    <button onClick={() => setEditData(d => { const opts = (d.options || ['']).filter((_, idx) => idx !== i); return { ...d, options: opts.length ? opts : [''] } })}
                      disabled={(editData.options || []).length <= 1}
                      style={{ color: (editData.options || []).length <= 1 ? 'var(--border)' : 'var(--text-muted)', background: 'none', border: 'none', cursor: (editData.options || []).length <= 1 ? 'not-allowed' : 'pointer' }}>
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
              <button onClick={() => setEditData(d => ({ ...d, options: [...(d.options || ['']), ''] }))}
                className="flex items-center gap-1 text-xs font-medium mt-2"
                style={{ color: '#6366f1', background: 'none', border: 'none', cursor: 'pointer' }}>
                <Plus size={12} />Add option
              </button>
            </div>
          )}
          <div className="flex items-center gap-2">
            <input type="checkbox" id={`req-${question.id}`} checked={editData.required} onChange={e => setEditData(d => ({ ...d, required: e.target.checked }))} style={{ cursor: 'pointer' }} />
            <label htmlFor={`req-${question.id}`} className="text-xs" style={{ color: 'var(--text)', cursor: 'pointer' }}>Required</label>
          </div>
          <div className="flex gap-2">
            <Button onClick={onSaveEdit} disabled={!editData.label.trim()}>Save</Button>
            <Button variant="secondary" onClick={onCancelEdit}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  )
}

function AddQuestionForm({ onAdd, onCancel }) {
  const [type, setType] = useState('short_text')
  const [label, setLabel] = useState('')
  const [options, setOptions] = useState(['', ''])
  const [required, setRequired] = useState(false)
  const [saving, setSaving] = useState(false)

  const needsOptions = ['single_choice', 'multi_choice'].includes(type)

  async function handleAdd() {
    if (!label.trim()) return
    setSaving(true)
    await onAdd({ type, label: label.trim(), options: type === 'socials' || needsOptions ? options.filter(o => o.trim()) : null, required })
    setSaving(false)
  }

  return (
    <div className="rounded-xl p-4 space-y-3" style={{ border: '1px solid #6366f1', background: 'rgba(99,102,241,0.03)' }}>
      <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: '#6366f1' }}>New Question</p>
      <div>
        <label className="text-xs font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>Type</label>
        <select value={type} onChange={e => {
          const made = e.target.value, social = made === 'socials'
          setType(made)
          setOptions(social ? PLATFORMS.map(p => p.id) : ['', ''])
          setLabel(l => (social && !l.trim() ? SOCIALS_LABEL : !social && l === SOCIALS_LABEL ? '' : l))
        }}
          style={{ width: '100%', background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 8, padding: '7px 10px', fontSize: 13, outline: 'none', cursor: 'pointer' }}>
          {QUESTION_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
      </div>
      <div>
        <label className="text-xs font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>Question label</label>
        <input type="text" value={label} onChange={e => setLabel(e.target.value)} autoFocus
          placeholder="e.g. What cosplay are you wearing?"
          style={{ width: '100%', background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 8, padding: '7px 10px', fontSize: 13, outline: 'none', boxSizing: 'border-box' }}
          onKeyDown={e => { if (e.key === 'Enter' && !needsOptions) handleAdd() }}
          onFocus={e => e.target.style.borderColor = 'var(--border-strong)'}
          onBlur={e => e.target.style.borderColor = 'var(--border)'} />
      </div>
      {type === 'socials' && <PlatformChoice value={options} onChange={setOptions} />}
      {needsOptions && (
        <div>
          <label className="text-xs font-medium block mb-1.5" style={{ color: 'var(--text-muted)' }}>Options</label>
          <div className="space-y-1.5">
            {options.map((opt, i) => (
              <div key={i} className="flex gap-2">
                <input type="text" value={opt} onChange={e => setOptions(prev => prev.map((v, idx) => idx === i ? e.target.value : v))}
                  placeholder={`Option ${i + 1}`}
                  style={{ flex: 1, background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 8, padding: '6px 10px', fontSize: 13, outline: 'none' }} />
                <button onClick={() => setOptions(prev => prev.filter((_, idx) => idx !== i))}
                  disabled={options.length <= 2}
                  style={{ color: options.length <= 2 ? 'var(--border)' : 'var(--text-muted)', background: 'none', border: 'none', cursor: options.length <= 2 ? 'not-allowed' : 'pointer' }}>
                  <X size={13} />
                </button>
              </div>
            ))}
          </div>
          <button onClick={() => setOptions(prev => [...prev, ''])}
            className="flex items-center gap-1 text-xs font-medium mt-2"
            style={{ color: '#6366f1', background: 'none', border: 'none', cursor: 'pointer' }}>
            <Plus size={12} />Add option
          </button>
        </div>
      )}
      <div className="flex items-center gap-2">
        <input type="checkbox" id="new-q-required" checked={required} onChange={e => setRequired(e.target.checked)} style={{ cursor: 'pointer' }} />
        <label htmlFor="new-q-required" className="text-xs" style={{ color: 'var(--text)', cursor: 'pointer' }}>Required</label>
      </div>
      <div className="flex gap-2">
        <Button onClick={handleAdd} disabled={saving || !label.trim()}>{saving ? 'Adding...' : 'Add Question'}</Button>
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  )
}

// Admin-side thumbnail for a chosen questionnaire cover photo, same
// pattern as Sessions.jsx's CoverPhotoThumb -- authenticated /preview/:key
// fetch, since this is the logged-in editor, not the public submit page
// (which uses the public ?questionnaire_cover=1 mode instead).
function QuestionnaireCoverThumb({ r2Key }) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    if (!r2Key) return
    let cancelled = false
    let blobUrl = null
    supabase.auth.getSession().then(({ data: { session } }) =>
      fetch(`${import.meta.env.VITE_R2_WORKER_URL}/preview/${encodeURIComponent(r2Key)}`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      })
    ).then(resp => resp.blob()).then(blob => {
      if (cancelled) return
      blobUrl = URL.createObjectURL(blob)
      setUrl(blobUrl)
    }).catch(() => {})
    return () => { cancelled = true; if (blobUrl) URL.revokeObjectURL(blobUrl) }
  }, [r2Key])
  return <div className="w-full h-full" style={{ background: 'var(--bg-subtle)' }}>{url && <img src={url} alt="" className="w-full h-full object-cover" />}</div>
}

// ── Templates with a default (v1.5.17; shared with shot list emails, v1.7.0) ──
// Same layout and TemplateEditorModal as EmailTemplatesTab. The star sets
// the template pre-selected in the matching Send dialog -- one default at a
// time (set_default_review_request_template / set_default_shot_list_email_template).
//
//   api          { get, create, update, remove, duplicate }
//   setDefault   (templateId | null) => Promise
//   title, description, emptyText, editorTitle, formFields, variables
//   kind, shortTitle   for the New UI (components/account/TemplateGroup.jsx)

function DefaultTemplatesSection({ onSaveState, api, setDefault, kind, shortTitle, title, description, emptyText, editorTitle, formFields, variables, testId }) {
  const fresh = useNewAccount()
  const [fields, setFields] = useState({ name: '', subject: '', body: '' })
  // undefined = trust each row's is_default; set once the star is used,
  // since useTemplateCollection owns the list and has no setter for it.
  const [defaultOverride, setDefaultOverride] = useState(undefined)
  const {
    templates, loaded, editing, confirmDeleteId, saving,
    startNew, startEdit, cancelEdit, save, handleDuplicate, handleDelete, setConfirmDeleteId,
  } = useTemplateCollection(api, onSaveState)

  // Fields are seeded when the editor opens rather than in an effect
  // watching `editing` (avoids a setState-in-effect render).
  function openNew() {
    setFields({ name: '', subject: '', body: '' })
    startNew()
  }
  function openEdit(t) {
    setFields({ name: t.name || '', subject: t.subject || '', body: t.body || '' })
    startEdit(t)
  }

  const defaultId = defaultOverride !== undefined
    ? defaultOverride
    : (templates.find(t => t.is_default)?.id ?? null)

  async function toggleDefault(t) {
    const next = defaultId === t.id ? null : t.id
    try {
      await setDefault(next)
      setDefaultOverride(next)
      onSaveState?.('saved')
    } catch {
      onSaveState?.('error')
    }
  }

  const canSave = fields.name.trim() && fields.subject.trim() && fields.body.trim()

  return (
    <>
      {fresh ? (
        <TemplateGroup kind={kind} title={shortTitle} empty="Uses the built-in message. You can change it each time you send." testId={testId} loaded={loaded} templates={templates} line={t => t.subject}
          onNew={openNew} onEdit={openEdit} onDuplicate={handleDuplicate} onDelete={handleDelete} defaultId={defaultId} onDefault={toggleDefault} />
      ) : (
      <SettingsSection
        title={title}
        description={description}
        action={
          <button onClick={openNew} data-testid={testId ? `${testId}-new` : undefined} className="flex items-center gap-1.5 text-sm font-medium px-3 py-1.5 rounded-lg"
            style={{ background: '#6366f1', color: '#fff', cursor: 'pointer', border: 'none' }}>
            <Plus size={14} />New Template
          </button>
        }>
        {!loaded ? null : templates.length === 0 ? (
          <div className="py-12 text-center" style={{ background: 'var(--surface)' }}>
            <p className="text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>No templates yet</p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{emptyText}</p>
          </div>
        ) : (
          <div style={{ background: 'var(--surface)' }}>
            {templates.map((t, i) => {
              const isDefault = defaultId === t.id
              return (
                <div key={t.id} data-testid={testId ? `${testId}-row` : undefined}>
                  <div className="flex items-center justify-between px-5 py-4" style={{ borderTop: i > 0 ? '1px solid var(--border)' : 'none', background: 'var(--surface)' }}>
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate" style={{ color: 'var(--text)' }}>
                        {t.name}
                        {isDefault && (
                          <span className="text-xs font-semibold ml-2 px-1.5 py-0.5 rounded-full" style={{ background: 'rgba(99,102,241,0.1)', color: '#6366f1' }}>Default</span>
                        )}
                      </p>
                      <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>{t.subject}</p>
                    </div>
                    <div className="flex items-center gap-2 ml-4 shrink-0">
                      <button onClick={() => toggleDefault(t)} title={isDefault ? 'Default template (click to clear)' : 'Set as default'} className="p-1.5 rounded-lg"
                        style={{ background: isDefault ? 'rgba(99,102,241,0.1)' : 'var(--surface-raised)', cursor: 'pointer', border: 'none' }}>
                        <Star size={13} style={{ color: isDefault ? '#6366f1' : 'var(--text-muted)' }} fill={isDefault ? '#6366f1' : 'none'} />
                      </button>
                      <button onClick={() => handleDuplicate(t)} title="Duplicate" className="p-1.5 rounded-lg" style={{ background: 'var(--surface-raised)', cursor: 'pointer', border: 'none' }}>
                        <Copy size={13} style={{ color: 'var(--text-muted)' }} />
                      </button>
                      <button onClick={() => openEdit(t)} title="Edit" className="p-1.5 rounded-lg" style={{ background: 'var(--surface-raised)', cursor: 'pointer' }}><Pencil size={13} style={{ color: 'var(--text-muted)' }} /></button>
                      <button onClick={() => setConfirmDeleteId(confirmDeleteId === t.id ? null : t.id)} className="p-1.5 rounded-lg"
                        style={{ background: confirmDeleteId === t.id ? 'var(--danger-subtle)' : 'var(--surface-raised)', cursor: 'pointer' }}>
                        <Trash2 size={13} style={{ color: confirmDeleteId === t.id ? 'var(--danger)' : 'var(--text-muted)' }} />
                      </button>
                    </div>
                  </div>
                  {confirmDeleteId === t.id && (
                    <div className="px-5 py-4" style={{ background: 'var(--surface)', borderTop: '1px solid var(--border)' }}>
                      <DeleteConfirmRow label={`"${t.name}"`} onConfirm={() => handleDelete(t.id)} onCancel={() => setConfirmDeleteId(null)} />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </SettingsSection>
      )}

      {editing !== null && (
        <TemplateEditorModal
          title={editing?.id ? 'Edit Template' : editorTitle}
          fields={formFields}
          values={fields}
          onChange={(key, value) => setFields(f => ({ ...f, [key]: value }))}
          variables={variables}
          saving={saving}
          canSave={canSave}
          onSave={() => save(fields)}
          onClose={cancelEdit}
        />
      )}
    </>
  )
}


const REVIEW_REQUEST_FORM_FIELDS = [
  { key: 'name', label: 'Template Name', placeholder: 'e.g. After-session thank you', required: true },
  { key: 'subject', label: 'Subject', placeholder: 'How was your session, {{client_first_name}}?', required: true, acceptsVariables: true },
  { key: 'body', label: 'Message', type: 'markdown', placeholder: "Hi {{client_first_name}},\n\nThanks again for your session! If you have a minute, I'd love to hear how it went.\n\n— {{studio_name}}", rows: 8 },
]

function ReviewRequestTemplatesTab({ onSaveState }) {
  return (
    <DefaultTemplatesSection onSaveState={onSaveState}
      api={{
        get: getReviewRequestTemplates,
        create: createReviewRequestTemplate,
        update: updateReviewRequestTemplate,
        remove: deleteReviewRequestTemplate,
        duplicate: duplicateReviewRequestTemplate,
      }}
      setDefault={setDefaultReviewRequestTemplate}
      kind="review" shortTitle="Asking for a review"
      title="Review Request Templates"
      description="Messages to send when asking a client for a review. A Write a review button is always added below the message."
      emptyText="Without one, review requests use a short built-in message you can edit before sending"
      editorTitle="New Review Request Template"
      formFields={REVIEW_REQUEST_FORM_FIELDS}
      variables={REVIEW_REQUEST_VARIABLES} />
  )
}

// ── Shot List Email Templates (v1.7.0) ──────────────────────────────────────
// Messages for the shot list's Send dialog (sql/140). The email adds an
// Open the shot list button, and the access code when the list has one.

const SHOT_LIST_EMAIL_FORM_FIELDS = [
  { key: 'name', label: 'Template Name', placeholder: 'e.g. Cosplay shoot', required: true },
  { key: 'subject', label: 'Subject', placeholder: 'Pick your poses for {{session_name}}', required: true, acceptsVariables: true },
  { key: 'body', label: 'Message', type: 'markdown', placeholder: "Hi {{client_first_name}},\n\nI've put together a shot list for your session. Favorite the poses you love and leave a comment if you have ideas.\n\n— {{studio_name}}", rows: 8 },
]

function ShotListEmailTemplatesTab({ onSaveState }) {
  return (
    <DefaultTemplatesSection onSaveState={onSaveState} testId="shot-list-email-templates"
      api={{
        get: getShotListEmailTemplates,
        create: createShotListEmailTemplate,
        update: updateShotListEmailTemplate,
        remove: deleteShotListEmailTemplate,
        duplicate: duplicateShotListEmailTemplate,
      }}
      setDefault={setDefaultShotListEmailTemplate}
      kind="shot-list" shortTitle="Shot list"
      title="Shot List Email Templates"
      description="Messages to send with a session's shot list. An Open the shot list button, and the access code if the list has one, are always added below the message."
      emptyText="Without one, shot list emails use a short built-in message you can edit before sending"
      editorTitle="New Shot List Email Template"
      formFields={SHOT_LIST_EMAIL_FORM_FIELDS}
      variables={SHOT_LIST_EMAIL_VARIABLES} />
  )
}

function QuestionnairesTab({ onSaveState }) {
  const fresh = useNewAccount()
  const [templates, setTemplates] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [editing, setEditing] = useState(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)

  // Header fields
  const [name, setName] = useState('')
  const [headerText, setHeaderText] = useState('')
  const [requireAgreement, setRequireAgreement] = useState(false)
  const [agreementLabel, setAgreementLabel] = useState('I have read and agree to the terms above.')
  const [confirmationMessage, setConfirmationMessage] = useState('')
  const [collectEmail, setCollectEmail] = useState(false)
  const [collectName, setCollectName] = useState(false)
  const [askUnder18, setAskUnder18] = useState(false)
  const [redirectEnabled, setRedirectEnabled] = useState(false)
  const [redirectPlatform, setRedirectPlatform] = useState('custom')
  const [redirectUrl, setRedirectUrl] = useState('')
  const [redirectLabel, setRedirectLabel] = useState('')
  const [redirectAuto, setRedirectAuto] = useState(false)
  const [redirectDelaySeconds, setRedirectDelaySeconds] = useState(5)
  const [templateId, setTemplateId] = useState(null)
  const [coverImageR2Key, setCoverImageR2Key] = useState(null)
  const [coverFocusX, setCoverFocusX] = useState(0.5)
  const [coverFocusY, setCoverFocusY] = useState(0.5)
  const [showCoverImagePicker, setShowCoverImagePicker] = useState(false)
  const [showCoverFocalModal, setShowCoverFocalModal] = useState(false)

  // Questions -- entirely local until the unified Save runs; see
  // handleSaveClick's reconciliation below. isTempId() distinguishes
  // locally-added questions (never hit the API) from real, already-saved
  // ones, so Save knows whether to create or update each one.
  const [questions, setQuestions] = useState([])
  const [deletedQuestionIds, setDeletedQuestionIds] = useState([])
  const [loadingQuestions, setLoadingQuestions] = useState(false)
  const [showAddForm, setShowAddForm] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [editData, setEditData] = useState({})
  const [saving, setSaving] = useState(false)

  const [socialLinks, setSocialLinks] = useState({})
  const [loadingSocialLinks, setLoadingSocialLinks] = useState(true)

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  useEffect(() => { load() }, [])

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) { setLoadingSocialLinks(false); return }
      supabase.from('photographers').select('social_links').eq('id', user.id).single()
        .then(({ data }) => { setSocialLinks(data?.social_links || {}); setLoadingSocialLinks(false) })
    })
  }, [])

  async function load() {
    try {
      const data = await getQuestionnaireTemplates()
      setTemplates(data)
    } catch (err) { console.error(err) }
    finally { setLoaded(true) }
  }

  // Resets every field to match whichever template was just opened (or
  // blank, for "New Template"). This component now stays mounted across
  // open/close -- unlike the old QuestionnaireEditor, which remounted
  // fresh each time and got this reset for free via lazy initial state.
  useEffect(() => {
    if (!editing) return
    setName(editing.name || '')
    setHeaderText(editing.header_text || '')
    setRequireAgreement(editing.require_agreement || false)
    setAgreementLabel(editing.agreement_label || 'I have read and agree to the terms above.')
    setConfirmationMessage(editing.confirmation_message || '')
    setCollectEmail(editing.collect_email || false)
    setCollectName(editing.collect_name || false)
    setAskUnder18(editing.ask_under_18 || false)
    setRedirectEnabled(!!editing.redirect_url)
    setRedirectPlatform('custom')
    setRedirectUrl(editing.redirect_url || '')
    setRedirectLabel(editing.redirect_label || '')
    setRedirectAuto(editing.redirect_auto || false)
    setRedirectDelaySeconds(editing.redirect_delay_seconds || 5)
    setTemplateId(editing.id || null)
    setCoverImageR2Key(editing.cover_image_r2_key || null)
    setCoverFocusX(editing.cover_focus_x ?? 0.5)
    setCoverFocusY(editing.cover_focus_y ?? 0.5)
    setDeletedQuestionIds([])
    setShowAddForm(false)
    setEditingId(null)

    if (editing.id) {
      setLoadingQuestions(true)
      getQuestionnaireTemplate(editing.id).then(data => {
        setQuestions(data?.questionnaire_questions || [])
        setLoadingQuestions(false)
      }).catch(() => setLoadingQuestions(false))
    } else {
      setQuestions([])
      setLoadingQuestions(false)
    }
  }, [editing])

  // Once social links are loaded, figure out whether the saved
  // redirect_url matches one of them (so the dropdown preselects the
  // right platform) or falls back to "Custom".
  useEffect(() => {
    if (!editing || loadingSocialLinks || !editing.redirect_url) return
    const match = SOCIAL_PLATFORMS.find(p => socialLinks[p.id] === editing.redirect_url)
    setRedirectPlatform(match ? match.id : 'custom')
  }, [editing, loadingSocialLinks])

  function handleRedirectPlatformChange(platformId) {
    setRedirectPlatform(platformId)
    if (platformId === 'custom') return
    const platform = SOCIAL_PLATFORMS.find(p => p.id === platformId)
    setRedirectUrl(socialLinks[platformId] || '')
    setRedirectLabel(platformId === 'website' ? 'Visit our website' : `Follow us on ${platform.label}`)
  }

  // Local-only, same as every other field here -- nothing hits the API
  // until the unified Save runs (handleSaveClick), unlike Sessions.jsx's
  // equivalent cover picker, which persists each change immediately.
  function handleSelectCoverImage(key) {
    setShowCoverImagePicker(false)
    setCoverImageR2Key(key)
    setCoverFocusX(0.5)
    setCoverFocusY(0.5)
  }
  function handleSaveCoverFocus(x, y) {
    setCoverFocusX(x)
    setCoverFocusY(y)
    setShowCoverFocalModal(false)
  }
  function handleRemoveCoverImage() {
    setCoverImageR2Key(null)
  }

  function startNew() { setEditing({}) }
  function startEdit(t) { setEditing(t) }
  function cancelEdit() { setEditing(null) }

  async function handleDuplicate(t) {
    try {
      const copy = await duplicateQuestionnaireTemplate(t)
      setTemplates(prev => [copy, ...prev])
      onSaveState('saved')
    } catch { onSaveState('error') }
  }

  async function handleDelete(id) {
    try {
      await deleteQuestionnaireTemplate(id)
      setTemplates(prev => prev.filter(t => t.id !== id))
      setConfirmDeleteId(null)
      onSaveState('saved')
    } catch { onSaveState('error') }
  }

  const isTempId = id => typeof id === 'string' && id.startsWith('temp-')

  // Local-only question CRUD -- nothing hits the API until handleSaveClick
  // runs the full reconciliation below. This is the real behavior change
  // from before: adding a question to a brand-new template used to
  // silently create and save the template immediately; now nothing is
  // persisted until Save is actually clicked, and Cancel/close discards
  // everything cleanly, same as Email/Contract/Gallery already work.
  function handleAddQuestion(data) {
    setQuestions(prev => [...prev, { id: `temp-${crypto.randomUUID()}`, ...data, sort_order: prev.length }])
    setShowAddForm(false)
  }

  function handleEditQuestion(question) {
    setEditingId(question.id)
    setEditData({ type: question.type, label: question.label, options: question.options ? [...question.options] : null, required: question.required })
    setShowAddForm(false)
  }

  function handleSaveEdit() {
    setQuestions(prev => prev.map(q => q.id === editingId ? { ...q, ...editData } : q))
    setEditingId(null)
  }

  function handleDeleteQuestion(id) {
    setQuestions(prev => prev.filter(q => q.id !== id))
    if (!isTempId(id)) setDeletedQuestionIds(prev => [...prev, id])
  }

  function handleDragEnd(event) {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const oldIndex = questions.findIndex(q => q.id === active.id)
    const newIndex = questions.findIndex(q => q.id === over.id)
    setQuestions(prev => arrayMove(prev, oldIndex, newIndex).map((q, i) => ({ ...q, sort_order: i })))
  }

  // Unified save: header details first (create or update), then reconcile
  // the local question list against what's actually saved server-side --
  // deletes, then creates for temp-id questions, then updates for
  // everyone else, then one final reorder covering the whole list (has to
  // run last since new questions only get a real id partway through this
  // sequence).
  async function handleSaveClick() {
    if (!name.trim()) return
    setSaving(true)
    try {
      const payload = {
        name, headerText, requireAgreement, agreementLabel, confirmationMessage, collectEmail, collectName, askUnder18,
        redirectUrl: redirectEnabled ? redirectUrl.trim() || null : null,
        redirectLabel: redirectEnabled ? (redirectLabel.trim() || 'Continue') : null,
        redirectAuto: redirectEnabled ? redirectAuto : false,
        redirectDelaySeconds: redirectEnabled ? redirectDelaySeconds : 5,
        coverImageR2Key, coverFocusX, coverFocusY,
      }
      let id = templateId
      if (id) {
        await updateQuestionnaireTemplate(id, payload)
      } else {
        const created = await createQuestionnaireTemplate(payload)
        id = created.id
      }

      for (const qId of deletedQuestionIds) {
        await deleteQuestion(qId)
      }

      const idMap = {}
      for (const q of questions) {
        if (isTempId(q.id)) {
          const created = await createQuestion(id, { type: q.type, label: q.label, options: q.options, required: q.required, sortOrder: q.sort_order })
          idMap[q.id] = created.id
        } else {
          await updateQuestion(q.id, { type: q.type, label: q.label, options: q.options, required: q.required })
          idMap[q.id] = q.id
        }
      }

      const finalOrder = questions.map((q, i) => ({ id: idMap[q.id], sort_order: i }))
      if (finalOrder.length) await reorderQuestions(finalOrder)

      setEditing(null)
      onSaveState('saved')
      load()
    } catch {
      onSaveState('error')
    } finally {
      setSaving(false)
    }
  }

  const canSave = !!(name.trim() && (!redirectEnabled || redirectUrl.trim()))

  return (
    <>
      {fresh ? (
        <TemplateGroup kind="questionnaire" title="Questionnaires" empty="No questionnaires yet. Make one and add it to a session to collect answers." loaded={loaded} templates={templates} onNew={startNew} onEdit={startEdit} onDuplicate={handleDuplicate} onDelete={handleDelete}
          line={t => `${t.require_agreement ? 'Has to be agreed to. ' : ''}Updated ${new Date(t.updated_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`} />
      ) : (
      <SettingsSection
        title="Questionnaire Templates"
        description="Build forms for client sessions and walk-up submissions. Attach a template to a session to collect responses."
        action={
          <button onClick={startNew}
            className="flex items-center gap-1.5 text-sm font-medium px-3 py-1.5 rounded-lg"
            style={{ background: '#6366f1', color: '#fff', cursor: 'pointer', border: 'none' }}>
            <Plus size={14} />New Template
          </button>
        }>
        {!loaded ? null : templates.length === 0 ? (
          <div className="py-12 text-center" style={{ background: 'var(--surface)' }}>
            <p className="text-sm font-medium mb-1" style={{ color: 'var(--text)' }}>No questionnaire templates yet</p>
            <p className="text-xs mb-4" style={{ color: 'var(--text-muted)' }}>Create templates to attach to sessions and collect client responses.</p>
            <button onClick={startNew} className="text-sm font-medium px-4 py-2 rounded-lg"
              style={{ background: '#6366f1', color: '#fff', border: 'none', cursor: 'pointer' }}>
              Create your first template
            </button>
          </div>
        ) : (
          <div style={{ background: 'var(--surface)' }}>
            {templates.map((t, i) => (
              <div key={t.id}>
                <div className="flex items-center justify-between px-5 py-4"
                  style={{ borderTop: i > 0 ? '1px solid var(--border)' : 'none' }}>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate" style={{ color: 'var(--text)' }}>{t.name}</p>
                    <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                      {t.require_agreement ? 'Agreement required · ' : ''}
                      Updated {new Date(t.updated_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 ml-4 shrink-0">
                    <button onClick={() => handleDuplicate(t)} title="Duplicate" className="p-1.5 rounded-lg"
                      style={{ background: 'var(--surface-raised)', cursor: 'pointer', border: 'none' }}>
                      <Copy size={13} style={{ color: 'var(--text-muted)' }} />
                    </button>
                    <button onClick={() => startEdit(t)} title="Edit" className="p-1.5 rounded-lg"
                      style={{ background: 'var(--surface-raised)', cursor: 'pointer', border: 'none' }}>
                      <Pencil size={13} style={{ color: 'var(--text-muted)' }} />
                    </button>
                    <button onClick={() => setConfirmDeleteId(confirmDeleteId === t.id ? null : t.id)} title="Delete" className="p-1.5 rounded-lg"
                      style={{ background: confirmDeleteId === t.id ? 'var(--danger-subtle)' : 'var(--surface-raised)', cursor: 'pointer', border: 'none' }}>
                      <Trash2 size={13} style={{ color: confirmDeleteId === t.id ? 'var(--danger)' : 'var(--text-muted)' }} />
                    </button>
                  </div>
                </div>
                {confirmDeleteId === t.id && (
                  <div className="px-5 py-4" style={{ borderTop: '1px solid var(--border)' }}>
                    <DeleteConfirmRow label={`"${t.name}"`} onConfirm={() => handleDelete(t.id)} onCancel={() => setConfirmDeleteId(null)} />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </SettingsSection>
      )}

      {editing !== null && (
        <TemplateEditorModal
          title={editing?.id ? 'Edit Template' : 'New Template'}
          saving={saving}
          canSave={canSave}
          onSave={handleSaveClick}
          onClose={cancelEdit}
        >
          <Input label="Template name" value={name} onChange={setName} placeholder="e.g. Convention Walk-up Form" required />
          <div>
            <label className="text-sm font-medium block mb-1.5" style={{ color: 'var(--text)' }}>Cover image</label>
            <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>Shown behind the title on this questionnaire's submission page -- an uploaded photo if you add one, otherwise a themed illustrated pattern.</p>
            <div className="flex items-center gap-3">
              <div style={{ position: 'relative', width: 64, height: 44 }}>
                <button onClick={() => setShowCoverImagePicker(true)} title={coverImageR2Key ? 'Change photo' : 'Choose a photo'}
                  style={{
                    width: 64, height: 44, borderRadius: 8, overflow: 'hidden', display: 'block', padding: 0,
                    background: 'none', border: 'none', cursor: 'pointer',
                    boxShadow: coverImageR2Key ? '0 0 0 2px var(--surface), 0 0 0 4px #6366f1' : '0 0 0 1px var(--border)',
                  }}>
                  {coverImageR2Key ? (
                    <QuestionnaireCoverThumb r2Key={coverImageR2Key} />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center" style={{ background: 'var(--bg-subtle)' }}>
                      <Camera size={16} style={{ color: 'var(--text-muted)' }} />
                    </div>
                  )}
                </button>
                {coverImageR2Key && (
                  <button onClick={() => setShowCoverFocalModal(true)} title="Adjust focus point"
                    style={{
                      position: 'absolute', top: -6, right: -6, width: 20, height: 20, borderRadius: '50%',
                      background: '#6366f1', color: '#fff', border: '2px solid var(--surface)', cursor: 'pointer',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0,
                    }}>
                    <Crosshair size={11} />
                  </button>
                )}
              </div>
              <div className="flex flex-col items-start gap-0.5">
                <span className="text-xs" style={{ color: coverImageR2Key ? 'var(--text)' : 'var(--text-muted)' }}>
                  {coverImageR2Key ? 'Photo' : 'No photo -- an illustrated pattern will show instead'}
                </span>
                {coverImageR2Key && (
                  <button onClick={handleRemoveCoverImage} className="text-xs" style={{ color: 'var(--danger)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>
          <div>
            <label className="text-sm font-medium block mb-1.5" style={{ color: 'var(--text)' }}>Header text <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>(optional, supports Markdown)</span></label>
            <MarkdownToolbar value={headerText} onChange={setHeaderText} placeholder="Welcome! Please fill out this form..." rows={6} />
          </div>
          <div>
            <div className="flex items-center justify-between py-2">
              <div>
                <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>Require agreement</p>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>Show a checkbox at the bottom of the form</p>
              </div>
              <Toggle checked={requireAgreement} onChange={setRequireAgreement} />
            </div>
            {requireAgreement && (
              <Input label="Agreement label" value={agreementLabel} onChange={setAgreementLabel}
                placeholder="I have read and agree to the terms above." />
            )}
          </div>
          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 16 }}>
            <p className="text-xs font-semibold uppercase tracking-wide mb-3" style={{ color: 'var(--text-muted)' }}>Built-in fields</p>
            <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--border)' }}>
              <div className="flex items-center justify-between px-4 py-3" style={{ background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
                <div>
                  <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>Collect email address</p>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>Shows a validated email field at the top of the form</p>
                </div>
                <Toggle checked={collectEmail} onChange={setCollectEmail} />
              </div>
              <div className="flex items-center justify-between px-4 py-3" style={{ background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
                <div>
                  <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>Collect name</p>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>Shows a name field after the email field</p>
                </div>
                <Toggle checked={collectName} onChange={setCollectName} />
              </div>
              <div className="flex items-center justify-between gap-4 px-4 py-3" style={{ background: 'var(--surface)' }}>
                <div>
                  <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>Ask if anyone is under 18</p>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>If yes, a parent or guardian fills in their own name and email, and agrees</p>
                </div>
                <Toggle checked={askUnder18} onChange={setAskUnder18} testId="ask-under-18" />
              </div>
            </div>
          </div>
          <div>
            <label className="text-sm font-medium block mb-1.5" style={{ color: 'var(--text)' }}>
              Confirmation message <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>(optional)</span>
            </label>
            <textarea
              value={confirmationMessage}
              onChange={e => setConfirmationMessage(e.target.value)}
              placeholder="Thanks! Your photos will be delivered to your email soon."
              rows={3}
              style={{ width: '100%', background: 'var(--bg-subtle)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 8, padding: '10px 12px', fontSize: 13, outline: 'none', resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.6, boxSizing: 'border-box' }}
              onFocus={e => e.target.style.borderColor = 'var(--border-strong)'}
              onBlur={e => e.target.style.borderColor = 'var(--border)'}
            />
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Shown on the confirmation screen after the form is submitted.</p>
          </div>

          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 16 }}>
            <div className="flex items-center justify-between py-2">
              <div>
                <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>Redirect after submission</p>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>Send people somewhere after they submit -- e.g. your Instagram</p>
              </div>
              <Toggle checked={redirectEnabled} onChange={val => setRedirectEnabled(val)} />
            </div>

            {redirectEnabled && (
              <div className="space-y-3 mt-2">
                <div>
                  <label className="text-sm font-medium block mb-1.5" style={{ color: 'var(--text)' }}>Destination</label>
                  <select value={redirectPlatform} onChange={e => handleRedirectPlatformChange(e.target.value)}
                    className="w-full text-sm rounded-lg px-3 py-2" style={{ border: '1px solid var(--border)', background: 'var(--bg-subtle)', color: 'var(--text)' }}>
                    {SOCIAL_PLATFORMS.filter(p => socialLinks[p.id]).map(p => (
                      <option key={p.id} value={p.id}>{p.label}</option>
                    ))}
                    <option value="custom">Custom URL</option>
                  </select>
                  {!loadingSocialLinks && SOCIAL_PLATFORMS.every(p => !socialLinks[p.id]) && (
                    <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                      No social links configured yet -- add them under Account &gt; Social Links, or enter a custom URL below.
                    </p>
                  )}
                </div>

                {redirectPlatform === 'custom' && (
                  <Input label="URL" value={redirectUrl} onChange={setRedirectUrl} placeholder="https://..." />
                )}

                <Input label="Button text" value={redirectLabel} onChange={setRedirectLabel} placeholder="Follow us on Instagram" />

                <div className="flex items-center justify-between py-1">
                  <div>
                    <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>Auto-redirect</p>
                    <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>Automatically send them there after a short countdown, instead of waiting for a click</p>
                  </div>
                  <Toggle checked={redirectAuto} onChange={setRedirectAuto} />
                </div>

                {redirectAuto && (
                  <div className="flex items-center gap-2">
                    <label className="text-sm" style={{ color: 'var(--text)' }}>Delay</label>
                    <input type="number" min={1} max={30} value={redirectDelaySeconds}
                      onChange={e => setRedirectDelaySeconds(Math.min(30, Math.max(1, Number(e.target.value) || 1)))}
                      className="w-16 text-sm rounded-lg px-2 py-1.5" style={{ border: '1px solid var(--border)', background: 'var(--bg-subtle)', color: 'var(--text)' }} />
                    <span className="text-sm" style={{ color: 'var(--text-muted)' }}>seconds</span>
                  </div>
                )}
              </div>
            )}
          </div>

          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 16 }}>
            <div className="flex items-center justify-between mb-3">
              <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>Questions</p>
              {!showAddForm && (
                <button onClick={() => { setShowAddForm(true); setEditingId(null) }}
                  className="flex items-center gap-1.5 text-sm font-medium px-3 py-1.5 rounded-lg"
                  style={{ background: '#6366f1', color: '#fff', cursor: 'pointer', border: 'none' }}>
                  <Plus size={14} />Add Question
                </button>
              )}
            </div>
            <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>Drag to reorder. Questions save together with the rest of this template.</p>
            {loadingQuestions ? (
              <div className="flex items-center justify-center py-6">
                <div className="w-4 h-4 border-2 border-t-transparent rounded-full animate-spin"
                  style={{ borderColor: '#6366f1', borderTopColor: 'transparent' }} />
              </div>
            ) : (
              <>
                {questions.length === 0 && !showAddForm && (
                  <div className="py-6 text-center">
                    <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No questions yet. Add your first question above.</p>
                  </div>
                )}
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                  <SortableContext items={questions.map(q => q.id)} strategy={verticalListSortingStrategy}>
                    <div className="space-y-2">
                      {questions.map(q => (
                        <SortableQuestionCard
                          key={q.id}
                          question={q}
                          onEdit={handleEditQuestion}
                          onDelete={handleDeleteQuestion}
                          editingId={editingId}
                          editData={editData}
                          setEditData={setEditData}
                          onSaveEdit={handleSaveEdit}
                          onCancelEdit={() => setEditingId(null)}
                        />
                      ))}
                    </div>
                  </SortableContext>
                </DndContext>
                {showAddForm && (
                  <AddQuestionForm onAdd={handleAddQuestion} onCancel={() => setShowAddForm(false)} />
                )}
              </>
            )}
          </div>
        </TemplateEditorModal>
      )}

      {showCoverImagePicker && (
        <MicrositeImagePicker
          onSelect={key => handleSelectCoverImage(key)}
          onClose={() => setShowCoverImagePicker(false)}
        />
      )}
      {showCoverFocalModal && coverImageR2Key && (
        <MicrositeFocalPointModal
          r2Key={coverImageR2Key}
          initialFocusX={coverFocusX}
          initialFocusY={coverFocusY}
          onSave={(x, y) => handleSaveCoverFocus(x, y)}
          onClose={() => setShowCoverFocalModal(false)}
        />
      )}
    </>
  )
}

// ── Main Account ──────────────────────────────────────────────────────────────

// The sections as the New UI's Account page uses them.
const PARTS = {
  Person: ProfileTab, Watermarks: WatermarksTab, Tags: TagsTab, Admin, Catalog: InvoiceCatalogSection,
  Emails: EmailTemplatesTab, Reviews: ReviewRequestTemplatesTab, ShotLists: ShotListEmailTemplatesTab, InvoiceEmails: InvoiceEmailTemplatesSection,
  Questionnaires: QuestionnairesTab, Contracts: ContractTemplatesTab, Galleries: GalleryTemplatesTab, Invoices: InvoiceTemplatesSection,
  Social: ({ onSaveState }) => <LinksTab platforms={SOCIAL_PLATFORMS} dbColumn="social_links" onSaveState={onSaveState} />,
  Payments: PaymentsPage,
  Website: ({ user }) => <><CustomDomainSection photographerId={user.id} /><MicrositeSection /></>,
  Maintenance: ({ user }) => <><WebImageBackfillSection user={user} /><StorageCheckSection /><ZipJobMonitorSection /></>,
}

function PaymentsPage({ onSaveState }) {
  const [links, setLinks] = useState({})
  return (
    <>
      <LinksTab platforms={PAYMENT_PLATFORMS} dbColumn="payment_links" onSaveState={onSaveState} onLinksChange={setLinks} />
      <DefaultInvoicePlatformSection links={links} platforms={PAYMENT_PLATFORMS} onSaveState={onSaveState} />
      <InvoiceLogoSection onSaveState={onSaveState} />
    </>
  )
}

export default function Account() {
  const newUi = useNewUi()
  const [user, setUser] = useState(null)
  const [searchParams] = useSearchParams()
  const [activeTab, setActiveTab] = useState(searchParams.get('tab') || 'profile')
  const [isAdmin, setIsAdmin] = useState(false)
  useDocumentTitle('Account')
  const [saveState, setSaveState] = useState('idle')
  const dismissTimer = useRef(null)

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      setUser(user)
      if (user) {
        supabase.from('photographers').select('is_admin').eq('id', user.id).single()
          .then(({ data }) => setIsAdmin(data?.is_admin || false))
      }
    })
  }, [])

  useEffect(() => {
    if (saveState === 'saved') {
      clearTimeout(dismissTimer.current)
      dismissTimer.current = setTimeout(() => setSaveState('idle'), 2500)
    }
    return () => clearTimeout(dismissTimer.current)
  }, [saveState])

  if (!user) return null
  if (newUi) return <><AccountPage user={user} isAdmin={isAdmin} onSaveState={setSaveState} parts={PARTS} /><SaveIndicator state={saveState} /></>

  const ACCOUNT_TABS = isAdmin ? [...BASE_ACCOUNT_TABS, { id: 'maintenance', label: 'Maintenance' }, { id: 'admin', label: 'Admin' }] : BASE_ACCOUNT_TABS

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold" style={{ color: 'var(--text)' }}>Account</h1>
        <p className="text-sm mt-0.5" style={{ color: 'var(--text-muted)' }}>{user?.email}</p>
      </div>

      {/* Mobile dropdown */}
      <div className="md:hidden">
        <select value={activeTab} onChange={e => setActiveTab(e.target.value)}
          style={{ width: '100%', background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: '8px', padding: '9px 12px', fontSize: '14px', outline: 'none', cursor: 'pointer', appearance: 'none', backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%236b7280' stroke-width='2'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E")`, backgroundRepeat: 'no-repeat', backgroundPosition: 'right 12px center', paddingRight: '36px' }}>
          {ACCOUNT_TABS.map(tab => <option key={tab.id} value={tab.id}>{tab.label}</option>)}
        </select>
      </div>

      {/* Desktop tabs */}
      <div className="hidden md:block">
        <Tabs tabs={ACCOUNT_TABS} active={activeTab} onChange={setActiveTab} />
      </div>

      {activeTab === 'profile'       && <ProfileTab user={user} onSaveState={setSaveState} />}
      {activeTab === 'watermarks'    && <WatermarksTab onSaveState={setSaveState} />}
      {activeTab === 'templates'     && (
        <div className="space-y-6">
          <GalleryTemplatesTab onSaveState={setSaveState} />
          <EmailTemplatesTab onSaveState={setSaveState} />
          <ContractTemplatesTab onSaveState={setSaveState} />
          <QuestionnairesTab onSaveState={setSaveState} />
          <ReviewRequestTemplatesTab onSaveState={setSaveState} />
          <ShotListEmailTemplatesTab onSaveState={setSaveState} />
          <InvoiceEmailTemplatesSection kind="invoice" onSaveState={setSaveState} />
          <InvoiceEmailTemplatesSection kind="reminder" onSaveState={setSaveState} />
        </div>
      )}
      {activeTab === 'social' && (
        <SettingsSection title="Social Links" description="Shown at the bottom of your emails and on your website.">
          <div className="px-5 py-4" style={{ background: 'var(--surface)' }}>
            <LinksTab platforms={SOCIAL_PLATFORMS} dbColumn="social_links" onSaveState={setSaveState} />
          </div>
        </SettingsSection>
      )}
      {activeTab === 'payment'       && <InvoicingTab onSaveState={setSaveState} />}
      {activeTab === 'notifications' && <NotificationsTab user={user} onSaveState={setSaveState} />}
      {activeTab === 'tags'          && <TagsTab onSaveState={setSaveState} />}
      {activeTab === 'maintenance' && isAdmin && (
        <div className="space-y-6">
          <WebImageBackfillSection user={user} />
          <StorageCheckSection />
          <ZipJobMonitorSection />
        </div>
      )}
      {activeTab === 'admin'         && isAdmin && <Admin />}

      <SaveIndicator state={saveState} />
    </div>
  )
}
