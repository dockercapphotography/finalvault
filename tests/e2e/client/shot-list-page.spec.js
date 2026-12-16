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
  // Bell entries made by test activity (sql/141) aren't removed with the session.
  await sb().from('notifications').delete().eq('photographer_id', pid).eq('type', 'shot_list_activity').like('body', 'Shot list · pw-shotlist client%')
  await sb().from('pose_library_images').delete().eq('photographer_id', pid).like('title', 'pw-sl-client-%')
}

// A list with poses a, b (no section) and c (in "pw Golden hour"), a note,
// and Jake already favoriting a.
async function seedList(listFields = {}, sessionFields = {}) {
  const { data: session, error } = await sb().from('sessions').insert({
    photographer_id: pid, name: `pw-shotlist client ${crypto.randomUUID().slice(0, 8)}`,
    type: 'Engagement', mode: 'private', status: 'inquiry', submit_token: crypto.randomUUID().replace(/-/g, ''),
    ...sessionFields,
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
  await page.route('**/avatar/**', route => route.fulfill({ status: 200, contentType: 'image/png', headers: CORS, body: PNG }))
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
  await thread.getByRole('textbox', { name: 'Message about this pose…' }).fill('Can we do this by the river?')
  await thread.getByRole('button', { name: 'Post' }).click()
  await expect(thread.getByTestId('client-comment')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(pose(page, 'a').getByTestId('client-pose-comment-count')).toHaveText('2 comments')

  // On the whole list
  const listThread = page.getByTestId('client-list-comments')
  await listThread.getByRole('textbox', { name: 'Message everyone…' }).fill('Should we bring a blanket?')
  await listThread.getByRole('button', { name: 'Post' }).click()
  await expect(listThread.getByTestId('client-comment')).toHaveCount(1)

  const { data: rows } = await sb().from('shot_list_comments').select('item_id, body, viewer_id').eq('shot_list_id', list.id).not('viewer_id', 'is', null)
  expect(rows.map(r => [r.item_id, r.body]).sort()).toEqual([[items.a, 'Can we do this by the river?'], [null, 'Should we bring a blanket?']].sort())

  // Locked: comments stay readable, the box goes away
  await sb().from('session_shot_lists').update({ is_locked: true }).eq('id', list.id)
  await page.reload()
  await expect(page.getByTestId('client-list-comments').getByTestId('client-comment')).toHaveCount(1, { timeout: 15000 })
  await expect(page.getByRole('textbox', { name: 'Message everyone…' })).toHaveCount(0)

  // Comments off: none shown at all
  await sb().from('session_shot_lists').update({ is_locked: false, allow_comments: false }).eq('id', list.id)
  await page.reload()
  await expect(pose(page, 'a')).toBeVisible({ timeout: 15000 })
  await expect(page.getByTestId('client-list-comments')).toHaveCount(0)
  await expect(page.getByTestId('client-pose-comment-count')).toHaveCount(0)
})

// Step 6c: a visitor's own reference photos. The worker's /shot-list-upload
// is answered by the test, which records the photo the way the worker does
// (record_shot_list_upload), so the limits and approval are the database's.
async function fakeUploads(page, list, viewerEmail, { fail } = {}) {
  const posted = []
  await page.route('**/shot-list-upload', async route => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    posted.push(req.postDataBuffer()?.length || 0)
    if (fail) return route.fulfill({ status: 403, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: false, error: fail }) })
    const { data: v } = await sb().from('shot_list_viewers').select('id').eq('shot_list_id', list.id).eq('email', viewerEmail).single()
    const { data, error } = await sb().rpc('record_shot_list_upload', {
      p_token: list.share_token, p_viewer_id: v.id, p_r2_key: `photographers/${pid}/poses/lists/${list.id}/pw-${crypto.randomUUID()}.webp`,
      p_file_size: 1, p_width: 40, p_height: 20,
    })
    if (error) return route.fulfill({ status: 400, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: false, error: error.message }) })
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: true, item: data }) })
  })
  return posted
}
const photo = n => ({ name: `ref-${n}.png`, mimeType: 'image/png', buffer: PNG })

test('a client adds pose ideas from the toolbar, up to their limit, and waits for approval', async ({ page, browser }) => {
  const { list } = await seedList({ max_uploads_per_viewer: 2 })
  const posted = await fakeUploads(page, list, 'emma@example.com')
  await openPage(page, list.share_token)
  await join(page)

  const bar = page.getByTestId('shot-list-toolbar')
  await expect(bar.getByTestId('client-uploads-left')).toHaveText('2 of 2 left')
  await expect(bar.getByTestId('filter-group')).toContainText('0')
  // Nothing shared yet: the group only shows under its own filter.
  await expect(page.getByTestId('client-uploads')).toHaveCount(0)
  await bar.getByTestId('filter-group').click()
  await expect(page.getByTestId('client-uploads')).toContainText('Nothing shared yet.')
  await expect(page.getByTestId('client-uploads')).toContainText('looks at each one before everyone sees it')

  await bar.getByLabel('Add a photo').setInputFiles(photo(1))
  const ups = page.getByTestId('client-uploads')
  const mine = ups.getByTestId('client-pose')
  await expect(mine).toHaveCount(1, { timeout: 15000 })
  await expect(mine).toContainText('Your idea')
  await expect(mine.getByTestId('client-pose-pending')).toHaveText('Waiting for approval')
  await expect(mine.getByRole('button', { name: 'Add to favorites' })).toHaveCount(0)
  await expect(page.getByTestId('client-upload-status')).toContainText('will look at it')
  await expect(bar.getByTestId('client-uploads-left')).toHaveText('1 of 2 left')
  await expect(bar.getByTestId('filter-group')).toContainText('1')
  expect(posted[0]).toBeGreaterThan(0)

  // Its larger view comes after the photographer's poses.
  await mine.getByRole('button', { name: 'Open Your idea' }).click()
  await expect(page.getByTestId('client-pose-lightbox')).toContainText('4 / 4')
  await page.keyboard.press('Escape')

  // Someone else can't see it while it waits.
  const other = await browser.newContext({ serviceWorkers: 'block' })
  const page2 = await other.newPage()
  await openPage(page2, list.share_token)
  await join(page2, 'Jo', 'jo@example.com')
  await expect(page2.getByTestId('shot-list-toolbar').getByTestId('filter-group')).toContainText('0')

  // Two picked with one left: one is added, and the limit is explained.
  await bar.getByLabel('Add a photo').setInputFiles([photo(2), photo(3)])
  await expect(mine).toHaveCount(2, { timeout: 15000 })
  await expect(page.getByTestId('client-upload-status')).toContainText('your limit')
  await expect(bar.getByTestId('client-uploads-left')).toHaveText('0 of 2 left')
  await expect(bar.getByLabel('Add a photo')).toBeDisabled()
  expect(posted).toHaveLength(2)

  // Once approved, everyone sees them under "All" and can favorite them.
  await sb().from('shot_list_items').update({ status: 'approved' }).eq('shot_list_id', list.id).eq('source', 'client')
  await page2.reload()
  const theirs = page2.getByTestId('client-uploads').getByTestId('client-pose')
  await expect(theirs).toHaveCount(2, { timeout: 15000 })
  await expect(theirs.first()).toContainText("Emma's idea")
  await expect(theirs.getByTestId('client-pose-pending')).toHaveCount(0)
  await theirs.first().getByRole('button', { name: 'Add to favorites' }).click()
  await expect(theirs.first().getByTestId('client-pose-favorited-by')).toHaveText('Jo')

  // "My favorites" shows just that one.
  await page2.getByTestId('filter-favorites').click()
  await expect(page2.getByTestId('client-favorites').getByTestId('client-pose')).toHaveCount(1)
  await expect(page2.getByTestId('client-favorites')).toContainText("Emma's idea")
  await page2.getByTestId('filter-poses').click()
  await expect(page2.getByTestId('client-pose')).toHaveCount(3)
  await other.close()
})

test('uploads: errors are explained, and locked or turned-off lists have no button', async ({ page }) => {
  const { list } = await seedList({ require_upload_approval: false })
  await fakeUploads(page, list, 'emma@example.com', { fail: 'This shot list is locked' })
  await openPage(page, list.share_token)
  await join(page)
  await page.getByTestId('shot-list-toolbar').getByLabel('Add a photo').setInputFiles(photo(1))
  await expect(page.getByTestId('client-upload-status')).toHaveText('This shot list was just locked, so uploads are closed.')
  await page.getByTestId('filter-group').click()
  await expect(page.getByTestId('client-uploads')).toContainText('Nothing shared yet.')
  await expect(page.getByTestId('client-uploads')).not.toContainText('looks at each one') // no approval on this list

  await sb().from('session_shot_lists').update({ is_locked: true }).eq('id', list.id)
  await page.reload()
  await expect(pose(page, 'a')).toBeVisible({ timeout: 15000 })
  await expect(page.getByTestId('client-add-photo')).toHaveCount(0)
  await expect(page.getByTestId('filter-group')).toBeVisible() // still browsable

  await sb().from('session_shot_lists').update({ is_locked: false, allow_uploads: false }).eq('id', list.id)
  await page.reload()
  await expect(pose(page, 'a')).toBeVisible({ timeout: 15000 })
  await expect(page.getByTestId('client-add-photo')).toHaveCount(0)
  await expect(page.getByTestId('filter-group')).toHaveCount(0) // nothing shared, uploads off
})

// Profile photos: since sql/138 no client photo is shown, not even to the
// session's own client joining with their email (an email typed on the list
// proves nothing). Everyone shows as initials.
test('clients show as initials, even the session\'s own client', async ({ page, browser }) => {
  const { data: client, error } = await sb().from('clients').insert({
    photographer_id: pid, first_name: 'pw-sl', last_name: `Avatar ${crypto.randomUUID().slice(0, 8)}`,
    email: 'PW-SL-Emma@Example.com', avatar_r2_key: `photographers/${pid}/clients/pw-sl-${crypto.randomUUID()}.jpg`,
    portal_token: crypto.randomUUID().replace(/-/g, ''),
  }).select('id, avatar_r2_key').single()
  if (error) throw error
  try {
    const { list } = await seedList({}, { client_id: client.id })
    // Emma (the session's client, typed in lower case) writes on the list.
    await openPage(page, list.share_token)
    await join(page, 'Emma', 'pw-sl-emma@example.com')
    await page.getByTestId('client-list-comments').getByRole('textbox', { name: 'Message everyone…' }).fill('pw hello from Emma')
    await page.getByTestId('client-list-comments').getByRole('button', { name: 'Post' }).click()
    await expect(page.getByTestId('client-list-thread').locator('[data-from="me"]')).toHaveCount(1)

    // Jo (not a client) writes too.
    const other = await browser.newContext({ serviceWorkers: 'block' })
    const page2 = await other.newPage()
    await openPage(page2, list.share_token)
    await join(page2, 'Jo', 'jo@example.com')
    const thread2 = page2.getByTestId('client-list-thread')
    await page2.getByRole('textbox', { name: 'Message everyone…' }).fill('pw hi from Jo')
    await page2.getByRole('button', { name: 'Post' }).click()
    await expect(thread2.locator('[data-from="me"]')).toHaveCount(1)

    // Jo sees initials for Emma, not her client photo...
    const emmas = thread2.locator('[data-from="other"]').filter({ hasText: 'pw hello from Emma' })
    await expect(emmas.getByTestId('chat-avatar')).toHaveText('E')
    await expect(emmas.getByTestId('chat-avatar').locator('img')).toHaveCount(0)
    // ...and Emma sees initials for Jo.
    await page.reload()
    const jos = page.getByTestId('client-list-thread').locator('[data-from="other"]').filter({ hasText: 'pw hi from Jo' })
    await expect(jos.getByTestId('chat-avatar')).toHaveText('J')
    await other.close()
  } finally {
    await sb().from('sessions').delete().eq('client_id', client.id)
    await sb().from('clients').delete().eq('id', client.id)
  }
})

// Access code (sql/138): the code screen comes first and shows nothing of the
// list; a wrong code says so; the right one leads to the name form, and is
// remembered. A new code asks again, but people who joined stay in.
test('a list with an access code asks for it first, then remembers it', async ({ page, browser }) => {
  const { list } = await seedList({ access_code: 'PWROSE42', require_access_code: true })
  await openPage(page, list.share_token)
  const codeForm = page.getByTestId('shot-list-code')
  await expect(codeForm).toBeVisible({ timeout: 15000 })
  await expect(page.getByTestId('shot-list-join')).toHaveCount(0)
  await expect(page.getByText('Pick your favorites before Saturday')).toHaveCount(0)

  await codeForm.getByLabel('Access code').fill('wrong1')
  await codeForm.getByRole('button', { name: 'Continue' }).click()
  await expect(codeForm.getByRole('alert')).toHaveText(/didn’t work/)

  await codeForm.getByLabel('Access code').fill(' pwrose42 ')
  await codeForm.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByTestId('shot-list-intro')).toHaveText('Pick your favorites before Saturday')
  await join(page, 'Emma', 'emma@example.com')

  // A reload goes straight back in.
  await page.reload()
  await expect(page.getByTestId('client-pose').first()).toBeVisible({ timeout: 15000 })

  // Before joining, a remembered code skips the code screen.
  const other = await browser.newContext({ serviceWorkers: 'block' })
  const page2 = await other.newPage()
  await openPage(page2, list.share_token)
  await page2.getByTestId('shot-list-code').getByLabel('Access code').fill('PWROSE42')
  await page2.getByTestId('shot-list-code').getByRole('button', { name: 'Continue' }).click()
  await expect(page2.getByTestId('shot-list-join')).toBeVisible()
  await page2.reload()
  await expect(page2.getByTestId('shot-list-join')).toBeVisible({ timeout: 15000 })

  // The photographer changes the code: the visitor who hasn't joined is
  // asked for the new one; Emma, who joined, stays in.
  await sb().from('session_shot_lists').update({ access_code: 'PWTULIP7' }).eq('id', list.id)
  await page2.reload()
  await expect(page2.getByTestId('shot-list-code').getByRole('alert')).toHaveText(/code has changed/, { timeout: 15000 })
  await page.reload()
  await expect(page.getByTestId('client-pose').first()).toBeVisible({ timeout: 15000 })
  await other.close()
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
    await sheet.getByRole('textbox', { name: 'Message about this pose…' }).fill('pw from my phone')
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

// Step 6d: on phones the page is split by the bottom menu (the app's own
// MobileBottomNav): Poses, From group, Add photo, Favorites, Comments. The
// Comments tab lists the conversations, with a count of new messages.
test.describe('on a phone, the bottom menu', () => {
  test.use({ viewport: { width: 390, height: 740 }, hasTouch: true, isMobile: true })

  test('switches parts, adds a photo, and keeps conversations apart', async ({ page }) => {
    const { list, items } = await seedList({ max_uploads_per_viewer: 3 })
    await fakeUploads(page, list, 'emma@example.com')
    await openPage(page, list.share_token)
    await join(page)
    await expect(page.getByTestId('shot-list-toolbar')).toHaveCount(0)
    await expect(page.getByTestId('client-list-comments')).toHaveCount(0) // in the Comments tab instead

    // Poses first; "From group" holds the group's photos.
    await expect(page.getByTestId('nav-poses')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('client-pose')).toHaveCount(3)
    await page.getByTestId('nav-group').click()
    await expect(page.getByTestId('client-uploads')).toContainText('Nothing shared yet.')

    // Add photo opens a sheet; choosing a photo adds it and shows the group.
    await page.getByTestId('nav-add').click()
    const sheet = page.getByTestId('client-add-sheet')
    await expect(sheet.getByTestId('client-uploads-left')).toHaveText('3 of 3 left')
    await sheet.getByLabel('Choose from your photos').setInputFiles(photo(1))
    await expect(sheet).toHaveCount(0, { timeout: 15000 })
    await expect(page.getByTestId('client-uploads').getByTestId('client-pose')).toHaveCount(1)
    await expect(page.getByTestId('client-uploads')).toContainText('Your idea')

    // Favorites: only this person's.
    await page.getByTestId('nav-poses').click()
    await pose(page, 'b').getByRole('button', { name: 'Add to favorites' }).click()
    await page.getByTestId('nav-favorites').click()
    await expect(page.getByTestId('client-favorites').getByTestId('client-pose')).toHaveCount(1)
    await expect(page.getByTestId('client-favorites')).toContainText('pw-sl-client-b')

    // Others write after Emma arrived: on the whole list and on pose a.
    const { data: jake } = await sb().from('shot_list_viewers')
      .insert({ shot_list_id: list.id, session_id: crypto.randomUUID().replace(/-/g, ''), display_name: 'Jake2', email: 'jake2@example.com' })
      .select('id').single()
    await sb().from('shot_list_comments').insert([
      { shot_list_id: list.id, viewer_id: jake.id, body: 'pw what should we wear?' },
      { shot_list_id: list.id, item_id: items.a, viewer_id: jake.id, body: 'pw can I wear blue?' },
      { shot_list_id: list.id, item_id: items.a, photographer_id: pid, body: 'pw blue is great' },
    ])
    await page.reload()
    await expect(page.getByTestId('nav-comments-badge')).toHaveText('3', { timeout: 15000 })

    // Comments: "The whole list" first, then pose a.
    await page.getByTestId('nav-comments').click()
    const rows = page.getByTestId('client-conversation')
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(0)).toContainText('The whole list')
    await expect(rows.nth(0)).toContainText('pw what should we wear?')
    await expect(rows.nth(1)).toContainText('pw-sl-client-a')
    await expect(rows.nth(1).getByTestId('client-conversation-unread')).toHaveText('2')

    // The whole list opens full screen, as a chat; reading it clears its count.
    await rows.nth(0).click()
    const chat = page.getByTestId('client-list-chat')
    await expect(chat.locator('[data-from="other"]')).toContainText('Jake2')
    await chat.getByRole('textbox', { name: 'Message everyone…' }).fill('pw matching blues!')
    await chat.getByRole('button', { name: 'Post' }).click()
    await expect(chat.locator('[data-from="me"]')).toContainText('pw matching blues!')
    await page.getByRole('button', { name: 'Back to comments' }).click()
    // On the Comments tab the menu badge is hidden (Dec 15); the rows say
    // what's new: the whole list is read, pose a still has 2.
    await expect(page.getByTestId('nav-comments-badge')).toHaveCount(0)
    await expect(rows.nth(0).getByTestId('client-conversation-unread')).toHaveCount(0)
    await expect(rows.nth(1).getByTestId('client-conversation-unread')).toHaveText('2')
    await page.getByTestId('nav-poses').click()
    await expect(page.getByTestId('nav-comments-badge')).toHaveText('2')
    await page.getByTestId('nav-comments').click()

    // A pose opens its larger view with the conversation already up.
    await rows.nth(1).click()
    const poseSheet = page.getByTestId('client-pose-sheet')
    await expect(poseSheet).toBeVisible()
    await expect(poseSheet.locator('[data-from="photographer"]')).toContainText('pw blue is great')
    await expect(poseSheet.locator('[data-from="photographer"]')).toContainText('Photographer')
    // Closing the sheet keeps the page behind locked while the pose is open,
    // and closing the pose unlocks it (Dec 14: the page used to stay frozen).
    const overflow = () => page.evaluate(() => [document.documentElement.style.overflow, document.body.style.overflow])
    await poseSheet.getByRole('button', { name: 'Back to the photo' }).click()
    await expect(poseSheet).toHaveCount(0)
    expect(await overflow()).toEqual(['hidden', 'hidden'])
    await page.getByRole('button', { name: 'Close' }).click()
    await expect(page.getByTestId('client-pose-lightbox')).toHaveCount(0)
    await expect.poll(overflow).toEqual(['', ''])
    await expect(page.getByTestId('nav-comments-badge')).toHaveCount(0)

    const { data: mine } = await sb().from('shot_list_comments').select('item_id, body').eq('shot_list_id', list.id).eq('body', 'pw matching blues!')
    expect(mine).toEqual([{ item_id: null, body: 'pw matching blues!' }])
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

// Dec 15: chats behave like a messaging app. New messages arrive without a
// refresh (the page checks every few seconds), the box stays at the bottom,
// a chat opens at the newest message, and the phone's Comments badge counts
// what's new, except while the Comments tab is open.
// Step 8b (sql/142): the reply email's button (?c=) opens the conversation,
// having the page open is reported so seen replies aren't emailed, and the
// email's Stop link turns reply emails off for that person.
test('reply email links: open the conversation, mark the list open, stop the emails', async ({ page }) => {
  const { list, items } = await seedList()
  await openPage(page, list.share_token)
  await join(page)
  const { data: emma } = await sb().from('shot_list_viewers').select('id, last_opened_at, unsubscribe_token')
    .eq('shot_list_id', list.id).eq('email', 'emma@example.com').single()
  await expect.poll(async () => (await sb().from('shot_list_viewers').select('last_opened_at').eq('id', emma.id).single()).data.last_opened_at,
    { timeout: 15000 }).not.toBeNull()

  await page.goto(`/poses/${list.share_token}?c=${items.b}`)
  const box = page.getByTestId('client-pose-lightbox')
  await expect(box).toBeVisible({ timeout: 15000 })
  await expect(box).toContainText('pw-sl-client-b')

  await page.goto(`/poses/${list.share_token}/stop-emails?u=${emma.unsubscribe_token}`)
  await expect(page.getByTestId('shot-list-stop-emails')).toContainText('You won’t get reply emails')
  await expect.poll(async () => (await sb().from('shot_list_viewers').select('reply_emails_off').eq('id', emma.id).single()).data.reply_emails_off).toBe(true)
  const { data: jake } = await sb().from('shot_list_viewers').select('reply_emails_off').eq('shot_list_id', list.id).eq('email', 'jake@example.com').single()
  expect(jake.reply_emails_off).toBe(false)

  await page.goto(`/poses/${list.share_token}/stop-emails?u=not-a-real-token-123`)
  await expect(page.getByText('Link not recognized')).toBeVisible({ timeout: 15000 })
})

async function otherVisitor(list, name = 'Jake3') {
  const { data } = await sb().from('shot_list_viewers')
    .insert({ shot_list_id: list.id, session_id: crypto.randomUUID().replace(/-/g, ''), display_name: name, email: `${name.toLowerCase()}@example.com` })
    .select('id').single()
  return data.id
}

test.describe('live chat on a phone', () => {
  test.use({ viewport: { width: 390, height: 740 }, hasTouch: true, isMobile: true })

  test('new messages arrive without a refresh, and the badge counts them', async ({ page }) => {
    test.setTimeout(60000)
    const { list } = await seedList()
    await openPage(page, list.share_token)
    await join(page)
    const jake = await otherVisitor(list)

    await sb().from('shot_list_comments').insert({ shot_list_id: list.id, viewer_id: jake, body: 'pw live one' })
    await expect(page.getByTestId('nav-comments-badge')).toHaveText('1', { timeout: 20000 })

    // On the Comments tab the badge goes; the row still shows it's new.
    await page.getByTestId('nav-comments').click()
    await expect(page.getByTestId('nav-comments-badge')).toHaveCount(0)
    await expect(page.getByTestId('client-conversation').first().getByTestId('client-conversation-unread')).toHaveText('1')

    // Open the whole list: it's read, and what arrives next shows up in it.
    await page.getByRole('button', { name: 'Open The whole list' }).click()
    const screen = page.getByTestId('client-list-chat-screen')
    await expect(screen).toContainText('pw live one')
    await expect(screen.getByRole('textbox', { name: 'Message everyone…' })).toBeInViewport()
    await sb().from('shot_list_comments').insert({ shot_list_id: list.id, viewer_id: jake, body: 'pw live two' })
    await expect(screen).toContainText('pw live two', { timeout: 20000 })
    await page.getByRole('button', { name: 'Back to comments' }).click()
    await expect(page.getByTestId('client-conversation').first().getByTestId('client-conversation-unread')).toHaveCount(0)
    await page.getByTestId('nav-poses').click()
    await expect(page.getByTestId('nav-comments-badge')).toHaveCount(0)
  })
})

test('a long whole-list chat opens at the newest message, with the box in view', async ({ page }) => {
  test.setTimeout(60000)
  const { list } = await seedList()
  const jake = await otherVisitor(list)
  const t0 = Date.now() - 3600e3
  await sb().from('shot_list_comments').insert(Array.from({ length: 30 }, (_, n) => ({
    shot_list_id: list.id, viewer_id: jake, body: `pw message ${n + 1}`, created_at: new Date(t0 + n * 1000).toISOString(),
  })))
  await openPage(page, list.share_token)
  await join(page)
  const section = page.getByTestId('client-list-comments')
  await section.scrollIntoViewIfNeeded()
  const scroller = page.getByTestId('client-list-thread-scroller')
  const gap = () => scroller.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight)
  await expect.poll(gap).toBeLessThan(5)
  await expect(section.getByText('pw message 30', { exact: true })).toBeInViewport()
  await expect(section.getByRole('textbox', { name: 'Message everyone…' })).toBeInViewport()

  // Scrolled up to read: a new message doesn't pull them down; a button does.
  await scroller.evaluate(el => { el.scrollTop = 0; el.dispatchEvent(new Event('scroll')) })
  await sb().from('shot_list_comments').insert({ shot_list_id: list.id, viewer_id: jake, body: 'pw message 31' })
  await expect(section.getByTestId('chat-new-messages')).toHaveText('1 new message', { timeout: 20000 })
  await section.getByTestId('chat-new-messages').click()
  await expect.poll(gap).toBeLessThan(5)
  await expect(section.getByText('pw message 31', { exact: true })).toBeInViewport()
})
