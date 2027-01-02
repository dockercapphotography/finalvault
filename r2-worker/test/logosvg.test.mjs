// Logos kept as SVG: served as SVG, and unable to run or load anything.
// Run from the repo root:  node --test r2-worker/test/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handleLogoServe } from '../src/handlers/watermark.js'

const ask = (key, contentType) => handleLogoServe(
  new Request(`https://w.test/logo/${encodeURIComponent(key)}`),
  { BUCKET: { get: async () => ({ body: 'x', httpMetadata: { contentType } }) } },
  { 'Access-Control-Allow-Origin': '*' })

test('an SVG logo comes with headers that stop scripts', async () => {
  const r = await ask('photographers/p1/logos/logo-1-white.svg', 'image/svg+xml')
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('content-type'), 'image/svg+xml')
  assert.match(r.headers.get('content-security-policy'), /default-src 'none'.*sandbox/)
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff')
})

test('a PNG logo is served as before', async () => {
  const r = await ask('photographers/p1/logos/logo-1-white.svg.png', 'image/png')
  assert.equal(r.headers.get('content-security-policy'), null)
})

test('only logos are public', async () => {
  assert.equal((await ask('photographers/p1/watermarks/wm-1.png', 'image/png')).status, 403)
})
