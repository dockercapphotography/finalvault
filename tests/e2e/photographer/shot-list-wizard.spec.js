import { photographerState, test, expect } from '../../fixtures/base.js'
import { sb, getPhotographerId } from '../../fixtures/invoices.js'

/**
 * v1.7.0 step 5b: the optional Shot List step at the end of the New Session
 * wizard. Poses are "pw-sl-wiz-…", sessions "pw-shotlist wizard …"; previews
 * are answered by the test (service worker blocked so it can).
 */

test.use({ storageState: photographerState, serviceWorkers: 'block' })

let pid

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAUCAIAAABwJOjsAAAAKElEQVR4nGP4z8BANqJA639KtI5aPGrxqMWjFo9aPGrxqMWjFg8xiwFg7R0O36r+MwAAAABJRU5ErkJggg==', 'base64')
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }

async function cleanup() {
  await sb().from('sessions').delete().eq('photographer_id', pid).like('name', 'pw-shotlist wizard%')
  await sb().from('pose_library_images').delete().eq('photographer_id', pid).like('title', 'pw-sl-wiz-%')
}

async function seedPoses(names) {
  const rows = names.map(name => ({
    id: crypto.randomUUID(), photographer_id: pid, title: `pw-sl-wiz-${name}`,
    r2_key: `photographers/${pid}/poses/library/pw-${crypto.randomUUID()}.webp`,
    file_size: 1000, width: 40, height: 20, tags: ['pw-sl'],
  }))
  const { error } = await sb().from('pose_library_images').insert(rows)
  if (error) throw error
  return Object.fromEntries(rows.map(r => [r.title.replace('pw-sl-wiz-', ''), r]))
}

async function openWizard(page, name) {
  await page.route('**/preview/**', route => route.fulfill({ status: 200, contentType: 'image/png', headers: CORS, body: PNG }))
  await page.goto('/sessions')
  await page.getByRole('button', { name: /New Session/i }).first().click()
  await page.getByPlaceholder('e.g. Smith Family Portrait').fill(name)
}

async function createdSession(name) {
  const { data } = await sb().from('sessions').select('id').eq('name', name).eq('photographer_id', pid).single()
  return data
}

test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(cleanup)
test.afterEach(cleanup)

test('picking poses in the wizard creates the session with a shot list', async ({ page }) => {
  const poses = await seedPoses(['a', 'b', 'c'])
  const name = `pw-shotlist wizard ${crypto.randomUUID().slice(0, 8)}`
  await openWizard(page, name)
  await page.getByRole('button', { name: /Next/i }).click() // Details
  await page.getByRole('button', { name: /Next/i }).click() // Invoice
  await page.getByRole('button', { name: /Next/i }).click() // Shot List

  const step = page.getByTestId('wizard-shot-list-step')
  await expect(step).toBeVisible()
  await step.getByRole('button', { name: 'Choose poses' }).click()
  const picker = page.getByTestId('shot-list-picker')
  await picker.getByRole('searchbox', { name: 'Search poses' }).fill('pw-sl-wiz-')
  await expect(picker.getByTestId('pose-card')).toHaveCount(3)
  await picker.getByRole('button', { name: 'Select all 3' }).click()
  await picker.getByRole('button', { name: 'Add 3 poses' }).click()
  await expect(step.getByTestId('wizard-shot-list-pose')).toHaveCount(3)

  // Removing one before creating
  await step.getByRole('button', { name: 'Remove pw-sl-wiz-b' }).click()
  await expect(step.getByTestId('wizard-shot-list-count')).toHaveText('2 poses')

  await page.getByRole('button', { name: 'Create Session' }).click()
  await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/, { timeout: 15000 })
  const card = page.getByTestId('shot-list-card')
  await expect(card.getByTestId('shot-list-summary')).toHaveText('2 poses', { timeout: 15000 })

  const session = await createdSession(name)
  const { data: list } = await sb().from('session_shot_lists')
    .select('id, shot_list_items(library_image_id, sort_order)').eq('session_id', session.id).single()
  const ids = list.shot_list_items.sort((x, y) => x.sort_order - y.sort_order).map(i => i.library_image_id)
  expect(ids.sort()).toEqual([poses.a.id, poses.c.id].sort())
})

test('skipping the step creates no shot list (walk-up)', async ({ page }) => {
  const name = `pw-shotlist wizard ${crypto.randomUUID().slice(0, 8)}`
  await openWizard(page, name)
  await page.locator('button').filter({ hasText: /^Walk-up/ }).first().click()
  await page.getByRole('button', { name: /Next/i }).click() // Details
  await page.getByRole('button', { name: /Next/i }).click() // Shot List
  await expect(page.getByTestId('wizard-shot-list-step')).toBeVisible()
  await page.getByRole('button', { name: 'Create Session' }).click()
  await expect(page).toHaveURL(/\/sessions\/[0-9a-f-]{36}$/, { timeout: 15000 })
  await expect(page.getByTestId('shot-list-card').getByText('Create shot list')).toBeVisible({ timeout: 15000 })

  const session = await createdSession(name)
  const { data } = await sb().from('session_shot_lists').select('id').eq('session_id', session.id)
  expect(data).toEqual([])
})
