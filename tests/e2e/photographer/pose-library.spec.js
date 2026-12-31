import { photographerState, test, expect } from '../../fixtures/base.js'
import { sb, getPhotographerId } from '../../fixtures/invoices.js'

/**
 * v1.7.0 step 3: the Pose Library page (/pose-library).
 *
 * Poses are seeded straight into pose_library_images with the service key;
 * no file is uploaded, so previews show the "no image" icon. Every seeded
 * key contains /poses/library/pw- and every seeded folder starts with "PW ",
 * and both are removed after each test. Rows are deleted directly, so no
 * storage counter is touched (seeding never added to it either).
 */

test.use({ storageState: photographerState })

let pid

async function cleanup() {
  // A shot list holding a seeded pose keeps it from being deleted (v1.7.3 bulk delete tests).
  await sb().from('sessions').delete().eq('photographer_id', pid).like('name', 'pw-pose bulk%')
  await sb().from('pose_folders').delete().eq('photographer_id', pid).like('name', 'PW %')
  await sb().from('pose_library_images').delete().eq('photographer_id', pid).like('r2_key', '%/poses/library/pw-%')
  // Tags on seeded poses join the tag list in "Other" (129).
  await sb().from('pose_tag_vocabulary').delete().eq('photographer_id', pid).like('tag', 'pw-%')
  const { data: others } = await sb().from('pose_tag_groups')
    .select('id, pose_tag_vocabulary(id)').eq('photographer_id', pid).ilike('name', 'other')
  const empty = (others || []).filter(g => !g.pose_tag_vocabulary?.length).map(g => g.id)
  if (empty.length) await sb().from('pose_tag_groups').delete().in('id', empty)
}

async function seedPoses(list) {
  const rows = list.map((p, i) => ({
    id: crypto.randomUUID(),
    photographer_id: pid,
    r2_key: `photographers/${pid}/poses/library/pw-${crypto.randomUUID()}.webp`,
    file_size: 1000,
    tags: p.tags || [],
    suggested_tags: p.suggested_tags || [],
    suggested_new_tags: p.suggested_new_tags || [],
    archived_at: p.archived ? new Date().toISOString() : null,
    // Newest first in the grid: list order = grid order
    created_at: new Date(Date.now() - i * 60000).toISOString(),
  }))
  const { error } = await sb().from('pose_library_images').insert(rows)
  if (error) throw error
  return rows
}

async function seedFolder(name, poseIds = []) {
  const { data, error } = await sb().from('pose_folders').insert({ photographer_id: pid, name }).select().single()
  if (error) throw error
  if (poseIds.length) {
    const { error: e2 } = await sb().from('pose_folder_items')
      .insert(poseIds.map(image_id => ({ folder_id: data.id, image_id, photographer_id: pid })))
    if (e2) throw e2
  }
  return data
}

async function openLibrary(page, query = '?tab=library') {
  await page.goto(`/pose-library${query}`)
  await expect(page.getByTestId('pose-library')).toBeVisible({ timeout: 15000 })
  await expect(page.locator('[data-testid="pose-library"] .animate-spin').first()).not.toBeAttached({ timeout: 15000 })
}

test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(cleanup)
test.afterEach(cleanup)

test('Pose Library is in the sidebar and lists poses, flagging untagged ones', async ({ page }) => {
  await seedPoses([{ tags: ['pw-couple', 'pw-hug'] }, { tags: [] }])
  await page.goto('/sessions')
  await page.getByRole('link', { name: 'Pose Library' }).first().click()
  await expect(page).toHaveURL(/\/pose-library/)
  // The page opens on Folders; All poses is the grid.
  await expect(page.getByTestId('pose-tab-folders')).toHaveAttribute('aria-selected', 'true', { timeout: 15000 })
  await page.getByTestId('pose-tab-library').click()
  await expect(page.getByRole('button', { name: 'Pose: pw-couple, pw-hug' })).toBeVisible({ timeout: 15000 })
  await expect(page.getByRole('button', { name: 'Untagged pose' })).toBeVisible()
  await expect(page.getByText('Untagged', { exact: true })).toBeVisible()
})

test('adding a tag in the detail panel saves it', async ({ page }) => {
  const [pose] = await seedPoses([{ tags: ['pw-solo'] }])
  await openLibrary(page)
  await page.getByRole('button', { name: 'Pose: pw-solo' }).click()
  const detail = page.getByTestId('pose-detail')
  await expect(detail).toBeVisible()
  // The tag box's "Add a tag…" hint only shows while a pose has no tags.
  // The folder field sits in the same panel, so pick the tag box by what it is not.
  const tagBox = detail.locator('input:not([data-testid="folder-combobox-input"])').first()
  await tagBox.fill('pw-standing')
  await tagBox.press('Enter')
  // A new tag that looks like one on the list (pw-stand) asks first. Keep it as new.
  const keepNew = page.getByTestId('tag-similar-keep')
  await keepNew.waitFor({ state: 'visible', timeout: 2000 }).then(() => keepNew.click()).catch(() => {})
  await expect.poll(async () => {
    const { data } = await sb().from('pose_library_images').select('tags').eq('id', pose.id).single()
    return data.tags
  }, { timeout: 10000 }).toEqual(['pw-solo', 'pw-standing'])
})

test('accepting one suggested tag adds it and takes it off the suggestions', async ({ page }) => {
  const [pose] = await seedPoses([{ tags: ['pw-couple'], suggested_tags: ['pw-dip', 'pw-kiss'] }])
  await openLibrary(page)
  await expect(page.getByText('2 suggested')).toBeVisible()
  await page.getByRole('button', { name: 'Pose: pw-couple' }).click()
  await page.getByRole('button', { name: 'Add pw-dip' }).click()
  await expect.poll(async () => {
    const { data } = await sb().from('pose_library_images').select('tags, suggested_tags').eq('id', pose.id).single()
    return data
  }, { timeout: 10000 }).toEqual({ tags: ['pw-couple', 'pw-dip'], suggested_tags: ['pw-kiss'] })
})

test('the folder filter shows only that folder, and "Not in a folder" the rest', async ({ page }) => {
  const [a, b, c] = await seedPoses([{ tags: ['pw-a'] }, { tags: ['pw-b'] }, { tags: ['pw-c'] }])
  const folder = await seedFolder('PW Engagement', [a.id, b.id])
  await openLibrary(page, `?folder=${folder.id}`)
  await expect(page.getByRole('button', { name: 'Pose: pw-a' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Pose: pw-b' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Pose: pw-c' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'PW Engagement' })).toBeVisible()

  await openLibrary(page, '?folder=__none')
  await expect(page.getByRole('button', { name: 'Pose: pw-c' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Pose: pw-a' })).toHaveCount(0)
  expect(c.id).toBeTruthy()
})

test('the home page shows folder cards, and a folder page filters by its own tags', async ({ page }) => {
  const [a, b, c] = await seedPoses([{ tags: ['pw-veil', 'pw-stand'] }, { tags: ['pw-stand'] }, { tags: ['pw-loose'] }])
  const folder = await seedFolder('PW Bridal', [a.id, b.id])
  await openLibrary(page, '')
  await expect(page.getByTestId('pose-tab-folders')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('pose-folder-card').filter({ hasText: 'PW Bridal' })).toContainText('2')
  await expect(page.getByTestId('pose-folder-card-all')).toBeVisible()
  await expect(page.getByTestId('pose-folder-card-none')).toBeVisible()
  await page.getByTestId('pose-folder-card').filter({ hasText: 'PW Bridal' }).click()
  await expect(page).toHaveURL(new RegExp(`folder=${folder.id}`))
  await expect(page.getByRole('heading', { name: 'PW Bridal' })).toBeVisible()
  await expect(page.getByTestId('pose-card')).toHaveCount(2)
  // The folder's tags (with counts) are in Filters & sort, under Has tags
  await page.getByRole('button', { name: 'Filters & sort' }).click()
  await page.getByRole('button', { name: 'Has tags' }).click()
  await expect(page.getByRole('button', { name: /^pw-stand \(2\)$/ })).toBeVisible()
  await page.getByRole('button', { name: /^pw-veil \(1\)$/ }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('pose-card')).toHaveCount(1)
  await page.getByTestId('pose-folder-header').getByRole('button', { name: 'Cover Image' }).click()
  await expect(page.getByTestId('pose-cover-modal')).toBeVisible()
  await expect(page.getByTestId('pose-cover-option')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('pose-cover-modal')).toHaveCount(0)
  await page.getByRole('navigation').getByRole('button', { name: 'Pose Library' }).click()
  await expect(page.getByTestId('pose-folders-home')).toBeVisible()
  expect(c.id).toBeTruthy()
})

test('selecting poses and adding them to a folder saves both', async ({ page }) => {
  const [a, b] = await seedPoses([{ tags: ['pw-a'] }, { tags: ['pw-b'] }, { tags: ['pw-c'] }])
  const folder = await seedFolder('PW Wedding')
  await openLibrary(page)
  for (const name of ['Pose: pw-a', 'Pose: pw-b']) {
    const card = page.getByTestId('pose-card').filter({ has: page.getByRole('button', { name, exact: true }) })
    await card.hover()
    await card.getByTestId('pose-select').click()
  }
  await page.getByTestId('bulk-add-folder').click()
  await page.getByTestId('folder-picker').getByRole('option', { name: 'PW Wedding', exact: true }).click()
  await expect.poll(async () => {
    const { data } = await sb().from('pose_folder_items').select('image_id').eq('folder_id', folder.id)
    return data.map(r => r.image_id).sort()
  }, { timeout: 10000 }).toEqual([a.id, b.id].sort())
})

test('archiving a pose moves it to the Archived tab', async ({ page }) => {
  const [pose] = await seedPoses([{ tags: ['pw-archive-me'] }])
  await openLibrary(page)
  await page.getByRole('button', { name: 'Pose: pw-archive-me' }).click()
  await page.getByTestId('pose-detail').getByRole('button', { name: 'Archive' }).click()
  await expect(page.getByRole('button', { name: 'Pose: pw-archive-me' })).toHaveCount(0)
  await expect.poll(async () => {
    const { data } = await sb().from('pose_library_images').select('archived_at').eq('id', pose.id).single()
    return !!data.archived_at
  }, { timeout: 10000 }).toBe(true)
  await page.getByTestId('pose-tab-archived').click()
  await expect(page.getByRole('button', { name: 'Pose: pw-archive-me' })).toBeVisible()
})

async function selectPose(page, tag) {
  const card = page.getByTestId('pose-card').filter({ has: page.getByRole('button', { name: `Pose: ${tag}`, exact: true }) })
  await card.hover()
  await card.getByTestId('pose-select').click()
}

test('selected poses can be deleted together after a confirmation', async ({ page }) => {
  const [a, b, c] = await seedPoses([{ tags: ['pw-del-a'] }, { tags: ['pw-del-b'] }, { tags: ['pw-del-c'] }])
  await openLibrary(page)
  await selectPose(page, 'pw-del-a')
  await selectPose(page, 'pw-del-b')
  await page.getByTestId('bulk-delete').click()
  const dialog = page.getByTestId('bulk-delete-dialog')
  await expect(dialog).toBeVisible()
  // Cancel keeps everything.
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  await page.getByTestId('bulk-delete').click()
  await page.getByRole('button', { name: 'Delete 2 poses' }).click()
  await expect(page.getByText('2 poses deleted')).toBeVisible({ timeout: 15000 })
  await expect(page.getByRole('button', { name: 'Pose: pw-del-a' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Pose: pw-del-c' })).toBeVisible()
  const { data } = await sb().from('pose_library_images').select('id').in('id', [a.id, b.id, c.id])
  expect(data.map(r => r.id)).toEqual([c.id])
})

test('a pose on a shot list is kept when poses are deleted together', async ({ page }) => {
  const [onList, loose] = await seedPoses([{ tags: ['pw-del-listed'] }, { tags: ['pw-del-loose'] }])
  const { data: session, error } = await sb().from('sessions').insert({
    photographer_id: pid, name: `pw-pose bulk ${crypto.randomUUID().slice(0, 6)}`, type: 'Portrait', mode: 'private',
    status: 'booked', submit_token: crypto.randomUUID().replace(/-/g, ''),
  }).select('id').single()
  if (error) throw error
  const { data: list, error: e2 } = await sb().from('session_shot_lists').insert({ session_id: session.id }).select('id').single()
  if (e2) throw e2
  const { error: e3 } = await sb().from('shot_list_items').insert({
    shot_list_id: list.id, source: 'library', library_image_id: onList.id, sort_order: 0,
  })
  if (e3) throw e3

  await openLibrary(page)
  await selectPose(page, 'pw-del-listed')
  await selectPose(page, 'pw-del-loose')
  await page.getByTestId('bulk-delete').click()
  await page.getByRole('button', { name: 'Delete 2 poses' }).click()
  await expect(page.getByText(/1 pose deleted; 1 on a shot list was kept/)).toBeVisible({ timeout: 15000 })
  const { data } = await sb().from('pose_library_images').select('id').in('id', [onList.id, loose.id])
  expect(data.map(r => r.id)).toEqual([onList.id])
})

test('a new folder can be created from the header, and deleting it keeps its poses', async ({ page }) => {
  const [pose] = await seedPoses([{ tags: ['pw-keep'] }])
  await openLibrary(page)
  await page.getByRole('button', { name: 'New Folder' }).first().click()
  await page.getByRole('textbox').last().fill('PW Cosplay')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(async () => {
    const { data } = await sb().from('pose_folders').select('id').eq('photographer_id', pid).eq('name', 'PW Cosplay')
    return data.length
  }, { timeout: 10000 }).toBe(1)
  const { data: [folder] } = await sb().from('pose_folders').select('id').eq('photographer_id', pid).eq('name', 'PW Cosplay')
  await sb().from('pose_folder_items').insert({ folder_id: folder.id, image_id: pose.id, photographer_id: pid })

  await openLibrary(page, '')
  const card = page.getByTestId('pose-folder-card').filter({ hasText: 'PW Cosplay' })
  await expect(card).toContainText('1')
  await card.click()
  await page.getByTestId('pose-folder-header').getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByText('stay in your library')).toBeVisible()
  await page.getByRole('button', { name: 'Delete folder' }).click()
  await expect(page).toHaveURL(/\/pose-library$/)
  await expect(card).toHaveCount(0)
  const { data: still } = await sb().from('pose_library_images').select('id').eq('id', pose.id)
  expect(still).toHaveLength(1)
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('Pose Library is in the More sheet', async ({ page }) => {
    await sb().from('photographers').update({ mobile_nav_items: null }).eq('id', pid)
    await page.goto('/sessions')
    await page.getByTestId('mobile-nav-more').click()
    await page.getByTestId('mobile-more-poses').click()
    await expect(page).toHaveURL(/\/pose-library/)
  })

  test('tapping a pose opens its details in a sheet', async ({ page }) => {
    await seedPoses([{ tags: ['pw-tap'] }])
    await openLibrary(page)
    await page.getByRole('button', { name: 'Pose: pw-tap' }).click()
    await expect(page.getByTestId('bottom-sheet').getByTestId('pose-detail')).toBeVisible()
  })

  test.describe('with a touch screen', () => {
    test.use({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true })

    // A real finger swipe (touch events through Chromium's DevTools
    // protocol), because the bug only showed with touch: a second
    // scroll box inside the sheet swallowed the swipe.
    test('the details sheet scrolls with a finger swipe', async ({ page, context }) => {
      await seedPoses([{ tags: ['pw-swipe', 'pw-one', 'pw-two', 'pw-three', 'pw-four', 'pw-five', 'pw-six', 'pw-seven', 'pw-eight'] }])
      await openLibrary(page)
      await page.getByRole('button', { name: /^Pose: pw-swipe/ }).tap()
      const sheet = page.getByTestId('bottom-sheet')
      await expect(sheet.getByTestId('pose-detail')).toBeVisible()
      await page.waitForTimeout(500) // sheet slide-in
      const area = sheet.locator(':scope > div').last()
      const room = await area.evaluate(el => el.scrollHeight - el.clientHeight)
      expect(room).toBeGreaterThan(0)
      const cdp = await context.newCDPSession(page)
      const box = await area.boundingBox()
      const x = box.x + box.width / 2
      const from = box.y + box.height - 40
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: from }] })
      for (let i = 1; i <= 12; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: from - i * 25 }] })
        await page.waitForTimeout(16)
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await expect.poll(() => area.evaluate(el => el.scrollTop), { timeout: 5000 }).toBeGreaterThan(0)
    })
  })
})

// v1.7.0: a picture that failed to load (laptop asleep, offline, expired
// login) used to stay broken until a reload -- the failed request was kept
// and handed back on every later try. Now it is tried again when the tab
// is shown again. The worker is faked: failing first, then answering.
test.describe('previews that failed', () => {
  test.use({ serviceWorkers: 'block' })

  test('load once the tab is shown again', async ({ page }) => {
    await seedPoses([{ tags: ['pw-retry'] }])
    const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAUCAIAAABwJOjsAAAAKElEQVR4nGP4z8BANqJA639KtI5aPGrxqMWjFo9aPGrxqMWjFg8xiwFg7R0O36r+MwAAAABJRU5ErkJggg==', 'base64')
    const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
    let answer = false
    await page.route('**/preview/**', route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
      return answer
        ? route.fulfill({ status: 200, contentType: 'image/png', headers: CORS, body: PNG })
        : route.fulfill({ status: 503, headers: CORS, body: 'asleep' })
    })
    await openLibrary(page)
    const card = page.getByRole('button', { name: 'Pose: pw-retry' })
    await expect(card).toBeVisible({ timeout: 15000 })
    await expect(card.locator('img')).toHaveCount(0)

    answer = true
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(card.locator('img')).toBeVisible({ timeout: 10000 })
  })
})
