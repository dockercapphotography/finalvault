import { useEffect, useRef, useState } from 'react'
import { Send } from 'lucide-react'
import SlidePanel from '../ui/SlidePanel.jsx'
import TemplatePicker from '../ui/TemplatePicker.jsx'
import Button from '../ui/Button.jsx'
import Input from '../ui/Input.jsx'
import { supabase } from '../../supabaseClient.js'
import {
  getShotListEmailTemplates, getShotListEmailLog, sendShotListEmail, resolveShotListEmail,
  parseEmailList, EMAIL_RE, builtInShotListEmail,
} from '../../utils/shotListEmailApi.js'

// Send dialog for a shot list (v1.7.0 step 8), opened from the card's Share
// menu. Like Request a review: To, a template (the starred default first),
// subject and message filled in and editable for this email. The email adds
// an "Open the shot list" button and, when the list needs one, the access
// code. Each address gets its own email.
//
//   list     the card's list (id, is_active, require_access_code, access_code)
//   session  the session row, with `clients` (first_name, last_name, email)
//   onClose  () => void
//   onSent   ({ sent: [...], failed: [...] }) => void
export default function SendShotListModal({ list, session, onClose, onSent }) {
  const client = session.clients || null
  const [templates, setTemplates] = useState([])
  const [photographer, setPhotographer] = useState(null)
  const [loaded, setLoaded] = useState(false)
  const [selectedId, setSelectedId] = useState(null)
  const [to, setTo] = useState(client?.email || '')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [log, setLog] = useState([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [includeCode, setIncludeCode] = useState(true)
  const closeRef = useRef(null)

  const ctx = ph => ({ photographer: ph, client, session })

  useEffect(() => {
    let cancelled = false
    async function load() {
      const [tmpls, { data: { user } }, sends] = await Promise.all([
        getShotListEmailTemplates().catch(() => []),
        supabase.auth.getUser(),
        getShotListEmailLog(list.id).catch(() => []),
      ])
      const { data: ph } = user
        ? await supabase.from('photographers').select('display_name, business_name, business_email, business_phone').eq('id', user.id).single()
        : { data: null }
      if (cancelled) return
      const initial = tmpls.find(t => t.is_default) || tmpls[0] || null
      const source = initial || builtInShotListEmail(list)
      setTemplates(tmpls)
      setPhotographer(ph)
      setLog(sends)
      setSelectedId(initial?.id ?? null)
      setSubject(resolveShotListEmail(source.subject, ctx(ph)))
      setBody(resolveShotListEmail(source.body, ctx(ph)))
      setLoaded(true)
    }
    load()
    return () => { cancelled = true }
    // Runs once on open -- the list and session are fixed for its life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const addresses = parseEmailList(to)
  const invalid = addresses.filter(a => !EMAIL_RE.test(a))
  const tooMany = addresses.length > 20
  const canSend = loaded && list.is_active && addresses.length > 0 && !invalid.length && !tooMany
    && subject.trim() && body.trim() && !sending
  const code = list.require_access_code && list.access_code ? list.access_code : null
  const usesCodeTag = /\{\{access_code\}\}/.test(subject + body)

  async function handleSend() {
    if (!canSend) return
    setSending(true)
    setError('')
    try {
      const result = await sendShotListEmail({ shotListId: list.id, to: addresses, subject: subject.trim(), message: body, includeCode: !!code && includeCode })
      onSent?.(result)
      closeRef.current ? closeRef.current() : onClose()
    } catch (err) {
      setError(err.message)
      setSending(false)
    }
  }

  const last = log[0]
  const lastLine = last && (() => {
    const when = new Date(last.sent_at)
    const sameSend = log.filter(l => Math.abs(new Date(l.sent_at) - when) < 60000).map(l => l.sent_to)
    return `Last emailed ${when.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} to ${sameSend.join(', ')}`
  })()

  const textareaStyle = {
    width: '100%', resize: 'vertical', fontSize: 14, lineHeight: 1.6,
    padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)',
    background: 'var(--surface)', color: 'var(--text)', outline: 'none', fontFamily: 'inherit',
  }

  return (
    <SlidePanel title="Email the shot list" onClose={onClose} closeRef={closeRef} testId="shot-list-send-panel"
      footerNote={addresses.length > 0 ? `Sending to ${addresses.length} recipient${addresses.length !== 1 ? 's' : ''}` : 'No recipients yet'}
      footer={(
        <>
          <Button variant="secondary" onClick={() => (closeRef.current ? closeRef.current() : onClose())} disabled={sending}>Cancel</Button>
          <Button onClick={handleSend} disabled={!canSend}>
            <Send size={14} />{sending ? 'Sending…' : 'Send'}
          </Button>
        </>
      )}>
      <div className="space-y-4" data-testid="shot-list-send">
        {!list.is_active && (
          <div className="px-4 py-3 rounded-xl text-sm" style={{ background: 'var(--warning-subtle)', color: 'var(--warning)', border: '1px solid var(--line-amber, var(--warning))' }}>
            The shot list link is off. Turn it on in Settings before emailing it.
          </div>
        )}

        {list.is_active && list.is_locked && (
          <div className="px-4 py-3 rounded-xl text-sm" style={{ background: 'var(--surface-raised)', color: 'var(--text-secondary)', border: '1px solid var(--border)' }} data-testid="shot-list-send-locked">
            The list is locked: clients can look, but can’t favorite, comment or upload until you unlock it in Settings.
          </div>
        )}

        <div>
          <label className="text-sm font-medium block mb-1.5" style={{ color: 'var(--text)' }}>To</label>
          <textarea value={to} onChange={e => setTo(e.target.value)} rows={2} style={textareaStyle}
            placeholder="client@email.com, partner@email.com" aria-label="To"
            onFocus={e => e.target.style.borderColor = 'var(--border-strong)'}
            onBlur={e => e.target.style.borderColor = 'var(--border)'} />
          <p className="text-xs mt-1" style={{ color: invalid.length || tooMany ? 'var(--danger)' : 'var(--text-muted)', margin: '4px 0 0' }}>
            {invalid.length ? `Check ${invalid.length === 1 ? 'this address' : 'these addresses'}: ${invalid.join(', ')}`
              : tooMany ? 'Send to 20 addresses or fewer at a time.'
              : 'Separate addresses with commas. Everyone gets their own email.'}
          </p>
          {lastLine && <p className="text-xs" style={{ color: 'var(--text-muted)', margin: '6px 0 0' }} data-testid="shot-list-last-sent">{lastLine}</p>}
        </div>

        {templates.length > 0 && (
          <div data-testid="shot-list-send-template">
            <p className="text-sm font-medium mb-1.5" style={{ color: 'var(--text)' }}>Template</p>
            <TemplatePicker templates={templates} value={selectedId} placeholder="Select a template..."
              onChange={t => {
                setSelectedId(t.id)
                setSubject(resolveShotListEmail(t.subject, ctx(photographer)))
                setBody(resolveShotListEmail(t.body, ctx(photographer)))
              }} />
          </div>
        )}

        <div data-testid="shot-list-send-subject">
          <Input label="Subject" value={subject} onChange={setSubject} />
        </div>

        <div>
          <label className="text-sm font-medium block mb-1.5" style={{ color: 'var(--text)' }}>Message</label>
          <textarea value={body} onChange={e => setBody(e.target.value)} rows={8} style={textareaStyle} aria-label="Message"
            onFocus={e => e.target.style.borderColor = 'var(--border-strong)'}
            onBlur={e => e.target.style.borderColor = 'var(--border)'} />
          <p className="text-xs" style={{ color: 'var(--text-muted)', margin: '4px 0 0' }}>
            {templates.length > 0
              ? 'Filled in from the template. Edits here apply to this email only.'
              : 'Save your own wording in Account → Templates.'}
          </p>
        </div>

        {/* Same as the gallery Share by Email dialog. The Open the shot list
            button is always in the email. */}
        <div className="space-y-2">
          <p className="text-xs font-medium" style={{ color: 'var(--text-muted)', margin: 0 }}>Include in email</p>
          {code ? (
            <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: 'var(--text)' }}>
              <input type="checkbox" checked={includeCode} onChange={e => setIncludeCode(e.target.checked)} data-testid="shot-list-send-include-code" />
              Access code
            </label>
          ) : (
            <p className="text-xs" style={{ color: 'var(--text-muted)', margin: 0 }}>No access code set for this shot list</p>
          )}
          {usesCodeTag && !(code && includeCode) && (
            <p className="text-xs" style={{ color: code ? 'var(--text-muted)' : 'var(--warning)', margin: 0 }} data-testid="shot-list-send-code-tag">
              {code
                ? 'Your message uses {{access_code}}, so the code is still in the text.'
                : 'Your message uses {{access_code}}, but this list has no code, so it will be left blank.'}
            </p>
          )}
        </div>

        {error && <p className="text-sm" style={{ color: 'var(--danger)', margin: 0 }}>{error}</p>}
      </div>
    </SlidePanel>
  )
}
