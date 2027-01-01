import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useParams, useNavigate, Link } from 'react-router-dom'
import {
  CalendarDays, MapPin, Clock, User, ChevronRight,
  FileText, ClipboardList, Edit2, Trash2, Check, X,
  Download, Users, ChevronDown, UserPlus, Mail, Copy, MessageSquare,
  Briefcase, Ticket, Home, GraduationCap, ScanFace, Baby, Trophy, Heart, BookHeart, SquareUser,
  StickyNote, FileSignature, Star, Send,
} from 'lucide-react'
import SendPhotos from '../components/sessions/SendPhotos.jsx'
import { PickDetails, PickStrip, UnfinishedPicks, useBoothPicks } from '../components/sessions/BoothPicks.jsx'
import {
  getSession, updateSession, updateSessionStatus, deleteSession,
  SESSION_TYPES, SESSION_STATUSES,
  getStatusConfig, formatSessionDate, SESSION_TYPE_ICON,
  getSubmissions, getSessionQuestionnaires, setSessionQuestionnaires,
  deleteSubmission,
  getSessionGalleries, addSessionGallery, removeSessionGallery,
  getQuestionnaireSends, addSessionQuestionnaire, removeSessionQuestionnaire,
} from '../utils/sessionApi.js'
import { getContracts, createClient } from '../utils/crmApi.js'
import { getGalleries } from '../utils/galleryApi.js'
import { getQuestionnaireTemplates } from '../utils/questionnaireApi.js'
import { getClients } from '../utils/crmApi.js'
import PageBreadcrumb from '../components/ui/PageBreadcrumb.jsx'
import Toast from '../components/ui/Toast.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { supabase } from '../supabaseClient.js'
import SendContractModal from '../components/SendContractModal.jsx'
import RequestReviewModal from '../components/RequestReviewModal.jsx'
import PendingReviewsPanel from '../components/microsite/PendingReviewsPanel.jsx'
import { getSessionReview, reviewLink, cancelReviewRequest, REVIEW_PILLS, reviewState } from '../utils/reviewApi.js'
import Button from '../components/ui/Button.jsx'
import Input from '../components/ui/Input.jsx'
import SessionInvoicesCard from '../components/invoices/SessionInvoicesCard.jsx'
import SessionShotListCard from '../components/shotlists/SessionShotListCard.jsx'
import SessionMessagesCard from '../components/sessions/SessionMessagesCard.jsx'
import SessionSection from '../components/sessions/SessionSection.jsx'
import SessionTitleCard from '../components/sessions/SessionTitleCard.jsx'
import { useNewUi } from '../hooks/useNewUi.js'
import PlaceAutocomplete from '../components/ui/PlaceAutocomplete.jsx'
import BottomSheet from '../components/layout/BottomSheet.jsx'
import GalleryPicker from '../components/ui/GalleryPicker.jsx'
import ClientPicker from '../components/ui/ClientPicker.jsx'
import MultiSelectPicker from '../components/ui/MultiSelectPicker.jsx'
import * as XLSX from 'xlsx'
import { getPublicBaseUrl } from '../utils/publicBaseUrl.js'

// ── Time options (15-min increments) ─────────────────────────────────────────
const TIME_OPTIONS = (() => {
  const opts = []
  for (let h = 0; h < 24; h++) {
    for (let m of [0, 15, 30, 45]) {
      const hh = String(h).padStart(2, '0')
      const mm = String(m).padStart(2, '0')
      const value = `${hh}:${mm}`
      const hour12 = h % 12 || 12
      const ampm = h < 12 ? 'AM' : 'PM'
      const label = `${hour12}:${mm} ${ampm}`
      opts.push({ value, label })
    }
  }
  return opts
})()

function TimeSelect({ label, value, onChange }) {
  const [open, setOpen] = useState(false)
  const [dropdownStyle, setDropdownStyle] = useState({})
  const triggerRef = useRef(null)
  const dropdownRef = useRef(null)
  // If the current value isn't on the fixed 15-minute grid (e.g. a
  // signup-page booking landed on :40), inject it as an extra option so
  // it still displays correctly instead of silently falling back to "--".
  const options = value && !TIME_OPTIONS.some(o => o.value === value)
    ? [...TIME_OPTIONS, {
        value,
        label: (() => {
          const [hh, mm] = value.split(':').map(Number)
          const hour12 = hh % 12 || 12
          const ampm = hh < 12 ? 'AM' : 'PM'
          return `${hour12}:${String(mm).padStart(2, '0')} ${ampm}`
        })(),
      }].sort((a, b) => a.value.localeCompare(b.value))
    : TIME_OPTIONS
  const selectedLabel = value ? options.find(o => o.value === value)?.label : null

  function positionDropdown() {
    if (!triggerRef.current) return
    const rect = triggerRef.current.getBoundingClientRect()
    const spaceBelow = window.innerHeight - rect.bottom
    const dropdownHeight = 228
    const openUpward = spaceBelow < dropdownHeight && rect.top > dropdownHeight
    setDropdownStyle({
      position: 'fixed',
      left: rect.left,
      width: rect.width,
      zIndex: 9999,
      ...(openUpward
        ? { bottom: window.innerHeight - rect.top + 4 }
        : { top: rect.bottom + 4 }),
    })
  }

  useEffect(() => {
    if (!open) return
    function handle(e) {
      if (triggerRef.current?.contains(e.target)) return
      if (dropdownRef.current?.contains(e.target)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', handle)
    return () => document.removeEventListener('mousedown', handle)
  }, [open])

  useEffect(() => {
    if (!open) return
    function handleScroll() { positionDropdown() }
    window.addEventListener('scroll', handleScroll, true)
    window.addEventListener('resize', handleScroll)
    return () => {
      window.removeEventListener('scroll', handleScroll, true)
      window.removeEventListener('resize', handleScroll)
    }
  }, [open])

  useEffect(() => {
    if (!open || !dropdownRef.current) return
    const selected = dropdownRef.current.querySelector('[data-selected="true"]')
    if (selected) selected.scrollIntoView({ block: 'nearest' })
  }, [open])

  function handleOpen() {
    positionDropdown()
    setOpen(o => !o)
  }

  const dropdown = open && createPortal(
    <div ref={dropdownRef} style={{ ...dropdownStyle, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,0.12)', overflowY: 'auto', maxHeight: 220 }}>
      <div data-selected={!value ? 'true' : 'false'} onClick={() => { onChange(''); setOpen(false) }}
        style={{ padding: '8px 12px', fontSize: 13, cursor: 'pointer', color: !value ? '#6366f1' : 'var(--text-muted)', background: !value ? 'rgba(99,102,241,0.06)' : 'transparent' }}
        onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-raised)'}
        onMouseLeave={e => e.currentTarget.style.background = !value ? 'rgba(99,102,241,0.06)' : 'transparent'}>—</div>
      {options.map(o => (
        <div key={o.value} data-selected={o.value === value ? 'true' : 'false'} onClick={() => { onChange(o.value); setOpen(false) }}
          style={{ padding: '8px 12px', fontSize: 13, cursor: 'pointer', color: o.value === value ? '#6366f1' : 'var(--text)', background: o.value === value ? 'rgba(99,102,241,0.06)' : 'transparent', fontWeight: o.value === value ? '500' : '400' }}
          onMouseEnter={e => { if (o.value !== value) e.currentTarget.style.background = 'var(--surface-raised)' }}
          onMouseLeave={e => { e.currentTarget.style.background = o.value === value ? 'rgba(99,102,241,0.06)' : 'transparent' }}>
          {o.label}
        </div>
      ))}
    </div>,
    document.body
  )

  return (
    <div style={{ position: 'relative' }}>
      {label && <label className="text-sm font-medium block mb-1" style={{ color: 'var(--text)' }}>{label}</label>}
      <button ref={triggerRef} type="button" onClick={handleOpen}
        style={{ width: '100%', background: 'var(--bg-subtle)', border: `1px solid ${open ? 'var(--border-strong)' : 'var(--border)'}`, color: selectedLabel ? 'var(--text)' : 'var(--text-muted)', borderRadius: 8, padding: '9px 12px', fontSize: 14, outline: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ flex: 1, textAlign: 'left' }}>{selectedLabel || '—'}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ flexShrink: 0, opacity: 0.4 }}><path d="M6 9l6 6 6-6"/></svg>
      </button>
      {dropdown}
    </div>
  )
}


// ── Helpers ───────────────────────────────────────────────────────────────────

const SESSION_ICON_MAP_DETAIL = {
  BookHeart, SquareUser, Users, Briefcase, Ticket, Home, GraduationCap,
  ScanFace, Baby, User, Trophy, Heart, CalendarDays,
}

function SessionTypeIconDetail({ type, size = 22, color }) {
  const iconName = SESSION_TYPE_ICON[type] || 'CalendarDays'
  const Icon = SESSION_ICON_MAP_DETAIL[iconName] || CalendarDays
  return <Icon size={size} style={{ color }} />
}

function StatusBadge({ status, large }) {
  const cfg = getStatusConfig(status)
  return (
    <span className={`font-medium rounded-full ${large ? 'text-sm px-3 py-1' : 'text-xs px-2 py-0.5'}`}
      style={{ background: cfg.color + '18', color: cfg.color }}>
      {cfg.label}
    </span>
  )
}

// Sections share one card (components/sessions/SessionSection.jsx): the
// current look, or the New UI's header with icon and summary.
function SectionCard(props) {
  return <SessionSection {...props} />
}

function InfoRow({ label, value, mono }) {
  if (!value) return null
  return (
    <div className="flex items-start gap-4 px-5 py-3" style={{ borderBottom: '1px solid var(--border)' }}>
      <span className="text-xs font-medium w-28 shrink-0 mt-0.5" style={{ color: 'var(--text-muted)' }}>{label}</span>
      <span className="text-sm flex-1" style={{ color: 'var(--text)', fontFamily: mono ? 'monospace' : 'inherit' }}>{value}</span>
    </div>
  )
}

// ── Edit Session Modal ────────────────────────────────────────────────────────

function EditSessionWrapper({ onClose, footer, children }) {
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 768
  if (isMobile) {
    return (
      <BottomSheet open onClose={onClose} maxHeight="92vh">
        <div className="flex items-center px-5 py-4 shrink-0" style={{ borderBottom: '1px solid var(--border)' }}>
          <h2 className="font-semibold text-base" style={{ color: 'var(--text)' }}>Edit Session</h2>
        </div>
        <div className="px-5 py-4 space-y-4 overflow-y-auto flex-1">{children}</div>
        {footer && <div className="shrink-0">{footer}</div>}
      </BottomSheet>
    )
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative w-full max-w-lg flex flex-col rounded-2xl shadow-xl" style={{ background: 'var(--surface)', border: '1px solid var(--border)', maxHeight: '90vh' }}>
        <div className="flex items-center justify-between px-6 py-4 shrink-0" style={{ borderBottom: '1px solid var(--border)' }}>
          <h2 className="font-semibold text-sm" style={{ color: 'var(--text)' }}>Edit Session</h2>
          <button onClick={onClose} className="p-1.5 rounded-lg" style={{ color: 'var(--text-muted)', background: 'transparent', border: 'none', cursor: 'pointer' }}
            onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-raised)'}
            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
            <X size={16} />
          </button>
        </div>
        <div className="px-6 py-5 space-y-4 overflow-y-auto flex-1">{children}</div>
        {footer && <div className="shrink-0">{footer}</div>}
      </div>
    </div>
  )
}

function EditSessionModal({ session, clients, questionnaires, onClose, onSaved }) {
  const [name, setName] = useState(session.name)
  const [type, setType] = useState(session.type)
  const [status, setStatus] = useState(session.status)
  const [sessionDate, setSessionDate] = useState(session.session_date || '')
  const [startTime, setStartTime] = useState(session.start_time ? session.start_time.slice(0, 5) : '')
  const [endTime, setEndTime] = useState(session.end_time ? session.end_time.slice(0, 5) : '')
  const [location, setLocation] = useState(session.location || '')
  const [description, setDescription] = useState(session.description || '')
  const [internalNotes, setInternalNotes] = useState(session.internal_notes || '')
  const [clientId, setClientId] = useState(session.client_id || '')
  const [questionnaireIds, setQuestionnaireIds] = useState([])
  const [loadingQIds, setLoadingQIds] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    getSessionQuestionnaires(session.id).then(rows => {
      setQuestionnaireIds(rows.map(r => r.questionnaire_id))
      setLoadingQIds(false)
    }).catch(() => setLoadingQIds(false))
  }, [session.id])

  async function handleSave() {
    if (!name.trim()) return
    setSaving(true)
    try {
      const updated = await updateSession(session.id, {
        name, type, status,
        sessionDate: sessionDate || null,
        startTime: startTime || null,
        endTime: endTime || null,
        location: location || null,
        description: description || null,
        internalNotes: internalNotes || null,
        clientId: clientId || null,
        questionnaireId: null,
      })
      await setSessionQuestionnaires(session.id, questionnaireIds)
      onSaved(updated)
    } catch (err) {
      console.error(err)
    } finally {
      setSaving(false)
    }
  }

  const footerEl = (
    <div className="flex items-center justify-between px-5 py-4" style={{ borderTop: '1px solid var(--border)' }}>
      <button onClick={onClose} className="text-sm px-4 py-2 rounded-lg"
        style={{ background: 'var(--surface-raised)', color: 'var(--text-muted)', border: 'none', cursor: 'pointer' }}>
        Cancel
      </button>
      <Button onClick={handleSave} disabled={saving || !name.trim()}>
        {saving ? 'Saving...' : 'Save Changes'}
      </Button>
    </div>
  )

  return (
    <EditSessionWrapper onClose={onClose} footer={footerEl}>
      <div className="space-y-4">
          <Input label="Session name" value={name} onChange={setName} required />

          <div>
            <label className="text-sm font-medium block mb-1" style={{ color: 'var(--text)' }}>Status</label>
            <select value={status} onChange={e => setStatus(e.target.value)}
              style={{ width: '100%', background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 8, padding: '9px 12px', fontSize: 14, outline: 'none', cursor: 'pointer' }}>
              {SESSION_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-medium block mb-1" style={{ color: 'var(--text)' }}>Type</label>
              <select value={type} onChange={e => setType(e.target.value)}
                style={{ width: '100%', background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 8, padding: '9px 12px', fontSize: 14, outline: 'none', cursor: 'pointer' }}>
                {SESSION_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <Input label="Date" value={sessionDate} onChange={setSessionDate} type="date" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <TimeSelect label="Start time" value={startTime} onChange={setStartTime} />
            <TimeSelect label={<>End time <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>(opt.)</span></>} value={endTime} onChange={setEndTime} />
          </div>

          <div>
            <label className="text-sm font-medium block mb-1.5" style={{ color: 'var(--text)' }}>Location</label>
            <PlaceAutocomplete value={location} onChange={setLocation} placeholder="Search for a venue or address..." />
          </div>

          <div>
            <label className="text-sm font-medium block mb-1" style={{ color: 'var(--text)' }}>Description</label>
            <textarea value={description} onChange={e => setDescription(e.target.value)} rows={3}
              style={{ width: '100%', background: 'var(--bg-subtle)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 8, padding: '10px 12px', fontSize: 13, outline: 'none', resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.6, boxSizing: 'border-box' }}
              onFocus={e => e.target.style.borderColor = 'var(--border-strong)'}
              onBlur={e => e.target.style.borderColor = 'var(--border)'} />
          </div>

          <div>
            <label className="text-sm font-medium block mb-1" style={{ color: 'var(--text)' }}>Internal notes</label>
            <textarea value={internalNotes} onChange={e => setInternalNotes(e.target.value)} rows={2}
              style={{ width: '100%', background: 'var(--bg-subtle)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 8, padding: '10px 12px', fontSize: 13, outline: 'none', resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.6, boxSizing: 'border-box' }}
              onFocus={e => e.target.style.borderColor = 'var(--border-strong)'}
              onBlur={e => e.target.style.borderColor = 'var(--border)'} />
          </div>

          {session.mode === 'private' && (
            <div>
              <label className="text-sm font-medium block mb-1" style={{ color: 'var(--text)' }}>Client</label>
              <ClientPicker clients={clients} value={clientId} onChange={setClientId} placeholder="Link to a client..." />
            </div>
          )}

          <div>
            <label className="text-sm font-medium block mb-1.5" style={{ color: 'var(--text)' }}>Questionnaires</label>
            {loadingQIds ? (
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Loading...</p>
            ) : (
              <MultiSelectPicker
                items={questionnaires}
                selectedIds={questionnaireIds}
                onChange={setQuestionnaireIds}
                placeholder="Add a questionnaire..."
                emptyMessage="No questionnaire templates yet. Create one in Account → Questionnaires."
              />
            )}
          </div>


        </div>
    </EditSessionWrapper>
  )
}


// ── Submissions Section ───────────────────────────────────────────────────────

const PAGE_SIZE = 50

function SubmissionsSection({ sessionId, session, questionnaires = [], clients = [], galleries = [] }) {
  const booth = useBoothPicks(sessionId)
  const [sending, setSending] = useState(false)
  const [submissions, setSubmissions] = useState([])
  const [deletingSubmissionId, setDeletingSubmissionId] = useState(null)
  const [confirmDeleteSubmissionId, setConfirmDeleteSubmissionId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [expandedId, setExpandedId] = useState(null)
  const [creatingClientId, setCreatingClientId] = useState(null)
  const [createClientFormId, setCreateClientFormId] = useState(null)
  const [createClientForm, setCreateClientForm] = useState({ firstName: '', lastName: '', email: '' })
  const [copiedEmailId, setCopiedEmailId] = useState(null)
  const [matchedClient, setMatchedClient] = useState(null)
  const [linkingClientId, setLinkingClientId] = useState(null)

  async function handleCopyEmail(submissionId, email) {
    try {
      await navigator.clipboard.writeText(email)
    } catch {
      window.prompt('Copy this email:', email)
    }
    setCopiedEmailId(submissionId)
    setTimeout(() => setCopiedEmailId(prev => prev === submissionId ? null : prev), 2000)
  }

  useEffect(() => {
    getSubmissions(sessionId).then(data => {
      setSubmissions(data)
      setLoading(false)
    }).catch(() => setLoading(false))
  }, [sessionId])

  function formatAnswer(value) {
    if (!value) return '—'
    if (Array.isArray(value)) return value.join(', ')
    return String(value)
  }

  function getContactParts(submission) {
    // Returns { name, email, fallback }
    const name = submission.credit_handle || ''
    const email = submission.email || ''
    if (name || email) return { name, email, fallback: false }
    const firstVal = Object.values(submission.answers || {}).find(v => v && String(v).trim())
    return { name: '', email: '', fallback: firstVal ? formatAnswer(firstVal) : '—' }
  }

  const filtered = submissions.filter(s => {
    if (!search.trim()) return true
    const q = search.toLowerCase()
    const answerText = [
      s.credit_handle || '',
      s.email || '',
      ...Object.values(s.answers || {}).map(v => formatAnswer(v)),
    ].join(' ').toLowerCase()
    return answerText.includes(q)
  })

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE)
  const paginated = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)

  useEffect(() => { setPage(0) }, [search])

  async function handleExportCSV() {
    if (!submissions.length) return
    // Every question anyone answered: a session can have several questionnaires.
    const questions = [...new Map(submissions.flatMap(s => s.questions || []).map(q => [q.id, q])).values()]
    const minors = submissions.some(s => s.under_18 !== null && s.under_18 !== undefined)
    const headers = ['Submitted At', 'Name', 'Email', 'Agreed to Terms', ...(minors ? ['Under 18'] : []), ...questions.map(q => q.label)]
    const rows = submissions.map(s => {
      const base = [
        new Date(s.submitted_at).toLocaleString('en-US'),
        s.credit_handle || '',
        s.email || '',
        s.agreed_to_terms ? 'Yes' : 'No',
        ...(minors ? [s.under_18 ? 'Yes' : s.under_18 === false ? 'No' : ''] : []),
      ]
      const answers = questions.map(q => formatAnswer(s.answers?.[q.id]))
      return [...base, ...answers]
    })
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Submissions')
    XLSX.writeFile(wb, `${session.name} Submissions.xlsx`)
  }

  async function handleDeleteSubmission(submissionId) {
    setDeletingSubmissionId(submissionId)
    try {
      await deleteSubmission(submissionId)
      setSubmissions(prev => prev.filter(s => s.id !== submissionId))
      setConfirmDeleteSubmissionId(null)
      if (expandedId === submissionId) setExpandedId(null)
    } catch (err) {
      console.error(err)
    } finally {
      setDeletingSubmissionId(null)
    }
  }

  // Best-effort fallback for older submissions or questionnaires that had the
  // built-in "Collect email"/"Collect name" fields turned off — guesses from
  // custom question labels. This is intentionally a last resort: it's unreliable
  // (e.g. a label containing "handle" usually means a social handle, not a name)
  // and is only used when the structured email/credit_handle columns are empty.
  function guessContactFromAnswers(submission) {
    const questions = submission.questions || []
    const answers = submission.answers || {}
    let email = '', name = ''
    for (const q of questions) {
      const val = answers[q.id] || ''
      const label = (q.label || '').toLowerCase()
      if (!email && label.includes('email')) email = val
      if (!name && label.includes('name')) name = val
    }
    return { email, name }
  }

  function getClientFormDefaults(submission) {
    let email = submission.email || ''
    let name = submission.credit_handle || ''
    if (!email || !name) {
      const guess = guessContactFromAnswers(submission)
      if (!email) email = guess.email
      if (!name) name = guess.name
    }
    const parts = name.trim().split(/\s+/).filter(Boolean)
    const firstName = parts[0] || (email ? email.split('@')[0] : '')
    const lastName = parts.slice(1).join(' ')
    return { firstName, lastName, email }
  }

  function openCreateClientForm(submission) {
    const defaults = getClientFormDefaults(submission)
    setCreateClientFormId(submission.id)
    setCreateClientForm(defaults)
    // Check for an existing client with the same email before showing the
    // create-new form -- cheap, case/whitespace-insensitive lookup against
    // the clients list already loaded for this page. A match doesn't force
    // anything: it just offers "link to existing" alongside "create new
    // anyway", since legitimate near-duplicates do happen (e.g. a parent
    // submitting under a slightly different name).
    const email = (defaults.email || '').trim().toLowerCase()
    if (email) {
      const match = clients.find(c => (c.email || '').trim().toLowerCase() === email)
      setMatchedClient(match || null)
    } else {
      setMatchedClient(null)
    }
  }

  async function handleLinkExistingClient(submission, client) {
    setLinkingClientId(submission.id)
    try {
      const { supabase } = await import('../supabaseClient.js')
      await supabase.from('session_submissions').update({ client_id: client.id }).eq('id', submission.id)
      setSubmissions(prev => prev.map(s => s.id === submission.id ? { ...s, client_id: client.id } : s))
      setCreateClientFormId(null)
      setMatchedClient(null)
    } catch (err) {
      console.error(err)
    } finally {
      setLinkingClientId(null)
    }
  }

  async function handleCreateClient(submission) {
    setCreatingClientId(submission.id)
    try {
      const { firstName, lastName, email } = createClientForm
      const client = await createClient({
        firstName: firstName.trim() || 'Unknown',
        lastName: lastName.trim(),
        email: email.trim() || null,
        phone: null, address: null, city: null, state: null, zip: null,
        notes: `Created from walk-up submission for ${session.name}`,
        tags: null, pronouns: null,
      })
      const { supabase } = await import('../supabaseClient.js')
      await supabase.from('session_submissions').update({ client_id: client.id }).eq('id', submission.id)
      setSubmissions(prev => prev.map(s => s.id === submission.id ? { ...s, client_id: client.id } : s))
      setCreateClientFormId(null)
    } catch (err) {
      console.error(err)
    } finally {
      setCreatingClientId(null)
    }
  }

  return (
    <SectionCard
      title={`Submissions${submissions.length > 0 ? ` (${submissions.length})` : ''}`}
      action={
        submissions.length > 0 && (
          <div className="flex items-center gap-2">
            {(booth.any || session?.mode !== 'private') && (
              <button onClick={() => setSending(true)} data-testid="submissions-send"
                className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg font-medium"
                style={{ background: 'var(--accent)', border: 'none', cursor: 'pointer', color: 'var(--accent-fg)' }}>
                <Send size={12} />Send photos
              </button>
            )}
            <button onClick={handleExportCSV}
              className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg font-medium"
              style={{ background: 'var(--surface-raised)', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}>
              <Download size={12} />Export CSV
            </button>
          </div>
        )
      }>
      {sending && <SendPhotos session={{ id: sessionId, linked: galleries }} onClose={() => setSending(false)} />}
      <UnfinishedPicks open={booth.open} copies={booth.copies} />
      {loading ? (
        <div className="flex items-center justify-center py-8">
          <div className="w-4 h-4 border-2 border-t-transparent rounded-full animate-spin"
            style={{ borderColor: '#6366f1', borderTopColor: 'transparent' }} />
        </div>
      ) : submissions.length === 0 ? (
        <div className="px-5 py-6 text-center">
          <Users size={24} className="mx-auto mb-2" style={{ color: 'var(--text-muted)' }} />
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No submissions yet.</p>
          <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Share the form link to start collecting responses.</p>
        </div>
      ) : (
        <>
          <div className="px-4 py-3" style={{ borderBottom: '1px solid var(--border)' }}>
            <input
              value={search} onChange={e => setSearch(e.target.value)}
              placeholder={`Search ${submissions.length} submissions...`}
              style={{ width: '100%', background: 'var(--bg-subtle)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 8, padding: '7px 12px', fontSize: 13, outline: 'none', boxSizing: 'border-box' }}
              onFocus={e => e.target.style.borderColor = 'var(--border-strong)'}
              onBlur={e => e.target.style.borderColor = 'var(--border)'} />
          </div>
          {filtered.length === 0 ? (
            <div className="px-5 py-5 text-center">
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No submissions match your search.</p>
            </div>
          ) : (() => {
            // Group by questionnaire_id
            const groups = []
            const seen = new Set()

            // First pass: add groups in questionnaire order
            questionnaires.forEach(sq => {
              const qid = sq.questionnaire_id
              const qname = sq.questionnaire_templates?.name || 'Questionnaire'
              const groupSubs = paginated.filter(s => s.questionnaire_id === qid)
              if (groupSubs.length > 0) {
                groups.push({ qid, qname, subs: groupSubs })
                seen.add(qid)
              }
            })

            // Second pass: add ungrouped (no questionnaire_id or unknown)
            const ungrouped = paginated.filter(s => !s.questionnaire_id || !seen.has(s.questionnaire_id))
            if (ungrouped.length > 0) {
              groups.push({ qid: null, qname: 'Other', subs: ungrouped })
            }

            return (
              <>
                {groups.map((group, gi) => (
                  <div key={group.qid || 'other'}>
                    {(groups.length > 1) && (
                      <div className="px-5 py-2 text-xs font-semibold sticky top-0"
                        style={{ background: 'var(--surface-raised)', color: 'var(--text-muted)', borderTop: gi > 0 ? '1px solid var(--border)' : 'none', borderBottom: '1px solid var(--border)' }}>
                        {group.qname} · {group.subs.length} {group.subs.length === 1 ? 'response' : 'responses'}
                      </div>
                    )}
                    {group.subs.map((submission, i) => {
                      const isExpanded = expandedId === submission.id
                      const questions = submission.questions || []
                      const answers = submission.answers || {}
                      const { name, email: subEmail, fallback } = getContactParts(submission)
                      const time = new Date(submission.submitted_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
                      const qLabel = questionnaires.find(sq => sq.questionnaire_id === submission.questionnaire_id)?.questionnaire_templates?.name || null
                      return (
                        <div key={submission.id} style={{ borderTop: i > 0 ? '1px solid var(--border)' : 'none' }}>
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => setExpandedId(isExpanded ? null : submission.id)}
                            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpandedId(isExpanded ? null : submission.id) } }}
                            className="w-full flex items-center justify-between px-5 py-3 text-left"
                            style={{ background: 'none', border: 'none', cursor: 'pointer' }}
                            onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-raised)'}
                            onMouseLeave={e => e.currentTarget.style.background = 'none'}>
                            <div className="flex items-center gap-3 flex-1 min-w-0">
                              <div className="flex-1 min-w-0">
                                <div className="flex items-baseline gap-2">
                                  {fallback ? (
                                    <span className="text-sm font-medium truncate" style={{ color: 'var(--text)' }}>{fallback}</span>
                                  ) : (
                                    <>
                                      {name && <span className="text-sm font-medium shrink-0" style={{ color: 'var(--text)' }}>{name}</span>}
                                      {subEmail && (
                                        <span className="flex items-center gap-1 min-w-0">
                                          <span className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>{subEmail}</span>
                                          <button
                                            onClick={e => { e.stopPropagation(); handleCopyEmail(submission.id, subEmail) }}
                                            title="Copy email"
                                            className="shrink-0 flex items-center justify-center"
                                            style={{ background: 'none', border: 'none', cursor: 'pointer', color: copiedEmailId === submission.id ? '#10b981' : 'var(--text-muted)', width: 28, height: 28, marginLeft: -4, marginRight: -4 }}>
                                            {copiedEmailId === submission.id ? <Check size={13} /> : <Copy size={13} />}
                                          </button>
                                        </span>
                                      )}
                                    </>
                                  )}
                                </div>
                                {qLabel && (
                                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>{qLabel}</p>
                                )}
                              </div>
                              <PickStrip pick={booth.of(submission.id)} copies={booth.copies} />
                              <span className="text-xs shrink-0" style={{ color: 'var(--text-muted)' }}>{time}</span>
                              {submission.under_18 && (
                                <span className="text-xs px-1.5 py-0.5 rounded shrink-0 font-medium" style={{ background: 'rgba(245,158,11,0.15)', color: 'var(--text)' }}>Under 18</span>
                              )}
                              {submission.client_id && (
                                <span className="text-xs px-1.5 py-0.5 rounded shrink-0" style={{ background: 'rgba(16,185,129,0.1)', color: '#10b981' }}>Client</span>
                              )}
                            </div>
                            <ChevronDown size={13} style={{ color: 'var(--text-muted)', transform: isExpanded ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s', flexShrink: 0, marginLeft: 8 }} />
                          </div>
                          {isExpanded && (
                            <div className="px-5 pb-4 space-y-3" style={{ borderTop: '1px solid var(--border)', background: 'var(--bg-subtle)' }}>
                              <div className="pt-3 space-y-2">
                                <PickDetails pick={booth.of(submission.id)} copies={booth.copies} />
                                {typeof submission.under_18 === 'boolean' && (
                                  <div>
                                    <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Is anyone in these photos under 18?</p>
                                    <p className="text-sm mt-0.5" style={{ color: 'var(--text)' }}>{submission.under_18 ? 'Yes. The name and email are a parent or guardian’s.' : 'No'}</p>
                                  </div>
                                )}
                                {questions.map(q => (
                                  <div key={q.id}>
                                    <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>{q.label}</p>
                                    <p className="text-sm mt-0.5" style={{ color: 'var(--text)', whiteSpace: 'pre-wrap' }}>{formatAnswer(answers[q.id])}</p>
                                  </div>
                                ))}
                              </div>
                              {!submission.client_id && createClientFormId === submission.id && matchedClient && (
                                <div className="rounded-lg p-3 mb-2 space-y-2" style={{ background: 'rgba(99,102,241,0.06)', border: '1px solid rgba(99,102,241,0.25)' }}>
                                  <p className="text-xs" style={{ color: 'var(--text)' }}>
                                    Found an existing client with this email: <span className="font-medium">{matchedClient.first_name} {matchedClient.last_name}</span>
                                  </p>
                                  <div className="flex items-center gap-2">
                                    <button onClick={() => handleLinkExistingClient(submission, matchedClient)} disabled={linkingClientId === submission.id}
                                      className="text-xs px-3 py-1.5 rounded-lg font-medium"
                                      style={{ background: '#6366f1', color: '#fff', border: 'none', cursor: 'pointer' }}>
                                      {linkingClientId === submission.id ? 'Linking...' : `Link to ${matchedClient.first_name}`}
                                    </button>
                                    <button onClick={() => setMatchedClient(null)}
                                      className="text-xs px-3 py-1.5 rounded-lg font-medium"
                                      style={{ background: 'var(--surface-raised)', color: 'var(--text)', border: 'none', cursor: 'pointer' }}>
                                      Create new anyway
                                    </button>
                                  </div>
                                </div>
                              )}
                              {!submission.client_id && createClientFormId === submission.id && !matchedClient && (
                                <div className="rounded-lg p-3 mb-2 space-y-2" style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border)' }}>
                                  <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Review before creating client</p>
                                  <div className="flex gap-2">
                                    <input value={createClientForm.firstName}
                                      onChange={e => setCreateClientForm(f => ({ ...f, firstName: e.target.value }))}
                                      placeholder="First name"
                                      className="text-sm rounded-lg px-2.5 py-1.5 flex-1"
                                      style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', outline: 'none' }} />
                                    <input value={createClientForm.lastName}
                                      onChange={e => setCreateClientForm(f => ({ ...f, lastName: e.target.value }))}
                                      placeholder="Last name"
                                      className="text-sm rounded-lg px-2.5 py-1.5 flex-1"
                                      style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', outline: 'none' }} />
                                  </div>
                                  <input value={createClientForm.email}
                                    onChange={e => setCreateClientForm(f => ({ ...f, email: e.target.value }))}
                                    placeholder="Email"
                                    className="w-full text-sm rounded-lg px-2.5 py-1.5"
                                    style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', outline: 'none' }} />
                                  <div className="flex items-center gap-2 pt-1">
                                    <button onClick={() => handleCreateClient(submission)} disabled={creatingClientId === submission.id}
                                      className="text-xs px-3 py-1.5 rounded-lg font-medium"
                                      style={{ background: '#6366f1', color: '#fff', border: 'none', cursor: 'pointer' }}>
                                      {creatingClientId === submission.id ? 'Creating...' : 'Confirm & create'}
                                    </button>
                                    <button onClick={() => setCreateClientFormId(null)}
                                      className="text-xs px-3 py-1.5 rounded-lg font-medium"
                                      style={{ background: 'var(--surface-raised)', color: 'var(--text)', border: 'none', cursor: 'pointer' }}>
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                              )}
                              <div className="flex items-center gap-2 flex-wrap">
                                {!submission.client_id && createClientFormId !== submission.id && (
                                  <button onClick={() => openCreateClientForm(submission)}
                                    className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg font-medium"
                                    style={{ background: 'rgba(99,102,241,0.1)', color: '#6366f1', border: 'none', cursor: 'pointer' }}>
                                    <UserPlus size={12} />
                                    Create client record
                                  </button>
                                )}
                                {confirmDeleteSubmissionId === submission.id ? (
                                  <div className="flex items-center gap-2">
                                    <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Delete this submission?</span>
                                    <button onClick={() => handleDeleteSubmission(submission.id)} disabled={deletingSubmissionId === submission.id}
                                      className="text-xs px-3 py-1.5 rounded-lg font-medium"
                                      style={{ background: '#ef4444', color: '#fff', border: 'none', cursor: 'pointer' }}>
                                      {deletingSubmissionId === submission.id ? 'Deleting...' : 'Confirm'}
                                    </button>
                                    <button onClick={() => setConfirmDeleteSubmissionId(null)}
                                      className="text-xs px-3 py-1.5 rounded-lg font-medium"
                                      style={{ background: 'var(--surface-raised)', color: 'var(--text)', border: 'none', cursor: 'pointer' }}>
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <button onClick={() => setConfirmDeleteSubmissionId(submission.id)}
                                    className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg font-medium"
                                    style={{ background: 'rgba(239,68,68,0.1)', color: '#ef4444', border: 'none', cursor: 'pointer' }}>
                                    <Trash2 size={12} />
                                    Delete
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                ))}
                {totalPages > 1 && (
                  <div className="flex items-center justify-between px-5 py-3" style={{ borderTop: '1px solid var(--border)' }}>
                    <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, filtered.length)} of {filtered.length}
                    </span>
                    <div className="flex gap-2">
                      <button onClick={() => setPage(p => p - 1)} disabled={page === 0}
                        className="text-xs px-3 py-1.5 rounded-lg"
                        style={{ background: 'var(--surface-raised)', border: 'none', cursor: page === 0 ? 'not-allowed' : 'pointer', color: 'var(--text)', opacity: page === 0 ? 0.4 : 1 }}>
                        ← Prev
                      </button>
                      <button onClick={() => setPage(p => p + 1)} disabled={page >= totalPages - 1}
                        className="text-xs px-3 py-1.5 rounded-lg"
                        style={{ background: 'var(--surface-raised)', border: 'none', cursor: page >= totalPages - 1 ? 'not-allowed' : 'pointer', color: 'var(--text)', opacity: page >= totalPages - 1 ? 0.4 : 1 }}>
                        Next →
                      </button>
                    </div>
                  </div>
                )}
              </>
            )
          })()}
        </>
      )}
    </SectionCard>
  )
}

// ── Review (v1.5.17) ──────────────────────────────────────────────────────────
// One review request per session (sql/086). Private sessions only -- the
// caller doesn't render this for walk-up/event sessions.

function ReviewCard({ session, review, onRequest, onCancelled, onChanged }) {
  const [copied, setCopied] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState(null)
  const request = review?.request
  const sub = review?.submission
  const state = reviewState(review)
  const pill = state ? REVIEW_PILLS[state] : null
  const fmt = d => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

  async function handleCancelRequest() {
    setCancelling(true)
    setCancelError(null)
    try {
      await cancelReviewRequest(request.id)
      setConfirmCancel(false)
      onCancelled()
    } catch (err) {
      setCancelError(err.message)
    } finally {
      setCancelling(false)
    }
  }

  async function copyLink() {
    const url = reviewLink(await getPublicBaseUrl(), request.token)
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      window.prompt('Copy this link:', url)
    }
  }

  const action = pill ? (
    <span className="text-xs font-medium px-2 py-0.5 rounded-full" style={{ background: pill.bg, color: pill.color }}>
      {pill.label}
    </span>
  ) : session.clients ? (
    <button onClick={onRequest}
      className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg font-medium"
      style={{ background: '#6366f1', color: '#fff', border: 'none', cursor: 'pointer' }}>
      <MessageSquare size={12} />Request review
    </button>
  ) : null

  return (
    <SectionCard id="session-review" icon={Star} title="Review" action={action}
      summary={!request ? 'Not requested yet' : !sub ? 'Requested · waiting for the client' : pill?.label}>
      {!request ? (
        <div className="px-5 py-5 text-center">
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            {session.clients ? 'No review requested yet.' : 'Link a client to this session to request a review.'}
          </p>
        </div>
      ) : !sub ? (
        <div className="px-5 py-3.5">
          <div className="flex items-center gap-3">
            <MessageSquare size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate" style={{ color: 'var(--text)' }}>
                {request.last_sent_at ? `Sent to ${request.last_sent_to}` : 'Link created'}
              </p>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                {request.last_sent_at ? `${fmt(request.last_sent_at)} · ` : ''}Not submitted yet
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button onClick={copyLink}
                className="text-xs px-2.5 py-1.5 rounded-lg"
                style={{ background: copied ? 'rgba(16,185,129,0.1)' : 'var(--surface-raised)', border: 'none', cursor: 'pointer', color: copied ? '#10b981' : 'var(--text-muted)', transition: 'all 0.15s' }}>
                {copied ? '✓ Copied' : 'Copy link'}
              </button>
              <button onClick={onRequest}
                className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg font-medium"
                style={{ background: 'rgba(99,102,241,0.1)', color: '#6366f1', border: 'none', cursor: 'pointer' }}>
                <Edit2 size={11} />Edit
              </button>
              <button onClick={() => { setConfirmCancel(true); setCancelError(null) }}
                className="text-xs px-2.5 py-1.5 rounded-lg font-medium"
                style={{ background: 'var(--danger-subtle)', color: 'var(--danger)', border: 'none', cursor: 'pointer' }}>
                Cancel
              </button>
            </div>
          </div>
          {confirmCancel && (
            <div className="flex items-center gap-2 mt-3 px-3 py-2 rounded-xl" style={{ background: 'var(--danger-subtle)', border: '1px solid var(--danger)' }}>
              <p className="text-xs flex-1 font-medium" style={{ color: 'var(--danger)' }}>
                Cancel this request? The review link will stop working.
              </p>
              <button onClick={handleCancelRequest} disabled={cancelling}
                className="text-xs font-medium px-2.5 py-1 rounded-lg"
                style={{ background: 'var(--danger)', color: '#fff', border: 'none', cursor: 'pointer' }}>
                {cancelling ? 'Cancelling…' : 'Cancel request'}
              </button>
              <button onClick={() => setConfirmCancel(false)}
                className="text-xs font-medium px-2.5 py-1 rounded-lg"
                style={{ background: 'var(--surface-raised)', color: 'var(--text)', border: 'none', cursor: 'pointer' }}>
                Keep
              </button>
            </div>
          )}
          {cancelError && <p className="text-xs mt-2" style={{ color: 'var(--danger)' }}>{cancelError}</p>}
        </div>
      ) : state === 'pending' ? (
        // Same Approve / Edit / Reject controls as the Website editor.
        <PendingReviewsPanel embedded reviews={[sub]} onApproved={onChanged} onRejected={onChanged} />
      ) : (
        <div className="px-5 py-3.5 flex items-start gap-3">
          <MessageSquare size={14} style={{ color: 'var(--text-muted)', flexShrink: 0, marginTop: 3 }} />
          <div className="flex-1 min-w-0">
            <p className="text-sm italic" style={{ color: 'var(--text)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
              &ldquo;{sub.quote}&rdquo;
            </p>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              &mdash; {sub.name} · {state === 'pending'
                ? `Submitted ${fmt(sub.submitted_at)}`
                : state === 'rejected'
                  ? `Rejected ${fmt(sub.reviewed_at)}`
                  : `Approved ${fmt(sub.reviewed_at)}`}
            </p>
          </div>
        </div>
      )}
    </SectionCard>
  )
}

// ── Session Detail ────────────────────────────────────────────────────────────

export default function SessionDetail() {
  const newUi = useNewUi()
  const { id } = useParams()
  const navigate = useNavigate()
  const [session, setSession] = useState(null)
  const [allGalleries, setAllGalleries] = useState([])
  const [linkingGallery, setLinkingGallery] = useState(false)
  const [sessionGalleries, setSessionGalleries] = useState([])
  const [addingGalleryId, setAddingGalleryId] = useState(null)
  const [contracts, setContracts] = useState([])
  const [clients, setClients] = useState([])
  const [questionnaires, setQuestionnaires] = useState([])
  const [loading, setLoading] = useState(true)
  const [showEdit, setShowEdit] = useState(false)
  const [toast, setToast] = useState(null)
  useDocumentTitle(session?.name)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [copied, setCopied] = useState(false)
  const [sessionQuestionnaires, setSessionQuestionnaires] = useState([])
  const [showSendContract, setShowSendContract] = useState(false)
  const [sendingForm, setSendingForm] = useState(null)
  const [sentForm, setSentForm] = useState(null)
  const [submissionCounts, setSubmissionCounts] = useState({})
  const [copiedQ, setCopiedQ] = useState(null)
  const [questionnaireSends, setQuestionnaireSends] = useState({})
  const [addingQ, setAddingQ] = useState(false)
  const [qBusy, setQBusy] = useState(false)
  const [review, setReview] = useState(null)
  const [showRequestReview, setShowRequestReview] = useState(false)
  // null while checking -- the Review card only renders once this is
  // true, same premium gate as the Website itself (reviews feed it).
  const [hasPremium, setHasPremium] = useState(null)

  useEffect(() => {
    supabase.rpc('get_my_premium_access').then(({ data }) => setHasPremium(!!data))
  }, [])

  // /sessions/:id#review (review email, bell, push) scrolls to the Review
  // card once it has rendered.
  const reviewCardReady = !!session && hasPremium === true
  const scrolledToReviewRef = useRef(false)
  useEffect(() => {
    if (!reviewCardReady || scrolledToReviewRef.current || window.location.hash !== '#review') return
    scrolledToReviewRef.current = true
    requestAnimationFrame(() => {
      document.getElementById('review')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }, [reviewCardReady])

  useEffect(() => { load() }, [id])

  useEffect(() => {
    const channel = supabase
      .channel(`session_detail_${id}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'sessions', filter: `id=eq.${id}` },
        () => load({ silent: true })
      )
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'contracts', filter: `session_id=eq.${id}` },
        () => load({ silent: true })
      )
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'session_submissions', filter: `session_id=eq.${id}` },
        () => load({ silent: true })
      )
      .subscribe()

    const fallbackInterval = setInterval(() => load({ silent: true }), 30_000)

    return () => {
      supabase.removeChannel(channel)
      clearInterval(fallbackInterval)
    }
  }, [id])

  async function load({ silent = false } = {}) {
    if (!silent) setLoading(true)
    try {
      const [s, cs, qs, sq, gs, sgs] = await Promise.all([
        getSession(id),
        getClients(),
        getQuestionnaireTemplates(),
        getSessionQuestionnaires(id),
        getGalleries(),
        getSessionGalleries(id),
      ])
      setAllGalleries(gs || [])
      setSession(s)
      setClients(cs)
      setQuestionnaires(qs)
      setSessionQuestionnaires(sq)
      setSessionGalleries(sgs || [])
      // Load contracts linked to this session
      getContracts({ sessionId: id }).then(setContracts).catch(() => {})
      // Load who each attached questionnaire was last sent to, and when
      getQuestionnaireSends(id).then(setQuestionnaireSends).catch(() => {})
      // Review request + submission status (v1.5.17)
      getSessionReview(id).then(setReview).catch(() => {})
      // Load submission counts per questionnaire
      const { supabase: sb } = await import('../supabaseClient.js').catch(() => ({ supabase }))
      supabase.from('session_submissions')
        .select('questionnaire_id')
        .eq('session_id', id)
        .then(({ data }) => {
          if (!data) return
          const counts = {}
          data.forEach(r => {
            const qid = r.questionnaire_id || '__none__'
            counts[qid] = (counts[qid] || 0) + 1
          })
          setSubmissionCounts(counts)
        }).catch(() => {})
    } catch (err) {
      console.error(err)
    } finally {
      if (!silent) setLoading(false)
    }
  }

  async function handleDelete() {
    setDeleting(true)
    try {
      await deleteSession(id)
      navigate('/sessions')
    } catch (err) {
      console.error(err)
      setDeleting(false)
    }
  }

  async function handleStatusChange(newStatus) {
    const result = await updateSessionStatus(id, newStatus)
    if (!result.success) { console.error(result.error); return }
    setSession(prev => ({ ...prev, ...result.session }))
    if (result.email_warning) {
      setToast({ message: `Status updated, but the confirmation email failed to send: ${result.email_warning}`, type: 'error' })
    }
  }

  // Attach or detach a questionnaire right on the session (same as the Edit
  // dialog, without opening it). Responses already collected are kept.
  async function handleAddQuestionnaire(ids) {
    const qid = ids[ids.length - 1]
    if (!qid) return
    setQBusy(true)
    try {
      await addSessionQuestionnaire(id, qid, sessionQuestionnaires.length)
      setSessionQuestionnaires(await getSessionQuestionnaires(id))
      setAddingQ(false)
    } catch (err) {
      setToast({ message: err.message || 'Could not add the questionnaire', type: 'error' })
    } finally {
      setQBusy(false)
    }
  }

  async function handleRemoveQuestionnaire(qid) {
    setQBusy(true)
    try {
      await removeSessionQuestionnaire(id, qid)
      setSessionQuestionnaires(prev => prev.filter(sq => sq.questionnaire_id !== qid))
    } catch (err) {
      setToast({ message: err.message || 'Could not remove the questionnaire', type: 'error' })
    } finally {
      setQBusy(false)
    }
  }

  async function handleSendQuestionnaire(questionnaireId) {
    if (!session.clients?.email) return
    setSendingForm(questionnaireId)
    try {
      const { data: { session: authSession } } = await supabase.auth.getSession()
      const resp = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-questionnaire-email`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${authSession.access_token}`,
          },
          body: JSON.stringify({ sessionId: id, questionnaireId }),
        }
      )
      const result = await resp.json()
      if (!result.ok) throw new Error(result.error || 'Send failed')
      setSentForm(questionnaireId)
      setTimeout(() => setSentForm(null), 3000)
      getQuestionnaireSends(id).then(setQuestionnaireSends).catch(() => {})
    } catch (err) {
      console.error(err)
    } finally {
      setSendingForm(null)
    }
  }

  if (loading) return (
    <div className="flex items-center justify-center py-20">
      <div className="w-5 h-5 border-2 border-t-transparent rounded-full animate-spin"
        style={{ borderColor: '#6366f1', borderTopColor: 'transparent' }} />
    </div>
  )

  if (!session) return (
    <div className="py-20 text-center">
      <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Session not found.</p>
    </div>
  )

  const dateString = formatSessionDate(session.session_date, session.start_time, session.end_time)
  const clientName = session.clients ? `${session.clients.first_name} ${session.clients.last_name}` : null

  return (
    <div className={newUi ? 'max-w-5xl mx-auto space-y-4' : 'max-w-2xl space-y-5'}>
      <PageBreadcrumb crumbs={[{ label: 'Sessions', to: '/sessions' }, { label: session.name }]} />

      {newUi ? (
        <SessionTitleCard session={session} dateString={dateString} clientName={clientName}
          onStatusChange={handleStatusChange} onEdit={() => setShowEdit(true)}
          sections={[
            { id: 'session-overview', label: 'Overview' },
            ...(session.mode === 'private' ? [{ id: 'session-invoices', label: 'Invoices' }] : []),
            { id: 'session-contracts', label: 'Contracts', count: contracts.length || null },
            { id: 'session-questionnaires', label: 'Questionnaires', count: sessionQuestionnaires.length || null },
            ...(session.mode === 'private' ? [{ id: 'session-messages', label: 'Messages' }] : []),
            { id: 'shot-list', label: 'Shot list' },
            ...(session.mode === 'private' && hasPremium ? [{ id: 'session-review', label: 'Review' }] : []),
          ]} />
      ) : (
      <>
      {/* Header card */}
      <div className="rounded-2xl overflow-hidden" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
        {/* Top section — icon + name + edit + pills */}
        <div className="px-4 py-3">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{ background: getStatusConfig(session.status).color + '18' }}>
              <SessionTypeIconDetail type={session.type} size={18} color={getStatusConfig(session.status).color} />
            </div>
            <h1 className="text-base font-semibold flex-1 min-w-0 leading-snug" style={{ color: 'var(--text)' }}>{session.name}</h1>
            <button onClick={() => setShowEdit(true)}
              className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg font-medium flex-shrink-0"
              style={{ background: 'var(--surface-raised)', color: 'var(--text)', border: '1px solid var(--border)', cursor: 'pointer' }}>
              <Edit2 size={12} />Edit
            </button>
          </div>
          {/* Status pills — horizontal scroll */}
          <div style={{ overflowX: 'auto', whiteSpace: 'nowrap', paddingBottom: 2 }}>
            <div style={{ display: 'inline-flex', gap: 6 }}>
              {SESSION_STATUSES.map(s => (
                <button key={s.value} onClick={() => handleStatusChange(s.value)}
                  className="text-xs px-2.5 py-1 rounded-full font-medium"
                  style={{
                    background: session.status === s.value ? s.color + '20' : 'var(--surface-raised)',
                    color: session.status === s.value ? s.color : 'var(--text-muted)',
                    border: session.status === s.value ? `1px solid ${s.color}40` : '1px solid transparent',
                    cursor: 'pointer', whiteSpace: 'nowrap',
                  }}>
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Info rows */}
        <div style={{ borderTop: '1px solid var(--border)' }}>
          <div className="flex items-center gap-3 px-4 py-2.5" style={{ borderBottom: '1px solid var(--border)' }}>
            <span className="text-xs flex-shrink-0" style={{ color: 'var(--text-muted)', width: 64, display: 'flex', alignItems: 'center', gap: 4 }}>
              <FileText size={11} />Type
            </span>
            <span className="text-xs" style={{ color: 'var(--text)' }}>{session.type}</span>
          </div>
          {dateString && (
            <div className="flex items-center gap-3 px-4 py-2.5" style={{ borderBottom: '1px solid var(--border)' }}>
              <span className="text-xs flex-shrink-0" style={{ color: 'var(--text-muted)', width: 64, display: 'flex', alignItems: 'center', gap: 4 }}>
                <Clock size={11} />Date
              </span>
              <span className="text-xs" style={{ color: 'var(--text)' }}>{dateString}</span>
            </div>
          )}
          {session.location && (
            <div className="flex items-start gap-3 px-4 py-2.5" style={{ borderBottom: '1px solid var(--border)' }}>
              <span className="text-xs flex-shrink-0 mt-0.5" style={{ color: 'var(--text-muted)', width: 64, display: 'flex', alignItems: 'center', gap: 4 }}>
                <MapPin size={11} />Location
              </span>
              <span className="text-xs" style={{ color: 'var(--text)' }}>{session.location}</span>
            </div>
          )}
          {clientName && (
            <div className="flex items-center gap-3 px-4 py-2.5"
              style={{ borderBottom: '1px solid var(--border)', cursor: 'pointer', textDecoration: 'none', display: 'flex' }}
              onClick={() => navigate(`/clients/${session.client_id}`)}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-raised)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
              <span className="text-xs flex-shrink-0" style={{ color: 'var(--text-muted)', width: 64, display: 'flex', alignItems: 'center', gap: 4 }}>
                <User size={11} />Client
              </span>
              <span className="text-xs truncate" style={{ color: '#6366f1' }}>{clientName}</span>
              <ChevronRight size={11} style={{ color: 'var(--text-muted)', marginLeft: 'auto', flexShrink: 0 }} />
            </div>
          )}
          {session.mode === 'walkup' && (
            <div className="flex items-center gap-3 px-4 py-2.5">
              <span className="text-xs flex-shrink-0" style={{ color: 'var(--text-muted)', width: 64, display: 'flex', alignItems: 'center', gap: 4 }}>
                <Users size={11} />Mode
              </span>
              <span className="text-xs px-2 py-0.5 rounded-full font-medium"
                style={{ background: 'rgba(16,185,129,0.12)', color: '#10b981' }}>Walk-up</span>
            </div>
          )}
        </div>
      </div>

      </>
      )}

      {/* Overview (the New UI's one Edit button is on the title card) */}
      <SectionCard id="session-overview" icon={StickyNote} title="Overview" startOpen
        summary={[session.location, sessionGalleries.length ? `${sessionGalleries.length} ${sessionGalleries.length === 1 ? 'gallery' : 'galleries'}` : null].filter(Boolean).join(' · ') || 'Details, notes and galleries'}>
        {session.description && (
          <div className="px-5 py-4" style={{ borderBottom: '1px solid var(--border)' }}>
            <p className="text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>Description</p>
            <p className="text-sm whitespace-pre-wrap" style={{ color: 'var(--text)', lineHeight: 1.6 }}>{session.description}</p>
          </div>
        )}
        {session.internal_notes && (
          <div className="px-5 py-4" style={{ borderBottom: '1px solid var(--border)' }}>
            <p className="text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>Internal notes</p>
            <p className="text-sm whitespace-pre-wrap" style={{ color: 'var(--text)', lineHeight: 1.6 }}>{session.internal_notes}</p>
          </div>
        )}

        {sessionGalleries.map(sg => (
          <div key={sg.id} className="flex items-center justify-between px-5 py-3.5" style={{ borderBottom: '1px solid var(--border)' }}>
            <Link to={`/galleries/${sg.gallery_id}`}
              className="flex items-center gap-2 flex-1 min-w-0"
              style={{ textDecoration: 'none' }}>
              <FileText size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
              <span className="text-sm truncate" style={{ color: 'var(--text)' }}>{sg.galleries?.title || 'Untitled gallery'}</span>
            </Link>
            <button onClick={async () => {
              await removeSessionGallery(session.id, sg.gallery_id)
              setSessionGalleries(prev => prev.filter(s => s.id !== sg.id))
            }} className="text-xs ml-3 shrink-0" style={{ color: 'var(--text-muted)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
              Unlink
            </button>
          </div>
        ))}
        {!linkingGallery && (
          <div className="px-5 py-3" style={{ borderBottom: '1px solid var(--border)' }}>
            <button onClick={() => setLinkingGallery(true)} className="text-sm" style={{ color: 'var(--accent)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
              + Link gallery
            </button>
          </div>
        )}
        {linkingGallery && (
          <div className="px-5 py-3" style={{ borderBottom: '1px solid var(--border)' }}>
            <GalleryPicker
              galleries={allGalleries.filter(g => !sessionGalleries.some(sg => sg.gallery_id === g.id))}
              value={null}
              allowNone={false}
              placeholder="Search galleries..."
              onChange={async (galleryId) => {
                if (!galleryId) return
                setAddingGalleryId(galleryId)
                try {
                  const added = await addSessionGallery(session.id, galleryId, sessionGalleries.length)
                  const gallery = allGalleries.find(g => g.id === galleryId)
                  setSessionGalleries(prev => [...prev, { ...added, galleries: gallery }])
                  setLinkingGallery(false)
                } finally {
                  setAddingGalleryId(null)
                }
              }}
            />
            <button onClick={() => setLinkingGallery(false)} className="text-xs mt-2 block" style={{ color: 'var(--text-muted)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
              Cancel
            </button>
          </div>
        )}
        {!session.description && !session.internal_notes && !clientName && sessionGalleries.length === 0 && (
          <div className="px-5 py-6 text-center">
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No details yet. Edit the session to add more info.</p>
          </div>
        )}
      </SectionCard>

      {/* Invoices (v1.6.0) -- replaces the Financials card; private only */}
      {session.mode === 'private' && <SessionInvoicesCard session={session} />}

      {/* Contracts */}
      <div className={newUi ? 'grid gap-4 md:grid-cols-2 items-start' : 'space-y-5'}>
      <SectionCard id="session-contracts" icon={FileSignature} title="Contracts"
        summary={contracts.length === 0 ? 'None yet' : [
    contracts.filter(c => c.status === 'signed').length && `${contracts.filter(c => c.status === 'signed').length} signed`,
    contracts.filter(c => c.status === 'sent' || c.status === 'pending_photographer').length && `${contracts.filter(c => c.status === 'sent' || c.status === 'pending_photographer').length} waiting for a signature`,
    contracts.filter(c => c.status === 'draft').length && `${contracts.filter(c => c.status === 'draft').length} draft`,
  ].filter(Boolean).join(' · ') || `${contracts.length}`}
        action={session.clients && (
          <button onClick={() => setShowSendContract(true)}
            className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg font-medium"
            style={{ background: '#6366f1', color: '#fff', border: 'none', cursor: 'pointer' }}>
            <FileText size={12} />Send Contract
          </button>
        )}>
        {contracts.length === 0 ? (
          <div className="px-5 py-5 text-center">
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No contracts yet.</p>
            {!session.clients && (
              <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Link a client to this session to send contracts.</p>
            )}
          </div>
        ) : (
          contracts.map((c, i) => (
            <Link key={c.id} to={`/contracts/${c.id}`}
              className="flex items-center justify-between px-5 py-3.5"
              style={{ borderTop: i > 0 ? '1px solid var(--border)' : 'none', textDecoration: 'none', display: 'flex' }}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-raised)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
              <div>
                <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>{c.title}</p>
                {(() => {
                  const label = {
                    draft: 'Draft',
                    pending_photographer: 'Awaiting your signature',
                    signed: 'Signed',
                    void: 'Void',
                    // 'sent' is intentionally omitted — the "Sent to X · date"
                    // line below already conveys that status.
                  }[c.status]
                  return label ? (
                    <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                      {label}
                      {c.signed_at ? ` · ${new Date(c.signed_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''}
                    </p>
                  ) : null
                })()}
                {c.sent_at && c.clients && (
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    Sent to {c.clients.first_name} {c.clients.last_name} · {new Date(c.sent_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                  </p>
                )}
              </div>
              <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
            </Link>
          ))
        )}
      </SectionCard>

      {/* Questionnaire */}
      <SectionCard id="session-questionnaires" icon={ClipboardList} title="Questionnaires"
        summary={sessionQuestionnaires.length === 0 ? 'None attached' : `${sessionQuestionnaires.length} attached · ${Object.values(submissionCounts).reduce((a, b) => a + b, 0)} responses`}
        action={(
          <button onClick={() => setAddingQ(v => !v)} data-testid="session-questionnaires-add"
            className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg font-medium"
            style={{ background: '#6366f1', color: '#fff', border: 'none', cursor: 'pointer' }}>
            <ClipboardList size={12} />Add questionnaire
          </button>
        )}>
        {addingQ && (
          <div className="px-5 py-4" data-testid="session-questionnaires-adder"
            style={{ borderBottom: '1px solid var(--border)', background: 'var(--bg-subtle)' }}>
            <MultiSelectPicker
              items={questionnaires.filter(q => !sessionQuestionnaires.some(sq => sq.questionnaire_id === q.id))}
              selectedIds={[]}
              onChange={handleAddQuestionnaire}
              placeholder="Add a questionnaire..."
              emptyMessage={questionnaires.length === 0 ? 'No questionnaire templates yet. Create one in Account → Questionnaires.' : 'Every questionnaire is already attached.'}
            />
          </div>
        )}
        {sessionQuestionnaires.length === 0 ? (
          <div className="px-5 py-5 text-center">
            <p className="text-sm" style={{ color: 'var(--text-muted)' }} data-testid="session-questionnaires-empty">No questionnaires attached yet. Use Add questionnaire to attach one.</p>
          </div>
        ) : (
          sessionQuestionnaires.map((sq, i) => {
            const qid = sq.questionnaire_id
            const qname = sq.questionnaire_templates?.name || 'Unknown template'
            const count = submissionCounts[qid] || 0
            const isSending = sendingForm === qid
            const isSent = sentForm === qid
            const isCopied = copiedQ === qid
            return (
              <div key={sq.id} className="px-5 py-3.5 flex items-center gap-3"
                style={{ borderTop: i > 0 ? '1px solid var(--border)' : 'none' }}>
                <ClipboardList size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>{qname}</p>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    {count} {count === 1 ? 'response' : 'responses'}
                  </p>
                  {questionnaireSends[qid] && (
                    <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                      Sent to {questionnaireSends[qid].sent_to_name || questionnaireSends[qid].sent_to_email} · {new Date(questionnaireSends[qid].sent_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {/* Copy link */}
                  <button onClick={async () => {
                    const baseUrl = await getPublicBaseUrl()
                    const formUrl = `${baseUrl}/submit/${session.submit_token}?q=${qid}`
                    try {
                      await navigator.clipboard.writeText(formUrl)
                      setCopiedQ(qid)
                      setTimeout(() => setCopiedQ(null), 2000)
                    } catch {
                      window.prompt('Copy this link:', formUrl)
                    }
                  }}
                    className="text-xs px-2.5 py-1.5 rounded-lg"
                    style={{ background: isCopied ? 'rgba(16,185,129,0.1)' : 'var(--surface-raised)', border: 'none', cursor: 'pointer', color: isCopied ? '#10b981' : 'var(--text-muted)', transition: 'all 0.15s' }}>
                    {isCopied ? '✓ Copied' : 'Copy link'}
                  </button>
                  <button onClick={() => handleRemoveQuestionnaire(qid)} disabled={qBusy} data-testid="session-questionnaire-remove"
                    aria-label={`Remove ${qname}`} title="Remove from this session (responses are kept)"
                    className="text-xs px-2 py-1.5 rounded-lg"
                    style={{ background: 'var(--surface-raised)', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' }}>
                    <X size={13} />
                  </button>
                  {/* Send to client — private sessions with linked client email only */}
                  {session.mode === 'private' && session.clients?.email && session.submit_token && (
                    <button onClick={() => handleSendQuestionnaire(qid)} disabled={!!sendingForm}
                      className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg font-medium"
                      style={{ background: isSent ? 'rgba(16,185,129,0.1)' : 'rgba(99,102,241,0.1)', color: isSent ? '#10b981' : '#6366f1', border: 'none', cursor: 'pointer', transition: 'all 0.15s' }}>
                      <Mail size={11} />
                      {isSent ? '✓ Sent!' : isSending ? 'Sending...' : 'Send'}
                    </button>
                  )}
                </div>
              </div>
            )
          })
        )}
      </SectionCard>

      </div>

      {/* Messages (v1.7.2) -- private sessions: the chat with the client + the per-session switch */}
      {session.mode === 'private' && (
        <SessionMessagesCard session={session} onToast={setToast}
          onSessionChange={patch => setSession(prev => ({ ...prev, ...patch }))} />
      )}

      {/* Shot List (v1.7.0) */}
      <SessionShotListCard session={session} onToast={setToast} />

      {/* Review -- private sessions only; events don't get reviews */}
      {session.mode === 'private' && hasPremium && (
        <div id="review" style={{ scrollMarginTop: 80 }}>
        <ReviewCard session={session} review={review} onRequest={() => setShowRequestReview(true)}
          onChanged={() => getSessionReview(id).then(setReview).catch(() => {})}
          onCancelled={() => {
            setReview(null)
            setToast({ message: 'Review request cancelled', type: 'success' })
          }} />
        </div>
      )}

      {/* Submissions */}
      <SubmissionsSection sessionId={id} session={session} questionnaires={sessionQuestionnaires} clients={clients} galleries={sessionGalleries} />

      {/* Danger zone */}
      <div className="rounded-2xl px-5 py-4" style={{ border: '1px solid var(--danger)', background: 'var(--danger-subtle)' }}>
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium" style={{ color: 'var(--danger)' }}>Delete session</p>
            <p className="text-xs mt-0.5" style={{ color: 'var(--danger)', opacity: 0.7 }}>This action cannot be undone.</p>
          </div>
          {!confirmDelete ? (
            <button onClick={() => setConfirmDelete(true)}
              className="text-xs px-3 py-1.5 rounded-lg font-medium"
              style={{ background: 'var(--danger)', color: '#fff', border: 'none', cursor: 'pointer' }}>
              Delete
            </button>
          ) : (
            <div className="flex gap-2">
              <button onClick={handleDelete} disabled={deleting}
                className="text-xs px-3 py-1.5 rounded-lg font-medium"
                style={{ background: 'var(--danger)', color: '#fff', border: 'none', cursor: 'pointer' }}>
                {deleting ? 'Deleting...' : 'Confirm delete'}
              </button>
              <button onClick={() => setConfirmDelete(false)}
                className="text-xs px-3 py-1.5 rounded-lg font-medium"
                style={{ background: 'var(--surface-raised)', color: 'var(--text)', border: 'none', cursor: 'pointer' }}>
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {showSendContract && session.clients && (
        <SendContractModal
          client={session.clients}
          galleries={session.galleries ? [session.galleries] : []}
          sessionData={session}
          onClose={() => setShowSendContract(false)}
          onSent={contract => {
            setContracts(prev => [contract, ...prev])
            setShowSendContract(false)
          }}
        />
      )}

      {showRequestReview && session.clients && (
        <RequestReviewModal
          client={session.clients}
          session={session}
          existing={review?.request || null}
          onClose={() => setShowRequestReview(false)}
          onDone={({ action }) => {
            setShowRequestReview(false)
            setToast({
              message: action === 'sent' ? `Review request sent to ${session.clients.first_name}`
                : action === 'copied' ? 'Review link copied' : 'Review request saved',
              type: 'success',
            })
            getSessionReview(id).then(setReview).catch(() => {})
          }}
        />
      )}

      {showEdit && (
        <EditSessionModal
          session={session}
          clients={clients}
          questionnaires={questionnaires}
          onClose={() => setShowEdit(false)}
          onSaved={async updated => { const fresh = await getSession(id); setSession(fresh); const sq = await getSessionQuestionnaires(id); setSessionQuestionnaires(sq); setShowEdit(false) }}
        />
      )}

      {toast && (
        <div className="fixed bottom-6 right-6 z-50">
          <Toast message={toast.message} type={toast.type} onDismiss={() => setToast(null)} />
        </div>
      )}
    </div>
  )
}
