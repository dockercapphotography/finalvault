// supabase/functions/send-message-replies/index.ts
//
// v1.7.2 (sql/162): emails a client when the studio has replied to them in
// Messages and they haven't read it.
//
// POST { conversationId, messageIds }
//   Called by flush_message_replies() through pg_net, once the studio has
//   stopped replying in that conversation for 10 minutes. No user JWT:
//   deployed with --no-verify-jwt, gated by the same X-Activity-Push-Secret
//   as send-activity-push. The function re-checks that the messages are the
//   studio's, in that conversation and not hidden, and that the conversation
//   is a portal chat whose client has an email and hasn't turned these emails
//   off.
//
// POST ?u={unsubscribe_token}  (no secret)
//   One-click unsubscribe from mail apps (List-Unsubscribe-Post). The link
//   people click goes to the app's /stop-message-emails page instead.
//
// One email: the replies, an "Open the conversation" button to the client's
// portal chat, and a link to stop these emails. Replies go to the studio.
//
// Deploy: supabase functions deploy send-message-replies --no-verify-jwt

import { createClient } from 'npm:@supabase/supabase-js@2.118.0'
import { escapeHtml, safeUrl, safeFromName } from '../_shared/escapeHtml.ts'
import { getPublicBaseUrl } from '../_shared/getPublicBaseUrl.ts'
import { resendFetch } from '../_shared/mailGuard.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-activity-push-secret',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/
const ids = (v: unknown) => (Array.isArray(v) ? v : []).map(String).filter(s => UUID.test(s)).slice(0, 50)

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  try {
    // One-click unsubscribe (mail apps POST to the List-Unsubscribe URL).
    const unsubscribe = new URL(req.url).searchParams.get('u')
    if (unsubscribe) {
      const { data } = await supabase.rpc('stop_message_reply_emails', { p_unsubscribe: unsubscribe })
      return json({ ok: !!data?.ok })
    }

    const secret = req.headers.get('X-Activity-Push-Secret')
    if (!secret || secret !== Deno.env.get('ACTIVITY_PUSH_SECRET')) return json({ error: 'Unauthorized' }, 401)

    const body = await req.json().catch(() => ({}))
    const conversationId = String(body.conversationId || '')
    const messageIds = ids(body.messageIds)
    if (!UUID.test(conversationId) || !messageIds.length) return json({ error: 'Missing fields' }, 400)

    const { data: conv } = await supabase
      .from('conversations')
      .select('id, photographer_id, source, session_id, client_emails_off, unsubscribe_token, client:clients ( first_name, email, portal_token ), session:sessions ( name )')
      .eq('id', conversationId)
      .maybeSingle()
    if (!conv || conv.source !== 'portal' || conv.client_emails_off) return json({ ok: true, sent: 0, skipped: 'not emailable' })
    const client = conv.client as { first_name?: string; email?: string; portal_token?: string } | null
    const email = (client?.email || '').trim()
    if (!client?.portal_token || !EMAIL.test(email)) return json({ ok: true, sent: 0, skipped: 'no client email' })

    const { data: replies } = await supabase
      .from('messages')
      .select('id, body, created_at')
      .eq('conversation_id', conv.id)
      .in('id', messageIds)
      .eq('from_photographer', true)
      .is('deleted_at', null)
      .order('created_at')
    if (!replies?.length) return json({ ok: true, sent: 0, skipped: 'no replies' })

    const { data: ph } = await supabase
      .from('photographers')
      .select('display_name, business_name, business_email, logo_r2_key, invoice_logo_r2_key, invoice_logo_mode')
      .eq('id', conv.photographer_id)
      .single()
    const business = ph?.business_name || ph?.display_name || 'Your photographer'
    const workerUrl = Deno.env.get('R2_WORKER_URL') || 'https://finalvault-worker.sitranephotography.workers.dev'
    // Same logo choice as the invoice and shot list emails (white header).
    const logoKey = ph?.invoice_logo_mode === 'none' ? null
      : ph?.invoice_logo_mode === 'main' ? (ph?.logo_r2_key || null)
      : (ph?.invoice_logo_r2_key || ph?.logo_r2_key || null)
    const logoUrl = logoKey ? `${workerUrl}/logo/${encodeURIComponent(logoKey)}` : null
    let replyTo: string | null = ph?.business_email && EMAIL.test(ph.business_email) ? ph.business_email : null
    if (!replyTo) {
      const { data: owner } = await supabase.auth.admin.getUserById(conv.photographer_id)
      replyTo = owner?.user?.email || null
    }

    const baseUrl = await getPublicBaseUrl(supabase, conv.photographer_id)
    const openUrl = `${baseUrl}/client/${encodeURIComponent(client.portal_token)}/messages/${conv.session_id ? encodeURIComponent(conv.session_id) : 'general'}`
    const stopUrl = `${baseUrl}/stop-message-emails?u=${encodeURIComponent(conv.unsubscribe_token)}`
    const fnUrl = `${Deno.env.get('SUPABASE_URL')}/functions/v1/send-message-replies`
    const sessionName = (conv.session as { name?: string } | null)?.name || ''
    const many = replies.length > 1
    const subject = `${business} replied to your message${many ? 's' : ''}`.slice(0, 200)

    const html = buildHtml({
      business, logoUrl, sessionName, openUrl, stopUrl,
      firstName: (client.first_name || '').trim(),
      replies: replies.map(r => r.body),
    })
    const res = await resendFetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: `${safeFromName(business)} <noreply@mail.final-vault.app>`,
        to: [email],
        ...(replyTo ? { reply_to: replyTo } : {}),
        subject,
        html,
        headers: {
          'List-Unsubscribe': `<${fnUrl}?u=${encodeURIComponent(conv.unsubscribe_token)}>, <${stopUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      }),
    })
    const resData = await res.json().catch(() => ({}))
    if (!res.ok) {
      console.error('Resend error for conversation', conv.id, resData)
      return json({ ok: false, sent: 0 }, 502)
    }
    return json({ ok: true, sent: 1 })
  } catch (err) {
    console.error('send-message-replies failed:', err)
    return json({ error: 'Something went wrong sending the email.' }, 500)
  }
})

function buildHtml({ business, logoUrl, sessionName, openUrl, stopUrl, firstName, replies }: {
  business: string
  logoUrl: string | null
  sessionName: string
  openUrl: string
  stopUrl: string
  firstName: string
  replies: string[]
}): string {
  const header = logoUrl
    ? `<img src="${safeUrl(logoUrl)}" alt="${escapeHtml(business)}" style="max-height:56px;max-width:240px;height:auto;width:auto;border:0;display:inline-block;">`
    : `<p style="margin:0;color:#111111;font-size:18px;font-weight:700;">${escapeHtml(business)}</p>`
  const title = sessionName ? `Messages · ${sessionName}` : 'Messages'
  const quotes = replies.map(r => `
    <div style="margin:0 0 10px;padding:12px 14px;background:#f5f5ff;border-left:3px solid #6366f1;border-radius:8px;color:#1f2937;font-size:15px;line-height:1.6;white-space:pre-wrap;">${escapeHtml(r)}</div>`).join('')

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
          <p style="margin:0 0 16px;color:#374151;font-size:15px;line-height:1.7;">${firstName ? `Hi ${escapeHtml(firstName)},` : 'Hi,'} ${escapeHtml(business)} replied to you:</p>
          ${quotes}
        </td></tr>
        <tr><td style="padding:12px 40px 24px;">
          <a href="${safeUrl(openUrl)}" style="display:block;background:#6366f1;color:#ffffff;border-radius:10px;padding:14px 20px;font-size:15px;font-weight:600;text-decoration:none;text-align:center;">Open the conversation</a>
        </td></tr>
        <tr><td style="padding:18px 40px;border-top:1px solid #f0f0f0;text-align:center;">
          <p style="margin:0 0 10px;color:#6b7280;font-size:13px;line-height:1.5;">You're getting this because you're chatting with ${escapeHtml(business)}.</p>
          <p style="margin:0;font-size:14px;font-weight:600;"><a href="${safeUrl(stopUrl)}" style="color:#4f46e5;text-decoration:underline;">Stop getting these emails</a></p>
          <p style="margin:6px 0 0;color:#c4c4c8;font-size:11px;">Sent via FinalVault</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`
}
