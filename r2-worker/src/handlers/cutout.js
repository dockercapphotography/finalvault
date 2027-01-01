import { verifyJWT } from '../middleware/auth.js'

/**
 * POST /cutout
 * The ad maker sends one photo (the image file itself as the body, already
 * made small by the browser) and gets it back with everything around the
 * person see-through.
 *
 * Cloudflare Images does the work (segment: 'foreground', the BiRefNet model).
 * Nothing is stored here. The photo comes from the signed-in photographer's
 * own browser, so there is no file of anyone else's to protect; signing in is
 * required because every call is counted toward the Images allowance
 * (5,000 a month are free).
 *
 * Needs the "images" binding in wrangler.jsonc.
 */
const MAX_BYTES = 8 * 1024 * 1024

export async function handleCutout(request, env, corsHeaders) {
  const auth = await verifyJWT(request, env)
  if (!auth.valid) return json({ ok: false, error: auth.error }, 401, corsHeaders)
  const { success } = await env.RATE_LIMIT_WATERMARK.limit({ key: `cutout:${auth.userId}` })
  if (!success) return json({ ok: false, error: 'That was a lot of cutouts at once. Wait a minute and try again.' }, 429, corsHeaders)
  if (!/^image\/(jpeg|png|webp)$/.test(request.headers.get('Content-Type') || '')) return json({ ok: false, error: 'Send a JPEG, PNG or WebP image' }, 400, corsHeaders)
  if (Number(request.headers.get('Content-Length')) > MAX_BYTES) return json({ ok: false, error: 'This photo is too large' }, 413, corsHeaders)
  const photo = await request.arrayBuffer()
  if (!photo.byteLength || photo.byteLength > MAX_BYTES) return json({ ok: false, error: photo.byteLength ? 'This photo is too large' : 'No photo was sent' }, photo.byteLength ? 413 : 400, corsHeaders)

  try {
    const result = await env.IMAGES.input(new Blob([photo]).stream())
      .transform({ segment: 'foreground' })
      .output({ format: 'image/webp', quality: 85 })
    const headers = new Headers(corsHeaders)
    headers.set('Content-Type', 'image/webp')
    headers.set('Cache-Control', 'no-store')
    return new Response(result.response().body, { headers })
  } catch (err) {
    console.error('Cutout failed:', err?.code, err?.message)
    return json({ ok: false, error: 'The background couldn’t be removed from this photo' }, 502, corsHeaders)
  }
}

const json = (body, status, corsHeaders) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
