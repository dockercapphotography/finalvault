import { photographerState, test, expect } from '../../fixtures/base.js'
import { sb, getPhotographerId } from '../../fixtures/invoices.js'

/**
 * v1.7.1 item 7: Tidy up on the Tags tab, and "Did you mean" on new tags.
 *
 * Poses are seeded with the service key, as in pose-tag-list.spec.js: pose
 * keys contain /poses/library/pw-, tags start with "pw-", groups start with
 * "PW ". Tags on seeded poses join the tag list in "Other" by themselves, so
 * cleanup also removes pw- tags, an empty "Other" group, and the "Not
 * duplicates" answers these tests leave behind.
 */

test.use({ storageState: photographerState })

let pid

async function cleanup() {
  await sb().from('pose_library_images').delete().eq('photographer_id', pid).like('r2_key', '%/poses/library/pw-%')
  await sb().from('pose_tag_vocabulary').delete().eq('photographer_id', pid).like('tag', 'pw-%')
  await sb().from('pose_tag_groups').delete().eq('photographer_id', pid).like('name', 'PW %')
  await sb().from('pose_tag_dismissals').delete().eq('photographer_id', pid).like('signature', '%pw-%')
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

async function seedGroup(name, tags = []) {
  const { data: group, error } = await sb().from('pose_tag_groups')
    .insert({ photographer_id: pid, name, sort_order: 900 }).select().single()
  if (error) throw error
  if (tags.length) {
    const { error: e2 } = await sb().from('pose_tag_vocabulary')
      .insert(tags.map((tag, i) => ({ photographer_id: pid, group_id: group.id, tag, sort_order: i + 1 })))
    if (e2) throw e2
  }
  return group
}

async function poseTags(id) {
  const { data } = await sb().from('pose_library_images').select('tags').eq('id', id).single()
  return data.tags
}

// Opening the page also sets up the starter tag list for a fresh account,
// which has to exist before tags on seeded poses can join it.
async function openLibrary(page, query = '?tab=library') {
  await page.goto(`/pose-library${query}`)
  await expect(page.getByRole('heading', { name: 'Pose Library' })).toBeVisible({ timeout: 15000 })
  await expect(page.locator('[data-testid="pose-library"] .animate-spin').first()).not.toBeAttached({ timeout: 15000 })
}

// Opens the page once before seeding, so the account's starter tag list exists
// and the seeded poses' tags join it.
async function warmUp(page) {
  await openLibrary(page, '?tab=tags')
}

async function openTidy(page) {
  await openLibrary(page, '?tab=tags')
  await page.getByRole('button', { name: 'Tidy up' }).click()
  await expect(page.getByTestId('pose-tag-tidy')).toBeVisible()
  // The duplicate check waits for the saved "Not duplicates" answers.
  await expect(page.getByText('Looking through your tags\u2026')).toHaveCount(0, { timeout: 15000 })
}

test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(cleanup)
test.afterEach(cleanup)

test('Tidy up finds tags with the same words, and merging puts the poses on the one you keep', async ({ page }) => {
  await warmUp(page)
  const [a, b, c] = await seedPoses([['pw-legs-focus'], ['pw-leg-focus'], ['pw-legs-focus']])
  await openTidy(page)
  const cluster = page.getByTestId('tidy-cluster').filter({ hasText: 'pw-leg' })
  await expect(cluster).toHaveCount(1)
  await cluster.getByRole('radio', { name: 'Keep pw-legs-focus' }).check()
  await cluster.getByRole('button', { name: /^Merge into/ }).click()
  await expect.poll(() => poseTags(b.id), { timeout: 10000 }).toEqual(['pw-legs-focus'])
  expect(await poseTags(a.id)).toEqual(['pw-legs-focus'])
  expect(await poseTags(c.id)).toEqual(['pw-legs-focus'])
  await expect(page.getByTestId('tidy-cluster').filter({ hasText: 'pw-leg' })).toHaveCount(0)
})

test('Not duplicates is remembered, also after a reload', async ({ page }) => {
  await warmUp(page)
  await seedPoses([['pw-sit-down'], ['pw-sits-down']])
  await openTidy(page)
  const cluster = page.getByTestId('tidy-cluster').filter({ hasText: 'pw-sit' })
  await expect(cluster).toHaveCount(1)
  await cluster.getByRole('button', { name: 'Not duplicates' }).click()
  await expect(cluster).toHaveCount(0)
  await expect.poll(async () => {
    const { data } = await sb().from('pose_tag_dismissals').select('signature').eq('photographer_id', pid).like('signature', '%pw-%')
    return data.length
  }, { timeout: 10000 }).toBeGreaterThan(0)

  await openTidy(page)
  await expect(page.getByTestId('tidy-duplicates')).toBeVisible()
  await expect(page.getByTestId('tidy-cluster').filter({ hasText: 'pw-sit' })).toHaveCount(0)
})

test('a tag that landed in Other can be moved to a group from Tidy up', async ({ page }) => {
  await warmUp(page)
  const group = await seedGroup('PW Tidy Group')
  await seedPoses([['pw-moveme']])
  await openTidy(page)
  const row = page.getByTestId('tidy-other-row').filter({ hasText: 'pw-moveme' })
  await expect(row).toHaveCount(1)
  await row.getByTestId('tidy-move').selectOption({ label: 'PW Tidy Group' })
  await expect.poll(async () => {
    const { data } = await sb().from('pose_tag_vocabulary').select('group_id').eq('photographer_id', pid).eq('tag', 'pw-moveme').maybeSingle()
    return data?.group_id
  }, { timeout: 10000 }).toBe(group.id)
  await expect(page.getByTestId('tidy-other-row').filter({ hasText: 'pw-moveme' })).toHaveCount(0)
})

test('a tag used on no pose is deleted only after a second confirmation', async ({ page }) => {
  await seedGroup('PW Tidy Group', ['pw-never-used'])
  await openTidy(page)
  const row = page.getByTestId('tidy-unused-row').filter({ hasText: 'pw-never-used' })
  await expect(row).toHaveCount(1)
  await row.getByRole('checkbox', { name: 'Select pw-never-used' }).check()
  await page.getByRole('button', { name: /^Delete selected/ }).click()
  await expect(page.getByTestId('tidy-confirm')).toBeVisible()
  // Cancel leaves it alone.
  await page.getByTestId('tidy-confirm').getByRole('button', { name: 'Cancel' }).click()
  const { data: still } = await sb().from('pose_tag_vocabulary').select('id').eq('photographer_id', pid).eq('tag', 'pw-never-used')
  expect(still).toHaveLength(1)

  await page.getByRole('button', { name: /^Delete selected/ }).click()
  await page.getByTestId('tidy-confirm').getByRole('button', { name: 'Yes, delete' }).click()
  await expect.poll(async () => {
    const { data } = await sb().from('pose_tag_vocabulary').select('id').eq('photographer_id', pid).eq('tag', 'pw-never-used')
    return data.length
  }, { timeout: 10000 }).toBe(0)
})

test('a new tag that looks like one you have asks first, and "use" picks the existing one', async ({ page }) => {
  await warmUp(page)
  const [, plain] = await seedPoses([['pw-bridal'], []])
  await openLibrary(page)
  await page.getByRole('button', { name: 'Untagged pose' }).click()
  const detail = page.getByTestId('pose-detail')
  await expect(detail).toBeVisible()
  const tagBox = detail.locator('input:not([data-testid="folder-combobox-input"])').first()
  await tagBox.fill('pw-bridals')
  await tagBox.press('Enter')
  await expect(page.getByTestId('tag-similar')).toBeVisible()
  // Nothing is added until the question is answered.
  expect(await poseTags(plain.id)).toEqual([])
  await page.getByTestId('tag-similar-use').first().click()
  await expect.poll(() => poseTags(plain.id), { timeout: 10000 }).toEqual(['pw-bridal'])
})

test('"Keep as new" adds the tag as typed', async ({ page }) => {
  await warmUp(page)
  const [, plain] = await seedPoses([['pw-bridal'], []])
  await openLibrary(page)
  await page.getByRole('button', { name: 'Untagged pose' }).click()
  const detail = page.getByTestId('pose-detail')
  await expect(detail).toBeVisible()
  const tagBox = detail.locator('input:not([data-testid="folder-combobox-input"])').first()
  await tagBox.fill('pw-bridals')
  await tagBox.press('Enter')
  await page.getByTestId('tag-similar-keep').click()
  await expect.poll(() => poseTags(plain.id), { timeout: 10000 }).toEqual(['pw-bridals'])
})
