// Emails people the link to their own photos in a shared gallery (sql/198).
//
// Body: { galleryId, people, again?, test? }
//   people  photo_people ids, at most BATCH; the page sends the next ones after
//   again   also the ones who already got theirs
//   test    one example to the photographer's own address; nothing is marked as sent
//
// Answers { results, stopped }. Someone who is being written to by another
// window, or has no photos, is left out. stopped: 'limit' when the day's emails
// are used up; whoever is left gets theirs next time.

// Deploy: supabase functions deploy send-photo-links

import { createClient } from 'npm:@supabase/supabase-js@2.118.0'
import { escapeHtml, safeUrl, safeFromName } from '../_shared/escapeHtml.ts'
import { getPublicBaseUrl } from '../_shared/getPublicBaseUrl.ts'
import { resendFetch } from '../_shared/mailGuard.ts'

const BATCH = 15
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
})
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

type Person = { id: string; name: string; email: string; token: string; previews: string[] }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const auth = req.headers.get('Authorization')
    const { data: { user } } = auth ? await supabase.auth.getUser(auth.replace('Bearer ', '')) : { data: { user: null } }
    if (!user) return answer({ error: 'Unauthorized' }, 401)

    const { galleryId, people, again = false, test = false } = await req.json()
    const { data: delivery } = await supabase
      .from('photo_deliveries')
      .select('subject, message, galleries(title, is_active, expires_at)')
      .eq('gallery_id', galleryId).eq('photographer_id', user.id).maybeSingle()
    if (!delivery) return answer({ error: 'Gallery not found' }, 404)
    const gallery = (Array.isArray(delivery.galleries) ? delivery.galleries[0] : delivery.galleries) as { title: string; is_active: boolean; expires_at: string | null }
    if (!gallery?.is_active || (gallery.expires_at && new Date(gallery.expires_at) < new Date())) return answer({ error: 'closed' }, 409)

    const { data: studio } = await supabase.from('photographers').select('display_name, business_name, logo_r2_key').eq('id', user.id).single()
    const sender = studio?.business_name || studio?.display_name || 'Your Photographer'
    const workerUrl = Deno.env.get('R2_WORKER_URL') || 'https://finalvault-worker.sitranephotography.workers.dev'
    const logo = studio?.logo_r2_key ? `${workerUrl}/logo/${encodeURIComponent(studio.logo_r2_key)}` : null
    const base = await getPublicBaseUrl(supabase, user.id)
    const subject = delivery.subject?.trim() || `Your photos from ${gallery.title} are ready`

    const send = async (to: string, p: Person, title: string) => {
      const body = JSON.stringify({
        from: `${safeFromName(sender)} <noreply@mail.final-vault.app>`, to: [to], subject: title,
        html: emailHtml({ p, sender, logo, link: `${base}/photos/${p.token}`, workerUrl, title, message: delivery.message || '' }),
      })
      for (let attempt = 0; ; attempt++) {
        const res = await resendFetch('https://api.resend.com/emails', {
          method: 'POST', headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' }, body,
        })
        const data = await res.json().catch(() => ({}))
        if (res.ok) return { ok: true }
        if (/quota/i.test(`${data.name} ${data.message}`)) return { ok: false, limit: true }
        if (res.status !== 429 || attempt >= 3) return { ok: false, error: String(data.message || 'Could not be sent').slice(0, 300) }
        await wait(1500) // Resend takes 5 a second
      }
    }

    if (test) {
      const { data: rows } = await supabase
        .from('photo_people').select('id, name, email, token, photo_person_images(gallery_images(preview_r2_key, sort_order, deleted_at))')
        .eq('gallery_id', galleryId).order('created_at').limit(200)
      const all = (rows || []).map(r => ({
        ...r, previews: (r.photo_person_images as any[]).map(x => x.gallery_images).filter(i => i && !i.deleted_at).sort((a, b) => a.sort_order - b.sort_order).map(i => i.preview_r2_key),
      })) as Person[]
      const example = all.find(p => p.previews.length)
      if (!example) return answer({ error: 'nobody' }, 409)
      const r = await send(user.email!, example, `Test: ${subject}`)
      return answer({ results: [{ ok: r.ok, error: r.error }], stopped: r.limit ? 'limit' : null, to: user.email })
    }

    const mark = async (id: string, fields: Record<string, unknown>) => {
      const { error } = await supabase.from('photo_people').update({ sending_at: null, ...fields }).eq('id', id)
      if (error) console.error('Could not mark', id, error.message)
    }

    if (!Array.isArray(people) || !people.length || people.length > BATCH) return answer({ error: 'Choose who to send to' }, 400)
    const { data: claimed, error } = await supabase.rpc('claim_photo_emails', { p_photographer: user.id, p_gallery: galleryId, p_limit: BATCH, p_people: people, p_again: again === true })
    if (error) throw error
    const due = claimed as Person[]
    const results: { id: string; ok: boolean; error?: string }[] = []
    let stopped: string | null = null
    for (const [i, p] of due.entries()) {
      if (stopped) { await mark(p.id, {}); continue } // free again for next time
      if (i) await wait(300)
      let r: { ok: boolean; limit?: boolean; error?: string }
      try { r = await send(p.email, p, subject) } catch { r = { ok: false, error: 'Could not be sent' } }
      if (r.limit) { stopped = 'limit'; await mark(p.id, {}); continue }
      await mark(p.id, r.ok ? { sent_at: new Date().toISOString(), send_error: null } : { send_error: r.error })
      results.push({ id: p.id, ok: r.ok, ...(r.error && { error: r.error }) })
    }
    return answer({ results, stopped })
  } catch (err) {
    console.error(err)
    return answer({ error: 'Internal server error' }, 500)
  }
})

function emailHtml({ p, sender, logo, link, workerUrl, title, message }: {
  p: Person; sender: string; logo: string | null; link: string; workerUrl: string; title: string; message: string
}) {
  const n = p.previews.length
  const first = p.name.trim().split(/\s+/)[0]
  const shown = p.previews.slice(0, 4)
  const href = safeUrl(link)
  const text = (html: string, style = '') => `<p style="margin:0 0 16px;color:#111111;font-size:17px;line-height:1.5;${style}">${html}</p>`
  const thumbs = shown.map(key => `<td width="${Math.floor(100 / shown.length)}%" style="padding:0 3px;"><a href="${href}"><img src="${safeUrl(`${workerUrl}/preview/${encodeURIComponent(key)}?person=${p.token}`)}" alt="Your photo" width="${Math.floor(496 / shown.length) - 6}" style="display:block;width:100%;height:auto;border:0;border-radius:6px;" /></a></td>`).join('')
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 16px;">
    <table width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;">
      <tr><td style="background:#000000;border-radius:8px;padding:24px;text-align:center;">
        ${logo ? `<img src="${safeUrl(logo)}" alt="${escapeHtml(sender)}" height="40" style="display:inline-block;max-width:220px;max-height:40px;border:0;" />` : `<span style="color:#ffffff;font-size:18px;font-weight:700;">${escapeHtml(sender)}</span>`}
      </td></tr>
      <tr><td style="padding:20px 0 24px;"><table ${shown.length < 3 ? `width="${shown.length * 46}%"` : 'width="100%"'} cellpadding="0" cellspacing="0"><tr>${thumbs}</tr></table></td></tr>
      <tr><td>
        ${first ? text(`Hi ${escapeHtml(first)},`) : ''}
        ${message.trim() ? message.trim().split(/\n{2,}/).map(t => text(escapeHtml(t).replace(/\n/g, '<br>'))).join('') : ''}
      </td></tr>
      <tr><td style="padding:8px 0 20px;"><a href="${href}" style="display:block;background:#000000;color:#ffffff;border-radius:8px;padding:17px 24px;text-align:center;font-size:18px;font-weight:700;text-decoration:none;">See your ${n === 1 ? 'photo' : `${n} photos`}</a></td></tr>
      <tr><td>${text('This link is only for you. Anyone who has it can download your photos.', 'color:#4b5563;font-size:14px;')}</td></tr>
    </table>
  </td></tr></table>
</body></html>`
}
