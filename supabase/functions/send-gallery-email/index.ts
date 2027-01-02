import { createClient } from 'npm:@supabase/supabase-js@2.118.0'
import { safeFromName } from '../_shared/escapeHtml.ts'
import { buildEmailHtml, renderMarkdownEmail, substituteVariables } from '../_shared/galleryEmail.ts'
import { getPublicBaseUrl } from '../_shared/getPublicBaseUrl.ts'
import { resendFetch } from '../_shared/mailGuard.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const DEFAULT_TEMPLATES = [
  {
    name: 'Preview Delivery',
    subject: 'Your preview gallery is ready — {{gallery_name}}',
    body: `I've put together a selection of my favorites from our session for you to look through. Take your time browsing and use the heart icon to mark the images you love most — your favorites help me prioritize as I work through the rest of your gallery.`,
  },
  {
    name: 'Final Delivery',
    subject: 'Your photos are ready — {{gallery_name}}',
    body: `Your final gallery is ready. It has been a pleasure working with you and I hope these images bring back all the best memories from our session. You can download your images directly from the gallery.`,
  },
  {
    name: 'Large Group / Event',
    subject: 'Your photos from {{gallery_name}} are available',
    body: `Thank you for being part of {{gallery_name}}. Your photos are now available to view and download. If you have any trouble accessing your images, feel free to reach out.`,
  },
  {
    name: 'Follow-up / Reminder',
    subject: 'Reminder — your gallery is waiting',
    body: `Just a friendly reminder that your gallery is still up and ready for you. Your gallery expires on {{expiry_date}}, so please make sure you have downloaded everything you want to keep before then. Let me know if you have any trouble getting in.`,
  },
  {
    name: 'Gallery Expiring Soon',
    subject: 'Your gallery expires soon — {{gallery_name}}',
    body: `I wanted to give you a heads up that your gallery expires on {{expiry_date}}. Please make sure you have downloaded all the images you want to keep before it is taken down. If you need a little more time, just reach out and I will see what I can do.`,
  },
  {
    name: 'Thank You',
    subject: 'Thank you, {{client_name}}',
    body: `I just wanted to take a moment to say thank you for choosing {{business_name}}. It was a genuine pleasure working with you and I am so excited to share the results. I am hard at work on your images and will be in touch as soon as your gallery is ready. Do not hesitate to reach out if you have any questions.`,
  },
]

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { galleryId, recipients, subject, message, includePassword, includePin, includeExpiry, seedTemplates } = await req.json()

    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    )

    const { data: { user } } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''))
    if (!user) return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })

    // Seed default templates if requested — only runs once per photographer
    if (seedTemplates) {
      const { data: photog } = await supabase
        .from('photographers')
        .select('templates_seeded')
        .eq('id', user.id)
        .single()

      if (photog?.templates_seeded) {
        return new Response(JSON.stringify({ ok: true, inserted: 0, skipped: true }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        })
      }

      await supabase.from('email_templates').insert(
        DEFAULT_TEMPLATES.map(t => ({ ...t, photographer_id: user.id }))
      )

      await supabase
        .from('photographers')
        .update({ templates_seeded: true })
        .eq('id', user.id)

      return new Response(JSON.stringify({ ok: true, inserted: DEFAULT_TEMPLATES.length }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    if (!galleryId || !recipients?.length) {
      return new Response(JSON.stringify({ error: 'Missing galleryId or recipients' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    const { data: gallery } = await supabase
      .from('galleries')
      .select('id, title, client_name, event_name, event_date, share_token, require_password, plain_password, require_download_pin, plain_download_pin, photographer_id, cover_r2_key, cover_image_id, expires_at')
      .eq('id', galleryId)
      .eq('photographer_id', user.id)
      .single()

    if (!gallery) return new Response(JSON.stringify({ error: 'Gallery not found' }), {
      status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })

    const { data: photographer } = await supabase
      .from('photographers')
      .select('display_name, business_name, social_links, payment_links, logo_r2_key')
      .eq('id', user.id)
      .single()

    // Resolve cover image URL
    const workerUrl = Deno.env.get('R2_WORKER_URL') || 'https://finalvault-worker.sitranephotography.workers.dev'
    let coverImageUrl: string | null = null
    if (gallery.cover_r2_key) {
      coverImageUrl = `${workerUrl}/preview/${encodeURIComponent(gallery.cover_r2_key)}?share_token=${gallery.share_token}`
    } else if (gallery.cover_image_id) {
      const { data: coverImg } = await supabase
        .from('gallery_images')
        .select('preview_r2_key')
        .eq('id', gallery.cover_image_id)
        .single()
      if (coverImg?.preview_r2_key) {
        coverImageUrl = `${workerUrl}/preview/${encodeURIComponent(coverImg.preview_r2_key)}?share_token=${gallery.share_token}`
      }
    }

    const senderName = photographer?.business_name || photographer?.display_name || 'Your Photographer'
    const logoUrl = photographer?.logo_r2_key
      ? `${workerUrl}/logo/${encodeURIComponent(photographer.logo_r2_key)}`
      : null
    const galleryUrl = `${await getPublicBaseUrl(supabase, gallery.photographer_id)}/g/${gallery.share_token}`

    const expiryDateStr = gallery.expires_at
      ? new Date(gallery.expires_at).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
      : ''

    const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')!
    const results = []

    // Resend enforces a hard 5 requests/second window with no burst allowance and
    // previously we had no retry — anything past the 5th email in a batch would
    // silently fail with a 429. We throttle to roughly 3/sec (well under the limit)
    // and retry once on 429 to absorb any window-edge timing issues.
    async function sendWithRetry(body: Record<string, unknown>, attempt = 0): Promise<{ res: Response; data: any }> {
      const res = await resendFetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      })
      const data = await res.json()
      if (res.status === 429 && attempt < 2) {
        const retryAfter = Number(res.headers.get('retry-after')) || 1
        await new Promise(r => setTimeout(r, (retryAfter + 0.5) * 1000))
        return sendWithRetry(body, attempt + 1)
      }
      return { res, data }
    }

    for (let i = 0; i < recipients.length; i++) {
      const recipient = recipients[i]
      // Stay under Resend's 5 req/sec limit — wait ~350ms between sends after the first.
      if (i > 0) await new Promise(r => setTimeout(r, 350))
      const email = typeof recipient === 'string' ? recipient : recipient.email
      const name = typeof recipient === 'object' ? recipient.name : null
      const clientName = name || gallery.client_name || 'there'

      const vars: Record<string, string> = {
        gallery_name: gallery.title,
        client_name: clientName,
        event_date: gallery.event_date
          ? new Date(gallery.event_date).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
          : '',
        my_name: photographer?.display_name || senderName,
        business_name: photographer?.business_name || senderName,
        gallery_url: galleryUrl,
        event_name: gallery.event_name || '',
        password: (includePassword && gallery.plain_password) ? gallery.plain_password : '',
        download_pin: (includePin && gallery.plain_download_pin) ? gallery.plain_download_pin : '',
        expiry_date: expiryDateStr,
      }

      const finalSubject = substituteVariables(subject || `Your gallery is ready — ${gallery.title}`, vars)
      const finalMessage = substituteVariables(message || '', vars)

      const html = buildEmailHtml({
        senderName,
        logoUrl,
        galleryTitle: gallery.title,
        clientName,
        eventName: gallery.event_name || '',
        eventDate: gallery.event_date
          ? new Date(gallery.event_date).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
          : '',
        galleryUrl,
        coverImageUrl,
        password: includePassword && gallery.require_password ? gallery.plain_password : null,
        downloadPin: includePin && gallery.require_download_pin ? gallery.plain_download_pin : null,
        expiryDate: includeExpiry && expiryDateStr ? expiryDateStr : null,
        customMessage: finalMessage ? renderMarkdownEmail(finalMessage) : null,
        socialLinks: photographer?.social_links || {},
        paymentLinks: photographer?.payment_links || {},
      })

      const { res, data } = await sendWithRetry({
        from: `${safeFromName(senderName)} <noreply@mail.final-vault.app>`,
        to: [email],
        subject: finalSubject,
        html,
      })

      results.push({ email, ok: res.ok, id: data.id, error: data.message })
    }

    return new Response(JSON.stringify({ ok: true, results }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })

  } catch (err) {
    console.error(err)
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }
})
