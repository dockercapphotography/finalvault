import { useCallback, useEffect, useState } from 'react'
import { Bell, Laptop, Mail, Smartphone, X } from 'lucide-react'
import Toggle from '../ui/Toggle.jsx'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import { supabase } from '../../supabaseClient.js'
import {
  getBellNotificationPreferences, updateBellNotificationPreference, getPushNotificationPreferences, updatePushNotificationPreference,
  getEmailNotificationPreferences, updateEmailNotificationPreference, pushSupported, permissionState, getSubscriptions, getThisDeviceEndpoint,
  subscribe, unsubscribeThisDevice, removeDeviceById, isIOS, isInstalledStandalone,
} from '../../utils/push.js'

// Every event once, with where it reaches you: the bell, push, or an email.
// (The old page has a list per way, in Bell-, Push- and EmailNotificationsSection.)

// [name, bell and push setting, email setting]. Email: 'testimonial' is sent
// straight away, the others are part of the daily email. Views only go to the bell.
const GROUPS = [
  ['Bookings and money', [['New booking', 'claim'], ['New inquiry', 'inquiry'], ['New order', 'orders'], ['Contract signed', 'contract_signed']]],
  ['From your clients', [['Message', 'messages'], ['Questionnaire response', 'questionnaire_response'], ['New review', 'testimonial', 'testimonial'], ['Shot list activity', 'shot_list']]],
  ['Galleries', [['Views', 'view'], ['Favorites', 'favorite', 'notify_favorites'], ['Comments', 'comment', 'notify_comments'], ['Downloads', 'download', 'notify_downloads']]],
]
const DAILY = ['notify_favorites', 'notify_comments', 'notify_downloads']
const BELL_KEYS = GROUPS.flatMap(([, rows]) => rows.map(r => r[1]))
const gray = { color: 'var(--text-secondary)' }
const digestTime = () => { const d = new Date(); d.setUTCHours(8, 0, 0, 0); return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) }

function Minutes({ id, title, text, value, max, onSave }) {
  const [typed, setTyped] = useState(String(value))
  function done() {
    const n = parseInt(typed, 10), next = Number.isFinite(n) ? Math.min(max, Math.max(1, n)) : value
    setTyped(String(next))
    if (next !== value) onSave(next)
  }
  return (
    <div className="flex items-center gap-4 px-5 py-3.5 text-sm fv-note-line">
      <label htmlFor={id} className="flex-1 min-w-0" style={{ color: 'var(--text)' }}><b className="block font-semibold">{title}</b><span style={gray}>{text}</span></label>
      <span className="flex items-center gap-2 shrink-0" style={{ color: 'var(--text)' }}>
        <input id={id} inputMode="numeric" value={typed} onChange={e => setTyped(e.target.value.replace(/\D/g, ''))} onBlur={done} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
          className="text-center rounded-lg" style={{ width: 56, height: 38, fontSize: 16, border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text)' }} />minutes
      </span>
    </div>
  )
}

export default function NotificationsTable({ user, onSaveState }) {
  const phone = useMediaQuery('(max-width: 639px)')
  const [prefs, setPrefs] = useState(null) // { bell, push, email, digest }
  const [failed, setFailed] = useState(false)
  const [devices, setDevices] = useState([])
  const [endpoint, setEndpoint] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const supported = pushSupported()

  const refresh = useCallback(async () => {
    if (!supported) return
    const [subs, here] = await Promise.all([getSubscriptions(user.id), getThisDeviceEndpoint()])
    setDevices(subs)
    setEndpoint(here)
  }, [user.id, supported])

  useEffect(() => {
    let gone = false
    Promise.all([
      getBellNotificationPreferences(user.id), getPushNotificationPreferences(user.id), getEmailNotificationPreferences(user.id),
      supabase.from('notification_preferences').select('notify_favorites, notify_comments, notify_downloads, digest_enabled').eq('photographer_id', user.id).maybeSingle().then(r => { if (r.error) throw r.error; return r.data }),
    ]).then(([bell, push, email, digest]) => {
      if (!gone) setPrefs({ bell, push, email, digest: digest || { notify_favorites: true, notify_comments: true, notify_downloads: true, digest_enabled: true } })
    }).catch(() => { if (!gone) setFailed(true) })
    refresh().catch(() => {})
    return () => { gone = true }
  }, [user.id, refresh])

  const isOn = (way, key) => (way === 'bell' ? prefs.bell.enabled && !!prefs.bell[key] : way === 'push' ? !!prefs.push[key] : key === 'testimonial' ? !!prefs.email[key] : prefs.digest.digest_enabled !== false && !!prefs.digest[key])

  async function change(way, key, on) {
    const before = prefs, part = way === 'email' && DAILY.includes(key) ? 'digest' : way
    // The old page can switch the whole bell or daily email off. Switching one
    // event on then turns that one on, and not all the others with it.
    const patch = { [key]: on }
    if (part === 'bell' && on && !prefs.bell.enabled) { BELL_KEYS.forEach(k => { if (k !== key && prefs.bell[k]) patch[k] = false }); patch.enabled = true }
    if (part === 'digest' && on && prefs.digest.digest_enabled === false) { DAILY.forEach(k => { if (k !== key) patch[k] = false }); patch.digest_enabled = true }
    setPrefs(p => ({ ...p, [part]: { ...p[part], ...patch } }))
    setError('')
    try {
      if (part === 'digest') {
        const { error: err } = await supabase.from('notification_preferences').update({ ...patch, updated_at: new Date().toISOString() }).eq('photographer_id', user.id)
        if (err) throw err
      } else {
        const save = { bell: updateBellNotificationPreference, push: updatePushNotificationPreference, email: updateEmailNotificationPreference }[part]
        for (const [k, v] of Object.entries(patch)) await save(user.id, k, v)
      }
      onSaveState('saved')
    } catch {
      setPrefs(before)
      onSaveState('error')
    }
  }

  async function device(run) {
    setBusy(true)
    setError('')
    try { await run(); await refresh() } catch { setError('That didn’t work. Try again.') } finally { setBusy(false) }
  }
  const pushHere = on => device(async () => {
    if (!on) return unsubscribeThisDevice(user.id)
    const r = await subscribe(user.id, import.meta.env.VITE_VAPID_PUBLIC_KEY)
    if (!r.ok && r.reason === 'service-worker-unavailable') throw new Error(r.reason)
    return undefined
  })

  if (failed) return <p role="alert" className="text-sm" style={{ color: 'var(--danger)' }}>Your notification settings couldn&rsquo;t be loaded. Check your connection and reload the page.</p>
  if (!prefs) return null

  const blocked = supported && permissionState() === 'denied', here = !!endpoint, others = devices.filter(d => d.endpoint !== endpoint)
  const pushText = !supported ? 'This browser can’t show them.' : blocked ? 'Blocked in this browser’s site settings. Allow them there, then reload this page.' : here ? 'Notifications come in even when FinalVault is closed.' : others.length ? 'Off here. Your other devices still get them.' : 'Off, so nothing is sent by push yet.'
  const ways = ([, key, mail]) => [['bell', key, Bell, 'Bell'], ...(key !== 'view' ? [['push', key, Smartphone, 'Push']] : []), ...(mail ? [['email', mail, Mail, mail === 'testimonial' ? 'Email' : 'Daily email']] : [])]
  const card = { background: 'var(--surface)', border: '1px solid var(--border)' }

  return (
    <div className="space-y-4" data-testid="notifications-table">
      <section className="rounded-2xl overflow-hidden text-sm" style={{ ...card, color: 'var(--text)' }}>
        <div className="flex items-center gap-4 px-5 py-3.5">
          <span className="flex-1 min-w-0"><b className="block font-semibold">Push on this device</b><span style={gray}>{pushText}</span></span>
          {supported && !blocked && <Toggle checked={here} disabled={busy} onChange={pushHere} testId="push-here" />}
        </div>
        {isIOS() && !isInstalledStandalone() && <p className="px-5 pb-3.5" style={{ ...gray, margin: 0 }}>On an iPhone or iPad, add FinalVault to your Home Screen first.</p>}
        {others.map(d => {
          const Icon = /iPhone|Android|mobile/i.test(d.user_agent || '') ? Smartphone : Laptop
          return (
            <div key={d.id} className="flex items-center gap-3 pl-5 pr-2.5 fv-note-line" style={{ minHeight: 48 }}>
              <Icon size={16} className="shrink-0" style={gray} /><span className="flex-1 min-w-0 truncate">{d.user_agent || 'Another device'}</span>
              <button type="button" aria-label={`Stop push on ${d.user_agent || 'this device'}`} disabled={busy} onClick={() => device(() => removeDeviceById(d.id))} className="w-10 h-10 flex items-center justify-center shrink-0" style={{ ...gray, background: 'none', border: 'none', cursor: 'pointer' }}><X size={16} /></button>
            </div>
          )
        })}
        {error && <p role="alert" className="px-5 pb-3.5" style={{ margin: 0, color: 'var(--danger)' }}>{error}</p>}
      </section>

      <section className="rounded-2xl overflow-hidden text-sm" style={{ ...card, color: 'var(--text)' }}>
        {!phone && (
          <div className="fv-note-row" style={{ paddingTop: 14, paddingBottom: 14 }}>
            <b className="font-semibold">What happens</b>
            {[[Bell, 'Bell', 'In FinalVault'], [Smartphone, 'Push', 'Your devices'], [Mail, 'Email', user.email]].map(([Icon, name, where]) => (
              <span key={name} className="text-center min-w-0"><b className="font-semibold flex items-center justify-center gap-1.5"><Icon size={15} />{name}</b><span className="block text-[13px] truncate" style={gray} title={where}>{where}</span></span>
            ))}
          </div>
        )}
        {GROUPS.map(([group, rows], g) => (
          <div key={group}>
            <h3 className="font-semibold text-sm px-5 pt-3.5 pb-2" style={{ margin: 0, background: 'var(--bg-subtle)', borderTop: g || !phone ? '1px solid var(--border)' : undefined }}>{group}</h3>
            {rows.map(row => (phone ? (
              <div key={row[0]} className="px-5 py-3 fv-note-line">
                <div className="text-base">{row[0]}</div>
                <div className="flex flex-wrap gap-2 mt-2">
                  {ways(row).map(([way, key, Icon, name]) => {
                    const on = isOn(way, key)
                    return <button key={way} type="button" aria-pressed={on} aria-label={`${row[0]}: ${name}`} onClick={() => change(way, key, !on)} className="flex items-center gap-1.5 rounded-lg px-3 text-sm font-medium" style={{ height: 38, border: `1px solid ${on ? 'var(--accent)' : 'var(--border-strong)'}`, background: on ? 'rgba(var(--tint, 99,102,241),0.1)' : 'var(--surface)', color: on ? 'var(--ink-indigo, #4338ca)' : 'var(--text-secondary)' }}><Icon size={15} />{name}</button>
                  })}
                </div>
              </div>
            ) : (
              <div key={row[0]} className="fv-note-row fv-note-line">
                <span>{row[0]}</span>
                {['bell', 'push', 'email'].map(way => {
                  const cell = ways(row).find(w => w[0] === way)
                  return <span key={way} className="flex items-center justify-center gap-2">{cell && <span role="group" aria-label={`${row[0]}: ${cell[3]}`} className="flex items-center gap-2"><Toggle checked={isOn(way, cell[1])} onChange={on => change(way, cell[1], on)} testId={`notify-${way}-${cell[1]}`} />{DAILY.includes(cell[1]) && <span className="text-[13px]" style={gray}>Daily</span>}</span>}</span>
                })}
              </div>
            )))}
          </div>
        ))}
        <p className="text-sm px-5 py-3.5 fv-note-line" style={{ ...gray, margin: 0 }}>The daily email goes to {user.email} at {digestTime()}, only when something happened.</p>
      </section>

      <section className="rounded-2xl overflow-hidden fv-note-first" style={card}>
        <Minutes id="push-minutes" title="Favorites, downloads and shot lists" text="Push waits this long after the last click, so many become one." value={prefs.push.activity_batch_minutes ?? 5} max={1440} onSave={n => change('push', 'activity_batch_minutes', n)} />
        <Minutes id="reply-minutes" title="Your replies to clients" text="Their email waits this long, so several messages become one." value={prefs.email.reply_email_delay_minutes ?? 10} max={120} onSave={n => change('email', 'reply_email_delay_minutes', n)} />
      </section>
    </div>
  )
}
