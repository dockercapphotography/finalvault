import { useEffect, useRef, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { renderMarkdown } from '../../utils/formMarkdown.js'
import SocialFields from './SocialFields.jsx'
import { fromAnswer, toAnswer } from '../../utils/socials.js'
import { ACCENT, BAD, BigButton, BODY, LINE, MUTED, TEXT, TINT, choice, field, label, textButton } from './publicStyle.jsx'

// The parts of a questionnaire, for its own page (SubmitForm.jsx) and for the
// booth's customers (PickedPhotos.jsx). Parts with data-field can be scrolled to.

const MAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/
export const validEmail = text => MAIL.test(String(text).trim())
export const ERRORS = {
  name: 'Enter your name.', email: 'Check your email address.', under_18: 'Answer the question about anyone under 18.',
  agree: 'Agree to the terms to go on.', answers: 'This question still needs an answer.',
}
export const showPart = name => setTimeout(() => document.querySelector(`[data-field="${name}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 0)
export const sortQuestions = form => [...(form?.questionnaire_questions || [])].sort((a, b) => a.sort_order - b.sort_order)
const answered = a => (Array.isArray(a) ? a.length > 0 : String(a || '').trim() !== '')
export const firstMissing = (questions, answers) => questions.find(q => q.required && !answered(answers[q.id]))

function Input({ q, value, onChange, bad }) {
  const id = `q-${q.id}`
  if (q.type === 'long_text') return <textarea id={id} value={value || ''} rows={3} aria-invalid={bad} onChange={e => onChange(e.target.value)} style={{ ...field(bad), height: 'auto', padding: '12px 14px', lineHeight: 1.4, resize: 'vertical' }} />
  if (q.type === 'socials') return <SocialFields value={fromAnswer(value)} platforms={q.options} labelledBy={`${id}-l`} bad={bad} onChange={list => onChange(toAnswer(list))} />
  if (q.type === 'yes_no') return <div role="group" aria-labelledby={`${id}-l`} className="flex gap-2.5" style={{ marginTop: 8 }}>{['Yes', 'No'].map(o => <button key={o} type="button" aria-pressed={value === o} onClick={() => onChange(o)} style={choice(value === o)}>{o}</button>)}</div>
  if (q.type === 'single_choice' || q.type === 'multi_choice') {
    const many = q.type === 'multi_choice', list = Array.isArray(value) ? value : []
    return (
      <div role="group" aria-labelledby={`${id}-l`} style={{ marginTop: 4 }}>
        {(q.options || []).map(o => {
          const on = many ? list.includes(o) : value === o
          return <label key={o} className="flex items-center gap-3" style={{ minHeight: 46, fontSize: 16, cursor: 'pointer' }}><input type={many ? 'checkbox' : 'radio'} name={id} checked={on} onChange={() => onChange(many ? (on ? list.filter(x => x !== o) : [...list, o]) : o)} style={{ width: 22, height: 22, margin: 0, flex: 'none', accentColor: ACCENT }} />{o}</label>
        })}
      </div>
    )
  }
  return <input id={id} type={q.type === 'date' ? 'date' : 'text'} value={value || ''} aria-invalid={bad} maxLength={q.type === 'date' ? undefined : 500} onChange={e => onChange(e.target.value)} style={field(bad)} />
}

// bad: the id of the question that stops the form
export function Questions({ questions, answers, onChange, bad }) {
  return questions.map(q => (
    <div key={q.id} data-field={q.id}>
      <label id={`q-${q.id}-l`} htmlFor={['short_text', 'long_text', 'date'].includes(q.type) ? `q-${q.id}` : undefined} style={label}>{q.label}{!q.required && <span style={{ fontWeight: 400, color: MUTED }}> (optional)</span>}</label>
      <Input q={q} value={answers[q.id]} bad={bad === q.id} onChange={v => onChange(q.id, v)} />
      {bad === q.id && <span role="alert" style={{ display: 'block', marginTop: 5, fontSize: 14, color: BAD }}>{ERRORS.answers}</span>}
    </div>
  ))
}

export function Under18({ value, onChange, note }) {
  return (
    <div data-field="under_18" data-testid="under-18">
      <span id="u18" style={label}>Is anyone in these photos under 18?</span>
      <div role="group" aria-labelledby="u18" className="flex gap-2.5" style={{ marginTop: 8 }}>{[['No', false], ['Yes', true]].map(([t, v]) => <button key={t} type="button" aria-pressed={value === v} onClick={() => onChange(v)} style={choice(value === v)}>{t}</button>)}</div>
      {value === true && <p role="status" style={{ margin: '12px 0 0', padding: '12px 14px', borderRadius: 12, background: TINT, fontSize: 15, lineHeight: 1.4 }}><b style={{ fontWeight: 600 }}>A parent or guardian needs to fill this out.</b> {note}</p>}
    </div>
  )
}

// The text at the top of the form. A long one starts with its first lines.
export function FormText({ text, high = 110 }) {
  const [open, setOpen] = useState(false)
  const [long, setLong] = useState(false)
  const box = useRef(null)
  useEffect(() => {
    const look = () => setLong(box.current.scrollHeight > high + 24)
    const ro = new ResizeObserver(look)
    ro.observe(box.current.firstChild)
    return () => ro.disconnect()
  }, [high])
  return (
    <section aria-label="Terms" style={{ padding: '14px 16px', border: `1px solid ${LINE}`, borderRadius: 12 }}>
      <div ref={box} style={{ maxHeight: long && !open ? high : 'none', overflow: 'hidden' }}><div style={{ '--bk-ink': TEXT, '--bk-muted': BODY, fontSize: 15, lineHeight: 1.5 }} dangerouslySetInnerHTML={{ __html: renderMarkdown(text) }} /></div>
      {long && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} style={{ ...textButton, marginBottom: -8 }}>{open ? 'Show less' : 'Read all of it'}</button>}
    </section>
  )
}

export function Agree({ form, guardian, checked, onChange, bad }) {
  return (
    <label className="flex gap-3.5" data-field="agree" style={{ fontSize: 15, lineHeight: 1.45, cursor: 'pointer', color: bad ? BAD : TEXT }}>
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} style={{ width: 24, height: 24, margin: 0, flex: 'none', accentColor: ACCENT }} data-testid="form-agree" />
      <span>{guardian && (form.require_agreement ? 'I am the parent or guardian. ' : 'I am the parent or guardian, and I’m OK with these photos.')}{form.require_agreement && (form.agreement_label || 'I have read and agree to the terms above.')}</span>
    </label>
  )
}

// The button to the photographer's own page, from the form's settings.
export function Onward({ form, auto, plain }) {
  const [left, setLeft] = useState(form.redirect_delay_seconds || 5)
  const [stay, setStay] = useState(false)
  const go = auto && form.redirect_auto && !stay
  useEffect(() => {
    if (!go) return undefined
    if (left <= 0) { window.location.href = form.redirect_url; return undefined }
    const t = setTimeout(() => setLeft(n => n - 1), 1000)
    return () => clearTimeout(t)
  }, [go, left, form.redirect_url])
  return (
    <div>
      <BigButton href={form.redirect_url} plain={plain}>{form.redirect_label || 'Continue'}<ExternalLink size={18} style={{ marginLeft: 10 }} /></BigButton>
      {go && <p style={{ margin: '12px 0 0', fontSize: 15, textAlign: 'center', color: MUTED }}>Opens in {left} seconds. <button type="button" onClick={() => setStay(true)} style={textButton}>Stay here</button></p>}
    </div>
  )
}
