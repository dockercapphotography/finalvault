import { photographerState, test, expect } from '../../fixtures/base.js'
import { sb, getPhotographerId } from '../../fixtures/invoices.js'

/**
 * v1.7.0 step 3d: the Tag list tab on Pose Library (/pose-library?tab=tags).
 *
 * Everything seeded here is marked so cleanup can find it: pose keys contain
 * /poses/library/pw-, tags start with "pw-", groups start with "PW ". Tags
 * on seeded poses join the tag list by themselves (129), in "Other", so
 * cleanup also removes pw- tags from the list and an "Other" group that is
 * left empty.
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

async function tagRow(tag) {
  const { data } = await sb().from('pose_tag_vocabulary')
    .select('tag, definition, manual_only, group_id').eq('photographer_id', pid).eq('tag', tag).maybeSingle()
  return data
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

function groupSection(page, name) {
  return page.getByTestId('pose-tag-group').filter({ has: page.getByRole('heading', { name, exact: true }) })
}

// The full list is long (the starter list has 119 tags), so tests narrow
// it to their own pw- tags and PW groups first. Then nothing needs
// scrolling, which matters because PortalMenu closes when the page scrolls.
async function showOnlyTestTags(page) {
  await page.locator('input[placeholder="Search tags or definitions…"]:visible').fill('pw')
  await expect(page.getByTestId('pose-tag-group').first()).toBeVisible({ timeout: 10000 })
}

async function openMenu(page, label, item) {
  const trigger = page.getByRole('button', { name: label, exact: true })
  await trigger.scrollIntoViewIfNeeded()
  await page.waitForTimeout(200)
  await trigger.click()
  const entry = page.getByText(item, { exact: true })
  await expect(entry).toBeVisible({ timeout: 5000 })
  await entry.click()
}

test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(cleanup)
test.afterEach(cleanup)

test('a tag typed on a pose shows in Other, and its count opens those poses', async ({ page }) => {
  await openLibrary(page)
  await seedPoses([['pw-cape']])
  await page.getByTestId('pose-tab-tags').click()
  await expect(page).toHaveURL(/tab=tags/)
  const other = groupSection(page, 'Other')
  await expect(other.getByTestId('pose-tag-row').filter({ hasText: 'pw-cape' })).toBeVisible({ timeout: 15000 })
  await other.getByRole('button', { name: '1 pose' }).click()
  await expect(page).not.toHaveURL(/tab=tags/)
  await expect(page.getByRole('button', { name: 'Pose: pw-cape' })).toBeVisible({ timeout: 15000 })
  await expect(page.getByText('1 tag filter')).toBeVisible()
})

test('a new group and a tag in it are saved', async ({ page }) => {
  await openLibrary(page, '?tab=tags')
  await page.getByRole('button', { name: 'New Group' }).first().click()
  await page.getByRole('textbox').last().fill('PW Props')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  const props = groupSection(page, 'PW Props')
  await expect(props).toBeVisible({ timeout: 10000 })
  await props.getByTestId('pose-tag-add').click()
  await page.getByRole('textbox').last().fill('  PW-Umbrella ')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(props.getByTestId('pose-tag-row').filter({ hasText: 'pw-umbrella' })).toBeVisible({ timeout: 10000 })
  await expect.poll(async () => (await tagRow('pw-umbrella'))?.group_id, { timeout: 10000 })
    .toBe((await sb().from('pose_tag_groups').select('id').eq('photographer_id', pid).eq('name', 'PW Props').single()).data.id)
})

test('editing a tag saves its definition, manual only and group', async ({ page }) => {
  await seedGroup('PW Alpha', ['pw-lean'])
  const beta = await seedGroup('PW Beta')
  await openLibrary(page, '?tab=tags')
  await showOnlyTestTags(page)
  await groupSection(page, 'PW Alpha').getByRole('button', { name: 'pw-lean', exact: true }).click()
  const edit = page.getByTestId('pose-tag-edit')
  await expect(edit).toBeVisible()
  await edit.getByRole('textbox').nth(1).fill('leaning on a wall or rail')
  await edit.getByText('Manual only', { exact: true }).click()
  await edit.getByTestId('pose-tag-edit-group').selectOption(beta.id)
  await edit.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(edit).not.toBeVisible({ timeout: 10000 })
  await expect.poll(() => tagRow('pw-lean'), { timeout: 10000 })
    .toEqual({ tag: 'pw-lean', definition: 'leaning on a wall or rail', manual_only: true, group_id: beta.id })
  const row = groupSection(page, 'PW Beta').getByTestId('pose-tag-row').filter({ hasText: 'pw-lean' })
  await expect(row).toBeVisible({ timeout: 10000 })
  await expect(row.getByText('Manual only')).toBeVisible()
})

test('renaming a tag onto another one merges them on every pose', async ({ page }) => {
  await seedGroup('PW Merge', ['pw-sit', 'pw-seated'])
  const [pose] = await seedPoses([['pw-sit', 'pw-solo']])
  await openLibrary(page, '?tab=tags')
  await showOnlyTestTags(page)
  await groupSection(page, 'PW Merge').getByRole('button', { name: 'pw-sit', exact: true }).click()
  const edit = page.getByTestId('pose-tag-edit')
  await edit.getByRole('textbox').first().fill('pw-seated')
  await expect(edit.getByText('Saving merges the two')).toBeVisible()
  await edit.getByRole('button', { name: 'Merge' }).click()
  await expect(edit).not.toBeVisible({ timeout: 10000 })
  await expect.poll(() => poseTags(pose.id), { timeout: 10000 }).toEqual(['pw-seated', 'pw-solo'])
  expect(await tagRow('pw-sit')).toBeNull()
  await expect(groupSection(page, 'PW Merge').getByTestId('pose-tag-row')).toHaveCount(1, { timeout: 10000 })
})

test('deleting a tag takes it off its poses', async ({ page }) => {
  await seedGroup('PW Gone', ['pw-drop'])
  const [pose] = await seedPoses([['pw-drop', 'pw-keep']])
  await openLibrary(page, '?tab=tags')
  await showOnlyTestTags(page)
  await openMenu(page, 'More actions for pw-drop', 'Delete')
  await expect(page.getByText('off the 1 pose that has it')).toBeVisible()
  await page.getByRole('button', { name: 'Delete tag' }).click()
  await expect.poll(() => poseTags(pose.id), { timeout: 10000 }).toEqual(['pw-keep'])
  expect(await tagRow('pw-drop')).toBeNull()
})

test('deleting a group can move its tags to another group', async ({ page }) => {
  await seedGroup('PW Old', ['pw-one', 'pw-two'])
  const target = await seedGroup('PW New', ['pw-three'])
  const [pose] = await seedPoses([['pw-one']])
  await openLibrary(page, '?tab=tags')
  await showOnlyTestTags(page)
  await openMenu(page, 'More actions for group PW Old', 'Delete group')
  const dialog = page.getByTestId('pose-tag-group-delete')
  await dialog.getByTestId('pose-tag-group-delete-target').selectOption(target.id)
  await dialog.getByRole('button', { name: 'Delete group' }).click()
  await expect(groupSection(page, 'PW Old')).toHaveCount(0, { timeout: 10000 })
  await expect(groupSection(page, 'PW New').getByTestId('pose-tag-row')).toHaveCount(3, { timeout: 10000 })
  expect((await tagRow('pw-one')).group_id).toBe(target.id)
  expect(await poseTags(pose.id)).toEqual(['pw-one'])
})
