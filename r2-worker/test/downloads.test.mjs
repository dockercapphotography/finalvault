// v1.7.0 (sql/145): blocked photos can be viewed but not downloaded.
// Tests the image server's check on client downloads (/original) and the
// shared helper the single-download and ZIP handlers use. Run from the
// repo root:  node --test r2-worker/test/downloads.test.mjs
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { handleOriginal } from '../src/handlers/original.js'
import { blockedDownloadKeys } from '../src/utils/downloadBlocking.js'

const PID = 'p1'
const GID = 'g1'
const KEY = `photographers/${PID}/galleries/${GID}/original/img1.jpg`
const env = {
  SUPABASE_URL: 'https://db.example',
  SUPABASE_SERVICE_KEY: 'service',
  BUCKET: { get: async () => ({ body: 'bytes', httpMetadata: { contentType: 'image/jpeg' } }) },
}

let blocked, rpcCalls, rpcFails
beforeEach(() => {
  blocked = []
  rpcCalls = []
  rpcFails = false
  globalThis.fetch = async (url, init = {}) => {
    url = String(url)
    if (url.includes('/rest/v1/galleries?share_token=')) {
      return Response.json([{ id: GID, photographer_id: PID, allow_downloads: true, allow_hires_download: true, download_watermarked: false }])
    }
    if (url.endsWith('/rest/v1/rpc/fv_download_blocked_keys')) {
      rpcCalls.push(JSON.parse(init.body))
      if (rpcFails) return Response.json({ message: 'boom' }, { status: 500 })
      return Response.json(blocked)
    }
    throw new Error('unexpected fetch ' + url)
  }
})

const clientRequest = () => new Request(`https://w/original/${encodeURIComponent(KEY)}`, {
  headers: { 'X-Share-Token': 'tok', 'X-Hires': 'true' },
})

test('a client can download a photo that is not blocked', async () => {
  const res = await handleOriginal(clientRequest(), env, {})
  assert.equal(res.status, 200)
  assert.deepEqual(rpcCalls, [{ p_gallery_id: GID, p_keys: [KEY] }])
})

test('a client cannot download a blocked photo', async () => {
  blocked = [KEY]
  const res = await handleOriginal(clientRequest(), env, {})
  assert.equal(res.status, 403)
  assert.match((await res.json()).error, /aren't available/)
})

test('if the check cannot be made, the download is refused', async () => {
  rpcFails = true
  const res = await handleOriginal(clientRequest(), env, {})
  assert.equal(res.status, 503)
})

test('blockedDownloadKeys returns what the database says is blocked', async () => {
  blocked = [KEY]
  assert.deepEqual(await blockedDownloadKeys(env, GID, [KEY, 'other']), [KEY])
  assert.deepEqual(rpcCalls.at(-1), { p_gallery_id: GID, p_keys: [KEY, 'other'] })
})

test('blockedDownloadKeys throws when the database fails', async () => {
  rpcFails = true
  await assert.rejects(() => blockedDownloadKeys(env, GID, [KEY]))
})
