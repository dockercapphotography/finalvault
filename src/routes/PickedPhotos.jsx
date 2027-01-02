import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Check, ExternalLink } from 'lucide-react'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { bestPrice, finishPicks, getPicks } from '../utils/boothApi.js'
import { methodLabel, price } from '../utils/orderApi.js'
import { payLink } from '../utils/payLinks.js'
import { renderMarkdown } from '../utils/formMarkdown.js'
import { BOTTOM_INSET } from '../utils/bottomInset.js'
import { Item } from '../components/orders/OrderMenu.jsx'
import { lineKey } from '../components/orders/cart.js'
import { ACCENT, BAD, BigButton, LINE, MUTED, Methods, Notice, Screen, TEXT, TINT, Top, Total, choice, field, label, textButton } from '../components/orders/publicStyle.jsx'
import OrderPlaced from './OrderPlaced.jsx'

// What a customer sees after scanning the code at the booth (/picks/:token):
// their photos, then the event's form with how to pay, then the order. No
// sign-in. What they typed lives in this tab only.

const load = t => { try { return JSON.parse(sessionStorage.getItem(`fv-picks-${t}`)) || {} } catch { return {} } }
const store = (t, data) => { try { sessionStorage.setItem(`fv-picks-${t}`, JSON.stringify(data)) } catch { /* private tab */ } }
const photos = n => `${n} photo${n === 1 ? '' : 's'}`
const cents = n => Math.round(Number(n) * 100)
const ERRORS = {
  name: 'Enter your name.', email: 'Check your email address.', under_18: 'Answer the question about anyone under 18.',
  agree: 'Agree to the terms to go on.', answers: 'A question still needs an answer.',
  busy: 'Too many orders at once. Wait a minute and try again.', method: 'That way to pay isn’t available any more. Choose another.',
  closed: 'Orders were just closed. Ask your photographer.',
}
const OFFLINE = 'That didn’t go through. Check your connection and try again. You won’t be charged twice.'


function Photo({ photo, off, onClick, size }) {
  const Box = onClick ? 'button' : 'div'
  return (
    <Box {...(onClick && { type: 'button', onClick, 'aria-pressed': !off, 'aria-label': `Photo ${photo.n}` })} data-testid="picked-photo" className="relative block overflow-hidden" style={{ width: size || '100%', aspectRatio: '3 / 4', padding: 0, border: 'none', borderRadius: 10, background: LINE, cursor: onClick ? 'pointer' : 'default' }}>
      {photo.jpeg && <img src={`data:image/jpeg;base64,${photo.jpeg}`} alt={`Photo ${photo.n}`} className="w-full h-full object-cover block" style={{ objectPosition: '50% 20%', opacity: off ? 0.35 : 1, filter: off ? 'grayscale(1)' : 'none' }} />}
      {!size && <b className="absolute" style={{ left: 7, bottom: 7, minWidth: 26, height: 26, padding: '0 5px', boxSizing: 'border-box', borderRadius: 6, background: '#fff', color: TEXT, fontSize: 15, lineHeight: '26px', fontWeight: 700, textAlign: 'center' }}>{photo.n}</b>}
      {onClick && <span aria-hidden="true" className="absolute flex items-center justify-center rounded-full" style={{ right: 7, top: 7, width: 28, height: 28, background: off ? 'rgba(0,0,0,0.35)' : ACCENT, color: '#fff', border: off ? '2px solid #fff' : 'none' }}>{!off && <Check size={17} strokeWidth={2.5} />}</span>}
    </Box>
  )
}

const Strip = ({ list }) => <div className="flex gap-2" style={{ overflowX: 'auto', scrollbarWidth: 'none' }}>{list.map(p => <div key={p.id} className="shrink-0"><Photo photo={p} size={54} /></div>)}</div>

function Question({ q, value, onChange }) {
  const id = `q-${q.id}`
  if (q.type === 'long_text') return <textarea id={id} value={value || ''} rows={3} onChange={e => onChange(e.target.value)} style={{ ...field(), height: 'auto', padding: '12px 14px', lineHeight: 1.4, resize: 'vertical' }} />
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
  return <input id={id} type={q.type === 'date' ? 'date' : 'text'} value={value || ''} maxLength={q.type === 'date' ? undefined : 500} onChange={e => onChange(e.target.value)} style={field()} />
}

// The button to the photographer's own page, from the form's settings.
function Onward({ form, auto, plain }) {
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

function Done({ data, kept, email, name, orderToken }) {
  const form = data.form
  const list = data.photos.filter(p => kept.includes(p.id))
  const note = form?.confirmation_message || <>We&rsquo;ll edit {list.length === 1 ? 'your photo' : `these ${list.length} photos`} and email {list.length === 1 ? 'it' : 'them'} to {email ? <b style={{ overflowWrap: 'anywhere' }}>{email}</b> : 'you'}.</>
  const top = <div className="flex flex-col gap-4">{list.some(p => p.jpeg) && <Strip list={list} />}<p style={{ margin: 0, fontSize: 16, lineHeight: 1.5 }}>{note}</p></div>
  if (orderToken) return <OrderPlaced token={orderToken} cover={data.page} top={top} extra={form?.redirect_url && <Onward form={form} plain />} />
  return (
    <Screen>
      <Top page={data.page || data} testId="picks-done" title={<>You&rsquo;re all set{name ? `, ${name.trim().split(/\s+/)[0]}` : ''}</>} />
      <main className="flex-1 flex flex-col" style={{ padding: '20px 20px 28px' }}>{top}{form?.redirect_url && <div className="mt-auto pt-8"><Onward form={form} auto /></div>}</main>
    </Screen>
  )
}

export default function PickedPhotos() {
  const { token } = useParams()
  const [data, setData] = useState(undefined) // null = no such link, false = could not load
  const [step, setStep] = useState(1)
  const [off, setOff] = useState([])
  const [cart, setCart] = useState({})
  const [who, setWho] = useState({ name: '', email: '' })
  const [answers, setAnswers] = useState({})
  const [under, setUnder] = useState(null)
  const [agreed, setAgreed] = useState(false)
  const [tip, setTip] = useState('')
  const [method, setMethod] = useState(null)
  const [terms, setTerms] = useState(false)
  const [error, setError] = useState(null) // { field?, text }
  const [sending, setSending] = useState(false)
  const [done, setDone] = useState(null)
  const key = useRef(null)
  useDocumentTitle(data?.studio ? `Your photos from ${data.studio}` : 'Your photos')

  const fetchPicks = useCallback(async first => {
    try {
      const d = await getPicks(token)
      setData(d)
      if (!d) return
      const saved = first ? load(token) : null
      const ids = d.photos.map(p => p.id)
      setOff(o => (saved ? saved.off || [] : o).filter(id => ids.includes(id)))
      if (saved) { setWho({ name: saved.name || '', email: saved.email || '' }); setAnswers(saved.answers || {}); setUnder(saved.under ?? null); key.current = saved.key || null }
      setMethod(m => m || d.page?.methods[0]?.id || null)
    } catch { setData(d => d || false) }
  }, [token])
  useEffect(() => { fetchPicks(true) }, [fetchPicks])
  useEffect(() => { if (data && !data.done && !done) store(token, { off, ...who, answers, under, key: key.current }) }, [data, done, token, off, who, answers, under])
  useEffect(() => { document.querySelector('.fv-order')?.scrollTo(0, 0) }, [step])

  const page = data?.page, open = !!page?.open && page.methods.length > 0
  const kept = useMemo(() => (data ? data.photos.filter(p => !off.includes(p.id)) : []), [data, off])
  const extras = data?.extra_item_id ? Math.max(0, kept.length - data.free) : 0
  const best = useMemo(() => (extras && open ? bestPrice(extras, page.items, data.extra_item_id) : null), [extras, open, page, data])
  const others = open ? page.items.filter(i => i.id !== data.extra_item_id && i.deal_item_id !== data.extra_item_id) : []
  const lines = [...(best?.lines || []), ...others.flatMap(item => (item.choices.length ? item.choices.map(c => c.name) : ['']).map(c => ({ id: item.id, name: item.name, price: item.price, choice: c, qty: cart[lineKey(item.id, c)] || 0 })).filter(l => l.qty))]
  const tipAmount = open && page.tips && lines.length ? Math.max(0, cents(String(tip).replace(/[$,\s]/g, '')) || 0) / 100 : 0
  const total = (lines.reduce((n, l) => n + cents(l.price) * l.qty, 0) + cents(tipAmount)) / 100
  const blocked = extras > 0 && !best // extra photos can't be sold now

  if (data === undefined) return <Screen />
  if (data === false) return <Notice title="Your photos couldn’t be loaded"><p style={{ margin: '0 0 20px' }}>Check your connection and try again.</p><BigButton onClick={() => { setData(undefined); fetchPicks(true) }}>Try again</BigButton></Notice>
  if (data === null) return <Notice title="These photos can’t be found">The code may be too old. Ask your photographer.</Notice>
  if (done || data.done) return <Done data={data} kept={done?.kept || data.kept || []} email={done && who.email.trim()} name={done ? who.name : ''} orderToken={done ? done.order_token : data.order_token} />

  const form = data.form
  const questions = [...(form?.questionnaire_questions || [])].sort((a, b) => a.sort_order - b.sort_order)
  const guardian = !!form?.ask_under_18 && under === true
  const askAgree = guardian || !!form?.require_agreement
  const fix = (name, text) => { setError({ field: name, text: text || ERRORS[name] }); setTimeout(() => document.querySelector(`[data-field="${name}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 0) }

  async function submit(e) {
    e.preventDefault()
    if (sending) return
    if (form?.ask_under_18 && under === null) return fix('under_18')
    if (!who.name.trim()) return fix('name')
    if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(who.email.trim())) return fix('email')
    const missing = questions.find(q => q.required && !(Array.isArray(answers[q.id]) ? answers[q.id].length : String(answers[q.id] || '').trim()))
    if (missing) return fix(missing.id, ERRORS.answers)
    if (askAgree && !agreed) return fix('agree')
    if (tip.trim() && page?.tips && (!tipAmount || tipAmount > 1000)) return fix('tip', 'Enter a tip up to $1,000.')
    setError(null)
    setSending(true)
    key.current ||= crypto.randomUUID()
    try {
      const res = await finishPicks({
        token, key: key.current, kept: kept.map(p => p.id), method, total, tip: tipAmount,
        items: lines.map(l => ({ id: l.id, qty: l.qty, ...(l.choice && { choice: l.choice }) })),
        form: { ...who, answers, under_18: form?.ask_under_18 ? under : null, agreed, questions: questions.map(q => ({ id: q.id, type: q.type, label: q.label, options: q.options })) },
      })
      if (res.done) { store(token, {}); setDone({ kept: kept.map(p => p.id), order_token: res.order_token }); return undefined }
      key.current = null
      if (['changed', 'empty', 'closed', 'method'].includes(res.error)) await fetchPicks(false)
      if (['changed', 'empty'].includes(res.error)) { setStep(1); setError({ text: 'Something just changed. Check your photos and go on.' }) }
      else if (res.error === 'not_found') setData(null)
      else if (['name', 'email', 'agree', 'under_18'].includes(res.error)) fix(res.error)
      else setError({ text: ERRORS[res.error] || OFFLINE })
    } catch { setError({ text: OFFLINE }) }
    setSending(false)
    return undefined
  }

  const footer = { position: 'sticky', bottom: 0, zIndex: 2, background: '#fff', borderTop: `1px solid ${LINE}`, padding: `14px 20px calc(18px + ${BOTTOM_INSET})` }
  const alert = error && <p role="alert" style={{ margin: '0 0 10px', fontSize: 15, lineHeight: 1.4, fontWeight: 600, color: BAD }}>{error.text}</p>
  const free = Math.min(data.free, kept.length)
  const says = !kept.length ? 'Choose at least one photo.'
    : !data.extra_item_id || !extras ? (data.extra_item_id && data.free > 0 ? `${kept.length === 1 ? 'This photo comes' : `These ${kept.length} photos come`} with your shoot.` : `We’ll edit ${kept.length === 1 ? 'this photo' : `these ${kept.length} photos`} for you.`)
      : blocked ? `${data.free > 0 ? `${photos(data.free)} come${data.free === 1 ? 's' : ''} with your shoot. ` : ''}More can’t be ordered right now. Turn some off, or ask your photographer.`
        : <>{free > 0 && <><b>{free} come{free === 1 ? 's' : ''} with your shoot.</b> </>}{free > 0 ? 'The other' : 'These'} {extras === 1 ? (free > 0 ? 'one is' : 'photo is') : `${extras} are`} <b>{price(best.total)}</b>.{best.spare > 0 && off.length > 0 && <> You can keep {Math.min(best.spare, off.length)} more for the same price.</>}</>

  if (step === 1) {
    return (
      <Screen key="photos">
        <Top page={page || data} title={`Your ${data.photos.length === 1 ? 'photo' : `${data.photos.length} photos`}`} sub={data.photos.length > 1 && <>Tap the ones you don&rsquo;t want.</>} />
        <div className="grid gap-2" style={{ padding: '16px 20px 0', gridTemplateColumns: `repeat(${Math.min(3, Math.max(2, data.photos.length))}, minmax(0, 1fr))` }}>
          {data.photos.map(p => <Photo key={p.id} photo={p} off={off.includes(p.id)} onClick={data.photos.length > 1 ? () => { key.current = null; setError(null); setOff(o => (o.includes(p.id) ? o.filter(x => x !== p.id) : [...o, p.id])) } : undefined} />)}
        </div>
        <main className="flex-1 px-5">
          <p role="status" data-testid="picks-says" style={{ margin: '16px 0 6px', fontSize: 16, lineHeight: 1.5 }}>{says}</p>
          {others.length > 0 && <><h2 style={{ margin: '22px 0 0', paddingBottom: 8, borderBottom: `1px solid ${LINE}`, fontSize: 17, fontWeight: 600 }}>Anything else?</h2>
            <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>{others.map(i => <Item key={i.id} item={i} cart={cart} setQty={(k, n) => { key.current = null; setCart(c => { const next = { ...c, [k]: n }; if (n <= 0) delete next[k]; return next }) }} />)}</ul></>}
        </main>
        <div style={footer}>
          {alert}
          {total > 0 && <Total amount={price(total)} testId="picks-total" />}
          <BigButton disabled={!kept.length || blocked} onClick={() => { setError(null); setStep(2) }} data-testid="picks-next">Next</BigButton>
        </div>
      </Screen>
    )
  }

  const bad = name => error?.field === name
  return (
    <Screen key="form">
      <Top page={page || data} title="Your details" backLabel="Back to your photos" onBack={() => { setError(null); setStep(1) }} />
      <form onSubmit={submit} noValidate className="flex-1 flex flex-col">
        <div className="flex-1 flex flex-col gap-6 p-5">
          <Strip list={kept} />
          {form?.ask_under_18 && (
            <div data-field="under_18">
              <span id="u18" style={label}>Is anyone in these photos under 18?</span>
              <div role="group" aria-labelledby="u18" className="flex gap-2.5" style={{ marginTop: 8 }}>{[['No', false], ['Yes', true]].map(([t, v]) => <button key={t} type="button" aria-pressed={under === v} onClick={() => { if ((under === true) !== v) setAgreed(false); setError(null); setUnder(v) }} style={choice(under === v)}>{t}</button>)}</div>
              {guardian && <p role="status" style={{ margin: '12px 0 0', padding: '12px 14px', borderRadius: 12, background: TINT, fontSize: 15, lineHeight: 1.4 }}><b>A parent or guardian needs to fill this out.</b> The photos go to their email. Nobody else sees them in the gallery.</p>}
            </div>
          )}
          <label style={label} data-field="name">{guardian ? 'Parent or guardian’s name' : 'Name'}<input name="name" autoComplete="name" value={who.name} maxLength={100} aria-invalid={bad('name')} onChange={e => { setError(null); setWho(w => ({ ...w, name: e.target.value })) }} style={field(bad('name'))} /></label>
          <label style={label} data-field="email">{guardian ? 'Parent or guardian’s email' : 'Email'}<input name="email" type="email" inputMode="email" autoComplete="email" value={who.email} maxLength={200} aria-invalid={bad('email')} onChange={e => { setError(null); setWho(w => ({ ...w, email: e.target.value })) }} style={field(bad('email'))} /><span style={{ display: 'block', marginTop: 5, fontSize: 14, fontWeight: 400, color: MUTED }}>Your photos go here</span></label>
          {questions.map(q => (
            <div key={q.id} data-field={q.id}>
              <label id={`q-${q.id}-l`} htmlFor={`q-${q.id}`} style={label}>{q.label}{!q.required && <span style={{ fontWeight: 400, color: MUTED }}> (optional)</span>}</label>
              <Question q={q} value={answers[q.id]} onChange={v => { setError(null); setAnswers(a => ({ ...a, [q.id]: v })) }} />
              {bad(q.id) && <span role="alert" style={{ display: 'block', marginTop: 5, fontSize: 14, color: BAD }}>{ERRORS.answers}</span>}
            </div>
          ))}
          {form?.header_text && (
            <section aria-label="Terms" style={{ padding: '14px 16px', border: `1px solid ${LINE}`, borderRadius: 12 }}>
              <div style={{ '--bk-ink': TEXT, '--bk-muted': MUTED, maxHeight: terms ? 'none' : 110, overflow: 'hidden', fontSize: 15, lineHeight: 1.45 }} dangerouslySetInnerHTML={{ __html: renderMarkdown(form.header_text) }} />
              <button type="button" aria-expanded={terms} onClick={() => setTerms(!terms)} style={textButton}>{terms ? 'Show less' : 'Read all of it'}</button>
            </section>
          )}
          {askAgree && (
            <label className="flex gap-3.5" data-field="agree" style={{ fontSize: 15, lineHeight: 1.45, cursor: 'pointer', color: bad('agree') ? BAD : TEXT }}>
              <input type="checkbox" checked={agreed} onChange={e => { setError(null); setAgreed(e.target.checked) }} style={{ width: 24, height: 24, margin: 0, flex: 'none', accentColor: ACCENT }} data-testid="picks-agree" />
              <span>{guardian && (form.require_agreement ? 'I am the parent or guardian. ' : 'I am the parent or guardian, and I’m OK with these photos.')}{form.require_agreement && (form.agreement_label || 'I have read and agree to the terms above.')}</span>
            </label>
          )}
          {lines.length > 0 && page.tips && <label style={label} data-field="tip">Add a tip? <span style={{ fontWeight: 400, color: MUTED }}>(optional)</span>
            <span className="grid grid-cols-3 gap-2" style={{ marginTop: 8 }}>{page.tips.amounts.map((a, i) => <button key={i} type="button" aria-pressed={tip === String(a)} onClick={() => { key.current = null; setTip(t => (t === String(a) ? '' : String(a))) }} style={choice(tip === String(a))}>{price(a)}</button>)}</span>
            <input value={tip} inputMode="decimal" maxLength={8} placeholder="Or your own amount" aria-label="Tip amount" onChange={e => { key.current = null; setError(null); setTip(e.target.value) }} style={field(bad('tip'))} /></label>}
          {lines.length > 0 && (
            <Methods methods={page.methods} value={method} onChange={setMethod} name={methodLabel}
              about={m => (m.id === 'cash' ? 'Pay your photographer' : payLink(m.id, m.value, total || 1).filled ? 'Opens with the total filled in' : `You enter ${price(total)} yourself`)} />
          )}
          {lines.length > 0 && <div style={{ borderTop: `1px solid ${LINE}`, paddingTop: 12, fontSize: 15, lineHeight: '26px' }}>
            {data.extra_item_id && free > 0 && <div className="flex justify-between gap-4"><span>{photos(free)} with your shoot</span><span>Free</span></div>}
            {lines.map(l => <div key={l.id + (l.choice || '')} className="flex justify-between gap-4"><span>{l.qty > 1 && `${l.qty} × `}{l.name}{l.choice && `, ${l.choice}`}</span><span>{price(l.price * l.qty)}</span></div>)}
            {tipAmount > 0 && <div className="flex justify-between gap-4"><span>Tip</span><span>{price(tipAmount)}</span></div>}
          </div>}
        </div>
        <div style={footer}>{alert}<BigButton type="submit" disabled={sending} data-testid="picks-send">{sending ? 'Sending…' : total ? `Place order, ${price(total)}` : 'Done'}</BigButton></div>
      </form>
    </Screen>
  )
}
