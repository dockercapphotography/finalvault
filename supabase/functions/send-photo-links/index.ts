// Emails people the link to their own photos in a shared gallery (sql/198).
//
// Body: { galleryId, people, again?, test?, expiry? }
//   people  photo_people ids, at most BATCH; the page sends the next ones after
//   again   also the ones who already got theirs
//   expiry  say until when the gallery is online
//   test    one example to the photographer's own address; nothing is marked as sent
//
// Answers { results, stopped }. Someone who is being written to by another
// window, or has no photos, is left out. stopped: 'limit' when the day's emails
// are used up; whoever is left gets theirs next time.

// Deploy: supabase functions deploy send-photo-links

import { createClient } from 'npm:@supabase/supabase-js@2.118.0'
import { safeFromName } from '../_shared/escapeHtml.ts'
import { buildEmailHtml, renderMarkdownEmail, substituteVariables } from '../_shared/galleryEmail.ts'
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

    const { galleryId, people, again = false, test = false, expiry = false } = await req.json()
    const { data: delivery } = await supabase
      .from('photo_deliveries')
      .select('subject, message, galleries(title, event_name, event_date, is_active, expires_at)')
      .eq('gallery_id', galleryId).eq('photographer_id', user.id).maybeSingle()
    if (!delivery) return answer({ error: 'Gallery not found' }, 404)
    const gallery = (Array.isArray(delivery.galleries) ? delivery.galleries[0] : delivery.galleries) as { title: string; event_name: string | null; event_date: string | null; is_active: boolean; expires_at: string | null }
    if (!gallery?.is_active || (gallery.expires_at && new Date(gallery.expires_at) < new Date())) return answer({ error: 'closed' }, 409)

    const { data: studio } = await supabase.from('photographers').select('display_name, business_name, logo_r2_key, social_links, payment_links').eq('id', user.id).single()
    const sender = studio?.business_name || studio?.display_name || 'Your Photographer'
    const workerUrl = Deno.env.get('R2_WORKER_URL') || 'https://finalvault-worker.sitranephotography.workers.dev'
    const logo = studio?.logo_r2_key ? `${workerUrl}/logo/${encodeURIComponent(studio.logo_r2_key)}` : null
    const base = await getPublicBaseUrl(supabase, user.id)
    const subject = delivery.subject?.trim() || 'Your photos from {{gallery_name}} are ready'
    const day = (d: string | null, utc = false) => d ? new Date(d).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', ...(utc && { timeZone: 'UTC' }) }) : ''

    const send = async (to: string, p: Person, prefix = '') => {
      const n = p.previews.length, link = `${base}/photos/${p.token}`
      const vars: Record<string, string> = {
        gallery_name: gallery.title, client_name: p.name.trim().split(/\s+/)[0] || 'there', gallery_url: link,
        event_name: gallery.event_name || '', event_date: day(gallery.event_date, true), expiry_date: day(gallery.expires_at),
        my_name: studio?.display_name || sender, business_name: sender, password: '', download_pin: '',
      }
      const keys = p.previews.slice(0, 3)
      const { data: sizes } = await supabase.from('gallery_images').select('preview_r2_key, width, height').eq('gallery_id', galleryId).in('preview_r2_key', keys)
      const photos = keys.map(key => {
        const size = sizes?.find(s => s.preview_r2_key === key)
        return { src: `${workerUrl}/preview/${encodeURIComponent(key)}?person=${p.token}`, ratio: size?.width && size?.height ? size.width / size.height : 2 / 3 }
      })
      const title = prefix + substituteVariables(subject, vars), message = substituteVariables(delivery.message || '', vars).trim()
      const body = JSON.stringify({
        from: `${safeFromName(sender)} <noreply@mail.final-vault.app>`, to: [to], subject: title,
        html: buildEmailHtml({
          senderName: sender, logoUrl: logo, galleryTitle: gallery.title, clientName: vars.client_name, eventName: vars.event_name, eventDate: vars.event_date,
          galleryUrl: link, coverImageUrl: null, password: null, downloadPin: null, expiryDate: expiry ? vars.expiry_date || null : null,
          customMessage: message ? renderMarkdownEmail(message) : null, socialLinks: studio?.social_links || {}, paymentLinks: studio?.payment_links || {},
          photos,
          button: `View your ${n === 1 ? 'photo' : `${n} photos`}`, note: 'This link is only for you. Anyone who has it can download your photos.',
        }),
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
      const r = await send(user.email!, example, 'Test: ')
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
      try { r = await send(p.email, p) } catch { r = { ok: false, error: 'Could not be sent' } }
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
