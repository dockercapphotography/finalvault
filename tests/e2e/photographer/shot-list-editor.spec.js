import { photographerState, test, expect } from '../../fixtures/base.js'
import { sb, getPhotographerId } from '../../fixtures/invoices.js'

/**
 * v1.7.0 step 5a: the Shot List card on Session Detail.
 *
 * Each test makes its own session ("pw-shotlist …") and poses ("pw-sl-…")
 * in the database. Previews are answered by the test with a tiny PNG (with
 * the service worker blocked, since Playwright can't see requests it makes).
 * Cleanup removes the sessions first (that removes their shot lists), then
 * the poses: a pose on a shot list can't be deleted.
 */

test.use({ storageState: photographerState, serviceWorkers: 'block' })

let pid

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAUCAIAAABwJOjsAAAAKElEQVR4nGP4z8BANqJA639KtI5aPGrxqMWjFo9aPGrxqMWjFg8xiwFg7R0O36r+MwAAAABJRU5ErkJggg==', 'base64')
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }

async function cleanup() {
  await sb().from('sessions').delete().eq('photographer_id', pid).like('name', 'pw-shotlist%')
  // Bell entries made by test activity (sql/141) aren't removed with the session.
  await sb().from('notifications').delete().eq('photographer_id', pid).eq('type', 'shot_list_activity').like('body', 'Shot list · pw-shotlist%')
  await sb().from('pose_folders').delete().eq('photographer_id', pid).like('name', 'pw-%')
  await sb().from('pose_library_images').delete().eq('photographer_id', pid).like('title', 'pw-sl-%')
  await sb().from('shot_list_email_templates').delete().eq('photographer_id', pid).like('name', 'pw-sl-%')
}

async function seedSession() {
  const { data, error } = await sb().from('sessions').insert({
    photographer_id: pid,
    name: `pw-shotlist ${crypto.randomUUID().slice(0, 8)}`,
    type: 'Portrait',
    mode: 'private',
    status: 'inquiry',
    submit_token: crypto.randomUUID().replace(/-/g, ''),
  }).select('id, name').single()
  if (error) throw error
  return data
}

async function seedPoses(names) {
  const rows = names.map(name => ({
    id: crypto.randomUUID(), photographer_id: pid, title: `pw-sl-${name}`,
    r2_key: `photographers/${pid}/poses/library/pw-${crypto.randomUUID()}.webp`,
    file_size: 1000, width: 40, height: 20, tags: ['pw-sl'],
  }))
  const { error } = await sb().from('pose_library_images').insert(rows)
  if (error) throw error
  return Object.fromEntries(rows.map(r => [r.title.replace('pw-sl-', ''), r]))
}

// A list with items in the given order (no section).
async function seedList(sessionId, poses) {
  const { data: list, error } = await sb().from('session_shot_lists').insert({ session_id: sessionId }).select('id').single()
  if (error) throw error
  const { error: itemsError } = await sb().from('shot_list_items').insert(poses.map((p, n) => ({
    shot_list_id: list.id, source: 'library', library_image_id: p.id, sort_order: n,
  })))
  if (itemsError) throw itemsError
  return list
}

async function listItems(listId) {
  const { data } = await sb().from('shot_list_items')
    .select('library_image_id, section_id, note, sort_order').eq('shot_list_id', listId).order('sort_order')
  return data
}

async function openCard(page, session) {
  await page.route('**/preview/**', route => route.fulfill({ status: 200, contentType: 'image/png', headers: CORS, body: PNG }))
  await page.goto(`/sessions/${session.id}`)
  const card = page.getByTestId('shot-list-card')
  await expect(card).toBeVisible({ timeout: 15000 })
  await page.waitForLoadState('networkidle').catch(() => {})
  await card.scrollIntoViewIfNeeded()
  return card
}

const item = (card, name) => card.getByTestId('shot-list-item').filter({ hasText: `pw-sl-${name}` })

// Opens a menu and clicks one of its items. Menus close when the page
// scrolls, and Session Detail shifts the page while its other cards load,
// so a menu can close between the two clicks; then this simply tries again.
async function chooseFromMenu(page, trigger, itemName) {
  await expect(async () => {
    if (!(await page.getByRole('button', { name: itemName, exact: true }).first().isVisible())) await trigger.click()
    await page.getByRole('button', { name: itemName, exact: true }).first().click({ timeout: 2000 })
  }).toPass({ timeout: 15000 })
}

test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(cleanup)
test.afterEach(cleanup)

test('creates a shot list and adds a whole folder of poses', async ({ page }) => {
  const session = await seedSession()
  const poses = await seedPoses(['a', 'b', 'c'])
  const { data: folder, error } = await sb().from('pose_folders').insert({ photographer_id: pid, name: 'pw-folder' }).select('id').single()
  if (error) throw error
  await sb().from('pose_folder_items').insert([poses.a, poses.b].map(p => ({ folder_id: folder.id, image_id: p.id, photographer_id: pid })))

  const card = await openCard(page, session)
  await expect(card.getByText('No shot list yet.')).toBeVisible()
  await card.getByRole('button', { name: 'Create shot list' }).click()

  // The picker opens straight away.
  const picker = page.getByTestId('shot-list-picker')
  await expect(picker).toBeVisible()
  await picker.getByLabel('Folder').selectOption({ label: 'pw-folder' })
  await expect(picker.getByTestId('pose-card')).toHaveCount(2)
  await picker.getByRole('button', { name: 'Select all in pw-folder' }).click()
  await picker.getByRole('button', { name: 'Add 2 poses' }).click()

  await expect(page.getByText('Added 2 poses')).toBeVisible()
  await expect(card.getByTestId('shot-list-summary')).toHaveText('2 poses')
  await expect(item(card, 'a')).toBeVisible()
  await expect(item(card, 'b')).toBeVisible()

  const { data: list } = await sb().from('session_shot_lists').select('id, photographer_id').eq('session_id', session.id).single()
  expect(list.photographer_id).toBe(pid)
  const rows = await listItems(list.id)
  expect(rows.map(r => r.library_image_id).sort()).toEqual([poses.a.id, poses.b.id].sort())

  // Poses already on the list are left out of the picker.
  await card.getByRole('button', { name: 'Add poses' }).click()
  await picker.getByRole('searchbox', { name: 'Search poses' }).fill('pw-sl-')
  await expect(picker.getByTestId('pose-card')).toHaveCount(1)
  await expect(picker.getByText(/2 already on this list/)).toBeVisible()
})

test('sections, moving a pose and notes are saved', async ({ page }) => {
  const session = await seedSession()
  const poses = await seedPoses(['a', 'b'])
  const list = await seedList(session.id, [poses.a, poses.b])
  const card = await openCard(page, session)
  await expect(item(card, 'a')).toBeVisible()

  // New section
  await chooseFromMenu(page, card.getByRole('button', { name: 'Shot list actions' }), 'Add section')
  await page.getByRole('textbox').last().fill('pw Golden hour')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  const section = card.getByTestId('shot-list-section').filter({ hasText: 'pw Golden hour' })
  await expect(section).toBeVisible()

  // Move b into it
  await chooseFromMenu(page, item(card, 'b').getByRole('button', { name: 'More actions for pw-sl-b' }), 'Move to')
  await page.getByRole('button', { name: 'pw Golden hour', exact: true }).click()
  await expect(section.getByTestId('shot-list-item').filter({ hasText: 'pw-sl-b' })).toBeVisible()

  // Note on a
  await chooseFromMenu(page, item(card, 'a').getByRole('button', { name: 'More actions for pw-sl-a' }), 'Add note')
  await page.getByTestId('shot-list-note-edit').getByRole('textbox').fill('By the window')
  await page.getByRole('button', { name: 'Save note' }).click()
  await expect(item(card, 'a').getByTestId('shot-list-item-note')).toHaveText('By the window')

  const { data: sections } = await sb().from('shot_list_sections').select('id, title').eq('shot_list_id', list.id)
  expect(sections.map(s => s.title)).toEqual(['pw Golden hour'])
  const rows = await listItems(list.id)
  expect(rows.find(r => r.library_image_id === poses.a.id)).toMatchObject({ section_id: null, note: 'By the window' })
  expect(rows.find(r => r.library_image_id === poses.b.id).section_id).toBe(sections[0].id)

  // Still there after a reload
  await page.reload()
  await expect(card.getByTestId('shot-list-section').filter({ hasText: 'pw Golden hour' }).getByTestId('shot-list-item')).toHaveCount(1)

  // Deleting the section keeps its pose on the list, at the top
  await chooseFromMenu(page, card.getByRole('button', { name: 'More actions for section pw Golden hour' }), 'Delete section')
  await expect(page.getByText('Its poses stay on the list')).toBeVisible()
  await page.getByRole('button', { name: 'Delete section' }).last().click()
  await expect(card.getByTestId('shot-list-section')).toHaveCount(0)
  await expect(card.getByTestId('shot-list-top').getByTestId('shot-list-item')).toHaveCount(2)
  expect((await listItems(list.id)).every(r => r.section_id === null)).toBe(true)
})

test('dragging a pose saves the new order', async ({ page }) => {
  const session = await seedSession()
  const poses = await seedPoses(['a', 'b', 'c'])
  const list = await seedList(session.id, [poses.a, poses.b, poses.c])
  const card = await openCard(page, session)
  await expect(card.getByTestId('shot-list-item')).toHaveCount(3)

  const from = await card.getByRole('button', { name: 'Drag to reorder pw-sl-a' }).boundingBox()
  const to = await card.getByRole('button', { name: 'Drag to reorder pw-sl-c' }).boundingBox()
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + 30, from.y + from.height / 2, { steps: 5 })
  await page.mouse.move(to.x + to.width / 2 + 4, to.y + to.height / 2 + 4, { steps: 15 })
  await page.mouse.up()

  const shown = () => card.getByTestId('shot-list-item').evaluateAll(els => els.map(e => e.textContent))
  await expect.poll(async () => (await shown()).map(t => t.match(/pw-sl-(\w)/)[1]).join('')).toBe('bca')
  await expect.poll(async () => (await listItems(list.id)).map(r => r.library_image_id))
    .toEqual([poses.b.id, poses.c.id, poses.a.id])
})

test('settings save, and deleting the list leaves the poses in the library', async ({ page }) => {
  const session = await seedSession()
  const poses = await seedPoses(['a'])
  const list = await seedList(session.id, [poses.a])
  const card = await openCard(page, session)
  await expect(item(card, 'a')).toBeVisible()

  await chooseFromMenu(page, card.getByRole('button', { name: 'Shot list actions' }), 'Settings')
  const settings = page.getByTestId('shot-list-settings')
  await settings.getByRole('textbox').first().fill('Pick your top five')
  await settings.getByText('Comment on poses', { exact: true }).click()
  await settings.getByText('Lock the list', { exact: true }).click()
  await settings.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Shot list settings saved')).toBeVisible()
  await expect(card.getByText('Locked')).toBeVisible()

  const { data: saved } = await sb().from('session_shot_lists')
    .select('intro_note, allow_comments, is_locked, allow_favorites').eq('id', list.id).single()
  expect(saved).toEqual({ intro_note: 'Pick your top five', allow_comments: false, is_locked: true, allow_favorites: true })

  await chooseFromMenu(page, card.getByRole('button', { name: 'Shot list actions' }), 'Delete shot list')
  await expect(page.getByText('Your poses stay in the Pose Library')).toBeVisible()
  await page.getByRole('button', { name: 'Delete shot list' }).last().click()
  await expect(card.getByText('No shot list yet.')).toBeVisible()

  const { data: gone } = await sb().from('session_shot_lists').select('id').eq('id', list.id)
  expect(gone).toEqual([])
  const { data: pose } = await sb().from('pose_library_images').select('id').eq('id', poses.a.id)
  expect(pose).toHaveLength(1)
})

test('the card shows the client link, and says when it is off', async ({ page }) => {
  const session = await seedSession()
  const poses = await seedPoses(['a'])
  const list = await seedList(session.id, [poses.a])
  const { data: row } = await sb().from('session_shot_lists').select('share_token').eq('id', list.id).single()
  const card = await openCard(page, session)
  await expect(item(card, 'a')).toBeVisible()
  await expect(card.getByTestId('shot-list-open-link')).toHaveAttribute('href', new RegExp(`/poses/${row.share_token}$`))
  await expect(card.getByTestId('shot-list-copy-link')).toBeVisible()

  await sb().from('session_shot_lists').update({ is_active: false }).eq('id', list.id)
  await page.reload()
  await expect(card.getByText(/Link off/)).toBeVisible({ timeout: 15000 })
  await expect(card.getByTestId('shot-list-open-link')).toHaveCount(0)
})

// Access code (sql/138): turning it on fills in a readable code, which can be
// edited; the card shows it next to the link. Turning it off keeps the code.
test('an access code can be turned on, changed and shown on the card', async ({ page }) => {
  const session = await seedSession()
  const poses = await seedPoses(['a'])
  const list = await seedList(session.id, [poses.a])
  const card = await openCard(page, session)
  await expect(item(card, 'a')).toBeVisible()
  await expect(card.getByTestId('shot-list-copy-code')).toHaveCount(0)

  await chooseFromMenu(page, card.getByRole('button', { name: 'Shot list actions' }), 'Settings')
  const settings = page.getByTestId('shot-list-settings')
  await settings.getByText('Require an access code', { exact: true }).click()
  const codeBox = settings.getByPlaceholder('The code clients type')
  await expect(codeBox).toHaveValue(/^[A-HJKMNP-Z2-9]{6}$/)
  await codeBox.fill('ab')
  await expect(settings.getByText('Use 4 to 40 characters.')).toBeVisible()
  await expect(settings.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await codeBox.fill('PWROSE42')
  await settings.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Shot list settings saved')).toBeVisible()
  await expect(card.getByTestId('shot-list-copy-code')).toHaveText('PWROSE42')

  const { data: saved } = await sb().from('session_shot_lists')
    .select('access_code, require_access_code').eq('id', list.id).single()
  expect(saved).toEqual({ access_code: 'PWROSE42', require_access_code: true })

  await chooseFromMenu(page, card.getByRole('button', { name: 'Shot list actions' }), 'Settings')
  await page.getByTestId('shot-list-settings').getByText('Require an access code', { exact: true }).click()
  await page.getByTestId('shot-list-settings').getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Shot list settings saved')).toBeVisible()
  await expect(card.getByTestId('shot-list-copy-code')).toHaveCount(0)
  const { data: off } = await sb().from('session_shot_lists')
    .select('access_code, require_access_code').eq('id', list.id).single()
  expect(off).toEqual({ access_code: 'PWROSE42', require_access_code: false })
})

test('a pose opens in the detail panel with its favorites and comments; replies and hides', async ({ page }) => {
  const session = await seedSession()
  const poses = await seedPoses(['a', 'b'])
  const list = await seedList(session.id, [poses.a, poses.b])
  const { data: items } = await sb().from('shot_list_items').select('id, library_image_id').eq('shot_list_id', list.id)
  const itemA = items.find(i => i.library_image_id === poses.a.id).id
  const viewer = async name => (await sb().from('shot_list_viewers')
    .insert({ shot_list_id: list.id, session_id: crypto.randomUUID().replace(/-/g, ''), display_name: name, email: `${name.toLowerCase()}@example.com` })
    .select('id').single()).data
  const emma = await viewer('Emma')
  const jake = await viewer('Jake')
  await sb().from('shot_list_favorites').insert([
    { shot_list_id: list.id, item_id: itemA, viewer_id: emma.id },
    { shot_list_id: list.id, item_id: itemA, viewer_id: jake.id },
  ])
  await sb().from('shot_list_comments').insert([
    { shot_list_id: list.id, item_id: itemA, viewer_id: emma.id, body: 'pw can we do this by the river?' },
    { shot_list_id: list.id, item_id: null, viewer_id: jake.id, body: 'pw should we bring a blanket?' },
  ])

  const card = await openCard(page, session)
  // Counts on the thumbnail and in the summary row
  await expect(item(card, 'a').getByTestId('shot-list-item-favorite-count')).toHaveText('2')
  await expect(item(card, 'a').getByTestId('shot-list-item-comment-count')).toHaveText('1')
  await expect(card.getByTestId('shot-list-activity')).toContainText('2 favorites')
  // Only the whole-list comment is at the bottom of the card
  const listComments = card.getByTestId('shot-list-list-comments')
  await expect(listComments.getByTestId('shot-list-comment')).toHaveCount(1)
  await expect(listComments).toContainText('blanket')

  // Open pose a
  await item(card, 'a').getByRole('button', { name: 'Open pw-sl-a' }).click()
  const panel = page.getByTestId('shot-list-pose-detail')
  await expect(panel.getByRole('heading', { name: 'pw-sl-a' })).toBeVisible()
  await expect(panel.getByTestId('shot-list-pose-favorites')).toContainText('Emma')
  await expect(panel.getByTestId('shot-list-pose-favorites')).toContainText('Jake')
  const thread = panel.getByTestId('shot-list-pose-comments')
  await expect(thread.getByTestId('shot-list-comment')).toHaveCount(1)
  await expect(thread).toContainText('river')

  // Reply on the pose
  await thread.getByRole('textbox', { name: 'Reply on pw-sl-a…' }).fill('pw yes, around 5')
  await thread.getByRole('button', { name: 'Post' }).click()
  await expect(thread.getByTestId('shot-list-comment')).toHaveCount(2)
  await expect(item(card, 'a').getByTestId('shot-list-item-comment-count')).toHaveText('2')
  const { data: reply } = await sb().from('shot_list_comments').select('item_id, photographer_id, viewer_id').eq('body', 'pw yes, around 5').single()
  expect(reply).toEqual({ item_id: itemA, photographer_id: pid, viewer_id: null })

  // Next pose, then close
  await panel.getByRole('button', { name: 'Next pose' }).click()
  await expect(panel.getByRole('heading', { name: 'pw-sl-b' })).toBeVisible()
  await expect(panel.getByTestId('shot-list-pose-favorites')).toContainText('No favorites yet')
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(panel).toHaveCount(0)

  // Hide the list comment
  await listComments.getByRole('button', { name: 'Hide comment from Jake' }).click()
  await expect(page.getByText('Comment hidden')).toBeVisible()
  await expect(listComments.getByTestId('shot-list-comment')).toHaveCount(0)
  const { data: hidden } = await sb().from('shot_list_comments').select('deleted_at').eq('body', 'pw should we bring a blanket?').single()
  expect(hidden.deleted_at).not.toBeNull()
})

// Step 7a: photos clients upload wait for approval on the card. Approving
// moves one to "From clients"; rejecting deletes the item and its file
// (the worker's delete is answered by the test), and so does deleting the
// shot list.
test('client photos wait for approval; reject and delete remove their files', async ({ page }) => {
  const session = await seedSession()
  const poses = await seedPoses(['a'])
  const list = await seedList(session.id, [poses.a])
  const { data: emma } = await sb().from('shot_list_viewers')
    .insert({ shot_list_id: list.id, session_id: crypto.randomUUID().replace(/-/g, ''), display_name: 'Emma', email: 'emma@example.com' })
    .select('id').single()
  const { data: jake } = await sb().from('shot_list_viewers')
    .insert({ shot_list_id: list.id, session_id: crypto.randomUUID().replace(/-/g, ''), display_name: 'Jake', email: 'jake@example.com' })
    .select('id').single()
  const key = name => `photographers/${pid}/poses/lists/${list.id}/pw-${name}-${crypto.randomUUID()}.webp`
  const uploads = { emma: key('emma'), jake: key('jake'), mia: key('mia') }
  const { error } = await sb().from('shot_list_items').insert([
    { shot_list_id: list.id, source: 'client', r2_key: uploads.emma, file_size: 1, status: 'pending', uploaded_by_viewer_id: emma.id, sort_order: 5 },
    { shot_list_id: list.id, source: 'client', r2_key: uploads.jake, file_size: 1, status: 'pending', uploaded_by_viewer_id: jake.id, sort_order: 6 },
    { shot_list_id: list.id, source: 'client', r2_key: uploads.mia, file_size: 1, status: 'approved', uploaded_by_viewer_id: jake.id, sort_order: 7 },
  ])
  if (error) throw error
  const deleted = []
  await page.route('**/delete/**', route => {
    deleted.push(decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/delete\//, '')))
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: true }) })
  })

  const card = await openCard(page, session)
  const queue = card.getByTestId('shot-list-approvals')
  await expect(queue.getByTestId('shot-list-pending')).toHaveCount(2)
  await expect(queue).toContainText("Emma's idea")
  await expect(card.getByTestId('shot-list-from-clients').getByTestId('shot-list-item')).toHaveCount(1)
  await expect(card.getByTestId('shot-list-summary')).toContainText('1 pose')
  await expect(card.getByTestId('shot-list-summary')).toContainText('1 from clients')

  // Approve Emma's
  await queue.getByRole('button', { name: "Approve Emma's idea" }).click()
  await expect(queue.getByTestId('shot-list-pending')).toHaveCount(1)
  await expect(card.getByTestId('shot-list-from-clients').getByTestId('shot-list-item')).toHaveCount(2)
  await expect.poll(async () => (await sb().from('shot_list_items').select('status').eq('r2_key', uploads.emma).single()).data.status).toBe('approved')

  // Reject Jake's: gone, file deleted, queue closes
  await queue.getByRole('button', { name: "Reject Jake's idea" }).click()
  await expect(card.getByTestId('shot-list-approvals')).toHaveCount(0)
  await expect.poll(async () => (await sb().from('shot_list_items').select('id').eq('r2_key', uploads.jake)).data.length).toBe(0)
  expect(deleted).toEqual([uploads.jake])

  // Deleting the list deletes the remaining client files too.
  await chooseFromMenu(page, card.getByRole('button', { name: 'Shot list actions' }), 'Delete shot list')
  await page.getByRole('button', { name: 'Delete shot list' }).last().click()
  await expect(card.getByRole('button', { name: 'Create shot list' })).toBeVisible()
  await expect.poll(() => [...deleted].sort()).toEqual([uploads.jake, uploads.emma, uploads.mia].sort())
})

// Step 7a: comments on the card read like the client page: your replies on
// the right, clients on the left with their names; Hide still works.
test('card comments are a chat: your replies on the right, clients on the left', async ({ page }) => {
  const session = await seedSession()
  const poses = await seedPoses(['a'])
  const list = await seedList(session.id, [poses.a])
  const { data: emma } = await sb().from('shot_list_viewers')
    .insert({ shot_list_id: list.id, session_id: crypto.randomUUID().replace(/-/g, ''), display_name: 'Emma', email: 'emma@example.com' })
    .select('id').single()
  await sb().from('shot_list_comments').insert([
    { shot_list_id: list.id, viewer_id: emma.id, body: 'pw what should we wear?' },
    { shot_list_id: list.id, photographer_id: pid, body: 'pw blues and creams' },
  ])
  const card = await openCard(page, session)
  const thread = card.getByTestId('shot-list-list-comments')
  await expect(thread.locator('[data-from="other"]')).toContainText('Emma')
  await expect(thread.locator('[data-from="other"]')).toContainText('pw what should we wear?')
  await expect(thread.locator('[data-from="me"]')).toContainText('pw blues and creams')
  await expect(thread.locator('[data-from="me"]')).toContainText('You ·')

  await thread.getByRole('textbox', { name: 'Write to everyone on the list…' }).fill('pw see you Saturday')
  await thread.getByRole('button', { name: 'Post' }).click()
  await expect(thread.locator('[data-from="me"]')).toHaveCount(2)
  await thread.getByRole('button', { name: 'Hide comment from Emma' }).click()
  await expect(thread.locator('[data-from="other"]')).toHaveCount(0)
})

// Dec 15: clients' comments show up on the card without a refresh
// (Realtime, sql/139), and a pose's reply box is in view straight away even
// with a long conversation.
test('client comments arrive live, and a pose\'s reply box is always in view', async ({ page }) => {
  test.setTimeout(60000)
  const session = await seedSession()
  const poses = await seedPoses(['a'])
  const list = await seedList(session.id, [poses.a])
  const { data: viewer } = await sb().from('shot_list_viewers')
    .insert({ shot_list_id: list.id, session_id: crypto.randomUUID().replace(/-/g, ''), display_name: 'pw Emma', email: 'pw-emma@example.com' })
    .select('id').single()
  const { data: itemRow } = await sb().from('shot_list_items').select('id').eq('shot_list_id', list.id).single()
  const t0 = Date.now() - 3600e3
  await sb().from('shot_list_comments').insert(Array.from({ length: 20 }, (_, n) => ({
    shot_list_id: list.id, item_id: itemRow.id, viewer_id: viewer.id, body: `pw pose message ${n + 1}`, created_at: new Date(t0 + n * 1000).toISOString(),
  })))
  const card = await openCard(page, session)
  await expect(item(card, 'a')).toBeVisible()

  await sb().from('shot_list_comments').insert({ shot_list_id: list.id, viewer_id: viewer.id, body: 'pw live on the card' })
  await expect(card.getByTestId('shot-list-list-comments')).toContainText('pw live on the card', { timeout: 35000 })

  await item(card, 'a').getByRole('button', { name: 'Open pw-sl-a' }).click()
  const detail = page.getByTestId('shot-list-pose-detail')
  await expect(detail).toBeVisible()
  await expect(detail.getByRole('textbox', { name: /^Reply on/ })).toBeInViewport()
})

// New UI (Dec 15, the header's "New UI" switch): the card's header has a
// Share menu, a Settings button and Add poses; Poses / From clients /
// Comments tabs; settings open in a side panel; comments read like a
// messaging app; a pose opens with its photo beside the conversation.
// Step 8 (sql/140): the Share menu's Email to clients opens the Send dialog.
// The Edge Function is faked here, so no email goes out; the test checks
// what the dialog sends it.
test('Email to clients: template, several addresses, and what is sent', async ({ page }) => {
  const session = await seedSession()
  const poses = await seedPoses(['a'])
  const list = await seedList(session.id, [poses.a])
  await sb().from('shot_list_email_templates').insert({
    photographer_id: pid, name: 'pw-sl-email', subject: 'Poses for {{session_name}}',
    body: 'Pick here: {{shot_list_url}} (code {{access_code}})',
  })
  let payload = null
  await page.route('**/functions/v1/send-shot-list-email', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    payload = JSON.parse(route.request().postData())
    await route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ ok: true, sent: payload.to, failed: [] }) })
  })
  await page.addInitScript(() => localStorage.setItem('fv-new-ui', '1'))

  const card = await openCard(page, session)
  await chooseFromMenu(page, card.getByRole('button', { name: 'Share the shot list' }), 'Email to clients')
  const panel = page.getByTestId('shot-list-send-panel')
  await expect(panel).toBeVisible()

  // Pick the template; the session name is filled in, the list's own tags are left for the server.
  await panel.getByTestId('shot-list-send-template').getByRole('button').click()
  await page.getByPlaceholder('Search templates...').fill('pw-sl-email')
  await page.getByRole('button', { name: /pw-sl-email/ }).last().click()
  await expect(panel.getByTestId('shot-list-send-subject').locator('input')).toHaveValue(`Poses for ${session.name}`)

  const to = panel.getByRole('textbox', { name: 'To', exact: true })
  await to.fill('nope')
  await expect(panel).toContainText('Check this address: nope')
  await expect(panel.getByRole('button', { name: 'Send', exact: true })).toBeDisabled()
  await to.fill('Emma@Example.com, jake@example.com; emma@example.com')
  await expect(page.getByTestId('shot-list-send-panel-note')).toHaveText('Sending to 2 recipients')
  await expect(panel).toContainText('No access code set for this shot list')
  // The template uses {{access_code}} but this list has no code.
  await expect(panel.getByTestId('shot-list-send-code-tag')).toContainText('it will be left blank')
  await panel.getByRole('button', { name: 'Send', exact: true }).click()

  await expect(page.getByText('Shot list emailed to 2 people')).toBeVisible()
  await expect(panel).toHaveCount(0)
  expect(payload).toEqual({
    shotListId: list.id,
    to: ['emma@example.com', 'jake@example.com'],
    subject: `Poses for ${session.name}`,
    message: 'Pick here: {{shot_list_url}} (code {{access_code}})',
    includeCode: false,
  })
})

test.describe('New UI', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('fv-new-ui', '1'))
  })

  test('tabs, approvals, comments, settings panel and pose view', async ({ page }) => {
    test.setTimeout(60000)
    const session = await seedSession()
    const poses = await seedPoses(['a', 'b'])
    const list = await seedList(session.id, [poses.a, poses.b])
    const { data: emma } = await sb().from('shot_list_viewers')
      .insert({ shot_list_id: list.id, session_id: crypto.randomUUID().replace(/-/g, ''), display_name: 'Emma', email: 'emma@example.com' })
      .select('id').single()
    const { data: items } = await sb().from('shot_list_items').select('id, library_image_id').eq('shot_list_id', list.id)
    const itemA = items.find(i => i.library_image_id === poses.a.id).id
    const upload = `photographers/${pid}/poses/lists/${list.id}/pw-emma-${crypto.randomUUID()}.webp`
    await sb().from('shot_list_items').insert({ shot_list_id: list.id, source: 'client', r2_key: upload, file_size: 1, status: 'pending', uploaded_by_viewer_id: emma.id, sort_order: 9 })
    await sb().from('shot_list_comments').insert([
      { shot_list_id: list.id, viewer_id: emma.id, body: 'pw what should we wear?' },
      { shot_list_id: list.id, item_id: itemA, viewer_id: emma.id, body: 'pw can we do this by the river?' },
    ])
    await sb().from('session_shot_lists').update({ access_code: 'PWROSE42', require_access_code: true }).eq('id', list.id)

    const card = await openCard(page, session)
    await expect(card.getByTestId('shot-list-share')).toContainText('Link on')
    await expect(card.getByTestId('shot-list-share')).toContainText('PWROSE42')

    // Poses tab: the two poses and a note that a client photo is waiting.
    await expect(card.getByTestId('shot-list-tab-poses')).toHaveAttribute('aria-selected', 'true')
    await expect(card.getByTestId('shot-list-item')).toHaveCount(2)
    await expect(card).toContainText('1 photo from a client is waiting for your approval')

    // From clients: approve it.
    await card.getByTestId('shot-list-tab-clients').click()
    await card.getByRole('button', { name: "Approve Emma's idea" }).click()
    await expect(card.getByTestId('shot-list-from-clients').getByTestId('shot-list-item')).toHaveCount(1)
    await expect(card.getByTestId('shot-list-tab-clients')).not.toContainText('waiting')

    // Comments: the whole list first, then pose a; replying in one.
    await card.getByTestId('shot-list-tab-comments').click()
    const rows = card.getByTestId('shot-list-conversation')
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(0)).toContainText('The whole list')
    await expect(rows.nth(1)).toContainText('pw-sl-a')
    await rows.nth(1).click()
    const thread = card.getByTestId('shot-list-inbox-thread')
    await expect(thread).toContainText('pw can we do this by the river?')
    await thread.getByRole('textbox', { name: /^Reply on pw-sl-a/ }).fill('pw yes, around 5')
    await thread.getByRole('button', { name: 'Post' }).click()
    await expect(thread.locator('[data-from="me"]')).toContainText('pw yes, around 5')
    await expect.poll(async () => (await sb().from('shot_list_comments').select('item_id').eq('body', 'pw yes, around 5')).data).toEqual([{ item_id: itemA }])

    // The pose view: photo beside the conversation, reply box in view.
    await card.getByRole('button', { name: 'Open pose' }).click()
    const pose = page.getByTestId('shot-list-pose-detail')
    await expect(pose).toBeVisible()
    await expect(pose.getByTestId('shot-list-pose-favorites')).toBeVisible()
    await expect(pose.getByRole('textbox', { name: /^Reply on pw-sl-a/ })).toBeInViewport()
    await pose.getByRole('button', { name: 'Close' }).click()
    await expect(pose).toHaveCount(0)

    // Settings in the side panel: lock the list.
    await card.getByTestId('shot-list-settings-button').click()
    const settings = page.getByTestId('shot-list-settings')
    await expect(settings).toContainText('Sharing')
    await settings.getByText('Lock the list', { exact: true }).click()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Shot list settings saved')).toBeVisible()
    await expect.poll(async () => (await sb().from('session_shot_lists').select('is_locked').eq('id', list.id).single()).data.is_locked).toBe(true)
  })

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

    test('one toolbar row, and settings in the slide-up sheet', async ({ page }) => {
      const session = await seedSession()
      const poses = await seedPoses(['a'])
      const list = await seedList(session.id, [poses.a])
      await sb().from('session_shot_lists').update({ access_code: 'PWROSE42', require_access_code: true }).eq('id', list.id)

      const card = await openCard(page, session)
      await card.getByTestId('shot-list-card-toggle').click()
      const bar = card.getByTestId('shot-list-phone-bar')
      await expect(bar.getByTestId('shot-list-share')).toContainText('PWROSE42')
      await expect(bar.getByRole('button', { name: 'Add poses' })).toBeVisible()
      // Everything in the bar is on one line.
      const boxes = await bar.locator(':scope > *').evaluateAll(els => els.map(e => e.getBoundingClientRect().top))
      expect(Math.max(...boxes) - Math.min(...boxes)).toBeLessThan(4)

      await bar.getByTestId('shot-list-settings-button').click()
      const sheet = page.getByTestId('bottom-sheet')
      await expect(sheet.getByTestId('shot-list-settings')).toContainText('Sharing')
      // The code field and New code sit side by side.
      const input = sheet.getByPlaceholder('The code clients type')
      await expect(input).toHaveValue('PWROSE42')
      // The sheet slides up; measure once it has stopped moving.
      await expect(async () => {
        const [a, b] = [await input.boundingBox(), await sheet.getByRole('button', { name: 'New code' }).boundingBox()]
        expect(Math.abs((a.y + a.height / 2) - (b.y + b.height / 2))).toBeLessThan(4)
      }).toPass({ timeout: 5000 })
      await sheet.getByRole('button', { name: 'Cancel' }).click()
      await expect(sheet).toHaveCount(0)
    })
  })
})
