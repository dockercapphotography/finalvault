// Tests for v1.7.3 locked galleries in the worker: a photographer's own
// preview, original, download, zip and delete of a locked gallery's files
// need a live unlock; open galleries and clients are untouched.
// Run from the repo root:  node --test r2-worker/test/
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { handlePreview } from '../src/handlers/preview.js'
import { handleOriginal } from '../src/handlers/original.js'
import { handleDelete } from '../src/handlers/delete.js'
import { galleryLockAccess, _resetGalleryLockCache } from '../src/utils/galleryLock.js'
import { _resetAuthCaches } from '../src/middleware/auth.js'
import { readFileSync } from 'node:fs'

const CORS = { 'Access-Control-Allow-Origin': '*' }
const PID = 'c35ba281-3f52-48bc-8e01-df2932957ebc'
const GID = '91000000-0000-0000-0000-000000000002'
const GID2 = '91000000-0000-0000-0000-000000000003'
const PREVIEW = `photographers/${PID}/galleries/${GID}/preview/p1.webp`
const ORIGINAL = `photographers/${PID}/galleries/${GID}/original/p1.jpg`
const POSE = `photographers/${PID}/poses/library/a.webp`

let calls, answer, deleted
beforeEach(() => {
  _resetAuthCaches()
  _resetGalleryLockCache()
  calls = []
  answer = 'open'
  deleted = []
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    const rpcName = u.match(/\/rest\/v1\/rpc\/(\w+)/)?.[1]
    if (rpcName === 'gallery_lock_access') {
      calls.push({ rpcName, body: JSON.parse(init.body) })
      if (answer === 'broken') return Response.json({ message: 'down' }, { status: 500 })
      return Response.json(answer)
    }
    if (rpcName) { calls.push({ rpcName }); return Response.json(null) }
    if (u.endsWith('/auth/v1/user')) return Response.json({ id: PID })
    if (u.includes('/rest/v1/galleries?id=eq.')) return Response.json([{ id: GID }])
    throw new Error('unexpected fetch ' + u)
  }
})
const bucket = {
  async get(k) { return k ? { body: 'img', size: 3, httpEtag: '"e1"', httpMetadata: { contentType: 'image/webp' } } : null },
  async delete(k) { deleted.push(k) },
}
const env = () => ({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_KEY: 'k', BUCKET: bucket })
function jwt() {
  const b = o => Buffer.from(JSON.stringify(o)).toString('base64url')
  return `${b({ alg: 'HS256', typ: 'JWT' })}.${b({ sub: PID, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 600 })}.sig`
}
const req = (path, { method = 'GET', headers = {}, body } = {}) => new Request(`https://w${path}`, {
  method, headers: { Authorization: `Bearer ${jwt()}`, ...headers }, body: body ? JSON.stringify(body) : undefined,
})
const gallerySignals = () => calls.filter(c => c.rpcName === 'gallery_lock_access')

test('access: files outside galleries never reach the database', async () => {
  assert.equal(await galleryLockAccess(env(), PID, { keys: [POSE, `photographers/${PID}/logos/l.png`] }, ''), 'open')
  assert.equal(gallerySignals().length, 0)
})

test('access: a gallery file asks the database with only the gallery keys and the token', async () => {
  answer = 'denied'
  assert.equal(await galleryLockAccess(env(), PID, { keys: [PREVIEW, POSE] }, 'tok'), 'denied')
  assert.equal(gallerySignals().length, 1)
  assert.deepEqual(gallerySignals()[0].body, { p_photographer: PID, p_gallery_ids: [], p_keys: [PREVIEW], p_token: 'tok' })
})

test('access: an unlocked answer comes back as it is, and a database error closes the door', async () => {
  answer = 'unlocked'
  assert.equal(await galleryLockAccess(env(), PID, { keys: [PREVIEW] }, 'tok'), 'unlocked')
  answer = 'broken'
  assert.equal(await galleryLockAccess(env(), PID, { galleryIds: [GID] }, 'tok'), 'error')
  answer = 'sideways'
  assert.equal(await galleryLockAccess(env(), PID, { galleryIds: [GID] }, 'tok'), 'error')
})

test('access: "not locked" is remembered briefly for one gallery, nothing else is', async () => {
  assert.equal(await galleryLockAccess(env(), PID, { keys: [PREVIEW] }, ''), 'open')
  assert.equal(await galleryLockAccess(env(), PID, { keys: [ORIGINAL] }, ''), 'open')
  assert.equal(gallerySignals().length, 1)
  answer = 'denied'
  _resetGalleryLockCache()
  assert.equal(await galleryLockAccess(env(), PID, { keys: [PREVIEW] }, ''), 'denied')
  assert.equal(await galleryLockAccess(env(), PID, { keys: [PREVIEW] }, ''), 'denied')
  assert.equal(gallerySignals().length, 3)
  // two galleries in one ask are never served from the memory
  answer = 'open'
  const two = [PREVIEW, `photographers/${PID}/galleries/${GID2}/preview/q.webp`]
  await galleryLockAccess(env(), PID, { keys: two }, '')
  await galleryLockAccess(env(), PID, { keys: two }, '')
  assert.equal(gallerySignals().length, 5)
})

test('preview: an open gallery photo is served and cached as before', async () => {
  const res = await handlePreview(req(`/preview/${encodeURIComponent(PREVIEW)}`), env(), CORS)
  assert.equal(res.status, 200)
  assert.match(res.headers.get('Cache-Control'), /max-age=3600/)
})

test('preview: a locked gallery photo without an unlock gets 403 and no picture', async () => {
  answer = 'denied'
  const res = await handlePreview(req(`/preview/${encodeURIComponent(PREVIEW)}`), env(), CORS)
  assert.equal(res.status, 403)
  const body = await res.json()
  assert.equal(body.locked, true)
  assert.equal(body.error, 'This gallery is locked')
  assert.equal(res.headers.get('Cache-Control'), 'no-store')
})

test('preview: with an unlock the photo is served but never cached, and no 304', async () => {
  answer = 'unlocked'
  const res = await handlePreview(req(`/preview/${encodeURIComponent(PREVIEW)}`, { headers: { 'X-Pose-Unlock': 'tok', 'If-None-Match': '"e1"' } }), env(), CORS)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('Cache-Control'), 'private, no-store')
  assert.equal(gallerySignals()[0].body.p_token, 'tok')
})

test('preview: the token can ride in ?unlock= for <img> tags', async () => {
  answer = 'unlocked'
  const res = await handlePreview(req(`/preview/${encodeURIComponent(PREVIEW)}?unlock=abc`), env(), CORS)
  assert.equal(res.status, 200)
  assert.equal(gallerySignals()[0].body.p_token, 'abc')
})

test('preview: if the check cannot run the photo is not served', async () => {
  answer = 'broken'
  const res = await handlePreview(req(`/preview/${encodeURIComponent(PREVIEW)}`), env(), CORS)
  assert.equal(res.status, 503)
})

test('original: a locked gallery original is refused without an unlock, served with one', async () => {
  answer = 'denied'
  let res = await handleOriginal(req(`/original/${encodeURIComponent(ORIGINAL)}`), env(), CORS)
  assert.equal(res.status, 403)
  answer = 'unlocked'
  res = await handleOriginal(req(`/original/${encodeURIComponent(ORIGINAL)}`, { headers: { 'X-Pose-Unlock': 'tok' } }), env(), CORS)
  assert.equal(res.status, 200)
})

test('delete: files of a locked gallery are not deleted without an unlock', async () => {
  answer = 'denied'
  const res = await handleDelete(req(`/delete/${encodeURIComponent(ORIGINAL)}`, { method: 'DELETE' }), env(), CORS)
  assert.equal(res.status, 403)
  assert.deepEqual(deleted, [])
})

test('delete: an open gallery file still deletes', async () => {
  const res = await handleDelete(req(`/delete/${encodeURIComponent(ORIGINAL)}`, { method: 'DELETE' }), env(), CORS)
  assert.equal(res.status, 200)
  assert.equal(deleted.length, 2)
})


// download, zip and zip-jobs pull in the image library, which only loads
// inside the Workers runtime, so they can't run here. Make sure each one
// still asks before serving a photographer's own request.
test('download, zip and zip jobs still check the lock', () => {
  for (const f of ['download', 'zip', 'zip-jobs']) {
    const src = readFileSync(new URL(`../src/handlers/${f}.js`, import.meta.url), 'utf8')
    assert.match(src, /galleryLockAccess\(env, photographerId,/, f)
    assert.match(src, /galleryLockedResponse\(/, f)
    assert.match(src, /unlockTokenFrom\(request\)/, f)
  }
})
