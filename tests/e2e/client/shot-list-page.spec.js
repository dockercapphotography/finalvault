import { test, expect } from '../../fixtures/base.js'
import { sb, getPhotographerId } from '../../fixtures/invoices.js'

/**
 * v1.7.0 step 6a: the client shot list page, /poses/:token, as an anonymous
 * visitor. The list, poses and another visitor's favorite are made in the
 * database; images are answered by the test (service worker blocked so it
 * can). Sessions are "pw-shotlist client …", poses "pw-sl-client-…".
 */

test.use({ serviceWorkers: 'block' })

let pid

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAUCAIAAABwJOjsAAAAKElEQVR4nGP4z8BANqJA639KtI5aPGrxqMWjFo9aPGrxqMWjFg8xiwFg7R0O36r+MwAAAABJRU5ErkJggg==', 'base64')
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }

async function cleanup() {
  await sb().from('sessions').delete().eq('photographer_id', pid).like('name', 'pw-shotlist client%')
  await sb().from('pose_library_images').delete().eq('photographer_id', pid).like('title', 'pw-sl-client-%')
}

// A list with poses a, b (no section) and c (in "pw Golden hour"), a note,
// and Jake already favoriting a.
async function seedList(listFields = {}) {
  const { data: session, error } = await sb().from('sessions').insert({
    photographer_id: pid, name: `pw-shotlist client ${crypto.randomUUID().slice(0, 8)}`,
    type: 'Engagement', mode: 'private', status: 'inquiry', submit_token: crypto.randomUUID().replace(/-/g, ''),
  }).select('id, name').single()
  if (error) throw error
  const poses = ['a', 'b', 'c'].map(n => ({
    id: crypto.randomUUID(), photographer_id: pid, title: `pw-sl-client-${n}`,
    r2_key: `photographers/${pid}/poses/library/pw-${crypto.randomUUID()}.webp`,
    file_size: 1000, width: 40, height: 20, tags: [`tag-${n}`],
  }))
  const { error: pErr } = await sb().from('pose_library_images').insert(poses)
  if (pErr) throw pErr
  const { data: list, error: lErr } = await sb().from('session_shot_lists')
    .insert({ session_id: session.id, intro_note: 'Pick your favorites before Saturday', ...listFields })
    .select('id, share_token').single()
  if (lErr) throw lErr
  const { data: section } = await sb().from('shot_list_sections')
    .insert({ shot_list_id: list.id, title: 'pw Golden hour', sort_order: 0 }).select('id').single()
  const { data: items, error: iErr } = await sb().from('shot_list_items').insert([
    { shot_list_id: list.id, source: 'library', library_image_id: poses[0].id, sort_order: 0, note: 'By the window' },
    { shot_list_id: list.id, source: 'library', library_image_id: poses[1].id, sort_order: 1 },
    { shot_list_id: list.id, source: 'library', library_image_id: poses[2].id, sort_order: 0, section_id: section.id },
  ]).select('id, library_image_id')
  if (iErr) throw iErr
  const itemFor = pose => items.find(i => i.library_image_id === pose.id).id
  const { data: jake } = await sb().from('shot_list_viewers')
    .insert({ shot_list_id: list.id, session_id: crypto.randomUUID().replace(/-/g, ''), display_name: 'Jake', email: 'jake@example.com' })
    .select('id').single()
  await sb().from('shot_list_favorites').insert({ shot_list_id: list.id, item_id: itemFor(poses[0]), viewer_id: jake.id })
  return { session, list, items: { a: itemFor(poses[0]), b: itemFor(poses[1]), c: itemFor(poses[2]) } }
}

async function openPage(page, token) {
  await page.route('**/preview/**', route => route.fulfill({ status: 200, contentType: 'image/png', headers: CORS, body: PNG }))
  await page.goto(`/poses/${token}`)
}

async function join(page, name = 'Emma', email = 'emma@example.com') {
  const form = page.getByTestId('shot-list-join')
  await expect(form).toBeVisible({ timeout: 15000 })
  await form.getByLabel('Your name').fill(name)
  await form.getByLabel('Email').fill(email)
  await form.getByRole('button', { name: 'See the shot list' }).click()
  await expect(page.getByTestId('client-pose').first()).toBeVisible({ timeout: 15000 })
}

const pose = (page, n) => page.getByTestId('client-pose').filter({ hasText: `pw-sl-client-${n}` })

test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(cleanup)
test.afterEach(cleanup)

test('a client joins, sees the list and favorites a pose', async ({ page, browser }) => {
  const { session, list, items } = await seedList()
  await openPage(page, list.share_token)

  // The title card shows before joining; the poses don't.
  await expect(page.getByRole('heading', { name: session.name })).toBeVisible({ timeout: 15000 })
  await expect(page.getByTestId('shot-list-intro')).toHaveText('Pick your favorites before Saturday')
  await expect(page.getByTestId('client-pose')).toHaveCount(0)
  await join(page)

  await expect(page.getByTestId('client-pose')).toHaveCount(3)
  await expect(page.getByTestId('client-section').getByRole('heading', { name: 'pw Golden hour' })).toBeVisible()
  await expect(page.getByTestId('client-section').getByTestId('client-pose')).toHaveCount(1)
  await expect(pose(page, 'a')).toContainText('By the window')
  await expect(pose(page, 'a')).toContainText('tag-a')
  await expect(pose(page, 'a').getByTestId('client-pose-favorited-by')).toHaveText('Jake')

  // Favorite b
  await pose(page, 'b').getByRole('button', { name: 'Add to favorites' }).click()
  await expect(pose(page, 'b').getByRole('button', { name: 'Remove from favorites' })).toHaveAttribute('aria-pressed', 'true')
  await expect(pose(page, 'b').getByTestId('client-pose-favorited-by')).toHaveText('Emma')
  await expect.poll(async () => {
    const { data } = await sb().from('shot_list_favorites').select('viewer_id').eq('item_id', items.b)
    return data.length
  }).toBe(1)

  // Still signed in, with the favorite, after a reload
  await page.reload()
  await expect(pose(page, 'b').getByRole('button', { name: 'Remove from favorites' })).toBeVisible({ timeout: 15000 })

  // The same email in another browser is the same person
  const other = await browser.newContext({ serviceWorkers: 'block' })
  const page2 = await other.newPage()
  await openPage(page2, list.share_token)
  await join(page2, 'Emma', 'EMMA@example.com ')
  await expect(pose(page2, 'b').getByRole('button', { name: 'Remove from favorites' })).toBeVisible()
  await other.close()
  const { data: viewers } = await sb().from('shot_list_viewers').select('id').eq('shot_list_id', list.id)
  expect(viewers).toHaveLength(2) // Jake and Emma

  // Un-favorite
  await pose(page, 'b').getByRole('button', { name: 'Remove from favorites' }).click()
  await expect(pose(page, 'b').getByRole('button', { name: 'Add to favorites' })).toBeVisible()
  await expect.poll(async () => {
    const { data } = await sb().from('shot_list_favorites').select('viewer_id').eq('item_id', items.b)
    return data.length
  }).toBe(0)
})

test('tapping a pose opens it larger, with next and previous', async ({ page }) => {
  const { list } = await seedList()
  await openPage(page, list.share_token)
  await join(page)
  await pose(page, 'a').getByRole('button', { name: 'Open pw-sl-client-a' }).click()
  const box = page.getByTestId('client-pose-lightbox')
  await expect(box).toBeVisible()
  await expect(box).toContainText('pw-sl-client-a')
  await expect(box).toContainText('1 / 3')
  await box.getByRole('button', { name: 'Next pose' }).click()
  await expect(box).toContainText('pw-sl-client-b')
  await page.keyboard.press('ArrowRight')
  await expect(box).toContainText('pw-sl-client-c')
  await page.keyboard.press('Escape')
  await expect(box).toHaveCount(0)
})

test('a locked list can be viewed but not favorited; favorites can be turned off', async ({ page }) => {
  const { list } = await seedList({ is_locked: true })
  await openPage(page, list.share_token)
  await join(page)
  await expect(page.getByTestId('shot-list-locked')).toBeVisible()
  await expect(pose(page, 'a').getByRole('button', { name: 'Add to favorites' })).toBeDisabled()

  await sb().from('session_shot_lists').update({ is_locked: false, allow_favorites: false }).eq('id', list.id)
  await page.reload()
  await expect(pose(page, 'a')).toBeVisible({ timeout: 15000 })
  await expect(page.getByRole('button', { name: /favorites/ })).toHaveCount(0)
})

test('a link that is off, or wrong, says the list is unavailable', async ({ page }) => {
  const { list } = await seedList({ is_active: false })
  await openPage(page, list.share_token)
  await expect(page.getByRole('heading', { name: 'Shot list unavailable' })).toBeVisible({ timeout: 15000 })
  await page.goto('/poses/not-a-real-link')
  await expect(page.getByRole('heading', { name: 'Shot list unavailable' })).toBeVisible({ timeout: 15000 })
})

test('clients comment on a pose and on the list; replies show under the studio name', async ({ page }) => {
  const { list, items } = await seedList()
  // The photographer has already replied on pose a.
  await sb().from('shot_list_comments').insert({ shot_list_id: list.id, item_id: items.a, photographer_id: pid, body: 'pw reply from the photographer' })

  await openPage(page, list.share_token)
  await join(page)
  await expect(pose(page, 'a').getByTestId('client-pose-comment-count')).toHaveText('1 comment')

  // On a pose, in its larger view
  await pose(page, 'a').getByRole('button', { name: 'Open pw-sl-client-a' }).click()
  const thread = page.getByTestId('client-pose-comments')
  await expect(thread.getByTestId('client-comment')).toHaveCount(1)
  await expect(thread).toContainText('pw reply from the photographer')
  // Shown under the studio name (from the account's branding) with a Photographer badge
  await expect(thread).toContainText('Photographer')
  await thread.getByRole('textbox', { name: 'Comment on this pose…' }).fill('Can we do this by the river?')
  await thread.getByRole('button', { name: 'Post' }).click()
  await expect(thread.getByTestId('client-comment')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(pose(page, 'a').getByTestId('client-pose-comment-count')).toHaveText('2 comments')

  // On the whole list
  const listThread = page.getByTestId('client-list-comments')
  await listThread.getByRole('textbox', { name: 'Add a comment…' }).fill('Should we bring a blanket?')
  await listThread.getByRole('button', { name: 'Post' }).click()
  await expect(listThread.getByTestId('client-comment')).toHaveCount(1)

  const { data: rows } = await sb().from('shot_list_comments').select('item_id, body, viewer_id').eq('shot_list_id', list.id).not('viewer_id', 'is', null)
  expect(rows.map(r => [r.item_id, r.body]).sort()).toEqual([[items.a, 'Can we do this by the river?'], [null, 'Should we bring a blanket?']].sort())

  // Locked: comments stay readable, the box goes away
  await sb().from('session_shot_lists').update({ is_locked: true }).eq('id', list.id)
  await page.reload()
  await expect(page.getByTestId('client-list-comments').getByTestId('client-comment')).toHaveCount(1, { timeout: 15000 })
  await expect(page.getByRole('textbox', { name: 'Add a comment…' })).toHaveCount(0)

  // Comments off: none shown at all
  await sb().from('session_shot_lists').update({ is_locked: false, allow_comments: false }).eq('id', list.id)
  await page.reload()
  await expect(pose(page, 'a')).toBeVisible({ timeout: 15000 })
  await expect(page.getByTestId('client-list-comments')).toHaveCount(0)
  await expect(page.getByTestId('client-pose-comment-count')).toHaveCount(0)
})

// Phone size with touch. The larger view must hold the page behind it still:
// iOS scrolls the document under a fixed overlay unless touchmove is
// blocked (useScrollLock does that).
test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 640 }, hasTouch: true, isMobile: true })

  test('the page behind stays still; the comments sheet and swiping work', async ({ page, context }) => {
    const { list } = await seedList()
    await openPage(page, list.share_token)
    await join(page)
    const cdp = await context.newCDPSession(page)
    async function swipeUp(fromY, toY) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: fromY }] })
      for (let i = 1; i <= 10; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y: fromY + (toY - fromY) * i / 10 }] })
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    const scrollY = () => page.evaluate(() => window.scrollY)

    // The page itself scrolls with a swipe...
    await swipeUp(560, 200)
    await expect.poll(scrollY).toBeGreaterThan(0)

    // ...but not while a pose is open.
    await pose(page, 'b').getByRole('button', { name: 'Open pw-sl-client-b' }).click()
    await expect(page.getByTestId('client-pose-lightbox')).toBeVisible()
    const opened = await scrollY()
    await swipeUp(300, 80)
    await swipeUp(500, 150)
    await page.waitForTimeout(300)
    expect(await scrollY()).toBe(opened)

    // Comments live in a sheet the bar pulls up; posting there works.
    await page.getByTestId('client-pose-comments-bar').click()
    const sheet = page.getByTestId('client-pose-sheet')
    await expect(sheet).toBeVisible()
    await sheet.getByRole('textbox', { name: 'Comment on this pose…' }).fill('pw from my phone')
    await sheet.getByRole('button', { name: 'Post' }).click()
    await expect(sheet.getByTestId('client-comment')).toHaveCount(1)
    await sheet.getByRole('button', { name: 'Back to the photo' }).click()
    await expect(sheet).toHaveCount(0)

    // A sideways swipe on the photo moves to the next pose, and back.
    const lb = page.getByTestId('client-pose-lightbox')
    const counter = async () => (await lb.textContent()).match(/(\d+) \/ \d+/)[1]
    const before = Number(await counter())
    async function swipeSideways(fromX, toX) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: fromX, y: 250 }] })
      for (let i = 1; i <= 8; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: fromX + (toX - fromX) * i / 8, y: 250 }] })
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    await swipeSideways(330, 60)
    await expect.poll(async () => Number(await counter())).toBe(before === 3 ? 1 : before + 1)
    await swipeSideways(60, 330)
    await expect.poll(async () => Number(await counter())).toBe(before)

    // And scrolls again once it's closed (whichever way there is room).
    await page.getByRole('button', { name: 'Close' }).click()
    await expect(page.getByTestId('client-pose-lightbox')).toHaveCount(0)
    if (opened > 0) await swipeUp(200, 560)
    else await swipeUp(560, 200)
    await expect.poll(scrollY).not.toBe(opened)
  })
})

// Desktop: a mouse wheel or trackpad over the dark area must not scroll the
// page either. The page scrolls on <html> (index.css), so useScrollLock has
// to lock <html>, not just <body>.
test.describe('on a desktop', () => {
  test.use({ viewport: { width: 1280, height: 420 } })

  test('the mouse wheel does not scroll the page behind the larger view', async ({ page }) => {
    const { list } = await seedList()
    await openPage(page, list.share_token)
    await join(page)
    const scrollY = () => page.evaluate(() => window.scrollY)

    await pose(page, 'a').getByRole('button', { name: 'Open pw-sl-client-a' }).click()
    await expect(page.getByTestId('client-pose-lightbox')).toBeVisible()
    const opened = await scrollY()
    await page.mouse.move(60, 200) // the dark area beside the photo
    await page.mouse.wheel(0, 800)
    await page.mouse.move(640, 200) // over the photo
    await page.mouse.wheel(0, 800)
    await page.waitForTimeout(400)
    expect(await scrollY()).toBe(opened)

    await page.keyboard.press('Escape')
    await expect(page.getByTestId('client-pose-lightbox')).toHaveCount(0)
    await page.mouse.wheel(0, 800)
    await expect.poll(scrollY).toBeGreaterThan(opened)
  })
})
