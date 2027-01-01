// Personal links and hidden photos (sql/198) in the worker.
// Run from the repo root:  node --test r2-worker/test/
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { handlePreview } from '../src/handlers/preview.js'
import { handleOriginal } from '../src/handlers/original.js'
import { verifyMicrositeAccess } from '../src/middleware/micrositeAccess.js'
import { _resetPlainCache } from '../src/utils/photoPeople.js'
import { _resetAuthCaches } from '../src/middleware/auth.js'
import { _resetGalleryLockCache } from '../src/utils/galleryLock.js'
import { register } from 'node:module'

// The image library only loads inside Cloudflare; nothing here resizes.
register(`data:text/javascript,${encodeURIComponent(`export async function resolve(s, c, next) {
  return s.startsWith('@cf-wasm/') ? { url: 'data:text/javascript,export const PhotonImage=0,resize=0,watermark=0,SamplingFilter=0', shortCircuit: true } : next(s, c)
}`)}`)
const { handleDownload } = await import('../src/handlers/download.js')

const PID = 'c35ba281-3f52-48bc-8e01-df2932957ebc'
const GID = '91000000-0000-0000-0000-000000000002'
const at = (kind, name) => `photographers/${PID}/galleries/${GID}/${kind}/${name}`
const TOKEN = 'a'.repeat(64)
let calls, got, people, hidden

beforeEach(() => {
  _resetPlainCache(); _resetAuthCaches(); _resetGalleryLockCache()
  calls = []; got = []
  people = PID
  hidden = { any: true, keys: [at('preview', 'kid.webp')] }
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url), fn = u.match(/\/rpc\/(\w+)/)?.[1]
    if (fn === 'person_photo_access') { calls.push(JSON.parse(init.body)); return people === 'down' ? Response.json({ message: 'down' }, { status: 500 }) : Response.json(people) }
    if (fn === 'hidden_photo_keys') {
      calls.push(JSON.parse(init.body))
      if (hidden === 'down') return Response.json({ message: 'down' }, { status: 500 })
      if (hidden === 'old') return Response.json({ message: 'Could not find the function public.hidden_photo_keys(p_gallery, p_keys) in the schema cache' }, { status: 404 })
      return Response.json(hidden)
    }
    if (fn === 'gallery_lock_access') return Response.json('open')
    if (fn === 'fv_download_blocked_keys') return Response.json([])
    if (u.endsWith('/auth/v1/user')) return Response.json({ id: PID })
    if (u.includes('/galleries?share_token=')) return Response.json([{ id: GID, photographer_id: PID, allow_downloads: true, allow_hires_download: true, cover_r2_key: at('preview', 'kid.webp') }])
    if (u.includes('/gallery_images?original_r2_key=')) return Response.json([{ web_r2_key: at('web', 'a.jpg'), watermark_id: null }])
    if (u.includes('/microsites?')) return Response.json([{ gallery_source_type: 'gallery', gallery_source_gallery_id: GID, hero_image_key: at('preview', 'hero.webp') }])
    if (u.includes('/photographers?')) return Response.json([{}])
    throw new Error('unexpected fetch ' + u)
  }
})
const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_KEY: 'k', BUCKET: { async get(k, o) { got.push([k, o]); return { body: 'img', httpEtag: '"e"', httpMetadata: {} } } } }
const preview = (key, query, headers = {}) => handlePreview(new Request(`https://w/preview/${encodeURIComponent(key)}?${query}`, { headers }), env, {})
const download = (key, query, token = TOKEN) => handleDownload(new Request(`https://w/download/${encodeURIComponent(key)}?${query}`, { headers: { 'X-Person-Token': token } }), env, {})

test('a personal link shows what the database allows', async () => {
  assert.equal((await preview(at('preview', 'a.webp'), `person=${TOKEN}`)).status, 200)
  assert.deepEqual(calls[0], { p_token: TOKEN, p_key: at('preview', 'a.webp'), p_download: false, p_size: 'web' })
  people = null
  assert.equal((await preview(at('preview', 'a.webp'), `person=${TOKEN}`)).status, 403)
})
test('a made-up link never reaches the database', async () => {
  assert.equal((await preview(at('preview', 'a.webp'), 'person=abc')).status, 403)
  assert.equal(calls.length, 0)
})
test('a personal link next to another key decides alone', async () => {
  people = null
  assert.equal((await preview(at('preview', 'a.webp'), `person=${TOKEN}&share_token=s`)).status, 403)
})
test('no file when the database is down', async () => {
  people = 'down'
  await assert.rejects(preview(at('preview', 'a.webp'), `person=${TOKEN}`))
  assert.equal(got.length, 0)
})
test('downloads: asked as a download, in that size', async () => {
  assert.equal((await download(at('original', 'a.jpg'), 'size=hires')).status, 200)
  assert.deepEqual([calls[0].p_download, calls[0].p_size], [true, 'hires'])
  people = null
  assert.equal((await download(at('original', 'b.jpg'), 'size=web')).status, 403)
})
test('the web size is the photo\'s own copy, whatever the link asks for', async () => {
  assert.equal((await download(at('original', 'a.jpg'), `size=web&web_key=${encodeURIComponent(at('web', 'kid.jpg'))}`)).status, 200)
  assert.equal(got.at(-1)[0], at('web', 'a.jpg'))
})
test('the gallery\'s own link doesn\'t open hidden photos, not even as the cover', async () => {
  assert.equal((await preview(at('preview', 'kid.webp'), 'share_token=s')).status, 403)
  assert.equal((await preview(at('preview', 'a.webp'), 'share_token=s')).status, 200)
  hidden = 'down'
  assert.equal((await preview(at('preview', 'a.webp'), 'share_token=s')).status, 403)
})
test('a normal gallery: one question, and it works before sql/198', async () => {
  hidden = { any: false, keys: [] }
  await preview(at('preview', 'a.webp'), 'share_token=s'); await preview(at('preview', 'b.webp'), 'share_token=s')
  assert.equal(calls.length, 1)
  _resetPlainCache(); hidden = 'old'
  assert.equal((await preview(at('preview', 'a.webp'), 'share_token=s')).status, 200)
})
test('website: hidden photos are left out, a photo chosen for it stays', async () => {
  assert.equal((await verifyMicrositeAccess(at('preview', 'kid.webp'), env)).valid, false)
  assert.equal((await verifyMicrositeAccess(at('preview', 'a.webp'), env)).valid, true)
  hidden = { any: true, keys: [at('preview', 'hero.webp')] }
  assert.equal((await verifyMicrositeAccess(at('preview', 'hero.webp'), env)).valid, true)
})
test('the photographer can read just the start of an original', async () => {
  const b = o => Buffer.from(JSON.stringify(o)).toString('base64url')
  const jwt = `${b({ alg: 'HS256' })}.${b({ sub: PID, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 600 })}.sig`
  const ask = q => handleOriginal(new Request(`https://w/original/${encodeURIComponent(at('original', 'a.jpg'))}${q}`, { headers: { Authorization: `Bearer ${jwt}` } }), env, {})
  await ask('?head=1'); await ask('')
  assert.deepEqual(got.map(g => g[1]), [{ range: { offset: 0, length: 262144 } }, undefined])
})
