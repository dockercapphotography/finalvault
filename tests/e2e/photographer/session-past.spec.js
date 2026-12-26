import { photographerState, test, expect } from '../../fixtures/base.js'
import { sb, getPhotographerId } from '../../fixtures/invoices.js'

/**
 * v1.7.1 item 3: the Sessions page's Current / Past switch.
 *
 * Past = archived, or delivered with a session date more than 30 days ago.
 * A session that is not delivered but whose date is well behind us stays
 * under Current and gets a "N days ago" tag and an amber chip.
 *
 * Every seeded session is named "PW Past ..." and removed after each test.
 * None has a client, so no status email can go anywhere.
 */

test.use({ storageState: photographerState })

let pid

function ymd(daysAgo) {
  const d = new Date()
  d.setDate(d.getDate() - daysAgo)
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

async function cleanup() {
  await sb().from('sessions').delete().eq('photographer_id', pid).like('name', 'PW Past %')
}

async function seed(name, overrides = {}) {
  const { data, error } = await sb().from('sessions').insert({
    photographer_id: pid,
    name,
    type: 'Portrait',
    mode: 'private',
    status: 'booked',
    submit_token: crypto.randomUUID().replace(/-/g, ''),
    updated_at: new Date().toISOString(),
    ...overrides,
  }).select().single()
  if (error) throw new Error(error.message)
  return data
}

async function seedSet() {
  const recent = await seed('PW Past recent', { status: 'booked', session_date: ymd(2) })
  const stale = await seed('PW Past stale', { status: 'booked', session_date: ymd(45) })
  const delivered = await seed('PW Past delivered', { status: 'delivered', session_date: ymd(60) })
  const fresh = await seed('PW Past fresh', { status: 'delivered', session_date: ymd(5) })
  const archived = await seed('PW Past archived', { status: 'archived', session_date: ymd(3) })
  const ancient = await seed('PW Past ancient', { status: 'delivered', session_date: '2019-06-15' })
  return { recent, stale, delivered, fresh, archived, ancient }
}

async function openSessions(page) {
  await page.goto('/sessions')
  await expect(page.getByRole('heading', { name: 'Sessions' })).toBeVisible({ timeout: 15000 })
  await expect(page.getByTestId('sessions-tab')).toBeVisible({ timeout: 15000 })
}

function search(page) {
  return page.locator('input[placeholder="Search sessions or clients..."]').locator('visible=true')
}

async function expandYear(page, year) {
  const header = page.getByTestId('sessions-past-year').getByRole('button', { name: new RegExp(`^${year}`) })
  if ((await header.getAttribute('aria-expanded')) === 'false') await header.click()
}

test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(cleanup)
test.afterEach(cleanup)

test('Current shows live work, including one that is long overdue; Past shows archived and old delivered', async ({ page }) => {
  const s = await seedSet()
  await openSessions(page)

  // Current is the default.
  await expect(page.getByTestId('sessions-tab-current')).toBeVisible()
  await expect(page.getByText(s.recent.name).first()).toBeVisible({ timeout: 10000 })
  await expect(page.getByText(s.stale.name).first()).toBeVisible()
  // Delivered a few days ago is still current; only 30+ days old moves to Past.
  await expect(page.getByText(s.fresh.name).first()).toBeVisible()
  await expect(page.getByText(s.delivered.name)).toHaveCount(0)
  await expect(page.getByText(s.archived.name)).toHaveCount(0)
  await expect(page.getByText(s.ancient.name)).toHaveCount(0)

  await page.getByTestId('sessions-tab-past').click()
  await expect(page.getByTestId('sessions-past')).toBeVisible()
  for (const y of new Set([ymd(60).slice(0, 4), ymd(3).slice(0, 4)])) await expandYear(page, y)
  await expect(page.getByText(s.delivered.name).first()).toBeVisible()
  await expect(page.getByText(s.archived.name).first()).toBeVisible()
  await expect(page.getByText(s.recent.name)).toHaveCount(0)
  await expect(page.getByText(s.stale.name)).toHaveCount(0)
})

test('Past is grouped by year, the older years fold, and a year opens when tapped', async ({ page }) => {
  const s = await seedSet()
  await openSessions(page)
  await page.getByTestId('sessions-tab-past').click()
  const year2019 = page.getByTestId('sessions-past-year').getByRole('button', { name: /^2019/ })
  await expect(year2019).toBeVisible({ timeout: 10000 })
  await expect(year2019).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByText(s.ancient.name)).toHaveCount(0)
  await year2019.click()
  await expect(year2019).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByText(s.ancient.name).first()).toBeVisible()
})

test('a search looks at Current and Past together', async ({ page }) => {
  const s = await seedSet()
  await openSessions(page)
  await search(page).fill('PW Past')
  await expect(page.getByText(s.recent.name).first()).toBeVisible({ timeout: 10000 })
  await expect(page.getByText(s.delivered.name).first()).toBeVisible()
  await expect(page.getByText(s.archived.name).first()).toBeVisible()
  await expect(page.getByText(s.ancient.name).first()).toBeVisible()
})

test('a session past its date and not delivered gets a days-ago tag, and the chip filters to such sessions', async ({ page }) => {
  const s = await seedSet()
  await openSessions(page)
  await page.getByRole('button', { name: 'List' }).first().click()
  const staleRow = page.getByText(s.stale.name).first()
  await expect(staleRow).toBeVisible({ timeout: 10000 })
  await expect(page.getByTestId('session-stale-tag').first()).toBeVisible()
  await expect(page.getByTestId('session-stale-tag').filter({ hasText: '45 days ago' }).first()).toBeVisible()

  const chip = page.getByTestId('sessions-attention-chip')
  await expect(chip).toBeVisible()
  await chip.click()
  await expect(chip).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText(s.stale.name).first()).toBeVisible()
  await expect(page.getByText(s.recent.name)).toHaveCount(0)
  // Pressing it again shows everything.
  await chip.click()
  await expect(chip).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByText(s.recent.name).first()).toBeVisible()
})

test('the ... menu sends a session to Past, with a "Moved to Past" message', async ({ page }) => {
  const s = await seedSet()
  await openSessions(page)
  await page.getByRole('button', { name: 'List' }).first().click()
  const row = page.getByText(s.recent.name).first()
  await expect(row).toBeVisible({ timeout: 10000 })
  const rowBox = page.locator('div').filter({ has: page.getByText(s.recent.name, { exact: true }) }).filter({ has: page.getByTestId('session-menu') }).last()
  await rowBox.getByTestId('session-menu').click()
  await page.getByTestId('session-menu-archive').click()
  await expect(page.getByText('Moved to Past')).toBeVisible({ timeout: 10000 })
  await expect.poll(async () => {
    const { data } = await sb().from('sessions').select('status').eq('id', s.recent.id).single()
    return data.status
  }, { timeout: 10000 }).toBe('archived')
  await expect(page.getByText(s.recent.name)).toHaveCount(0)
  await page.getByTestId('sessions-tab-past').click()
  await expandYear(page, ymd(2).slice(0, 4))
  await expect(page.getByText(s.recent.name).first()).toBeVisible()
})
