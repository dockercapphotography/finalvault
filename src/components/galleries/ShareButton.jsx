import { useState, useEffect, useRef } from 'react'
import { useScrollLock } from '../../hooks/useScrollLock.js'
import { X, Copy, Mail, Link, QrCode, Check, ChevronDown } from 'lucide-react'
import { supabase } from '../../supabaseClient.js'
import TemplatePicker from '../ui/TemplatePicker.jsx'
import TemplateManager from './EmailTemplates.jsx'
import { useEmailTemplates } from '../../hooks/useEmailTemplates.js'
import { getPublicBaseUrl } from '../../utils/publicBaseUrl.js'

function parseEmails(raw) {
  return [...new Set(
    raw.split(/[\s,;]+/)
      .map(e => e.trim().toLowerCase())
      .filter(e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
  )]
}

function CopyField({ label, value }) {
  const [copied, setCopied] = useState(false)
  function copy() {
    navigator.clipboard.writeText(value)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <div>
      {label && <p className="text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>{label}</p>}
      <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl"
        style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border)' }}>
        <span className="flex-1 text-sm font-mono truncate" style={{ color: 'var(--text)' }}>{value}</span>
        <button onClick={copy}
          className="flex items-center gap-1 text-xs font-medium shrink-0"
          style={{ color: copied ? 'var(--ink-green, #22c55e)' : 'var(--ink-accent, #6366f1)', cursor: 'pointer' }}>
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  )
}

function DirectLinkModal({ gallery, onClose }) {
  const [baseUrl, setBaseUrl] = useState(window.location.origin)
  useEffect(() => { getPublicBaseUrl().then(setBaseUrl) }, [])
  const galleryUrl = `${baseUrl}/g/${gallery.share_token}`
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4"
      style={{ background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl p-6 space-y-4"
        style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
        onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-sm uppercase tracking-wider" style={{ color: 'var(--text)' }}>Get Direct Link</h3>
          <button onClick={onClose} style={{ color: 'var(--text-muted)', cursor: 'pointer' }}><X size={16} /></button>
        </div>
        <CopyField label="Gallery URL" value={galleryUrl} />
        {gallery.require_password && gallery.plain_password && (
          <div>
            <CopyField label="Gallery Password" value={gallery.plain_password} />
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Password is case-sensitive.</p>
          </div>
        )}
        {gallery.require_download_pin && gallery.plain_download_pin && (
          <div>
            <CopyField label="Download PIN" value={gallery.plain_download_pin} />
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Share this PIN with your client to allow downloads.</p>
          </div>
        )}
      </div>
    </div>
  )
}

function QRCodeModal({ gallery, onClose }) {
  const canvasRef = useRef(null)
  const [baseUrl, setBaseUrl] = useState(window.location.origin)
  useEffect(() => { getPublicBaseUrl().then(setBaseUrl) }, [])
  const galleryUrl = `${baseUrl}/g/${gallery.share_token}`

  useEffect(() => {
    if (!canvasRef.current) return
    // Bundled from npm and loaded only when this modal opens. Never import
    // from a URL here: Vite leaves URL imports in the main bundle, so the
    // whole app would fail to load whenever that host is unreachable.
    import('qrcode').then(QRCode => {
      QRCode.default.toCanvas(canvasRef.current, galleryUrl, {
        width: 280, margin: 2,
        color: { dark: '#111111', light: '#ffffff' }
      })
    })
  }, [galleryUrl])

  function handleDownload() {
    const canvas = canvasRef.current
    if (!canvas) return
    const link = document.createElement('a')
    link.download = `${gallery.title}-qrcode.png`
    link.href = canvas.toDataURL()
    link.click()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4"
      style={{ background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}>
      <div className="w-full max-w-xs rounded-2xl p-6 space-y-4"
        style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
        onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-sm uppercase tracking-wider" style={{ color: 'var(--text)' }}>QR Code</h3>
          <button onClick={onClose} style={{ color: 'var(--text-muted)', cursor: 'pointer' }}><X size={16} /></button>
        </div>
        <div className="flex justify-center p-4 rounded-xl" style={{ background: '#fff' }}>
          <canvas ref={canvasRef} />
        </div>
        <p className="text-xs text-center break-all" style={{ color: 'var(--text-muted)' }}>{galleryUrl}</p>
        <div className="flex gap-2">
          <button onClick={handleDownload}
            className="flex-1 py-2.5 rounded-xl text-sm font-medium"
            style={{ background: '#6366f1', color: '#fff', cursor: 'pointer' }}>
            Download
          </button>
          <button onClick={onClose}
            className="px-4 py-2.5 rounded-xl text-sm"
            style={{ background: 'var(--surface-raised)', color: 'var(--text)', cursor: 'pointer' }}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}

function EmailComposerModal({ gallery, onClose }) {
  // Pre-fills with the linked client's email(s) if this gallery has any
  // -- gallery.gallery_clients already carries email via the existing
  // join in getGallery(), so no extra fetch is needed here. Clients with
  // no email on file are just skipped, not left as a blank entry.
  const [to, setTo] = useState(() =>
    (gallery.gallery_clients || [])
      .map(gc => gc.clients?.email)
      .filter(Boolean)
      .join(', ')
  )
  const [subject, setSubject] = useState(`Your gallery is ready — ${gallery.title}`)
  const [message, setMessage] = useState('')
  const [includePassword, setIncludePassword] = useState(!!gallery.require_password)
  const [includePin, setIncludePin] = useState(!!gallery.require_download_pin)
  const [includeExpiry, setIncludeExpiry] = useState(false)
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState(null)
  const [templates, loadTemplates] = useEmailTemplates()
  // Insert-template dropdown is now handled by PortalMenu, which manages its own open state.
  const [showTemplateManager, setShowTemplateManager] = useState(false)

  const [baseUrl, setBaseUrl] = useState(window.location.origin)
  useEffect(() => { getPublicBaseUrl().then(setBaseUrl) }, [])
  const galleryUrl = `${baseUrl}/g/${gallery.share_token}`
  const emails = parseEmails(to)

  async function handleSend() {
    if (!emails.length) return
    setSending(true)
    setResult(null)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const resp = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-gallery-email`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.access_token}` },
          body: JSON.stringify({ galleryId: gallery.id, recipients: emails.map(e => ({ email: e })), subject, message, includePassword, includePin, includeExpiry }),
        }
      )
      const data = await resp.json()
      if (data.ok) {
        const failed = data.results?.filter(r => !r.ok) || []
        setResult({ ok: true, sent: emails.length - failed.length, failed: failed.length })
      } else {
        setResult({ ok: false, error: data.error || 'Send failed' })
      }
    } catch (err) {
      setResult({ ok: false, error: err.message })
    } finally {
      setSending(false)
    }
  }

  function applyTemplate(t) { setSubject(t.subject); setMessage(t.body) }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4"
      style={{ background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}>
      <div className="w-full max-w-2xl rounded-2xl overflow-hidden"
        style={{ background: 'var(--surface)', border: '1px solid var(--border)', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}
        onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 py-4" style={{ borderBottom: '1px solid var(--border)' }}>
          <h3 className="font-semibold" style={{ color: 'var(--text)' }}>Share by Email</h3>
          <button onClick={onClose} style={{ color: 'var(--text-muted)', cursor: 'pointer' }}><X size={16} /></button>
        </div>
        <div className="overflow-y-auto flex-1">
          {showTemplateManager ? (
            <TemplateManager templates={templates} onClose={() => { setShowTemplateManager(false); loadTemplates() }} />
          ) : (
            <div className="p-6 space-y-4">
              <div>
                <label className="text-xs font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>
                  To <span style={{ fontWeight: 400 }}>— paste or type email addresses</span>
                </label>
                <textarea value={to} onChange={e => setTo(e.target.value)}
                  placeholder="client@email.com, another@email.com" rows={3}
                  className="w-full text-sm rounded-xl px-3 py-2.5 resize-none"
                  style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border)', color: 'var(--text)', outline: 'none' }} />
                {emails.length > 0 && (
                  <p className="text-xs mt-1" style={{ color: 'var(--ink-accent, #6366f1)' }}>{emails.length} recipient{emails.length !== 1 ? 's' : ''} detected</p>
                )}
              </div>
              <div>
                <label className="text-xs font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>Subject</label>
                <input type="text" value={subject} onChange={e => setSubject(e.target.value)}
                  className="w-full text-sm rounded-xl px-3 py-2.5"
                  style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border)', color: 'var(--text)', outline: 'none' }} />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Message</label>
                  <button
                    onClick={() => setShowTemplateManager(true)}
                    className="text-xs font-medium"
                    style={{ color: 'var(--ink-accent, #6366f1)', cursor: 'pointer', background: 'none', border: 'none' }}>
                    Manage templates →
                  </button>
                </div>
                {templates.length > 0 && (
                  <div className="mb-2">
                    <TemplatePicker
                      templates={templates}
                      value={null}
                      onChange={applyTemplate}
                      placeholder="Insert template..."
                    />
                  </div>
                )}
                <textarea value={message} onChange={e => setMessage(e.target.value)}
                  placeholder="Add a personal message (optional)" rows={5}
                  className="w-full text-sm rounded-xl px-3 py-2.5 resize-none"
                  style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border)', color: 'var(--text)', outline: 'none' }} />
              </div>
              <div className="space-y-2">
                <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Include in email</p>
                <div className="flex items-center gap-4">
                  {gallery.require_password && (
                    <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: 'var(--text)' }}>
                      <input type="checkbox" checked={includePassword} onChange={e => setIncludePassword(e.target.checked)} />
                      Gallery Password
                    </label>
                  )}
                  {gallery.require_download_pin && (
                    <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: 'var(--text)' }}>
                      <input type="checkbox" checked={includePin} onChange={e => setIncludePin(e.target.checked)} />
                      Download PIN
                    </label>
                  )}
                  {gallery.expires_at && (
                    <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: 'var(--text)' }}>
                      <input type="checkbox" checked={includeExpiry} onChange={e => setIncludeExpiry(e.target.checked)} />
                      Expiry Date
                    </label>
                  )}
                  {!gallery.require_password && !gallery.require_download_pin && !gallery.expires_at && (
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No password, PIN, or expiry set for this gallery</p>
                  )}
                </div>
              </div>
              {result && (
                <div className="px-4 py-3 rounded-xl text-sm"
                  style={{ background: result.ok ? 'var(--success-subtle)' : 'var(--danger-subtle)', color: result.ok ? 'var(--success)' : 'var(--danger)' }}>
                  {result.ok
                    ? `✓ Sent to ${result.sent} recipient${result.sent !== 1 ? 's' : ''}${result.failed ? ` · ${result.failed} failed` : ''}`
                    : `Error: ${result.error}`}
                </div>
              )}
            </div>
          )}
        </div>
        {!showTemplateManager && (
          <div className="flex items-center justify-between px-6 py-4" style={{ borderTop: '1px solid var(--border)' }}>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {emails.length > 0 ? `Sending to ${emails.length} recipient${emails.length !== 1 ? 's' : ''}` : 'No recipients yet'}
            </p>
            <div className="flex gap-2">
              <button onClick={onClose} className="px-4 py-2 rounded-xl text-sm"
                style={{ background: 'var(--surface-raised)', color: 'var(--text)', cursor: 'pointer' }}>
                Cancel
              </button>
              <button onClick={handleSend} disabled={!emails.length || sending}
                className="px-5 py-2 rounded-xl text-sm font-medium"
                style={{ background: '#6366f1', color: '#fff', opacity: !emails.length || sending ? 0.5 : 1, cursor: !emails.length || sending ? 'not-allowed' : 'pointer' }}>
                {sending ? 'Sending…' : 'Send'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ShareButton — accepts optional openModal prop for mobile sheet integration
export default function ShareButton({ gallery, openModal = null, onModalClose = null }) {
  const [open, setOpen] = useState(false)
  const [modal, setModal] = useState(openModal)
  const [dropdownAlign, setDropdownAlign] = useState('left')
  const ref = useRef(null)
  const dropdownRef = useRef(null)

  // When openModal prop changes (from mobile sheet), open that modal
  useEffect(() => {
    if (openModal) setModal(openModal)
  }, [openModal])

  // Close on outside click
  useEffect(() => {
    if (!open) return
    const handler = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  // After dropdown renders, check if it overflows the right edge of the viewport.
  // If so, flip to right-aligned so it opens toward the left instead.
  useEffect(() => {
    if (!open || !dropdownRef.current) return
    const rect = dropdownRef.current.getBoundingClientRect()
    if (rect.right > window.innerWidth - 8) {
      setDropdownAlign('right')
    } else {
      setDropdownAlign('left')
    }
  }, [open])

  function handleModalClose() {
    setModal(null)
    onModalClose?.()
  }

  async function recordFirstShare() {
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      const { data: photog } = await supabase
        .from('photographers')
        .select('first_shared_at')
        .eq('id', user.id)
        .single()
      if (!photog?.first_shared_at) {
        await supabase
          .from('photographers')
          .update({ first_shared_at: new Date().toISOString() })
          .eq('id', user.id)
      }
    } catch {}
  }

  function open_(m) { setOpen(false); setModal(m); recordFirstShare() }

  // If only being used as a modal launcher (mobile sheet), render nothing visible
  if (openModal !== null && !open) {
    return (
      <>
        {modal === 'email' && <EmailComposerModal gallery={gallery} onClose={handleModalClose} />}
        {modal === 'link' && <DirectLinkModal gallery={gallery} onClose={handleModalClose} />}
        {modal === 'qr' && <QRCodeModal gallery={gallery} onClose={handleModalClose} />}
      </>
    )
  }

  return (
    <>
      <div ref={ref} className="relative">
        <button
          onClick={() => setOpen(!open)}
          className="flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-xl"
          style={{ background: '#6366f1', color: '#fff', cursor: 'pointer' }}>
          Share
          <ChevronDown size={14} />
        </button>
        {open && (
          <div
            ref={dropdownRef}
            className="absolute top-full mt-1 rounded-xl shadow-lg overflow-hidden z-50 w-48"
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              left: dropdownAlign === 'left' ? 0 : 'auto',
              right: dropdownAlign === 'right' ? 0 : 'auto',
            }}>
            {[
              { id: 'email', icon: Mail, label: 'Share by email' },
              { id: 'link', icon: Link, label: 'Get direct link' },
              { id: 'qr', icon: QrCode, label: 'Get QR code' },
            ].map(item => (
              <button key={item.id} onClick={() => open_(item.id)}
                className="w-full flex items-center gap-3 px-4 py-3 text-sm text-left"
                style={{ color: 'var(--text)', background: 'transparent', border: 'none', cursor: 'pointer' }}
                onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-raised)'}
                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                <item.icon size={16} style={{ color: 'var(--text-muted)' }} />
                {item.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {modal === 'email' && <EmailComposerModal gallery={gallery} onClose={handleModalClose} />}
      {modal === 'link' && <DirectLinkModal gallery={gallery} onClose={handleModalClose} />}
      {modal === 'qr' && <QRCodeModal gallery={gallery} onClose={handleModalClose} />}
    </>
  )
}
