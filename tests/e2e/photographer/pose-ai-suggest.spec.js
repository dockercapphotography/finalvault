import { photographerState, test, expect } from '../../fixtures/base.js'
import { sb, getPhotographerId } from '../../fixtures/invoices.js'

/**
 * v1.7.0 step 4: "Suggest tags" on the Pose Library.
 *
 * The access check (get_my_ai_tagging_access) and the worker's
 * /poses/suggest-tags are both answered by the test, so these never call
 * the real AI or use the daily limit. Seeded poses have keys containing
 * /poses/library/pw- and pw- tags; cleanup removes them and the pw- tags
 * they add to the tag list.
 */

test.use({ storageState: photographerState })

let pid

async function cleanup() {
  await sb().from('pose_library_images').delete().eq('photographer_id', pid).like('r2_key', '%/poses/library/pw-%')
  await sb().from('pose_tag_vocabulary').delete().eq('photographer_id', pid).like('tag', 'pw-%')
  const { data: others } = await sb().from('pose_tag_groups')
    .select('id, pose_tag_vocabulary(id)').eq('photographer_id', pid).ilike('name', 'other')
  const empty = (others || []).filter(g => !g.pose_tag_vocabulary?.length).map(g => g.id)
  if (empty.length) await sb().from('pose_tag_groups').delete().in('id', empty)
}

async function seedPoses(list) {
  const rows = list.map((tags, i) => ({
    id: crypto.randomUUID(),
    photographer_id: pid,
    r2_key: `photographers/${pid}/poses/library/pw-${crypto.randomUUID()}.webp`,
    file_size: 1000,
    tags,
    created_at: new Date(Date.now() - i * 60000).toISOString(),
  }))
  const { error } = await sb().from('pose_library_images').insert(rows)
  if (error) throw error
  return rows
}

async function fakeAccess(page, allowed) {
  await page.route('**/rest/v1/rpc/get_my_ai_tagging_access', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ switched_on: allowed, premium: true, allowed }),
  }))
}

// Answers /poses/suggest-tags with `reply(imageId)` and records the calls.
async function fakeWorker(page, reply, { status = 200, delay = 0 } = {}) {
  const calls = []
  await page.route('**/poses/suggest-tags', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } })
    const { image_id } = JSON.parse(route.request().postData() || '{}')
    calls.push(image_id)
    if (delay) await new Promise(r => setTimeout(r, delay))
    await route.fulfill({
      status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify(reply(image_id)),
    })
  })
  return calls
}

async function openLibrary(page) {
  await page.goto('/pose-library?tab=library')
  await expect(page.getByRole('heading', { name: 'Pose Library' })).toBeVisible({ timeout: 15000 })
  await expect(page.locator('[data-testid="pose-library"] .animate-spin').first()).not.toBeAttached({ timeout: 15000 })
}

async function selectCard(page, name) {
  const card = page.getByTestId('pose-card').filter({ has: page.getByRole('button', { name }) })
  await card.hover()
  await card.getByTestId('pose-select').click()
}

test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(cleanup)
test.afterEach(cleanup)

test('without AI access there is no Suggest tags button', async ({ page }) => {
  await fakeAccess(page, false)
  await seedPoses([['pw-solo']])
  await openLibrary(page)
  await page.getByRole('button', { name: 'Pose: pw-solo' }).click()
  await expect(page.getByTestId('pose-detail')).toBeVisible()
  await expect(page.getByTestId('pose-suggest-tags')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await selectCard(page, 'Pose: pw-solo')
  await expect(page.getByTestId('bulk-tags').first()).toBeVisible()
  await expect(page.getByTestId('bulk-suggest')).toHaveCount(0)
})

test('Suggest tags fills the Suggested tags box for one pose', async ({ page }) => {
  await fakeAccess(page, true)
  const [pose] = await seedPoses([['pw-solo']])
  const calls = await fakeWorker(page, image_id => ({
    ok: true, image_id, suggested_tags: ['pw-standing'], suggested_new_tags: ['pw-cape swirl'], description: 'Standing with a cape.',
  }), { delay: 600 })
  await openLibrary(page)
  await page.getByRole('button', { name: 'Pose: pw-solo' }).click()
  const detail = page.getByTestId('pose-detail')
  const button = detail.getByTestId('pose-suggest-tags')
  await expect(button).toHaveText(/Suggest tags/)
  await button.click()
  await expect(button).toHaveText(/Suggesting/)
  await expect(detail.getByRole('button', { name: 'Add pw-standing' })).toBeVisible({ timeout: 10000 })
  await expect(detail.getByRole('button', { name: 'Add pw-cape swirl' })).toBeVisible()
  await expect(detail.getByText('Standing with a cape.')).toBeVisible()
  await expect(button).toHaveText(/Suggest again/)
  expect(calls).toEqual([pose.id])
  // The description stays once every suggestion has been added.
  await detail.getByRole('button', { name: 'Add all suggestions' }).click()
  await expect(detail.getByRole('button', { name: 'Add pw-standing' })).toHaveCount(0)
  await expect(detail.getByTestId('pose-description')).toHaveText(/Standing with a cape\./)
})

test('bulk Suggest tags runs for every selected pose', async ({ page }) => {
  await fakeAccess(page, true)
  const poses = await seedPoses([['pw-one'], ['pw-two'], ['pw-three']])
  const calls = await fakeWorker(page, image_id => ({
    ok: true, image_id, suggested_tags: ['pw-standing', 'pw-outdoor'], suggested_new_tags: [], description: null,
  }), { delay: 300 })
  await openLibrary(page)
  await selectCard(page, 'Pose: pw-one')
  await selectCard(page, 'Pose: pw-two')
  await page.getByTestId('bulk-suggest').first().click()
  await expect(page.getByText('Suggestions for 2 of 2 poses')).toBeVisible({ timeout: 10000 })
  expect([...calls].sort()).toEqual([poses[0].id, poses[1].id].sort())
  const one = page.getByTestId('pose-card').filter({ has: page.getByRole('button', { name: 'Pose: pw-one' }) })
  const three = page.getByTestId('pose-card').filter({ has: page.getByRole('button', { name: 'Pose: pw-three' }) })
  await expect(one.getByText('2 suggested')).toBeVisible()
  await expect(three.getByText('suggested')).toHaveCount(0)
})

test('a refusal from the worker is shown and stops the run', async ({ page }) => {
  await fakeAccess(page, true)
  await seedPoses([['pw-one'], ['pw-two'], ['pw-three']])
  const calls = await fakeWorker(page, () => ({
    ok: false, error: 'AI tag suggestions are not available for this account right now',
  }), { status: 403 })
  await openLibrary(page)
  await selectCard(page, 'Pose: pw-one')
  await selectCard(page, 'Pose: pw-two')
  await selectCard(page, 'Pose: pw-three')
  await page.getByTestId('bulk-suggest').first().click()
  await expect(page.getByText('AI tag suggestions are not available for this account right now')).toBeVisible({ timeout: 10000 })
  // Two run side by side, so at most two calls go out before the stop.
  expect(calls.length).toBeLessThanOrEqual(2)
})
