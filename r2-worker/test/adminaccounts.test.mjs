// v1.7.2: admin account controls (disable / enable / delete). Run from the repo root:
//   node --test r2-worker/test/
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { handleAccountDisable, handleAccountDelete } from '../src/handlers/adminAccounts.js'
import { _resetAuthCaches } from '../src/middleware/auth.js'

const CORS = { 'Access-Control-Allow-Origin': '*' }
const ADMIN = 'c35ba281-3f52-48bc-8e01-df2932957ebc'
const SPAM = '873d9a7b-c7e2-4c20-95f7-61c6521e37c2'
const OTHER_ADMIN = '6935045c-38c1-498d-b0d6-3abbb4fff2a4'

let calls, isAdmin, targetAdmin, targetExists, rpcResult, authResult
beforeEach(() => {
  _resetAuthCaches()
  calls = []
  isAdmin = true
  targetAdmin = false
  targetExists = true
  rpcResult = { data: { status: 'deleted' } }
  authResult = { status: 200, body: { banned_until: '2126-01-01T00:00:00Z' } }
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    calls.push({ url: u, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : undefined })
    if (u.endsWith('/auth/v1/user')) return Response.json({ id: ADMIN })
    if (u.includes('/auth/v1/admin/users/')) return Response.json(authResult.body, { status: authResult.status })
    if (u.includes('/rest/v1/rpc/fv_admin_delete_account')) {
      return rpcResult.error ? Response.json({ message: rpcResult.error }, { status: 400 }) : Response.json(rpcResult.data)
    }
    if (u.includes('/rest/v1/photographers?')) {
      if (u.includes(`id=eq.${ADMIN}`)) return Response.json([{ is_admin: isAdmin }])
      return Response.json(targetExists ? [{ is_admin: targetAdmin }] : [])
    }
    throw new Error('unexpected fetch ' + u)
  }
})
const env = bucket => ({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_KEY: 'k', BUCKET: bucket })
function request(body, sub = ADMIN, auth = true) {
  const b = o => Buffer.from(JSON.stringify(o)).toString('base64url')
  const jwt = `${b({ alg: 'HS256', typ: 'JWT' })}.${b({ sub, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 600 })}.c2ln`
  return new Request('https://w/admin/accounts', {
    method: 'POST', headers: { ...(auth ? { Authorization: `Bearer ${jwt}` } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
}
// A bucket holding these keys; list/delete behave like R2 (list returns what is left).
function bucket(keys, { failDelete = false } = {}) {
  const left = [...keys]
  return {
    left,
    deletes: 0,
    listed: [],
    async list(opts) {
      this.listed.push(opts)
      const objs = left.filter(k => k.startsWith(opts.prefix)).slice(0, opts.limit).map(key => ({ key }))
      return { objects: objs, truncated: false }
    },
    async delete(ks) {
      if (failDelete) throw new Error('R2 down')
      this.deletes++
      for (const k of ks) { const i = left.indexOf(k); if (i >= 0) left.splice(i, 1) }
    },
  }
}
const noBucket = () => bucket([])
const authCalls = () => calls.filter(c => c.url.includes('/auth/v1/admin/users/'))

// ── disable / enable ─────────────────────────────────────────────────────
test('disable: needs a signed-in admin and touches nothing otherwise', async () => {
  let res = await handleAccountDisable(request({ id: SPAM, disabled: true }, ADMIN, false), env(noBucket()), CORS)
  assert.equal(res.status, 401)
  isAdmin = false
  res = await handleAccountDisable(request({ id: SPAM, disabled: true }), env(noBucket()), CORS)
  assert.equal(res.status, 403)
  assert.equal(authCalls().length, 0)
})

test('disable: bans the account for a very long time', async () => {
  const res = await handleAccountDisable(request({ id: SPAM, disabled: true }), env(noBucket()), CORS)
  const body = await res.json()
  assert.equal(res.status, 200)
  assert.equal(body.ok, true)
  assert.ok(body.banned_until)
  const c = authCalls()
  assert.equal(c.length, 1)
  assert.equal(c[0].method, 'PUT')
  assert.ok(c[0].url.endsWith(`/auth/v1/admin/users/${SPAM}`))
  assert.equal(c[0].body.ban_duration, '876000h')
})

test('enable: lifts the ban', async () => {
  authResult = { status: 200, body: { banned_until: null } }
  const res = await handleAccountDisable(request({ id: SPAM, disabled: false }), env(noBucket()), CORS)
  assert.equal((await res.json()).banned_until, null)
  assert.equal(authCalls()[0].body.ban_duration, 'none')
})

test('disable: never yourself, never another admin, never a missing account', async () => {
  let res = await handleAccountDisable(request({ id: ADMIN, disabled: true }), env(noBucket()), CORS)
  assert.equal(res.status, 400)
  targetAdmin = true
  res = await handleAccountDisable(request({ id: OTHER_ADMIN, disabled: true }), env(noBucket()), CORS)
  assert.equal(res.status, 400)
  targetAdmin = false; targetExists = false
  res = await handleAccountDisable(request({ id: SPAM, disabled: true }), env(noBucket()), CORS)
  assert.equal(res.status, 404)
  assert.equal(authCalls().length, 0)
})

test('disable: bad input is refused before any call', async () => {
  for (const body of [{}, { id: 'nope', disabled: true }, { id: SPAM }, { id: SPAM, disabled: 'yes' }]) {
    const res = await handleAccountDisable(request(body), env(noBucket()), CORS)
    assert.equal(res.status, 400)
  }
  assert.equal(authCalls().length, 0)
})

test('disable: if the sign-in service fails, the answer says so', async () => {
  authResult = { status: 500, body: { msg: 'boom' } }
  const res = await handleAccountDisable(request({ id: SPAM, disabled: true }), env(noBucket()), CORS)
  const body = await res.json()
  assert.equal(res.status, 502)
  assert.equal(body.ok, false)
  assert.match(body.error, /boom/)
})

// ── delete ───────────────────────────────────────────────────────────────
test('delete: needs a signed-in admin and never reaches the database or files otherwise', async () => {
  const b = bucket([`photographers/${SPAM}/a.jpg`])
  isAdmin = false
  const res = await handleAccountDelete(request({ id: SPAM, email: 'x@y.z' }), env(b), CORS)
  assert.equal(res.status, 403)
  assert.equal(calls.some(c => c.url.includes('/rpc/')), false)
  assert.equal(b.deletes, 0)
  assert.equal(b.left.length, 1)
})

test('delete: the database decides, with the caller and the typed email', async () => {
  const b = bucket([])
  await handleAccountDelete(request({ id: SPAM.toUpperCase(), email: 'spam@x.net' }), env(b), CORS)
  const rpc = calls.find(c => c.url.includes('/rpc/fv_admin_delete_account'))
  assert.deepEqual(rpc.body, { p_id: SPAM, p_email: 'spam@x.net', p_caller: ADMIN })
})

test('delete: when the database refuses, no file is touched', async () => {
  rpcResult = { error: 'Disable the account before deleting it' }
  const b = bucket([`photographers/${SPAM}/a.jpg`])
  const res = await handleAccountDelete(request({ id: SPAM, email: 'x@y.z' }), env(b), CORS)
  const body = await res.json()
  assert.equal(res.status, 400)
  assert.equal(body.ok, false)
  assert.match(body.error, /Disable the account/)
  assert.equal(b.deletes, 0)
  assert.equal(b.left.length, 1)
})

test('delete: clears only that account\'s files, after the database succeeded', async () => {
  const mine = [`photographers/${SPAM}/galleries/g/original/a.jpg`, `photographers/${SPAM}/avatar-1.webp`]
  const theirs = [`photographers/${ADMIN}/avatar-1.webp`, `photographers/${SPAM}x/lookalike.jpg`]
  const b = bucket([...mine, ...theirs])
  const res = await handleAccountDelete(request({ id: SPAM, email: 'spam@x.net' }), env(b), CORS)
  const body = await res.json()
  assert.equal(res.status, 200)
  assert.deepEqual({ status: body.status, deletedFiles: body.deletedFiles, filesDone: body.filesDone }, { status: 'deleted', deletedFiles: 2, filesDone: true })
  assert.deepEqual(b.left.sort(), theirs.sort())
  assert.ok(b.listed.every(l => l.prefix === `photographers/${SPAM}/`))
})

test('delete: a big account is cleared over several calls', async () => {
  const keys = Array.from({ length: 10500 }, (_, i) => `photographers/${SPAM}/f${i}.jpg`)
  const b = bucket(keys)
  const first = await (await handleAccountDelete(request({ id: SPAM, email: 'spam@x.net' }), env(b), CORS)).json()
  assert.equal(first.filesDone, false)
  assert.equal(first.deletedFiles, 10000)
  rpcResult = { data: { status: 'gone' } } // the account itself is gone by now
  const second = await (await handleAccountDelete(request({ id: SPAM, email: '' }), env(b), CORS)).json()
  assert.equal(second.status, 'gone')
  assert.equal(second.deletedFiles, 500)
  assert.equal(second.filesDone, true)
  assert.equal(b.left.length, 0)
})

test('delete: if file clean-up fails, it says the account is gone and to run it again', async () => {
  const b = bucket([`photographers/${SPAM}/a.jpg`], { failDelete: true })
  const res = await handleAccountDelete(request({ id: SPAM, email: 'spam@x.net' }), env(b), CORS)
  const body = await res.json()
  assert.equal(res.status, 502)
  assert.equal(body.accountDeleted, true)
  assert.match(body.error, /Run Delete again/)
})

test('delete: a bad id is refused before any call', async () => {
  for (const body of [{}, { id: '../x' }, { id: 'photographers/' }]) {
    const res = await handleAccountDelete(request(body), env(noBucket()), CORS)
    assert.equal(res.status, 400)
  }
  assert.equal(calls.some(c => c.url.includes('/rpc/')), false)
})
