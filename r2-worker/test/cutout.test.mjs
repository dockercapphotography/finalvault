// Tests for the ad maker's cutouts in the worker: signing in, the limits, and
// what is asked of Cloudflare Images.
// Run from the repo root:  node --test r2-worker/test/
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { handleCutout } from '../src/handlers/cutout.js'
import { _resetAuthCaches } from '../src/middleware/auth.js'

const CORS = { 'Access-Control-Allow-Origin': '*' }
const PID = 'c35ba281-3f52-48bc-8e01-df2932957ebc'
const part = o => Buffer.from(JSON.stringify(o)).toString('base64url')
const token = (signed, over = {}) => `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: PID, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600, ...over })}.${Buffer.from(signed).toString('base64url')}`
const good = token('good'), forged = token('forged')
let asked, allowed, broken, keys
beforeEach(() => {
  _resetAuthCaches()
  asked = []; keys = []; allowed = true; broken = false
  globalThis.fetch = async (url, init = {}) => {
    if (!String(url).endsWith('/auth/v1/user')) throw new Error('unexpected fetch ' + url)
    return new Headers(init.headers).get('Authorization') === `Bearer ${good}` ? Response.json({ id: PID }) : Response.json({}, { status: 401 })
  }
})
const env = {
  SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', SUPABASE_SERVICE_KEY: 'service',
  RATE_LIMIT_WATERMARK: { limit: async ({ key }) => { keys.push(key); return { success: allowed } } },
  IMAGES: {
    input: stream => ({
      transform: t => ({
        output: async o => {
          if (broken) throw new Error('no')
          asked.push({ t, o, sent: await new Response(stream).text() })
          return { response: () => new Response('cut') }
        },
      }),
    }),
  },
}
const ask = (body, { as = good, type = 'image/jpeg' } = {}) => handleCutout(new Request('https://w.test/cutout', {
  method: 'POST', body, headers: { 'Content-Type': type, ...(as && { Authorization: `Bearer ${as}` }) },
}), env, CORS)

test('gives the photo back cut out', async () => {
  const r = await ask('photo')
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('Content-Type'), 'image/webp')
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), '*')
  assert.equal(await r.text(), 'cut')
  assert.deepEqual(asked, [{ t: { segment: 'foreground' }, o: { format: 'image/webp', quality: 85 }, sent: 'photo' }])
  assert.deepEqual(keys, [`cutout:${PID}`])
})
test('needs someone signed in', async () => {
  assert.equal((await ask('photo', { as: null })).status, 401)
  assert.equal((await ask('photo', { as: forged })).status, 401)
  assert.equal((await ask('photo', { as: token('good', { exp: 1 }) })).status, 401)
  assert.equal((await ask('photo', { as: token('good', { role: 'anon' }) })).status, 401)
  assert.equal(asked.length, 0)
})
test('stops too many, wrong, empty and huge files before they cost anything', async () => {
  allowed = false
  assert.equal((await ask('photo')).status, 429)
  allowed = true
  assert.equal((await ask('photo', { type: 'text/html' })).status, 400)
  assert.equal((await ask('')).status, 400)
  assert.equal((await ask(new Uint8Array(8 * 1024 * 1024 + 1))).status, 413)
  assert.equal(asked.length, 0)
})
test('says so when Cloudflare Images fails', async () => {
  broken = true
  const r = await ask('photo')
  assert.equal(r.status, 502)
  assert.equal((await r.json()).ok, false)
})
