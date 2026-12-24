import { supabase } from '../supabaseClient.js'
import { resolveTemplateVariables } from './crmApi.js'
import { poseUnlockHeaders } from './poseUnlockStore.js'

// Emailing a shot list (v1.7.0 step 8). Schema: sql/140. Sending:
// supabase/functions/send-shot-list-email.
//
// Template CRUD follows reviewApi.js exactly (same trim rules, "(Copy)"
// duplicates, one default switched through an RPC).
//
// The Send dialog fills in the client, session and studio variables;
// {{shot_list_url}} and {{access_code}} are left for the Edge Function,
// which takes them from the list itself.

export const SHOT_LIST_EMAIL_VARIABLES = [
  { tag: '{{client_first_name}}', desc: 'Client first name' },
  { tag: '{{client_name}}',       desc: 'Full client name' },
  { tag: '{{session_name}}',      desc: 'Session name' },
  { tag: '{{session_type}}',      desc: 'Session type' },
  { tag: '{{session_date}}',      desc: 'Session date' },
  { tag: '{{shot_list_url}}',     desc: 'Link to the shot list' },
  { tag: '{{access_code}}',       desc: 'The access code, if the list has one' },
  { tag: '{{studio_name}}',       desc: 'Your business name' },
  { tag: '{{photographer_name}}', desc: 'Your display name' },
]

// Used by the Send dialog when no templates exist yet. Only mentions what
// the list's settings let clients do (a locked list: just a look).
export function builtInShotListEmail(list = {}) {
  const can = list.is_locked ? [] : [
    list.allow_favorites && 'favorite the poses you love',
    list.allow_comments && 'leave a comment if you have ideas',
  ].filter(Boolean)
  const ask = can.length ? ` Have a look, ${can.join(', and ')}.` : ' Have a look before the shoot.'
  const uploads = !list.is_locked && list.allow_uploads ? ' You can add your own reference photos too.' : ''
  return {
    name: 'Default message',
    subject: 'Pick your poses for {{session_name}}',
    body: `Hi {{client_first_name}},\n\nI've put together a shot list for your session.${ask}${uploads}\n\n— {{studio_name}}`,
  }
}

// Fills in everything except {{shot_list_url}} and {{access_code}}:
// resolveTemplateVariables leaves tags it doesn't know as they are, and the
// Edge Function fills those two from the list itself.
export function resolveShotListEmail(text, { photographer, client, session }) {
  return resolveTemplateVariables(text || '', { photographer, client, session })
}

// ── Templates ────────────────────────────────────────────────────────

export async function getShotListEmailTemplates() {
  const { data, error } = await supabase
    .from('shot_list_email_templates')
    .select('*')
    .order('name', { ascending: true })
  if (error) throw error
  return data ?? []
}

export async function createShotListEmailTemplate({ name, subject, body }) {
  const { data: { user } } = await supabase.auth.getUser()
  const { data, error } = await supabase
    .from('shot_list_email_templates')
    .insert({ photographer_id: user.id, name: name.trim(), subject: subject.trim(), body: (body || '').trim() })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function updateShotListEmailTemplate(id, { name, subject, body }) {
  const updates = { updated_at: new Date().toISOString() }
  if (name !== undefined) updates.name = name.trim()
  if (subject !== undefined) updates.subject = subject.trim()
  if (body !== undefined) updates.body = body.trim()
  const { data, error } = await supabase
    .from('shot_list_email_templates')
    .update(updates)
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return data
}

export async function deleteShotListEmailTemplate(id) {
  const { error } = await supabase.from('shot_list_email_templates').delete().eq('id', id)
  if (error) throw error
}

export async function duplicateShotListEmailTemplate(template) {
  const { data: { user } } = await supabase.auth.getUser()
  const { data, error } = await supabase
    .from('shot_list_email_templates')
    .insert({ photographer_id: user.id, name: `${template.name} (Copy)`, subject: template.subject, body: template.body, is_default: false })
    .select()
    .single()
  if (error) throw error
  return data
}

// templateId null clears the default.
export async function setDefaultShotListEmailTemplate(templateId) {
  const { error } = await supabase.rpc('set_default_shot_list_email_template', { p_template_id: templateId })
  if (error) throw error
}

// ── Sending ──────────────────────────────────────────────────────────

// The most recent sends for a list, newest first: [{ sent_to, sent_at }].
export async function getShotListEmailLog(shotListId, limit = 20) {
  const { data, error } = await supabase
    .from('shot_list_email_log')
    .select('sent_to, sent_at')
    .eq('shot_list_id', shotListId)
    .eq('kind', 'list') // reply emails (sql/142) are logged here too
    .order('sent_at', { ascending: false })
    .limit(limit)
  if (error) throw error
  return data ?? []
}

// to: array of addresses. includeCode: add the access code box (when the
// list has a code). Returns { sent: [...], failed: [...] }.
export async function sendShotListEmail({ shotListId, to, subject, message, includeCode = true }) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Your session has expired. Sign in again.')
  const resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-shot-list-email`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
      apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
      ...poseUnlockHeaders(),
    },
    body: JSON.stringify({ shotListId, to, subject, message, includeCode }),
  })
  const result = await resp.json().catch(() => ({}))
  if (!resp.ok || !result.ok) throw new Error(result.error || "The email couldn't be sent.")
  return result
}

// "emma@x.com, jake@y.com; mom@z.com" -> ['emma@x.com', ...], lower-cased, no repeats.
export function parseEmailList(text) {
  return Array.from(new Set(String(text || '').split(/[\s,;]+/).map(s => s.trim().toLowerCase()).filter(Boolean)))
}
export const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/
