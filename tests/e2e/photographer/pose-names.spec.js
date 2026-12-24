import { photographerState, test, expect } from '../../fixtures/base.js'
import { sb, getPhotographerId } from '../../fixtures/invoices.js'

/**
 * v1.7.0: pose names and descriptions (sql/130, 131).
 * - names and descriptions can be edited in the details panel
 * - an upload keeps its file name as the pose's name
 * - the AI's name and description ideas are only applied when accepted,
 *   one at a time or all together with "Add all suggestions"
 *
 * The AI access check and worker calls (/poses/suggest-tags, /upload) are
 * answered by the test: no real AI call, no file stored. Seeded poses have
 * pw- keys; the uploaded one is named "pw-upload-test". Cleanup removes
 * both, and pw- tags they add to the tag list.
 */

test.use({ storageState: photographerState })

let pid

// 1×1 PNG: enough for the browser to resize and "upload".
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }

async function cleanup() {
  await sb().from('pose_library_images').delete().eq('photographer_id', pid).like('r2_key', '%/poses/library/pw-%')
  await sb().from('pose_library_images').delete().eq('photographer_id', pid).like('title', 'pw-%')
  await sb().from('pose_tag_vocabulary').delete().eq('photographer_id', pid).like('tag', 'pw-%')
  const { data: others } = await sb().from('pose_tag_groups')
    .select('id, pose_tag_vocabulary(id)').eq('photographer_id', pid).ilike('name', 'other')
  const empty = (others || []).filter(g => !g.pose_tag_vocabulary?.length).map(g => g.id)
  if (empty.length) await sb().from('pose_tag_groups').delete().in('id', empty)
}

async function seedPose(fields = {}) {
  const row = {
    id: crypto.randomUUID(), photographer_id: pid,
    r2_key: `photographers/${pid}/poses/library/pw-${crypto.randomUUID()}.webp`,
    file_size: 1000, tags: ['pw-solo'], ...fields,
  }
  const { error } = await sb().from('pose_library_images').insert(row)
  if (error) throw error
  return row
}

async function poseRow(id) {
  const { data } = await sb().from('pose_library_images').select('title, ai_description, suggested_title, suggested_description, tags').eq('id', id).single()
  return data
}

async function openPose(page) {
  await page.goto('/pose-library?tab=library')
  await expect(page.getByRole('heading', { name: 'Pose Library' })).toBeVisible({ timeout: 15000 })
  await page.getByRole('button', { name: 'Pose: pw-solo' }).click()
  const detail = page.getByTestId('pose-detail')
  await expect(detail).toBeVisible()
  return detail
}

test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(cleanup)
test.afterEach(cleanup)

test('a pose can be renamed', async ({ page }) => {
  const pose = await seedPose({ title: 'IMG_2041' })
  const detail = await openPose(page)
  await expect(detail.getByTestId('pose-name')).toHaveText('IMG_2041')
  await detail.getByRole('button', { name: 'Rename pose' }).click()
  await page.getByRole('textbox').last().fill('Over the Shoulder')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(detail.getByTestId('pose-name')).toHaveText('Over the Shoulder')
  await expect.poll(async () => (await poseRow(pose.id)).title, { timeout: 10000 }).toBe('Over the Shoulder')
})

test('a description can be added and edited', async ({ page }) => {
  const pose = await seedPose()
  const detail = await openPose(page)
  const section = detail.getByTestId('pose-description')
  await expect(section.getByText('No description yet.')).toBeVisible()
  await section.getByRole('button', { name: 'Add' }).click()
  const editor = page.getByTestId('pose-description-edit')
  await editor.getByRole('textbox').fill('Leaning on a railing, looking back.')
  await editor.getByRole('button', { name: 'Save' }).click()
  await expect(section).toContainText('Leaning on a railing, looking back.')
  await expect.poll(async () => (await poseRow(pose.id)).ai_description, { timeout: 10000 }).toBe('Leaning on a railing, looking back.')
  await section.getByRole('button', { name: 'Edit' }).click()
  await page.getByTestId('pose-description-edit').getByRole('textbox').fill('')
  await page.getByTestId('pose-description-edit').getByRole('button', { name: 'Save' }).click()
  await expect.poll(async () => (await poseRow(pose.id)).ai_description, { timeout: 10000 }).toBeNull()
})

async function fakeAi(page, reply) {
  await page.route('**/rest/v1/rpc/get_my_ai_tagging_access', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ switched_on: true, premium: true, allowed: true }),
  }))
  await page.route('**/poses/suggest-tags', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    return route.fulfill({
      status: 200, contentType: 'application/json', headers: CORS,
      body: JSON.stringify({ ok: true, suggested_tags: [], suggested_new_tags: [], ...reply }),
    })
  })
}

test('AI name and description ideas are only used when accepted', async ({ page }) => {
  const pose = await seedPose({ title: 'IMG_2041' })
  await fakeAi(page, { suggested_title: 'Over the Shoulder Glance', suggested_description: 'Looking back over the shoulder.' })
  const detail = await openPose(page)
  await detail.getByTestId('pose-suggest-tags').click()
  await expect(detail.getByRole('button', { name: 'Use name Over the Shoulder Glance' })).toBeVisible({ timeout: 10000 })
  await expect(detail.getByTestId('pose-description-idea')).toContainText('Looking back over the shoulder.')
  // Nothing applied yet
  await expect(detail.getByTestId('pose-name')).toHaveText('IMG_2041')
  await expect(detail.getByTestId('pose-description')).toContainText('No description yet.')
  // Use the description, dismiss the name
  await detail.getByRole('button', { name: 'Use description' }).click()
  await expect(detail.getByTestId('pose-description')).toContainText('Looking back over the shoulder.')
  await detail.getByRole('button', { name: 'Dismiss name Over the Shoulder Glance' }).click()
  await expect(detail.getByRole('button', { name: /Use name/ })).toHaveCount(0)
  await expect(detail.getByTestId('pose-name')).toHaveText('IMG_2041')
  await expect.poll(async () => await poseRow(pose.id), { timeout: 10000 }).toEqual({
    title: 'IMG_2041', ai_description: 'Looking back over the shoulder.', suggested_title: null, suggested_description: null, tags: ['pw-solo'],
  })
})

test('Add all suggestions applies the tags, the name and the description', async ({ page }) => {
  const pose = await seedPose({ title: 'IMG_2041', ai_description: 'Old words.' })
  await fakeAi(page, { suggested_tags: ['pw-standing'], suggested_title: 'Hero Stance', suggested_description: 'Standing tall, hands on hips.' })
  const detail = await openPose(page)
  await detail.getByTestId('pose-suggest-tags').click()
  await expect(detail.getByRole('button', { name: 'Add all suggestions' })).toBeVisible({ timeout: 10000 })
  await expect(detail.getByTestId('pose-description')).toContainText('Old words.')
  await detail.getByRole('button', { name: 'Add all suggestions' }).click()
  await expect(detail.getByTestId('pose-name')).toHaveText('Hero Stance')
  await expect(detail.getByTestId('pose-description')).toContainText('Standing tall, hands on hips.')
  await expect(detail.getByRole('button', { name: 'Add all suggestions' })).toHaveCount(0)
  await expect.poll(async () => await poseRow(pose.id), { timeout: 10000 }).toEqual({
    title: 'Hero Stance', ai_description: 'Standing tall, hands on hips.', suggested_title: null, suggested_description: null, tags: ['pw-solo', 'pw-standing'],
  })
})

test('an upload keeps its file name as the pose name', async ({ page }) => {
  await page.route('**/upload', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: true }) })
  })
  await page.goto('/pose-library?tab=library')
  await expect(page.getByRole('heading', { name: 'Pose Library' })).toBeVisible({ timeout: 15000 })
  await page.getByRole('button', { name: 'Upload poses' }).first().click()
  const modal = page.getByTestId('pose-upload-modal')
  await modal.getByTestId('pose-file-input').setInputFiles({ name: 'pw-upload-test.png', mimeType: 'image/png', buffer: PNG })
  await modal.getByRole('button', { name: 'Upload 1 pose' }).click()
  await expect.poll(async () => {
    const { data } = await sb().from('pose_library_images').select('title').eq('photographer_id', pid).eq('title', 'pw-upload-test')
    return data.length
  }, { timeout: 15000 }).toBe(1)
})
