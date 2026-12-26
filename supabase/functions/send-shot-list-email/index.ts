// supabase/functions/send-shot-list-email/index.ts
//
// v1.7.0 step 8: emails a session's shot list to the people on the shoot.
//
// POST { shotListId, to: string[], subject, message, includeCode? }
//   Authorization: the photographer's access token. The list must be theirs
//   and its link must be on.
//
// subject/message arrive with the client, session and studio variables
// already filled in by the Send dialog. {{shot_list_url}} and
// {{access_code}} are filled in here, from the list itself. Every email also
// gets an "Open the shot list" button and, when the list needs one and
// includeCode isn't false (the dialog's "Include in email" box), the access
// code under it.
//
// A list that holds locked poses (v1.7.1 item 6) can only be emailed with a
// valid pose unlock: the app sends it in the x-pose-unlock header.
//
// Each address gets its own email (so a group doesn't see each other's
// addresses), up to 20 per send. Replies go to the photographer's business
// email (or their login email). Each email that goes out is recorded in
// shot_list_email_log (sql/140).
//
// Deploy: supabase functions deploy send-shot-list-email

import { createClient } from 'npm:@supabase/supabase-js@2.118.0'
import { escapeHtml, safeUrl, safeFromName } from '../_shared/escapeHtml.ts'
import { getPublicBaseUrl } from '../_shared/getPublicBaseUrl.ts'
import { renderMessage } from '../_shared/invoiceEmail.ts'
import { resendFetch } from '../_shared/mailGuard.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-pose-unlock',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/
const MAX_RECIPIENTS = 20

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    )

    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
    const { data: { user } } = jwt ? await supabase.auth.getUser(jwt) : { data: { user: null } }
    if (!user) return json({ error: 'Unauthorized' }, 401)

    const body = await req.json().catch(() => ({}))
    const shotListId = body.shotListId
    const to = Array.from(new Set(
      (Array.isArray(body.to) ? body.to : []).map((e: unknown) => String(e || '').trim().toLowerCase()).filter(Boolean),
    )) as string[]
    const subject = String(body.subject || '').replace(/[\r\n]+/g, ' ').trim()
    const message = String(body.message || '')
    const includeCode = body.includeCode !== false

    if (typeof shotListId !== 'string' || !UUID.test(shotListId)) return json({ error: 'Missing shotListId' }, 400)
    if (to.length === 0) return json({ error: 'Add at least one email address.' }, 400)
    if (to.length > MAX_RECIPIENTS) return json({ error: `Send to ${MAX_RECIPIENTS} addresses or fewer at a time.` }, 400)
    const bad = to.find(e => !EMAIL.test(e) || e.length > 254)
    if (bad) return json({ error: `"${bad}" isn't a valid email address.` }, 400)
    if (!subject) return json({ error: 'Add a subject.' }, 400)
    if (subject.length > 200) return json({ error: 'The subject is too long (200 characters max).' }, 400)
    if (message.length > 10000) return json({ error: 'The message is too long.' }, 400)

    const { data: list } = await supabase
      .from('session_shot_lists')
      .select('id, share_token, is_active, require_access_code, access_code, sessions ( name )')
      .eq('id', shotListId)
      .eq('photographer_id', user.id)
      .maybeSingle()
    if (!list) return json({ error: 'Shot list not found' }, 404)
    if (!list.is_active) return json({ error: 'Turn the shot list link on before emailing it.' }, 409)

    const { data: hasLocked } = await supabase.rpc('fv_list_has_locked_poses', { p_list: list.id })
    if (hasLocked) {
      const { data: unlocked } = await supabase.rpc('fv_unlock_ok', {
        p_photographer: user.id, p_token: req.headers.get('x-pose-unlock') || '',
      })
      if (!unlocked) return json({ error: 'This shot list uses locked poses. Enter your pose PIN to email it.', locked: true }, 403)
    }

    const { data: ph } = await supabase
      .from('photographers')
      .select('display_name, business_name, business_email, logo_r2_key, invoice_logo_r2_key, invoice_logo_mode')
      .eq('id', user.id)
      .single()
    const business = ph?.business_name || ph?.display_name || 'Your photographer'
    const workerUrl = Deno.env.get('R2_WORKER_URL') || 'https://finalvault-worker.sitranephotography.workers.dev'
    // Same choice as invoice emails (a white header): the light-background
    // invoice logo, else the main logo, unless logos are turned off.
    const logoKey = ph?.invoice_logo_mode === 'none' ? null
      : ph?.invoice_logo_mode === 'main' ? (ph?.logo_r2_key || null)
      : (ph?.invoice_logo_r2_key || ph?.logo_r2_key || null)
    const logoUrl = logoKey ? `${workerUrl}/logo/${encodeURIComponent(logoKey)}` : null

    const baseUrl = await getPublicBaseUrl(supabase, user.id)
    const url = `${baseUrl}/poses/${encodeURIComponent(list.share_token)}`
    const code = list.require_access_code && list.access_code ? list.access_code : null
    const fill = (s: string) => s
      .replace(/\{\{shot_list_url\}\}/g, url)
      .replace(/\{\{access_code\}\}/g, code || '')
    // {{access_code}} typed into the message is always filled; the box is optional.
    const boxCode = includeCode ? code : null
    const finalSubject = fill(subject)
    const html = buildHtml({
      business, logoUrl, url, code: boxCode,
      sessionName: (list.sessions as { name?: string } | null)?.name || '',
      message: fill(message),
    })

    const replyTo = (ph?.business_email && EMAIL.test(ph.business_email)) ? ph.business_email : user.email
    const sent: string[] = []
    const failed: string[] = []
    for (const address of to) {
      const res = await resendFetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: `${safeFromName(business)} <noreply@mail.final-vault.app>`,
          to: [address],
          ...(replyTo ? { reply_to: replyTo } : {}),
          subject: finalSubject,
          html,
        }),
      })
      const resData = await res.json().catch(() => ({}))
      if (!res.ok) {
        console.error('Resend error for', address, resData)
        failed.push(address)
        continue
      }
      sent.push(address)
      const { error: logError } = await supabase.from('shot_list_email_log').insert({
        shot_list_id: list.id,
        photographer_id: user.id,
        sent_to: address,
        subject: finalSubject,
        resend_id: resData.id ?? null,
      })
      if (logError) console.error('shot_list_email_log insert failed:', logError)
    }

    if (sent.length === 0) return json({ error: "The email couldn't be sent. Try again in a moment.", failed }, 502)
    return json({ ok: true, sent, failed })
  } catch (err) {
    console.error('send-shot-list-email failed:', err)
    return json({ error: 'Something went wrong sending the email.' }, 500)
  }
})

function buildHtml({ business, logoUrl, url, code, sessionName, message }: {
  business: string
  logoUrl: string | null
  url: string
  code: string | null
  sessionName: string
  message: string
}): string {
  const header = logoUrl
    ? `<img src="${safeUrl(logoUrl)}" alt="${escapeHtml(business)}" style="max-height:56px;max-width:240px;height:auto;width:auto;border:0;display:inline-block;">`
    : `<p style="margin:0;color:#111111;font-size:18px;font-weight:700;">${escapeHtml(business)}</p>`
  const title = sessionName ? `Shot list · ${sessionName}` : 'Your shot list'
  const codeBox = code
    ? `<tr><td style="padding:0 40px 8px;">
        <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;padding:14px 16px;text-align:center;">
          <p style="margin:0;color:#6b7280;font-size:13px;">You'll be asked for this access code</p>
          <p style="margin:6px 0 0;color:#111111;font-size:22px;font-weight:700;letter-spacing:0.12em;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${escapeHtml(code)}</p>
        </div></td></tr>`
    : ''

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:40px 16px;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;max-width:560px;width:100%;">
        <tr><td style="padding:28px 40px 20px;text-align:center;border-bottom:1px solid #f0f0f0;">${header}</td></tr>
        <tr><td style="padding:32px 40px 8px;">
          <p style="margin:0 0 16px;color:#6366f1;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;">${escapeHtml(title)}</p>
          ${renderMessage(message)}
        </td></tr>
        <tr><td style="padding:8px 40px 16px;">
          <a href="${safeUrl(url)}" style="display:block;background:#6366f1;color:#ffffff;border-radius:10px;padding:14px 20px;font-size:15px;font-weight:600;text-decoration:none;text-align:center;">Open the shot list</a>
        </td></tr>
        ${codeBox}
        <tr><td style="padding:8px 40px 24px;">
          <p style="margin:0;color:#9ca3af;font-size:13px;line-height:1.6;">Or copy this link: <a href="${safeUrl(url)}" style="color:#6366f1;text-decoration:none;word-break:break-all;">${escapeHtml(url)}</a></p>
        </td></tr>
        <tr><td style="padding:18px 40px;border-top:1px solid #f0f0f0;text-align:center;">
          <p style="margin:0;color:#9ca3af;font-size:12px;">Questions? Just reply to this email to reach ${escapeHtml(business)}.</p>
          <p style="margin:6px 0 0;color:#c4c4c8;font-size:11px;">Sent via FinalVault</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`
}
