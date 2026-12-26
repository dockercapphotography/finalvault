import { photographerState, test, expect } from '../../fixtures/base.js'
import { sb, getPhotographerId } from '../../fixtures/invoices.js'
import { PIN, seedLockedFolder, cleanupLocks } from '../../fixtures/poseLock.js'

/**
 * v1.7.1 items 4 and 6: locked pose folders on the Pose Library page and the
 * Pose PIN row on the Account page.
 *
 * A folder is locked the way the app locks it (see fixtures/poseLock.js), so
 * the database enforces everything under test. Previews are never fetched for
 * the seeded poses, which have no file. The reset email is answered by the
 * test; nothing is sent. Cleanup removes the folders, poses and the PIN.
 */

test.use({ storageState: photographerState, serviceWorkers: 'block' })

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
let pid

async function cleanup() { await cleanupLocks(pid) }

async function openLibrary(page, query = '') {
  await page.goto(`/pose-library${query}`)
  await expect(page.getByTestId('pose-library')).toBeVisible({ timeout: 15000 })
}

async function enterPin(scope, pin) {
  await scope.getByTestId('pose-pin-input').fill(pin)
}

test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(cleanup)
test.afterEach(cleanup)

test('poses in a locked folder are hidden everywhere else, not blurred', async ({ page }) => {
  await seedLockedFolder(pid, { names: ['a', 'b'] })
  await sb().from('pose_library_images').insert({
    id: crypto.randomUUID(), photographer_id: pid, title: 'pw-lock-open',
    r2_key: `photographers/${pid}/poses/library/pw-lock-${crypto.randomUUID()}.webp`, file_size: 1000, width: 40, height: 20, tags: ['pw-lock-open'],
  })
  await openLibrary(page, '?tab=library')
  await expect(page.getByRole('button', { name: 'Pose: pw-lock-open' })).toBeVisible({ timeout: 15000 })
  await expect(page.getByRole('button', { name: 'Pose: pw-lock', exact: true })).toHaveCount(0)
})

test('a locked folder shows on the home page; opening it asks for the PIN', async ({ page }) => {
  await seedLockedFolder(pid, { names: ['a', 'b'] })
  await openLibrary(page)
  const card = page.getByTestId('pose-folder-card').filter({ hasText: 'PW Lock Boudoir' })
  await expect(card).toBeVisible({ timeout: 15000 })
  await card.click()
  await expect(page.getByTestId('pose-locked-screen')).toBeVisible()
  await expect(page.getByTestId('pose-card')).toHaveCount(0)
})

test('a wrong PIN says how many tries are left; the right one opens the folder and shows the unlock bar', async ({ page }) => {
  const { folder } = await seedLockedFolder(pid, { names: ['a', 'b'] })
  await openLibrary(page, `?folder=${folder.id}`)
  const screen = page.getByTestId('pose-locked-screen')
  await expect(screen).toBeVisible({ timeout: 15000 })
  await enterPin(screen, '000000')
  await expect(page.getByTestId('pose-pin-message')).toContainText(/isn.t right/)
  await expect(page.getByTestId('pose-pin-message')).toContainText('2 tries left')
  await expect(page.getByTestId('pose-card')).toHaveCount(0)

  await enterPin(screen, PIN)
  await expect(page.getByTestId('pose-unlock-bar')).toBeVisible({ timeout: 15000 })
  await expect(page.getByTestId('pose-card')).toHaveCount(2, { timeout: 15000 })
  await expect(page.getByTestId('pose-locked-screen')).toHaveCount(0)
})

test('Lock now puts the folder back behind the PIN', async ({ page }) => {
  const { folder } = await seedLockedFolder(pid, { names: ['a'] })
  await openLibrary(page, `?folder=${folder.id}`)
  await enterPin(page.getByTestId('pose-locked-screen'), PIN)
  await expect(page.getByTestId('pose-unlock-bar')).toBeVisible({ timeout: 15000 })
  await page.getByRole('button', { name: 'Lock now' }).click()
  await expect(page.getByTestId('pose-locked-screen')).toBeVisible({ timeout: 15000 })
  await expect(page.getByTestId('pose-card')).toHaveCount(0)
  await expect(page.getByTestId('pose-unlock-bar')).toHaveCount(0)
})

test('a pose that is also in an unlocked folder stays visible there', async ({ page }) => {
  const { open } = await seedLockedFolder(pid, { names: ['a', 'b'], also: ['a'] })
  await openLibrary(page, `?folder=${open.id}`)
  await expect(page.getByTestId('pose-card')).toHaveCount(1, { timeout: 15000 })
  await expect(page.getByTestId('pose-locked-screen')).toHaveCount(0)
})

test('Forgot PIN sends the reset link and says where it went', async ({ page }) => {
  const { folder } = await seedLockedFolder(pid, { names: ['a'] })
  let sent = 0
  await page.route('**/functions/v1/send-pose-pin-reset', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    sent += 1
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: true, email: 'p***@finalvault.test' }) })
  })
  await openLibrary(page, `?folder=${folder.id}`)
  await page.getByTestId('pose-forgot-link').click()
  await expect(page.getByTestId('pose-forgot-sent')).toBeVisible({ timeout: 15000 })
  await expect(page.getByTestId('pose-forgot-sent')).toContainText('p***@finalvault.test')
  expect(sent).toBe(1)
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByTestId('pose-pin-entry')).toBeVisible()
})

test('Account: set a PIN from the Pose PIN row', async ({ page }) => {
  await page.goto('/account?tab=profile')
  const section = page.getByTestId('pose-pin-section')
  await expect(section).toBeVisible({ timeout: 15000 })
  await section.getByRole('button', { name: 'Set a PIN' }).click()
  const form = page.getByTestId('pose-pin-set')
  await form.getByTestId('pose-pin-new').fill('246810')
  await form.getByTestId('pose-pin-repeat').fill('246810')
  await form.getByRole('button', { name: 'Save PIN' }).click()
  await expect(page.getByTestId('pose-pin-section-msg')).toContainText('PIN saved', { timeout: 15000 })
  await expect(section.getByRole('button', { name: 'Change PIN' })).toBeVisible()
  await expect(section.getByRole('button', { name: 'Remove PIN' })).toBeVisible()
  const { data } = await sb().from('pose_pins').select('photographer_id').eq('photographer_id', pid)
  expect(data).toHaveLength(1)
})

test('Account: two PINs that differ cannot be saved', async ({ page }) => {
  await page.goto('/account?tab=profile')
  await page.getByTestId('pose-pin-section').getByRole('button', { name: 'Set a PIN' }).click()
  const form = page.getByTestId('pose-pin-set')
  await form.getByTestId('pose-pin-new').fill('246810')
  await form.getByTestId('pose-pin-repeat').fill('246811')
  await form.getByRole('button', { name: 'Save PIN' }).click()
  await expect(form.getByRole('alert')).toBeVisible({ timeout: 10000 })
  const { data } = await sb().from('pose_pins').select('photographer_id').eq('photographer_id', pid)
  expect(data).toHaveLength(0)
})

test('Account: Remove PIN needs the PIN, then unlocks the folders for good', async ({ page }) => {
  const { folder } = await seedLockedFolder(pid, { names: ['a'] })
  await page.goto('/account?tab=profile')
  const section = page.getByTestId('pose-pin-section')
  await expect(section).toContainText('1 locked folder', { timeout: 15000 })
  await section.getByRole('button', { name: 'Remove PIN' }).click()
  const form = page.getByTestId('pose-pin-remove')
  await form.getByTestId('pose-pin-input').fill(PIN)
  await form.getByRole('button', { name: 'Remove PIN' }).click()
  await expect(page.getByTestId('pose-pin-section-msg')).toContainText('PIN removed', { timeout: 15000 })
  await expect(section.getByRole('button', { name: 'Set a PIN' })).toBeVisible()
  const { data: pins } = await sb().from('pose_pins').select('photographer_id').eq('photographer_id', pid)
  expect(pins).toHaveLength(0)
  const { data: f } = await sb().from('pose_folders').select('is_locked').eq('id', folder.id).single()
  expect(f.is_locked).toBe(false)
})
