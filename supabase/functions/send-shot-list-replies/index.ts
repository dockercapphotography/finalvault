// supabase/functions/send-shot-list-replies/index.ts
//
// v1.7.0 step 8b (sql/142): emails clients when the photographer replies
// in a shot list conversation.
//
// POST { shotListId, itemId (null = the whole list), commentIds, viewerIds }
//   Called by flush_shot_list_replies() through pg_net, once the
//   photographer has stopped replying in that conversation for 10 minutes.
//   No user JWT: deployed with --no-verify-jwt, gated by the same
//   X-Activity-Push-Secret as send-activity-push. The function re-checks
//   that the replies are the photographer's, on that list and conversation,
//   and not hidden, and that each person is on the list, commented there
//   and hasn't turned these emails off.
//
// POST ?u={unsubscribe_token}  (no secret)
//   One-click unsubscribe from mail apps (List-Unsubscribe-Post). The link
//   people click goes to the app's /poses/{token}/stop-emails page instead.
//
// One email per person: the replies, an "Open the conversation" button
// (?c={pose id} or ?c=list opens it on the client page), the access code
// when the list has one, and a link to stop these emails. Replies go to
// the photographer. Each email sent is logged in shot_list_email_log
// (kind 'reply').
//
// Deploy: supabase functions deploy send-shot-list-replies --no-verify-jwt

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
      const { data } = await supabase.rpc('stop_shot_list_reply_emails', { p_unsubscribe: unsubscribe })
      return json({ ok: !!data?.ok })
    }

    const secret = req.headers.get('X-Activity-Push-Secret')
    if (!secret || secret !== Deno.env.get('ACTIVITY_PUSH_SECRET')) return json({ error: 'Unauthorized' }, 401)

    const body = await req.json().catch(() => ({}))
    const shotListId = String(body.shotListId || '')
    const itemId = body.itemId ? String(body.itemId) : null
    const commentIds = ids(body.commentIds)
    const viewerIds = ids(body.viewerIds)
    if (!UUID.test(shotListId) || (itemId && !UUID.test(itemId)) || !commentIds.length || !viewerIds.length) {
      return json({ error: 'Missing fields' }, 400)
    }

    const { data: list } = await supabase
      .from('session_shot_lists')
      .select('id, photographer_id, share_token, is_active, require_access_code, access_code, sessions ( name )')
      .eq('id', shotListId)
      .maybeSingle()
    if (!list || !list.is_active) return json({ ok: true, sent: 0, skipped: 'list unavailable' })

    let repliesQuery = supabase
      .from('shot_list_comments')
      .select('id, body, created_at')
      .eq('shot_list_id', list.id)
      .in('id', commentIds)
      .not('photographer_id', 'is', null)
      .is('deleted_at', null)
      .order('created_at')
    repliesQuery = itemId ? repliesQuery.eq('item_id', itemId) : repliesQuery.is('item_id', null)
    const { data: replies } = await repliesQuery
    if (!replies?.length) return json({ ok: true, sent: 0, skipped: 'no replies' })

    // Who commented in this conversation (and is still on the list).
    let commentersQuery = supabase
      .from('shot_list_comments')
      .select('viewer_id')
      .eq('shot_list_id', list.id)
      .in('viewer_id', viewerIds)
      .is('deleted_at', null)
    commentersQuery = itemId ? commentersQuery.eq('item_id', itemId) : commentersQuery.is('item_id', null)
    const { data: commenters } = await commentersQuery
    const commenterIds = [...new Set((commenters || []).map(c => c.viewer_id))]
    if (!commenterIds.length) return json({ ok: true, sent: 0, skipped: 'no commenters' })
    const { data: viewers } = await supabase
      .from('shot_list_viewers')
      .select('id, display_name, email, reply_emails_off, unsubscribe_token')
      .eq('shot_list_id', list.id)
      .in('id', commenterIds)
    // Reserved test domains never get mail (automated tests use them).
    const testDomain = (e: string) => /@(.+\.)?(example\.(com|org|net)|test|invalid|localhost)$/i.test(e)
    const people = (viewers || []).filter(v => !v.reply_emails_off && v.email && EMAIL.test(v.email.trim()) && !testDomain(v.email.trim()))
    if (!people.length) return json({ ok: true, sent: 0, skipped: 'nobody to email' })

    // The pose's name ("Your idea" style names for client photos match the client page).
    let poseName: string | null = null
    if (itemId) {
      const { data: item } = await supabase
        .from('shot_list_items')
        .select('source, pose:pose_library_images ( title )')
        .eq('id', itemId)
        .maybeSingle()
      poseName = (item?.pose as { title?: string } | null)?.title || (item?.source === 'client' ? 'a pose idea' : 'a pose')
    }

    const { data: ph } = await supabase
      .from('photographers')
      .select('display_name, business_name, business_email, logo_r2_key, invoice_logo_r2_key, invoice_logo_mode')
      .eq('id', list.photographer_id)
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
      const { data: owner } = await supabase.auth.admin.getUserById(list.photographer_id)
      replyTo = owner?.user?.email || null
    }

    const baseUrl = await getPublicBaseUrl(supabase, list.photographer_id)
    const listUrl = `${baseUrl}/poses/${encodeURIComponent(list.share_token)}`
    const openUrl = `${listUrl}?c=${itemId ? encodeURIComponent(itemId) : 'list'}`
    const code = list.require_access_code && list.access_code ? list.access_code : null
    const sessionName = (list.sessions as { name?: string } | null)?.name || ''
    const where = poseName ? `about ${poseName}` : 'on the shot list'
    const subject = `${business} replied ${where}`.slice(0, 200)

    const fnUrl = `${Deno.env.get('SUPABASE_URL')}/functions/v1/send-shot-list-replies`
    let sent = 0
    for (const person of people) {
      const stopUrl = `${listUrl}/stop-emails?u=${encodeURIComponent(person.unsubscribe_token)}`
      const html = buildHtml({
        business, logoUrl, sessionName, where, openUrl, code, stopUrl,
        firstName: (person.display_name || '').trim().split(/\s+/)[0] || '',
        replies: replies.map(r => r.body),
      })
      const res = await resendFetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: `${safeFromName(business)} <noreply@mail.final-vault.app>`,
          to: [person.email.trim()],
          ...(replyTo ? { reply_to: replyTo } : {}),
          subject,
          html,
          headers: {
            'List-Unsubscribe': `<${fnUrl}?u=${encodeURIComponent(person.unsubscribe_token)}>, <${stopUrl}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          },
        }),
      })
      const resData = await res.json().catch(() => ({}))
      if (!res.ok) { console.error('Resend error for', person.id, resData); continue }
      sent++
      const { error: logError } = await supabase.from('shot_list_email_log').insert({
        shot_list_id: list.id, photographer_id: list.photographer_id, kind: 'reply',
        sent_to: person.email.trim(), subject, resend_id: resData.id ?? null,
      })
      if (logError) console.error('shot_list_email_log insert failed:', logError)
    }
    return json({ ok: true, sent })
  } catch (err) {
    console.error('send-shot-list-replies failed:', err)
    return json({ error: 'Something went wrong sending the emails.' }, 500)
  }
})

function buildHtml({ business, logoUrl, sessionName, where, openUrl, code, stopUrl, firstName, replies }: {
  business: string
  logoUrl: string | null
  sessionName: string
  where: string
  openUrl: string
  code: string | null
  stopUrl: string
  firstName: string
  replies: string[]
}): string {
  const header = logoUrl
    ? `<img src="${safeUrl(logoUrl)}" alt="${escapeHtml(business)}" style="max-height:56px;max-width:240px;height:auto;width:auto;border:0;display:inline-block;">`
    : `<p style="margin:0;color:#111111;font-size:18px;font-weight:700;">${escapeHtml(business)}</p>`
  const title = sessionName ? `Shot list · ${sessionName}` : 'Your shot list'
  const quotes = replies.map(r => `
    <div style="margin:0 0 10px;padding:12px 14px;background:#f5f5ff;border-left:3px solid #6366f1;border-radius:8px;color:#1f2937;font-size:15px;line-height:1.6;white-space:pre-wrap;">${escapeHtml(r)}</div>`).join('')
  const codeLine = code
    ? `<p style="margin:12px 0 0;color:#6b7280;font-size:13px;text-align:center;">Access code: <b style="color:#111111;letter-spacing:0.08em;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${escapeHtml(code)}</b></p>`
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
          <p style="margin:0 0 16px;color:#374151;font-size:15px;line-height:1.7;">${firstName ? `Hi ${escapeHtml(firstName)},` : 'Hi,'} ${escapeHtml(business)} replied ${escapeHtml(where)}:</p>
          ${quotes}
        </td></tr>
        <tr><td style="padding:12px 40px 24px;">
          <a href="${safeUrl(openUrl)}" style="display:block;background:#6366f1;color:#ffffff;border-radius:10px;padding:14px 20px;font-size:15px;font-weight:600;text-decoration:none;text-align:center;">Open the conversation</a>
          ${codeLine}
        </td></tr>
        <tr><td style="padding:18px 40px;border-top:1px solid #f0f0f0;text-align:center;">
          <p style="margin:0;color:#9ca3af;font-size:12px;">You're getting this because you commented on this shot list. <a href="${safeUrl(stopUrl)}" style="color:#9ca3af;">Stop these emails</a></p>
          <p style="margin:6px 0 0;color:#c4c4c8;font-size:11px;">Sent via FinalVault</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`
}
