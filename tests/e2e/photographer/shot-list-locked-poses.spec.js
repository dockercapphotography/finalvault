import { photographerState, test, expect } from '../../fixtures/base.js'
import { sb, getPhotographerId } from '../../fixtures/invoices.js'
import { PIN, seedLockedFolder, cleanupLocks } from '../../fixtures/poseLock.js'

/**
 * v1.7.1 item 6, shot lists (sql/154, 155): a list that holds a locked pose
 * always has an access code, the code and link stay behind the PIN, and the
 * client portal says the photographer will send the code instead of showing it.
 *
 * Lists are built with the service key (it is allowed to add a locked pose;
 * a signed-in account needs the unlock). Cleanup removes sessions first (and
 * their lists), then the folders, poses and PIN.
 */

test.use({ storageState: photographerState, serviceWorkers: 'block' })

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAUCAIAAABwJOjsAAAAKElEQVR4nGP4z8BANqJA639KtI5aPGrxqMWjFo9aPGrxqMWjFg8xiwFg7R0O36r+MwAAAABJRU5ErkJggg==', 'base64')
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
let pid

async function cleanup() {
  await sb().from('sessions').delete().eq('photographer_id', pid).like('name', 'pw-shotlist locked%')
  await sb().from('clients').delete().eq('photographer_id', pid).eq('first_name', 'PWLocked')
  await cleanupLocks(pid)
}

// A session with a shot list holding the locked pose. `code` is what the list
// starts with (the database should still turn the code on).
async function seed({ client = null, code = null } = {}) {
  const uid = crypto.randomUUID().slice(0, 8)
  const locked = await seedLockedFolder(pid, { names: ['a'] })
  const { data: session, error } = await sb().from('sessions').insert({
    photographer_id: pid, client_id: client?.id ?? null, name: `pw-shotlist locked ${uid}`, type: 'Portrait', mode: 'private',
    status: 'booked', submit_token: crypto.randomUUID().replace(/-/g, ''),
  }).select('id, name').single()
  if (error) throw error
  const { data: list, error: e2 } = await sb().from('session_shot_lists')
    .insert({ session_id: session.id, ...(code ? { require_access_code: true, access_code: code } : {}) }).select('id, share_token').single()
  if (e2) throw e2
  const { error: e3 } = await sb().from('shot_list_items').insert({
    shot_list_id: list.id, source: 'library', library_image_id: locked.poses.a.id, sort_order: 0,
  })
  if (e3) throw e3
  return { session, list }
}

async function listRow(id) {
  const { data } = await sb().from('session_shot_lists').select('require_access_code, access_code').eq('id', id).single()
  return data
}

test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(cleanup)
test.afterEach(cleanup)

test('adding a locked pose turns the access code on, and it cannot be turned off', async () => {
  const { list } = await seed()
  const row = await listRow(list.id)
  expect(row.require_access_code).toBe(true)
  expect(row.access_code).toMatch(/^[A-Z0-9]{4,}$/)

  const off = await sb().from('session_shot_lists').update({ require_access_code: false }).eq('id', list.id)
  expect(off.error?.message).toContain('needs an access code')
  const blank = await sb().from('session_shot_lists').update({ access_code: '' }).eq('id', list.id)
  expect(blank.error?.message).toContain('needs an access code')
  expect((await listRow(list.id)).require_access_code).toBe(true)
})

test('a code that was already on the list is kept', async () => {
  const { list } = await seed({ code: 'PWKEEP7' })
  expect((await listRow(list.id)).access_code).toBe('PWKEEP7')
})

test('on the session card the code and link stay behind the PIN, and the PIN opens them', async ({ page }) => {
  const { session, list } = await seed()
  await page.route('**/preview/**', route => route.fulfill({ status: 200, contentType: 'image/png', headers: CORS, body: PNG }))
  await page.goto(`/sessions/${session.id}`)
  const card = page.getByTestId('shot-list-card')
  await expect(card).toBeVisible({ timeout: 15000 })

  const real = (await listRow(list.id)).access_code
  await expect(card.getByTestId('shot-list-copy-code')).toContainText('\u2022\u2022\u2022\u2022\u2022\u2022', { timeout: 15000 })
  await expect(card).not.toContainText(real)
  await expect(card.getByTestId('shot-list-locked-item')).toHaveCount(1)

  // Copying the link asks for the PIN first.
  page.on('dialog', d => d.accept().catch(() => {}))
  await card.getByTestId('shot-list-copy-link').click()
  const entry = page.getByTestId('pose-pin-entry')
  await expect(entry).toBeVisible({ timeout: 10000 })
  await entry.getByTestId('pose-pin-input').fill('000000')
  await expect(page.getByTestId('pose-pin-message')).toContainText(/isn.t right/)
  await entry.getByTestId('pose-pin-input').fill(PIN)
  await expect(entry).toHaveCount(0, { timeout: 15000 })

  // Unlocked now: the real code shows.
  await expect(card.getByTestId('shot-list-copy-code')).toContainText(real, { timeout: 15000 })
})

test('Settings asks for the PIN, then shows the code switch fixed on', async ({ page }) => {
  const { session } = await seed()
  await page.route('**/preview/**', route => route.fulfill({ status: 200, contentType: 'image/png', headers: CORS, body: PNG }))
  await page.goto(`/sessions/${session.id}`)
  const card = page.getByTestId('shot-list-card')
  await expect(card).toBeVisible({ timeout: 15000 })
  // Settings sits in the card's actions menu. A menu can close when the page
  // shifts while other cards load, so open it again if it did.
  await expect(async () => {
    if (!(await page.getByRole('button', { name: 'Settings', exact: true }).first().isVisible())) {
      await card.getByRole('button', { name: 'Shot list actions' }).click()
    }
    await page.getByRole('button', { name: 'Settings', exact: true }).first().click({ timeout: 2000 })
  }).toPass({ timeout: 15000 })
  const entry = page.getByTestId('pose-pin-entry')
  await expect(entry).toBeVisible({ timeout: 10000 })
  await entry.getByTestId('pose-pin-input').fill(PIN)
  await expect(page.getByText('This list uses locked poses, so it always needs a code.')).toBeVisible({ timeout: 15000 })
})

test('the client portal shows the list as Locked, asks for the photographer's code, and does not show it', async ({ page }) => {
  const uid = crypto.randomUUID().slice(0, 8)
  const { data: client, error } = await sb().from('clients').insert({
    photographer_id: pid, first_name: 'PWLocked', last_name: `Portal ${uid}`, email: `pw-locked-${uid}@example.com`,
    portal_token: crypto.randomUUID().replace(/-/g, ''), updated_at: new Date().toISOString(),
  }).select().single()
  if (error) throw error
  const { list } = await seed({ client, code: 'PWHIDE9' })
  expect(list.id).toBeTruthy()

  await page.context().clearCookies()
  await page.goto(`/client/${client.portal_token}/shot-lists`)
  const cards = page.getByTestId('portal-shot-list')
  await expect(cards).toHaveCount(1, { timeout: 15000 })
  await expect(page.getByTestId('portal-shot-list-code-withheld')).toContainText('Enter the code from your photographer')
  await expect(page.getByTestId('portal-shot-list-code')).toHaveCount(0)
  await expect(page.getByTestId('portal-shot-list-unlock')).toBeVisible()
  await expect(page.getByTestId('portal-shot-list-poses')).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText('PWHIDE9')
})
