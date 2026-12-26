import { photographerState, test, expect } from '../../fixtures/base.js'
import { sb, getPhotographerId } from '../../fixtures/invoices.js'

/**
 * v1.7.1 item 8: a new tag the AI suggests names one of the photographer's own
 * groups, the suggestion chip says "in <group>", and adding it puts the tag in
 * that group (a group that doesn't exist falls back to "Other").
 *
 * Suggestions are seeded straight onto the pose, so the AI is never called.
 * Groups start with "PW ", tags with "pw-"; cleanup removes both.
 */

test.use({ storageState: photographerState })

let pid

async function cleanup() {
  await sb().from('pose_library_images').delete().eq('photographer_id', pid).like('r2_key', '%/poses/library/pw-%')
  await sb().from('pose_tag_vocabulary').delete().eq('photographer_id', pid).like('tag', 'pw-%')
  await sb().from('pose_tag_groups').delete().eq('photographer_id', pid).like('name', 'PW %')
  const { data: others } = await sb().from('pose_tag_groups')
    .select('id, pose_tag_vocabulary(id)').eq('photographer_id', pid).ilike('name', 'other')
  const empty = (others || []).filter(g => !g.pose_tag_vocabulary?.length).map(g => g.id)
  if (empty.length) await sb().from('pose_tag_groups').delete().in('id', empty)
}

async function seedPose(fields) {
  const row = {
    id: crypto.randomUUID(), photographer_id: pid, tags: ['pw-solo'],
    r2_key: `photographers/${pid}/poses/library/pw-${crypto.randomUUID()}.webp`, file_size: 1000,
    ...fields,
  }
  const { error } = await sb().from('pose_library_images').insert(row)
  if (error) throw error
  return row
}

async function groupOf(tag) {
  const { data } = await sb().from('pose_tag_vocabulary').select('pose_tag_groups(name)').eq('photographer_id', pid).eq('tag', tag).maybeSingle()
  return data?.pose_tag_groups?.name ?? null
}

async function openPose(page) {
  await page.goto('/pose-library?tab=library')
  await expect(page.getByRole('heading', { name: 'Pose Library' })).toBeVisible({ timeout: 15000 })
  await page.getByRole('button', { name: 'Pose: pw-solo' }).click()
  const detail = page.getByTestId('pose-detail')
  await expect(detail).toBeVisible({ timeout: 15000 })
  return detail
}

// The starter tag list is made the first time the page opens; open it once so
// the seeded tags and groups are not racing it.
async function warmUp(page) {
  await page.goto('/pose-library?tab=tags')
  await expect(page.getByRole('heading', { name: 'Pose Library' })).toBeVisible({ timeout: 15000 })
  await page.waitForLoadState('networkidle').catch(() => {})
}

test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(cleanup)
test.afterEach(cleanup)

test('the suggestion says which of your groups it joins, and adding it puts the tag there', async ({ page }) => {
  await warmUp(page)
  const { error } = await sb().from('pose_tag_groups').insert({ photographer_id: pid, name: 'PW Lighting', sort_order: 900 })
  if (error) throw error
  const pose = await seedPose({ suggested_new_tags: ['pw-rim light'], suggested_new_tag_groups: { 'pw-rim light': 'PW Lighting' } })
  const detail = await openPose(page)
  await expect(detail.getByTestId('suggested-tag-group')).toHaveText('in PW Lighting', { timeout: 10000 })
  await detail.getByRole('button', { name: 'Add pw-rim light' }).click()
  await expect(detail.getByRole('button', { name: 'Add pw-rim light' })).toHaveCount(0, { timeout: 10000 })
  await expect.poll(async () => groupOf('pw-rim light'), { timeout: 10000 }).toBe('PW Lighting')
  const { data } = await sb().from('pose_library_images').select('tags, suggested_new_tags, suggested_new_tag_groups').eq('id', pose.id).single()
  expect(data.tags).toContain('pw-rim light')
  expect(data.suggested_new_tags).toEqual([])
  expect(data.suggested_new_tag_groups).toEqual({})
})

test('a group name that is not yours shows "in Other" and the tag joins Other', async ({ page }) => {
  await warmUp(page)
  await seedPose({ suggested_new_tags: ['pw-cape swirl'], suggested_new_tag_groups: { 'pw-cape swirl': 'PW Nonexistent' } })
  const detail = await openPose(page)
  await expect(detail.getByTestId('suggested-tag-group')).toHaveText('in PW Nonexistent', { timeout: 10000 })
  await detail.getByRole('button', { name: 'Add pw-cape swirl' }).click()
  await expect.poll(async () => groupOf('pw-cape swirl'), { timeout: 10000 }).toMatch(/^other$/i)
})

test('a suggestion with no group named shows "in Other"', async ({ page }) => {
  await warmUp(page)
  await seedPose({ suggested_new_tags: ['pw-wind'], suggested_new_tag_groups: {} })
  const detail = await openPose(page)
  await expect(detail.getByTestId('suggested-tag-group')).toHaveText('in Other', { timeout: 10000 })
})

test('dismissing a suggestion adds nothing to the tag list', async ({ page }) => {
  await warmUp(page)
  const pose = await seedPose({ suggested_new_tags: ['pw-mist'], suggested_new_tag_groups: { 'pw-mist': 'Other' } })
  const detail = await openPose(page)
  await detail.getByRole('button', { name: 'Dismiss pw-mist' }).click()
  await expect(detail.getByRole('button', { name: 'Add pw-mist' })).toHaveCount(0, { timeout: 10000 })
  expect(await groupOf('pw-mist')).toBeNull()
  const { data } = await sb().from('pose_library_images').select('tags').eq('id', pose.id).single()
  expect(data.tags).not.toContain('pw-mist')
})
