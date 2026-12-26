// supabase/functions/send-pose-pin-reset/index.ts
//
// v1.7.1 item 6: "Forgot PIN?" for locked pose folders.
//
// POST (no body)
//   Authorization: the photographer's access token.
//
// Asks the database for a one-time reset link (create_pose_pin_reset, sql/151:
// at most 3 an hour, valid for 1 hour) and emails it to the address that was
// recorded when the PIN was set. The link opens the app's /pose-pin-reset page
// (the token rides in the #fragment, so it stays out of server logs), where the
// signed-in photographer chooses a new PIN. The reply never contains the token.
//
// Deploy: supabase functions deploy send-pose-pin-reset

import { createClient } from 'npm:@supabase/supabase-js@2.118.0'
import { escapeHtml, safeUrl } from '../_shared/escapeHtml.ts'
import { resendFetch } from '../_shared/mailGuard.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

const APP_URL = 'https://final-vault.app'

// "nick@gmail.com" -> "n***@gmail.com"
function maskEmail(email: string): string {
  const [name, domain] = email.split('@')
  if (!domain) return email
  return `${name.slice(0, 1)}***@${domain}`
}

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

    const { data: reset, error: resetError } = await supabase.rpc('create_pose_pin_reset', { p_photographer: user.id })
    if (resetError || !reset) {
      console.error('create_pose_pin_reset failed:', resetError)
      return json({ error: 'Something went wrong. Please try again.' }, 500)
    }
    if (!reset.ok) {
      if (reset.error === 'no_pin') return json({ error: 'No pose PIN has been set yet.' }, 409)
      if (reset.error === 'too_many') return json({ error: 'A reset link was already sent 3 times in the last hour. Check your email, or try again later.' }, 429)
      return json({ error: "There is no email address on file for this PIN, so it can't be reset by email." }, 409)
    }

    const { data: ph } = await supabase
      .from('photographers')
      .select('display_name, business_name')
      .eq('id', user.id)
      .maybeSingle()
    const name = ph?.business_name || ph?.display_name || ''
    const url = `${APP_URL}/pose-pin-reset#t=${reset.token}`

    const res = await resendFetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'FinalVault <noreply@mail.final-vault.app>',
        to: [reset.email],
        subject: 'Reset your pose PIN',
        html: buildHtml({ name, url }),
      }),
    })
    if (!res.ok) {
      console.error('Resend error for pose PIN reset:', await res.json().catch(() => ({})))
      return json({ error: "The email couldn't be sent. Try again in a moment." }, 502)
    }
    return json({ ok: true, email: maskEmail(String(reset.email)) })
  } catch (err) {
    console.error('send-pose-pin-reset failed:', err)
    return json({ error: 'Something went wrong sending the email.' }, 500)
  }
})

function buildHtml({ name, url }: { name: string, url: string }): string {
  const hello = name ? `Hi ${escapeHtml(name)},` : 'Hi,'
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Reset your pose PIN</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:40px 16px;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;max-width:560px;width:100%;">
        <tr><td style="padding:28px 40px 20px;text-align:center;border-bottom:1px solid #f0f0f0;">
          <p style="margin:0;color:#111111;font-size:18px;font-weight:700;">FinalVault</p>
        </td></tr>
        <tr><td style="padding:32px 40px 8px;">
          <p style="margin:0 0 16px;color:#6366f1;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;">Pose PIN</p>
          <p style="margin:0 0 12px;color:#111111;font-size:15px;line-height:1.6;">${hello}</p>
          <p style="margin:0 0 12px;color:#374151;font-size:15px;line-height:1.6;">Someone asked to reset the PIN that protects your locked pose folders. Press the button, sign in if asked, and choose a new 6-digit PIN.</p>
          <p style="margin:0 0 12px;color:#374151;font-size:15px;line-height:1.6;">The link works for 1 hour and can be used once. Your locked poses stay hidden until you unlock them with the new PIN.</p>
        </td></tr>
        <tr><td style="padding:8px 40px 16px;">
          <a href="${safeUrl(url)}" style="display:block;background:#6366f1;color:#ffffff;border-radius:10px;padding:14px 20px;font-size:15px;font-weight:600;text-decoration:none;text-align:center;">Choose a new PIN</a>
        </td></tr>
        <tr><td style="padding:8px 40px 24px;">
          <p style="margin:0;color:#9ca3af;font-size:13px;line-height:1.6;">Or copy this link: <a href="${safeUrl(url)}" style="color:#6366f1;text-decoration:none;word-break:break-all;">${escapeHtml(url)}</a></p>
        </td></tr>
        <tr><td style="padding:18px 40px;border-top:1px solid #f0f0f0;text-align:center;">
          <p style="margin:0;color:#9ca3af;font-size:12px;">Didn't ask for this? You can ignore this email; nothing changes unless the link is used. If it keeps coming, change your password.</p>
          <p style="margin:6px 0 0;color:#c4c4c8;font-size:11px;">Sent via FinalVault</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`
}
