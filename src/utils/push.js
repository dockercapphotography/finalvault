import { supabase } from '../supabaseClient.js'

// Converts the VAPID public key (base64url, as printed by `web-push
// generate-vapid-keys`) into the Uint8Array PushManager.subscribe expects.
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = atob(base64)
  return Uint8Array.from(rawData, char => char.charCodeAt(0))
}

// Human-friendly device label from the user agent, e.g. "Chrome, macOS" or
// "Safari, iOS". Deliberately coarse -- just enough to tell devices apart
// in a list, not a full UA parse.
export function describeDevice() {
  const ua = navigator.userAgent
  let browser = 'Browser'
  if (/Edg\//.test(ua)) browser = 'Edge'
  else if (/Chrome\//.test(ua) && !/Chromium/.test(ua)) browser = 'Chrome'
  else if (/Firefox\//.test(ua)) browser = 'Firefox'
  else if (/Safari\//.test(ua)) browser = 'Safari'

  let os = ''
  if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS'
  else if (/Mac OS X/.test(ua)) os = 'macOS'
  else if (/Android/.test(ua)) os = 'Android'
  else if (/Windows/.test(ua)) os = 'Windows'
  else if (/Linux/.test(ua)) os = 'Linux'

  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true

  if (isStandalone) return `${os || browser} — installed app`
  return os ? `${browser}, ${os}` : browser
}

// iOS only receives push when installed to the home screen (iOS 16.4+).
// A plain Safari tab -- even left open -- cannot receive push, full stop.
export function isIOS() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent)
}

export function isInstalledStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true
}

export function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

// navigator.serviceWorker.ready never resolves at all if registration
// itself failed -- a browser extension blocking it, a corporate policy, a
// transient browser bug, anything -- and without a bound on the wait, that
// silently and permanently hides this entire feature with no error shown
// to the user (found via a stuck Playwright run: registration failing in
// dev mode left every caller of .ready hanging forever).
async function serviceWorkerReady(timeoutMs = 2000) {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise(resolve => setTimeout(() => resolve(null), timeoutMs)),
  ])
}

// Current permission state: 'default' | 'granted' | 'denied'
export function permissionState() {
  if (!('Notification' in window)) return 'unsupported'
  return Notification.permission
}

export async function getSubscriptions(photographerId) {
  const { data, error } = await supabase
    .from('push_subscriptions')
    .select('id, endpoint, user_agent, created_at')
    .eq('photographer_id', photographerId)
    .order('created_at', { ascending: true })
  if (error) throw error
  return data
}

// Returns the endpoint of this device's current subscription, if any --
// used to highlight "this device" in the list without a server round trip.
export async function getThisDeviceEndpoint() {
  if (!pushSupported()) return null
  const reg = await serviceWorkerReady()
  if (!reg) return null
  const sub = await reg.pushManager.getSubscription()
  return sub?.endpoint || null
}

export async function subscribe(photographerId, vapidPublicKey) {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    return { ok: false, reason: permission }
  }

  const reg = await serviceWorkerReady()
  if (!reg) {
    return { ok: false, reason: 'service-worker-unavailable' }
  }
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
  })

  const json = sub.toJSON()
  const { error } = await supabase.from('push_subscriptions').insert({
    photographer_id: photographerId,
    endpoint: json.endpoint,
    p256dh: json.keys.p256dh,
    auth: json.keys.auth,
    user_agent: describeDevice(),
  })
  if (error) {
    // Roll back the browser-side subscription if we couldn't store it --
    // otherwise the device thinks it's subscribed but no push will ever
    // arrive, and toggling doesn't fix it since PushManager.subscribe()
    // returns the same existing subscription on re-call.
    await sub.unsubscribe().catch(() => {})
    throw error
  }

  return { ok: true }
}

// Unsubscribes this device specifically (used by the toggle).
export async function unsubscribeThisDevice(photographerId) {
  if (!pushSupported()) return
  const reg = await serviceWorkerReady()
  if (!reg) return
  const sub = await reg.pushManager.getSubscription()
  if (!sub) return
  const endpoint = sub.endpoint
  await sub.unsubscribe()
  await supabase.from('push_subscriptions').delete().eq('photographer_id', photographerId).eq('endpoint', endpoint)
}

const PUSH_PREFERENCE_DEFAULTS = {
  claim: true,
  contract_signed: true,
  questionnaire_response: true,
  inquiry: true,
  testimonial: true,
  shot_list: true,
  messages: true,
  orders: true,
  comment: false,
  favorite: false,
  download: false,
  activity_batch_minutes: 5,
}

export async function getPushNotificationPreferences(photographerId) {
  const { data, error } = await supabase
    .from('push_notification_preferences')
    .select('claim, contract_signed, questionnaire_response, inquiry, testimonial, shot_list, messages, orders, comment, favorite, download, activity_batch_minutes')
    .eq('photographer_id', photographerId)
    .maybeSingle()
  if (error) throw error
  return { ...PUSH_PREFERENCE_DEFAULTS, ...(data || {}) }
}

// Upserts a single preference. onConflict targets the primary key
// directly, since a photographer's row may not exist yet (created
// lazily on their first change away from the defaults).
export async function updatePushNotificationPreference(photographerId, key, value) {
  const { error } = await supabase
    .from('push_notification_preferences')
    .upsert({ photographer_id: photographerId, [key]: value, updated_at: new Date().toISOString() }, { onConflict: 'photographer_id' })
  if (error) throw error
}

// bell_notification_preferences is a separate table from
// push_notification_preferences -- controls what appears in the bell
// dropdown itself, independent of whether it also sends a push. All
// default true: the bell shows every event type unconditionally
// today, so a missing row should behave like "show everything", not
// "hide everything".
const BELL_PREFERENCE_DEFAULTS = {
  enabled: true,
  claim: true,
  contract_signed: true,
  questionnaire_response: true,
  inquiry: true,
  testimonial: true,
  shot_list: true,
  messages: true,
  orders: true,
  view: true,
  favorite: true,
  comment: true,
  download: true,
  visible_since: {},
}

export async function getBellNotificationPreferences(photographerId) {
  const { data, error } = await supabase
    .from('bell_notification_preferences')
    .select('enabled, claim, contract_signed, questionnaire_response, inquiry, testimonial, shot_list, messages, orders, view, favorite, comment, download, visible_since')
    .eq('photographer_id', photographerId)
    .maybeSingle()
  if (error) throw error
  return { ...BELL_PREFERENCE_DEFAULTS, ...(data || {}) }
}

// Turning a preference on records the current moment in
// visible_since[key] -- NotificationBell.jsx uses this to only show
// events from this point forward, not the backlog that accumulated
// while it was off. Without this, re-enabling a long-off toggle would
// suddenly flood the bell with everything that happened in the
// meantime.
export async function updateBellNotificationPreference(photographerId, key, value) {
  const patch = { photographer_id: photographerId, [key]: value, updated_at: new Date().toISOString() }

  if (value === true) {
    const { data: existing } = await supabase
      .from('bell_notification_preferences')
      .select('visible_since')
      .eq('photographer_id', photographerId)
      .maybeSingle()
    patch.visible_since = { ...(existing?.visible_since || {}), [key]: new Date().toISOString() }
  }

  const { error } = await supabase
    .from('bell_notification_preferences')
    .upsert(patch, { onConflict: 'photographer_id' })
  if (error) throw error
}

// Photographer email preferences (v1.5.17, sql/094). No row = every
// email on, same convention as the bell and push preferences.
export const EMAIL_PREFERENCE_DEFAULTS = {
  testimonial: true,
  reply_email_delay_minutes: 10,
}

export async function getEmailNotificationPreferences(photographerId) {
  const { data, error } = await supabase
    .from('email_notification_preferences')
    .select('testimonial, reply_email_delay_minutes')
    .eq('photographer_id', photographerId)
    .maybeSingle()
  if (error) throw error
  return { ...EMAIL_PREFERENCE_DEFAULTS, ...(data || {}) }
}

export async function updateEmailNotificationPreference(photographerId, key, value) {
  const { error } = await supabase
    .from('email_notification_preferences')
    .upsert({ photographer_id: photographerId, [key]: value, updated_at: new Date().toISOString() }, { onConflict: 'photographer_id' })
  if (error) throw error
}

// Removes a different device's subscription row by id (the ✕ button in the
// device list) -- can't call sub.unsubscribe() on a device that isn't this
// one, so this is just a row delete. The next push to that endpoint will
// 404/410 from the push service regardless; this just cleans it up early.
export async function removeDeviceById(subscriptionId) {
  const { error } = await supabase.from('push_subscriptions').delete().eq('id', subscriptionId)
  if (error) throw error
}
