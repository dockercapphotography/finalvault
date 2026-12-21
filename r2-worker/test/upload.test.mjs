// v1.7.0: re-watermarking replaces a photo's web-size copy. Storage used
// should change by the difference in size, not grow by the whole file
// each time. Run from the repo root:  node --test r2-worker/test/upload.test.mjs
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { handleUpload } from '../src/handlers/upload.js'
import { _resetAuthCaches } from '../src/middleware/auth.js'

const USER = '11111111-2222-3333-4444-555555555555'
const SECRET = 'test-secret'
const enc = new TextEncoder()
const b64url = (bytes) => Buffer.from(bytes).toString('base64url')

async function token() {
  const header = b64url(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })))
  const payload = b64url(enc.encode(JSON.stringify({ sub: USER, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })))
  const key = await crypto.subtle.importKey('raw', enc.encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`${header}.${payload}`))
  return `${header}.${payload}.${b64url(new Uint8Array(sig))}`
}

let stored, bytesUsed, patches
const env = {
  SUPABASE_URL: 'https://db.example',
  SUPABASE_SERVICE_KEY: 'service',
  SUPABASE_JWT_SECRET: SECRET,
  BUCKET: {
    head: async (key) => (stored.has(key) ? { size: stored.get(key) } : null),
    put: async (key, body) => {
      let n = 0
      for await (const chunk of body) n += chunk.length
      stored.set(key, n)
    },
  },
}

beforeEach(() => {
  _resetAuthCaches()
  stored = new Map()
  bytesUsed = 1000
  patches = 0
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).includes('/rest/v1/photographer_storage')) {
      if (init.method === 'PATCH') { patches++; bytesUsed = JSON.parse(init.body).bytes_used; return new Response(null, { status: 204 }) }
      return Response.json([{ bytes_used: bytesUsed }])
    }
    throw new Error('unexpected fetch ' + url)
  }
})

async function upload(key, size) {
  const form = new FormData()
  form.append('file', new File([new Uint8Array(size)], 'x.jpg', { type: 'image/jpeg' }))
  form.append('key', key)
  const req = new Request('https://w/upload', { method: 'POST', headers: { Authorization: `Bearer ${await token()}` }, body: form })
  return handleUpload(req, env, {})
}

const WEB = `photographers/${USER}/galleries/g1/web/img1.jpg`

test('a new web-size copy counts in full', async () => {
  const res = await upload(WEB, 300)
  assert.equal(res.status, 200)
  assert.equal(bytesUsed, 1300)
})

test('replacing a web-size copy counts only the difference', async () => {
  await upload(WEB, 300)
  await upload(WEB, 250)
  assert.equal(bytesUsed, 1250)
  await upload(WEB, 250)
  assert.equal(bytesUsed, 1250)
  assert.equal(patches, 2) // no change, no write
})

test('previews still do not count', async () => {
  await upload(`photographers/${USER}/galleries/g1/preview/img1.webp`, 400)
  assert.equal(bytesUsed, 1000)
})
