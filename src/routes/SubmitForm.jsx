import { useState, useEffect } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { supabase } from '../supabaseClient.js'
import { AlertCircle, Loader } from 'lucide-react'
import { brandingLogoUrl, useBookingBranding } from '../utils/bookingBranding.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { readPortalPrefill } from '../utils/portalQuestionnaires.js'
import { BAD, BigButton, MUTED, Screen, Top, brandVars, field, footer, label } from '../components/orders/publicStyle.jsx'
import { Agree, ERRORS, FormText, Onward, Questions, Under18, firstMissing, showPart, sortQuestions, validEmail } from '../components/orders/formParts.jsx'

// ── Data fetching ─────────────────────────────────────────────────────────────

async function getSessionByToken(token, questionnaireId) {
  const { data, error } = await supabase.rpc('get_submit_form_data', {
    p_token: token,
    p_questionnaire_id: questionnaireId || null,
  })
  if (error || !data || data.type !== 'found') return null
  return { ...data, _questionnaireId: questionnaireId }
}

// Sent through the form's own link (sql/135): the database finds the
// session from the token and only takes the form's fields.
async function submitForm({ token, email, creditHandle, questions, answers, agreedToTerms, under18, questionnaireId }) {
  const { error } = await supabase.rpc('submit_session_form', {
    p_token: token,
    p_submission: {
      email: email.trim(),
      credit_handle: creditHandle?.trim() || null,
      questions,
      answers,
      agreed_to_terms: agreedToTerms,
      under_18: under18,
      questionnaire_id: questionnaireId || null,
    },
  })
  if (error) throw error
}

// ── Screens ───────────────────────────────────────────────────────────────────

// Loading/error (the !session case) genuinely have no branding data yet
// -- session hasn't loaded or failed to load at all -- so these stay
// plain and unbranded on purpose, not an oversight.

export function LoadingScreen() {
  return (
    <div style={{ minHeight: '100vh', background: '#f9fafb', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <Loader size={24} style={{ color: '#6366f1', animation: 'spin 1s linear infinite' }} />
      <style>{`@keyframes spin { from { transform: rotate(0deg) } to { transform: rotate(360deg) } }`}</style>
    </div>
  )
}

export function ErrorScreen({ message, title = 'Form unavailable' }) {
  return (
    <div style={{ minHeight: '100vh', background: '#f9fafb', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div style={{ maxWidth: 420, width: '100%', textAlign: 'center' }}>
        <div style={{ width: 56, height: 56, borderRadius: '50%', background: '#fee2e2', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
          <AlertCircle size={24} style={{ color: '#ef4444' }} />
        </div>
        <h1 style={{ fontSize: 20, fontWeight: 700, color: '#111', margin: '0 0 8px' }}>{title}</h1>
        <p style={{ fontSize: 15, color: '#6b7280', margin: 0, lineHeight: 1.6 }}>{message}</p>
      </div>
    </div>
  )
}

// ── The page ─────────────────────────────────────────────────────────────────
// Looks like the booth's other customer pages (publicStyle.jsx). With a
// FinalVault website it keeps that site's colors and fonts.

const WORKER_URL = import.meta.env.VITE_R2_WORKER_URL
const firstName = name => name.trim().split(/\s+/)[0] || ''

// What goes at the top: the questionnaire's own cover, or the order page's photo.
function topOf(session) {
  const form = session.questionnaire_templates || {}, b = session.branding || {}
  return {
    studio: b.studio_name || 'Your photographer',
    ...(b.has_microsite ? { logo_url: b.logo_r2_key ? brandingLogoUrl(b.logo_r2_key) : null } : { logo_key: b.logo_r2_key }),
    ...(form.cover_image_r2_key ? { cover_url: `${WORKER_URL}/preview/${encodeURIComponent(form.cover_image_r2_key)}?questionnaire_cover=1`, cover_x: (form.cover_focus_x ?? 0.5) * 100, cover_y: (form.cover_focus_y ?? 0.5) * 100, cover_zoom: 1 } : session.photo),
  }
}

export default function SubmitForm() {
  const { token } = useParams()
  const [searchParams] = useSearchParams()
  const questionnaireId = searchParams.get('q')
  const [session, setSession] = useState(undefined) // null: no such form
  // Name and email start filled in when the client came from their portal
  // (see readPortalPrefill); they can still change either one.
  const [who, setWho] = useState(() => { const p = readPortalPrefill(token); return { name: p.name || '', email: p.email || '' } })
  const [answers, setAnswers] = useState({})
  const [under, setUnder] = useState(null) // null until answered
  const [agreed, setAgreed] = useState(false)
  const [error, setError] = useState(null) // { field?, text }
  const [sending, setSending] = useState(false)
  const [done, setDone] = useState(false)

  const branding = session?.branding || { has_microsite: false }
  const { bkVars, theme, hasMicrosite } = useBookingBranding(branding)
  const brand = hasMicrosite ? brandVars(bkVars, theme) : undefined
  useDocumentTitle(session?.name && branding.studio_name ? `${session.name} · ${branding.studio_name}` : session?.name, { suffix: false })

  useEffect(() => { getSessionByToken(token, questionnaireId).then(setSession) }, [token, questionnaireId])
  useEffect(() => { if (done) document.querySelector('.fv-order')?.scrollTo(0, 0) }, [done])

  if (session === undefined) return <LoadingScreen />
  if (!session) return <ErrorScreen message="This form link is invalid or has expired." />
  const form = session.questionnaire_templates
  if (!form) return <ErrorScreen message="No questionnaire found. Please use the link provided by your photographer." />

  const page = topOf(session)
  const questions = sortQuestions(form)
  // A parent or guardian always gives a name and email, and agrees.
  const guardian = !!form.ask_under_18 && under === true
  const askName = guardian || !!form.collect_name, askEmail = guardian || !!form.collect_email
  const askAgree = guardian || !!form.require_agreement
  const bad = name => error?.field === name
  const fix = (name, text) => { setError({ field: name, text: text || ERRORS[name] }); showPart(name) }
  const person = patch => { setError(null); setWho(w => ({ ...w, ...patch })) }

  async function submit(e) {
    e.preventDefault()
    if (sending) return undefined
    if (form.ask_under_18 && under === null) return fix('under_18')
    if (askName && !who.name.trim()) return fix('name')
    if (askEmail && !validEmail(who.email)) return fix('email')
    const missing = firstMissing(questions, answers)
    if (missing) return fix(missing.id, ERRORS.answers)
    if (askAgree && !agreed) return fix('agree')
    setError(null)
    setSending(true)
    try {
      await submitForm({
        token, email: who.email, creditHandle: who.name, answers,
        questions: questions.map(q => ({ id: q.id, type: q.type, label: q.label, options: q.options })),
        agreedToTerms: !!form.require_agreement && agreed, under18: form.ask_under_18 ? under : null, questionnaireId: session._questionnaireId,
      })
      setDone(true)
    } catch (err) {
      console.error(err)
      setError({ text: 'That didn’t go through. Check your connection and try again.' })
    }
    setSending(false)
    return undefined
  }

  if (done) {
    const name = askName ? firstName(who.name) : ''
    return (
      <Screen brand={brand}>
        <Top page={page} title={<>You&rsquo;re all set{name && `, ${name}`}</>} sub={session.name} testId="form-done" />
        <main className="flex flex-col gap-6" style={{ padding: '24px 20px 28px' }}>
          <p style={{ margin: 0, fontSize: 16, lineHeight: 1.55, whiteSpace: 'pre-line' }}>{form.confirmation_message || `${page.studio} will be in touch when your photos are ready.`}</p>
          {form.redirect_url && <Onward form={form} auto />}
        </main>
      </Screen>
    )
  }

  // A short description fits under the title; a longer one starts the page.
  const about = (session.description || '').trim(), brief = about.length <= 110 && !about.includes('\n')
  return (
    <Screen width={620} brand={brand}>
      <Top page={page} title={session.name} sub={(brief && about) || session.session_type} className="sm:px-8!" />
      <form onSubmit={submit} noValidate className="flex-1 flex flex-col">
        <div className="flex-1 flex flex-col gap-5 px-5 py-5 sm:px-8 sm:py-6">
          {about && !brief && <p style={{ margin: 0, fontSize: 15, lineHeight: 1.55, whiteSpace: 'pre-line' }}>{about}</p>}
          {form.header_text && <FormText text={form.header_text} high={150} />}
          {form.ask_under_18 && <Under18 value={under} note="The photos go to their email." onChange={v => { if (guardian !== v) setAgreed(false); setError(null); setUnder(v) }} />}
          {(askName || askEmail) && (
            <div className={`grid gap-5 ${askName && askEmail ? 'sm:grid-cols-2 sm:gap-4' : ''}`}>
              {askName && <label style={label} data-field="name">{guardian ? 'Parent or guardian’s name' : 'Name'}<input name="name" autoComplete="name" value={who.name} maxLength={100} aria-invalid={bad('name')} onChange={e => person({ name: e.target.value })} style={field(bad('name'))} /></label>}
              {askEmail && <label style={label} data-field="email">{guardian ? 'Parent or guardian’s email' : 'Email'}<input name="email" type="email" inputMode="email" autoComplete="email" value={who.email} maxLength={200} aria-invalid={bad('email')} onChange={e => person({ email: e.target.value })} style={field(bad('email'))} />
                <span style={{ display: 'block', marginTop: 5, fontSize: 14, fontWeight: 400, color: MUTED }}>Your photos go here</span></label>}
            </div>
          )}
          <Questions questions={questions} answers={answers} bad={error?.field} onChange={(id, v) => { setError(null); setAnswers(a => ({ ...a, [id]: v })) }} />
          {askAgree && <Agree form={form} guardian={guardian} checked={agreed} bad={bad('agree')} onChange={v => { setError(null); setAgreed(v) }} />}
        </div>
        <div className="sm:px-8!" style={footer}>
          {error && <p role="alert" style={{ margin: '0 0 10px', fontSize: 15, lineHeight: 1.4, fontWeight: 600, color: BAD }}>{error.text}</p>}
          <BigButton type="submit" disabled={sending} data-testid="form-send">{sending ? 'Sending…' : 'Send'}</BigButton>
        </div>
      </form>
    </Screen>
  )
}
