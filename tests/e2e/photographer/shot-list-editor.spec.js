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
  await sb().from('pose_folders').delete().eq('photographer_id', pid).like('name', 'pw-%')
  await sb().from('pose_library_images').delete().eq('photographer_id', pid).like('title', 'pw-sl-%')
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

test('client comments show on the card; the photographer replies and hides', async ({ page }) => {
  const session = await seedSession()
  const poses = await seedPoses(['a', 'b'])
  const list = await seedList(session.id, [poses.a, poses.b])
  const { data: items } = await sb().from('shot_list_items').select('id, library_image_id').eq('shot_list_id', list.id)
  const itemA = items.find(i => i.library_image_id === poses.a.id).id
  const { data: viewer } = await sb().from('shot_list_viewers')
    .insert({ shot_list_id: list.id, session_id: crypto.randomUUID().replace(/-/g, ''), display_name: 'Emma', email: 'emma@example.com' })
    .select('id').single()
  await sb().from('shot_list_comments').insert([
    { shot_list_id: list.id, item_id: itemA, viewer_id: viewer.id, body: 'pw can we do this by the river?' },
    { shot_list_id: list.id, item_id: null, viewer_id: viewer.id, body: 'pw should we bring a blanket?' },
  ])

  const card = await openCard(page, session)
  const comments = card.getByTestId('shot-list-comments')
  await expect(comments.getByTestId('shot-list-comment')).toHaveCount(2)
  await expect(comments).toContainText('Emma · on pw-sl-a')
  await expect(comments).toContainText('Emma · on the list')
  await expect(item(card, 'a').getByTestId('shot-list-item-comment-count')).toHaveText('1')

  // Reply on the pose comment
  await comments.getByTestId('shot-list-comment').filter({ hasText: 'river' }).getByRole('button', { name: 'Reply to Emma' }).click()
  await expect(comments.getByTestId('shot-list-reply-target')).toHaveText('Replying on pw-sl-a')
  await comments.getByRole('textbox', { name: 'Write a reply' }).fill('pw yes, around 5')
  await comments.getByRole('button', { name: 'Post' }).click()
  await expect(comments.getByTestId('shot-list-comment')).toHaveCount(3)
  await expect(comments.getByTestId('shot-list-reply-target')).toHaveText('Write to everyone on the list')
  await expect(item(card, 'a').getByTestId('shot-list-item-comment-count')).toHaveText('2')
  const { data: reply } = await sb().from('shot_list_comments').select('item_id, photographer_id, viewer_id').eq('body', 'pw yes, around 5').single()
  expect(reply).toEqual({ item_id: itemA, photographer_id: pid, viewer_id: null })

  // Hide the list comment
  await comments.getByTestId('shot-list-comment').filter({ hasText: 'blanket' }).getByRole('button', { name: 'Hide comment from Emma' }).click()
  await expect(page.getByText('Comment hidden')).toBeVisible()
  await expect(comments.getByTestId('shot-list-comment')).toHaveCount(2)
  const { data: hidden } = await sb().from('shot_list_comments').select('deleted_at').eq('body', 'pw should we bring a blanket?').single()
  expect(hidden.deleted_at).not.toBeNull()
  await page.reload()
  await expect(card.getByTestId('shot-list-comments').getByTestId('shot-list-comment')).toHaveCount(2, { timeout: 15000 })
})
