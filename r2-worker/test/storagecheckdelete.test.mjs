// v1.7.3: Storage check delete. Run from the repo root:  node --test r2-worker/test/
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { handleStorageCheckDelete } from '../src/handlers/storageCheckDelete.js'
import { pickDeletable, deletableGroup } from '../src/utils/storageCleanup.js'
import { _resetAuthCaches } from '../src/middleware/auth.js'

const CORS = { 'Access-Control-Allow-Origin': '*' }
const ADMIN = 'c35ba281-3f52-48bc-8e01-df2932957ebc'
const G1 = '9a000000-0000-0000-0000-000000000001'
const NOW = Date.now()
const OLD = new Date(NOW - 5 * 24 * 3600 * 1000)
const NEW = new Date(NOW - 3600 * 1000)
const gal = (p, g, kind, name) => `photographers/${p}/galleries/${g}/${kind}/${name}`
const obj = (key, size = 10, uploaded = OLD) => ({ key, size, uploaded })
const ans = (key, extra = {}) => ({ key, used: false, gallery_deleted: false, deleted_photo: false, current_original: false, ...extra })

test('only deleted-gallery and deleted-photo files are picked', () => {
  const objects = [
    obj(gal('p1', 'dead', 'original', 'a.jpg'), 5),   // gallery deleted
    obj(gal('p1', G1, 'web', 'b.jpg'), 6),            // deleted photo
    obj(gal('p1', G1, 'preview', 'c.webp'), 7),       // other: kept
    obj(gal('p1', G1, 'original', 'd.jpg'), 8),       // in use
    obj(gal('p1', 'dead', 'preview', 'e.webp'), 9, NEW), // too new
    obj('photographers/p1/folders/f1/cover-1.webp', 4), // folder cover: kept
    obj(gal('p1', 'dead', 'original', 'f.jpg'), 3),   // no answer: kept
  ]
  const answers = [
    ans(objects[0].key, { gallery_deleted: true }),
    ans(objects[1].key, { deleted_photo: true }),
    ans(objects[2].key),
    ans(objects[3].key, { used: true, gallery_deleted: true }),
    ans(objects[4].key, { gallery_deleted: true }),
    ans(objects[5].key, { gallery_deleted: true }),
  ]
  const picked = pickDeletable(objects, answers, NOW)
  assert.deepEqual(picked.map(p => [p.key, p.group]), [
    [objects[0].key, 'gallery-deleted'],
    [objects[1].key, 'deleted-photo'],
  ])
  assert.equal(deletableGroup(null), null)
  assert.equal(deletableGroup(ans('x', { used: true, deleted_photo: true })), null)
})

let calls, rpcAnswers, isAdmin, pages
beforeEach(() => {
  _resetAuthCaches()
  calls = []
  isAdmin = true
  rpcAnswers = {}
  pages = []
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    calls.push({ url: u, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : undefined })
    if (u.endsWith('/auth/v1/user')) return Response.json({ id: ADMIN })
    const rpcName = u.match(/\/rest\/v1\/rpc\/(\w+)/)?.[1]
    if (rpcName) {
      const n = calls.filter(c => c.url.endsWith('/rpc/' + rpcName)).length
      const a = typeof rpcAnswers[rpcName] === 'function' ? rpcAnswers[rpcName](JSON.parse(init.body), n) : rpcAnswers[rpcName]
      return a?.error ? Response.json({ message: a.error }, { status: 400 }) : Response.json(a?.data ?? null)
    }
    if (u.includes('/rest/v1/photographers?')) return Response.json([{ is_admin: isAdmin }])
    throw new Error('unexpected fetch ' + u)
  }
})
const bucket = () => ({
  removed: [],
  listed: [],
  failOn: false,
  async delete(keys) { if (this.failOn) throw new Error('r2 down'); this.removed.push(...keys) },
  async list(opts) { this.listed.push(opts); return pages.shift() },
})
const env = b => ({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_KEY: 'k', BUCKET: b })
function request(body = {}, sub = ADMIN, auth = true) {
  const b = o => Buffer.from(JSON.stringify(o)).toString('base64url')
  const jwt = `${b({ alg: 'HS256', typ: 'JWT' })}.${b({ sub, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 600 })}.c2ln`
  return new Request('https://w/admin/storage-check/delete', {
    method: 'POST', headers: { ...(auth ? { Authorization: `Bearer ${jwt}` } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
}
const keysOf = n => Array.from({ length: n }, (_, i) => gal(ADMIN, 'dead', 'original', `f${i}.jpg`))
const allDeleted = ({ p_keys }) => ({ data: p_keys.map(k => ans(k, { gallery_deleted: true })) })

test('delete: needs a signed-in admin, and touches nothing otherwise', async () => {
  const b = bucket()
  assert.equal((await handleStorageCheckDelete(request({ maxFiles: 5 }, ADMIN, false), env(b), CORS)).status, 401)
  isAdmin = false
  const res = await handleStorageCheckDelete(request({ maxFiles: 5, is_admin: true }), env(b), CORS)
  assert.equal(res.status, 403)
  assert.equal(b.listed.length, 0)
  assert.equal(b.removed.length, 0)
  assert.equal(calls.some(c => c.url.includes('/rpc/')), false)
})

test('delete: the number of files is required and must be a whole number', async () => {
  for (const bad of [undefined, 0, -3, 2.5, '10', 1e9]) {
    const b = bucket()
    const res = await handleStorageCheckDelete(request({ maxFiles: bad }), env(b), CORS)
    assert.equal(res.status, 400, String(bad))
    assert.equal(b.listed.length, 0)
  }
})

test('delete: removes only leftovers of deleted galleries and photos, asking the database twice', async () => {
  const del = gal(ADMIN, 'dead', 'original', 'a.jpg')
  const photo = gal(ADMIN, G1, 'web', 'b.jpg')
  const other = gal(ADMIN, G1, 'preview', 'c.webp')
  const live = gal(ADMIN, G1, 'original', 'd.jpg')
  pages = [{ objects: [obj(del, 5), obj(photo, 6), obj(other, 7), obj(live, 8), obj(`photographers/${ADMIN}/avatar-1.webp`)], truncated: false }]
  rpcAnswers.fv_storage_check = ({ p_keys }) => ({ data: p_keys.map(k => ans(k, {
    gallery_deleted: k === del, deleted_photo: k === photo, used: k === live,
  })) })
  const b = bucket()
  const res = await handleStorageCheckDelete(request({ maxFiles: 10 }), env(b), CORS)
  const body = await res.json()
  assert.equal(res.status, 200)
  assert.deepEqual(b.removed.sort(), [del, photo].sort())
  assert.equal(body.deleted, 2)
  assert.equal(body.bytes, 11)
  assert.equal(body.skipped, 0)
  assert.equal(body.cursor, null)
  const checks = calls.filter(c => c.url.endsWith('/rpc/fv_storage_check'))
  assert.equal(checks.length, 2)
  assert.deepEqual(checks[1].body.p_keys.sort(), [del, photo].sort()) // second look: only those two
})

test('delete: a file that is in use by the second look is skipped, not deleted', async () => {
  const [a, b2] = keysOf(2)
  pages = [{ objects: [obj(a), obj(b2)], truncated: false }]
  rpcAnswers.fv_storage_check = ({ p_keys }, n) => ({ data: p_keys.map(k => ans(k, n === 1 ? { gallery_deleted: true } : { gallery_deleted: true, used: k === a })) })
  const b = bucket()
  const body = await (await handleStorageCheckDelete(request({ maxFiles: 10 }), env(b), CORS)).json()
  assert.deepEqual(b.removed, [b2])
  assert.equal(body.deleted, 1)
  assert.equal(body.skipped, 1)
})

test('delete: never deletes more than the number confirmed, and stops there', async () => {
  const keys = keysOf(8)
  pages = [{ objects: keys.map(k => obj(k)), truncated: true, cursor: 'c1' }, ...Array.from({ length: 4 }, (_, i) => ({ objects: [], truncated: true, cursor: `c${i + 2}` }))]
  rpcAnswers.fv_storage_check = allDeleted
  const b = bucket()
  const body = await (await handleStorageCheckDelete(request({ maxFiles: 5 }), env(b), CORS)).json()
  assert.equal(b.removed.length, 5)
  assert.equal(body.deleted, 5)
  assert.equal(body.capReached, true)
  assert.equal(body.cursor, null)
})

test('delete: hands back a cursor when there is more and continues from the one it is given', async () => {
  pages = Array.from({ length: 5 }, (_, i) => ({ objects: [obj(gal(ADMIN, 'dead', 'original', `p${i}.jpg`))], truncated: true, cursor: `c${i + 1}` }))
  rpcAnswers.fv_storage_check = allDeleted
  const b = bucket()
  const first = await (await handleStorageCheckDelete(request({ maxFiles: 100 }), env(b), CORS)).json()
  assert.equal(first.cursor, 'c5')
  assert.equal(first.deleted, 5)
  pages = [{ objects: [], truncated: false }]
  const second = await (await handleStorageCheckDelete(request({ maxFiles: 95, cursor: first.cursor }), env(b), CORS)).json()
  assert.equal(second.cursor, null)
  assert.equal(b.listed[5].cursor, 'c5')
})

test('delete: a database error means nothing is deleted', async () => {
  pages = [{ objects: [obj(keysOf(1)[0])], truncated: false }]
  rpcAnswers.fv_storage_check = { error: 'boom' }
  const b = bucket()
  const res = await handleStorageCheckDelete(request({ maxFiles: 5 }), env(b), CORS)
  const body = await res.json()
  assert.equal(res.status, 502)
  assert.equal(body.ok, false)
  assert.equal(b.removed.length, 0)
})

test('delete: a storage failure is reported with what was done', async () => {
  pages = [{ objects: keysOf(3).map(k => obj(k)), truncated: false }]
  rpcAnswers.fv_storage_check = allDeleted
  const b = bucket()
  b.failOn = true
  const res = await handleStorageCheckDelete(request({ maxFiles: 5 }), env(b), CORS)
  const body = await res.json()
  assert.equal(res.status, 502)
  assert.equal(body.ok, false)
  assert.equal(body.deleted, 0)
})
