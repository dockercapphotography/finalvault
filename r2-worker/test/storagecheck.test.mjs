// v1.7.2: Storage check (admin report of unused gallery files). Reads only.
// Run from the repo root:  node --test r2-worker/test/
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { handleStorageCheck } from '../src/handlers/storageCheck.js'
import { isCheckedKey, summarizeBatch, RECENT_MS } from '../src/utils/storageCheck.js'
import { _resetAuthCaches } from '../src/middleware/auth.js'

const CORS = { 'Access-Control-Allow-Origin': '*' }
const ADMIN = 'c35ba281-3f52-48bc-8e01-df2932957ebc'
const OTHER = 'd4000000-0000-0000-0000-000000000004'
const G1 = '9a000000-0000-0000-0000-000000000001'
const NOW = Date.UTC(2026, 11, 29, 12)
const OLD = new Date(NOW - 5 * 24 * 3600 * 1000)
const NEW = new Date(NOW - 3600 * 1000)
const gal = (p, g, kind, name) => `photographers/${p}/galleries/${g}/${kind}/${name}`

test('only gallery files and folder covers are checked', () => {
  assert.equal(isCheckedKey(gal('p1', G1, 'original', 'a.jpg')), true)
  assert.equal(isCheckedKey('photographers/p1/folders/f1/cover-1.webp'), true)
  assert.equal(isCheckedKey('photographers/p1/avatar-1.webp'), false)
  assert.equal(isCheckedKey('photographers/p1/poses/library/1.webp'), false)
  assert.equal(isCheckedKey(gal('p1', G1, 'zips', 'a.zip')), false)
  assert.equal(isCheckedKey(gal('p1', G1, 'original', 'x/y.jpg')), false)
})

test('batch: counts leftovers per account and group, skips used, recent and other kinds of files', () => {
  const objects = [
    { key: gal('p1', G1, 'original', 'live.jpg'), size: 100, uploaded: OLD },       // used
    { key: gal('p1', G1, 'web', 'gone.jpg'), size: 30, uploaded: OLD },              // deleted photo
    { key: gal('p1', G1, 'preview', 'stray.webp'), size: 5, uploaded: OLD },         // other
    { key: gal('p2', 'dead', 'original', 'a.jpg'), size: 700, uploaded: OLD },       // gallery deleted
    { key: gal('p2', 'dead', 'preview', 'a.webp'), size: 20, uploaded: OLD },
    { key: gal('p2', G1, 'preview', 'fresh.webp'), size: 9, uploaded: NEW },         // too new
    { key: 'photographers/p1/avatar-1.webp', size: 50, uploaded: OLD },              // not checked
  ]
  const answers = [
    { key: objects[0].key, used: true, gallery_deleted: false, deleted_photo: false, current_original: true },
    { key: objects[1].key, used: false, gallery_deleted: false, deleted_photo: true, current_original: false },
    { key: objects[2].key, used: false, gallery_deleted: false, deleted_photo: false, current_original: false },
    { key: objects[3].key, used: false, gallery_deleted: true, deleted_photo: false, current_original: false },
    { key: objects[4].key, used: false, gallery_deleted: true, deleted_photo: false, current_original: false },
    { key: objects[5].key, used: false, gallery_deleted: false, deleted_photo: false, current_original: false },
  ]
  const s = summarizeBatch(objects, answers, NOW)
  assert.equal(s.scanned, 7)
  assert.equal(s.checked, 6)
  assert.equal(s.originalsFound, 1)
  assert.deepEqual(s.byAccount, {
    p1: { 'deleted-photo': { files: 1, bytes: 30 }, other: { files: 1, bytes: 5 } },
    p2: { 'gallery-deleted': { files: 2, bytes: 720 } },
  })
  assert.deepEqual(s.samples['deleted-photo'], [objects[1].key])
  assert.equal(s.samples.other.length, 1)
})

test('batch: a file exactly at the recent limit counts; a deleted gallery wins over a deleted photo', () => {
  const key = gal('p1', 'dead', 'original', 'a.jpg')
  const edge = { key, size: 1, uploaded: new Date(NOW - RECENT_MS) }
  const s = summarizeBatch([edge], [{ key, used: false, gallery_deleted: true, deleted_photo: true, current_original: false }], NOW)
  assert.equal(s.byAccount.p1['gallery-deleted'].files, 1)
  assert.equal(s.byAccount.p1['deleted-photo'], undefined)
})

test('batch: a missing database answer stops the check instead of guessing', () => {
  assert.throws(() => summarizeBatch([{ key: gal('p1', G1, 'original', 'a.jpg'), size: 1, uploaded: OLD }], [], NOW), /did not answer/)
})

// ── the route ────────────────────────────────────────────────────────────
let calls, pages, rpcAnswers, isAdmin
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
      const a = typeof rpcAnswers[rpcName] === 'function' ? rpcAnswers[rpcName](JSON.parse(init.body)) : rpcAnswers[rpcName]
      return a?.error ? Response.json({ message: a.error }, { status: 400 }) : Response.json(a?.data ?? null)
    }
    if (u.includes('/rest/v1/photographers?')) return Response.json([{ is_admin: isAdmin }])
    throw new Error('unexpected fetch ' + u)
  }
})
const bucket = () => ({
  deleted: 0,
  listed: [],
  async delete() { this.deleted++ },
  async list(opts) { this.listed.push(opts); return pages.shift() },
})
const env = b => ({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_KEY: 'k', BUCKET: b })
function request(body = {}, sub = ADMIN, auth = true) {
  const b = o => Buffer.from(JSON.stringify(o)).toString('base64url')
  const jwt = `${b({ alg: 'HS256', typ: 'JWT' })}.${b({ sub, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 600 })}.c2ln`
  return new Request('https://w/admin/storage-check', {
    method: 'POST', headers: { ...(auth ? { Authorization: `Bearer ${jwt}` } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
}
const obj = (key, size = 10, uploaded = OLD) => ({ key, size, uploaded })
const answer = (key, extra = {}) => ({ key, used: false, gallery_deleted: false, deleted_photo: false, current_original: false, ...extra })

test('route: needs a signed-in admin, and never lists the bucket otherwise', async () => {
  const b = bucket()
  assert.equal((await handleStorageCheck(request({}, ADMIN, false), env(b), CORS)).status, 401)
  isAdmin = false
  const res = await handleStorageCheck(request(), env(b), CORS)
  assert.equal(res.status, 403)
  assert.equal(b.listed.length, 0)
  assert.equal(calls.some(c => c.url.includes('/rpc/')), false)
})

test('route: the admin flag comes from the database, not from the request', async () => {
  isAdmin = false
  const res = await handleStorageCheck(request({ is_admin: true, admin: true }), env(bucket()), CORS)
  assert.equal(res.status, 403)
})

test('route: reads pages until the end and answers with counts, never deleting', async () => {
  const k1 = gal(ADMIN, G1, 'preview', 'stray.webp')
  const k2 = gal(ADMIN, G1, 'original', 'live.jpg')
  pages = [{ objects: [obj(k1, 40), obj(k2, 60), obj(`photographers/${ADMIN}/avatar-1.webp`)], truncated: false }]
  rpcAnswers.fv_storage_check = ({ p_keys }) => ({ data: p_keys.map(k => answer(k, k === k2 ? { used: true, current_original: true } : {})) })
  rpcAnswers.fv_storage_original_count = { data: 12 }
  const b = bucket()
  const res = await handleStorageCheck(request(), env(b), CORS)
  const body = await res.json()
  assert.equal(res.status, 200)
  assert.equal(body.cursor, null)
  assert.equal(body.originalsTotal, 12)
  assert.equal(body.originalsFound, 1)
  assert.deepEqual(body.byAccount[ADMIN], { other: { files: 1, bytes: 40 } })
  assert.deepEqual(calls.find(c => c.url.endsWith('/rpc/fv_storage_check')).body.p_keys, [k1, k2]) // no avatar
  assert.equal(b.deleted, 0)
  assert.equal(b.listed[0].prefix, 'photographers/')
})

test('route: hands back a cursor when there is more, and continues from the one it is given', async () => {
  const list = n => Array.from({ length: n }, (_, i) => obj(gal(OTHER, G1, 'preview', `f${i}.webp`)))
  pages = Array.from({ length: 5 }, (_, i) => ({ objects: list(1), truncated: true, cursor: `c${i + 1}` }))
  rpcAnswers.fv_storage_check = ({ p_keys }) => ({ data: p_keys.map(k => answer(k)) })
  rpcAnswers.fv_storage_original_count = { data: 1 }
  const b = bucket()
  const first = await (await handleStorageCheck(request({}), env(b), CORS)).json()
  assert.equal(first.cursor, 'c5')
  assert.equal(b.listed.length, 5)
  assert.equal(b.listed[0].cursor, undefined)
  assert.equal(b.listed[1].cursor, 'c1')
  pages = [{ objects: [], truncated: false }]
  const second = await (await handleStorageCheck(request({ cursor: first.cursor }), env(b), CORS)).json()
  assert.equal(second.cursor, null)
  assert.equal(b.listed[5].cursor, 'c5')
})

test('route: asks the database a few hundred names at a time, so a 1,000-row answer cap cannot cut it off', async () => {
  const many = Array.from({ length: 2500 }, (_, i) => obj(gal(ADMIN, G1, 'preview', `f${i}.webp`), 1))
  pages = [{ objects: many, truncated: false }]
  rpcAnswers.fv_storage_check = ({ p_keys }) => ({ data: p_keys.map(k => answer(k)).slice(0, 1000) }) // the API's row cap
  rpcAnswers.fv_storage_original_count = { data: 1 }
  const res = await handleStorageCheck(request(), env(bucket()), CORS)
  const body = await res.json()
  assert.equal(res.status, 200)
  assert.equal(body.byAccount[ADMIN].other.files, 2500)
  const sent = calls.filter(c => c.url.endsWith('/rpc/fv_storage_check')).map(c => c.body.p_keys.length)
  assert.deepEqual(sent, [500, 500, 500, 500, 500])
})

test('route: a database error stops the check with an error, no numbers', async () => {
  pages = [{ objects: [obj(gal(ADMIN, G1, 'preview', 'a.webp'))], truncated: false }]
  rpcAnswers.fv_storage_check = { error: 'column does not exist' }
  const res = await handleStorageCheck(request(), env(bucket()), CORS)
  const body = await res.json()
  assert.equal(res.status, 502)
  assert.equal(body.ok, false)
  assert.match(body.error, /column does not exist/)
  assert.equal(body.byAccount, undefined)
})
