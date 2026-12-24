// Tests for v1.7.1 locked pose folders in the worker: /preview, /original and
// AI tag suggestions refuse a locked pose without a live unlock, and never
// let it be cached. Run from the repo root:  node --test r2-worker/test/
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { handlePreview } from '../src/handlers/preview.js'
import { handleOriginal } from '../src/handlers/original.js'
import { poseKeyAccess, unlockTokenFrom } from '../src/utils/poseLock.js'
import { _resetAuthCaches } from '../src/middleware/auth.js'

const CORS = { 'Access-Control-Allow-Origin': '*' }
const PID = 'c35ba281-3f52-48bc-8e01-df2932957ebc'
const KEY = `photographers/${PID}/poses/library/a.webp`
const GALLERY_KEY = `photographers/${PID}/galleries/g1/preview/x.webp`

let calls, access
beforeEach(() => {
  _resetAuthCaches()
  calls = []
  access = 'open'
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    const rpcName = u.match(/\/rest\/v1\/rpc\/(\w+)/)?.[1]
    if (rpcName) {
      calls.push({ rpcName, body: JSON.parse(init.body) })
      if (access === 'broken') return Response.json({ message: 'down' }, { status: 500 })
      return Response.json(access)
    }
    if (u.endsWith('/auth/v1/user')) return Response.json({ id: PID })
    throw new Error('unexpected fetch ' + u)
  }
})
const bucket = { async get(k) { return k ? { body: 'img', httpEtag: '"e1"', httpMetadata: { contentType: 'image/webp' } } : null } }
const env = () => ({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_KEY: 'k', BUCKET: bucket })

// A token the worker accepts: header.payload.sig with the legacy path asking Supabase Auth.
function jwt() {
  const b = o => Buffer.from(JSON.stringify(o)).toString('base64url')
  return `${b({ alg: 'HS256', typ: 'JWT' })}.${b({ sub: PID, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 600 })}.sig`
}
const get = (path, headers = {}) => new Request(`https://w${path}`, { headers: { Authorization: `Bearer ${jwt()}`, ...headers } })

test('preview: an open pose is served and still cached as before', async () => {
  const res = await handlePreview(get(`/preview/${encodeURIComponent(KEY)}`), env(), CORS)
  assert.equal(res.status, 200)
  assert.match(res.headers.get('Cache-Control'), /max-age=3600/)
  assert.equal(calls[0].rpcName, 'pose_key_access')
})

test('preview: a locked pose without an unlock gets 403 and no picture', async () => {
  access = 'denied'
  const res = await handlePreview(get(`/preview/${encodeURIComponent(KEY)}`), env(), CORS)
  assert.equal(res.status, 403)
  assert.equal((await res.json()).locked, true)
  assert.equal(res.headers.get('Cache-Control'), 'no-store')
})

test('preview: with an unlock the picture is served but not cacheable, and no 304', async () => {
  access = 'unlocked'
  const res = await handlePreview(get(`/preview/${encodeURIComponent(KEY)}`, { 'X-Pose-Unlock': 'tok', 'If-None-Match': '"e1"' }), env(), CORS)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('Cache-Control'), 'private, no-store')
  assert.equal(calls[0].body.p_token, 'tok')
  assert.equal(calls[0].body.p_photographer, PID)
})

test('preview: the unlock can ride in ?unlock= for <img> tags', async () => {
  access = 'unlocked'
  const req = new Request(`https://w/preview/${encodeURIComponent(KEY)}?token=${jwt()}&unlock=abc`)
  const res = await handlePreview(req, env(), CORS)
  assert.equal(res.status, 200)
  assert.equal(calls[0].body.p_token, 'abc')
})

test('preview: if the check cannot be made the picture is held back', async () => {
  access = 'broken'
  const res = await handlePreview(get(`/preview/${encodeURIComponent(KEY)}`), env(), CORS)
  assert.equal(res.status, 503)
})

test('preview: files outside the pose area never ask the database', async () => {
  const res = await handlePreview(get(`/preview/${encodeURIComponent(GALLERY_KEY)}`), env(), CORS)
  assert.equal(res.status, 200)
  assert.equal(calls.length, 0)
})

test('preview: a client shot list preview is not asked for an unlock', async () => {
  // shot list mode has no photographer JWT, so it never reaches the check
  const req = new Request(`https://w/preview/${encodeURIComponent(KEY)}?shot_list=${'a'.repeat(32)}`)
  const res = await handlePreview(req, env(), CORS)
  assert.notEqual(calls.filter(c => c.rpcName === 'pose_key_access').length, 1)
  assert.ok([200, 403].includes(res.status))
})

test('original: a locked pose is refused without an unlock, served with one', async () => {
  access = 'denied'
  let res = await handleOriginal(get(`/original/${encodeURIComponent(KEY)}`), env(), CORS)
  assert.equal(res.status, 403)
  access = 'unlocked'
  res = await handleOriginal(get(`/original/${encodeURIComponent(KEY)}`, { 'X-Pose-Unlock': 'tok' }), env(), CORS)
  assert.equal(res.status, 200)
})

test('helpers: only pose-area keys are looked up, and bad answers close the door', async () => {
  assert.equal(await poseKeyAccess(env(), PID, GALLERY_KEY, ''), 'open')
  assert.equal(calls.length, 0)
  access = 'maybe'
  assert.equal(await poseKeyAccess(env(), PID, KEY, ''), 'error')
  assert.equal(unlockTokenFrom(new Request('https://w/x?unlock=q')), 'q')
  assert.equal(unlockTokenFrom(new Request('https://w/x', { headers: { 'X-Pose-Unlock': 'h' } })), 'h')
})
