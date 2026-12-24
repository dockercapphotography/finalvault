import { photographerState, test, expect } from '../../fixtures/base.js'
import { sb, getPhotographerId } from '../../fixtures/invoices.js'

/**
 * v1.7.0: rotating a pose image from its details panel.
 *
 * The worker is answered by the test (with the service worker blocked): /preview returns a 40×20 landscape
 * PNG, /upload and /delete just say ok and are recorded. So no real file is
 * stored or deleted, but the pose row really changes. Seeded poses are
 * titled "pw-rotate"; cleanup goes by title because a rotated pose gets a
 * new key.
 */

// The app's service worker fetches images itself, and Playwright can't
// intercept requests a service worker makes, so the fake /preview below
// would be skipped. Block it for these tests.
test.use({ storageState: photographerState, serviceWorkers: 'block' })

let pid

const LANDSCAPE_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAUCAIAAABwJOjsAAAAKElEQVR4nGP4z8BANqJA639KtI5aPGrxqMWjFo9aPGrxqMWjFg8xiwFg7R0O36r+MwAAAABJRU5ErkJggg==', 'base64')
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }

async function cleanup() {
  await sb().from('pose_library_images').delete().eq('photographer_id', pid).like('title', 'pw-%')
  await sb().from('pose_tag_vocabulary').delete().eq('photographer_id', pid).like('tag', 'pw-%')
  const { data: others } = await sb().from('pose_tag_groups')
    .select('id, pose_tag_vocabulary(id)').eq('photographer_id', pid).ilike('name', 'other')
  const empty = (others || []).filter(g => !g.pose_tag_vocabulary?.length).map(g => g.id)
  if (empty.length) await sb().from('pose_tag_groups').delete().in('id', empty)
}

// Fakes the worker and records what the page asked it to do.
async function fakeWorker(page) {
  const calls = { uploads: [], deletes: [] }
  await page.route('**/preview/**', route => route.fulfill({ status: 200, contentType: 'image/png', headers: CORS, body: LANDSCAPE_PNG }))
  await page.route('**/upload', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    calls.uploads.push(route.request().postDataBuffer()?.length || 0)
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: true }) })
  })
  await page.route('**/delete/**', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    calls.deletes.push(decodeURIComponent(new URL(route.request().url()).pathname.split('/delete/')[1]))
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: true }) })
  })
  return calls
}

async function seedPose() {
  const row = {
    id: crypto.randomUUID(), photographer_id: pid, title: 'pw-rotate',
    r2_key: `photographers/${pid}/poses/library/pw-${crypto.randomUUID()}.webp`,
    file_size: 1000, width: 40, height: 20, tags: ['pw-rotate'],
  }
  const { error } = await sb().from('pose_library_images').insert(row)
  if (error) throw error
  return row
}

async function poseRow(id) {
  const { data } = await sb().from('pose_library_images').select('r2_key, width, height, file_size').eq('id', id).single()
  return data
}

async function openPose(page) {
  await page.goto('/pose-library?tab=library')
  await expect(page.getByRole('heading', { name: 'Pose Library' })).toBeVisible({ timeout: 15000 })
  await page.getByRole('button', { name: 'Pose: pw-rotate' }).click()
  const detail = page.getByTestId('pose-detail')
  await expect(detail.getByTestId('pose-detail-image')).toBeVisible({ timeout: 10000 })
  return detail
}

test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(cleanup)
test.afterEach(cleanup)

test('rotating saves a new image the other way round and deletes the old one', async ({ page }) => {
  const pose = await seedPose()
  const calls = await fakeWorker(page)
  const detail = await openPose(page)
  await detail.getByRole('button', { name: 'Rotate right' }).click()
  await expect(detail.getByTestId('pose-rotate-bar')).toContainText('Turned 90° right')
  await detail.getByRole('button', { name: 'Save rotation' }).click()
  await expect(page.getByText('Image rotated')).toBeVisible({ timeout: 10000 })
  await expect(detail.getByTestId('pose-rotate-bar')).toHaveCount(0)
  const after = await poseRow(pose.id)
  expect(after.r2_key).not.toBe(pose.r2_key)
  expect(after.r2_key).toMatch(new RegExp(`^photographers/${pid}/poses/library/[0-9a-f-]+\\.(webp|jpg)$`))
  expect({ width: after.width, height: after.height }).toEqual({ width: 20, height: 40 })
  expect(after.file_size).toBeGreaterThan(0)
  expect(calls.uploads).toHaveLength(1)
  expect(calls.deletes).toEqual([pose.r2_key])
})

test('turning twice is 180°, and turning back to start needs no save', async ({ page }) => {
  const pose = await seedPose()
  const calls = await fakeWorker(page)
  const detail = await openPose(page)
  await detail.getByRole('button', { name: 'Rotate left' }).click()
  await expect(detail.getByTestId('pose-rotate-bar')).toContainText('Turned 90° left')
  await detail.getByRole('button', { name: 'Rotate left' }).click()
  await expect(detail.getByTestId('pose-rotate-bar')).toContainText('Turned 180°')
  await detail.getByRole('button', { name: 'Rotate right' }).click()
  await detail.getByRole('button', { name: 'Rotate right' }).click()
  await expect(detail.getByTestId('pose-rotate-bar')).toHaveCount(0)
  expect(calls.uploads).toHaveLength(0)
  expect((await poseRow(pose.id)).r2_key).toBe(pose.r2_key)
})

test('Cancel puts the image back without saving anything', async ({ page }) => {
  const pose = await seedPose()
  const calls = await fakeWorker(page)
  const detail = await openPose(page)
  await detail.getByRole('button', { name: 'Rotate right' }).click()
  await detail.getByRole('button', { name: 'Cancel' }).click()
  await expect(detail.getByTestId('pose-rotate-bar')).toHaveCount(0)
  await expect(detail.getByTestId('pose-detail-image')).not.toHaveAttribute('style', /rotate\(/)
  expect(calls.uploads).toHaveLength(0)
  expect(calls.deletes).toHaveLength(0)
  expect(await poseRow(pose.id)).toEqual({ r2_key: pose.r2_key, width: 40, height: 20, file_size: 1000 })
})
