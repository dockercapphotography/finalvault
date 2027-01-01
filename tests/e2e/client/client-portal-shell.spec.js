import { test, expect } from '../../fixtures/base.js'
import {
  sb, getPhotographerId, portalCleanup, createPortalClient, createPortalSession, createPortalShotList, joinPortalShotList, PW_PORTAL,
} from '../../fixtures/portal.js'
import { createInvoice, cleanupInvoices } from '../../fixtures/invoices.js'

/**
 * v1.7.2 portal refresh: the navigation shell, the theme switch, the phone's
 * bottom bar and More page, and the Home page.
 *
 * Sidebar (computer): Home, Sessions, Galleries, Messages, Contracts,
 * Invoices, Questionnaires, in that order, with a number badge on each
 * section that has something waiting and the Auto / Light / Dark switch at
 * the bottom. There is no Shot lists link: shot lists live on the Session
 * page, and the Sessions badge counts the lists the client has not opened.
 *
 * Phone: a bottom bar with Home, Sessions, Galleries, Messages and More. More
 * holds Contracts, Invoices and Questionnaires (with what is waiting in each)
 * and the Appearance switch.
 */

test.use({ contextOptions: { storageState: undefined } })

let pid
const invoiceIds = []
test.beforeAll(async () => { pid = await getPhotographerId() })
async function cleanup() {
  await cleanupInvoices({ invoiceIds: invoiceIds.splice(0) })
  await sb().from('contracts').delete().eq('photographer_id', pid).like('title', `${PW_PORTAL}%`)
  await sb().from('questionnaire_templates').delete().eq('photographer_id', pid).like('name', `${PW_PORTAL}%`)
  await portalCleanup(pid)
}
test.beforeEach(cleanup)
test.afterEach(cleanup)

async function ready(page) {
  await expect(page.locator('.animate-spin')).not.toBeAttached({ timeout: 15000 })
}

// A client with one thing waiting in every section: an agreement to sign, an
// invoice to pay, a questionnaire to fill in and a shot list not yet opened.
async function seedBusyClient() {
  const client = await createPortalClient(pid)
  const session = await createPortalSession(pid, client.id, 'Busy', { session_date: '2027-07-04', start_time: '09:00', end_time: '10:00', location: '1 Test Way, Dayton, OH' })
  const { data: contract, error } = await sb().from('contracts').insert({
    photographer_id: pid, client_id: client.id, session_id: session.id, title: `${PW_PORTAL} agreement`, body: 'Body', body_hash: 'abc',
    status: 'sent', sign_token: crypto.randomUUID().replace(/-/g, ''), sent_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  }).select().single()
  if (error) throw new Error(error.message)
  const invoice = await createInvoice({ clientId: client.id, sessionId: session.id, lines: [{ title: 'PW portal shell', unit_price: 120 }] })
  invoiceIds.push(invoice.id)
  const { data: tpl, error: te } = await sb().from('questionnaire_templates').insert({
    photographer_id: pid, name: `${PW_PORTAL} questionnaire`, updated_at: new Date().toISOString(),
  }).select().single()
  if (te) throw new Error(te.message)
  await sb().from('session_questionnaires').insert({ session_id: session.id, questionnaire_id: tpl.id, sort_order: 0 })
  const sl = await createPortalShotList(pid, session.id, { poses: [{ title: 'One' }, { title: 'Two' }] })
  return { client, session, contract, invoice, tpl, sl }
}

test.describe('Client portal: sidebar', () => {
  test('lists the sections in order, without a Shot lists link', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const client = await createPortalClient(pid)
    await page.goto(`/client/${client.portal_token}/home`)
    await ready(page)

    const links = page.locator('aside nav a')
    await expect(links).toHaveText([/^Home/, /^Sessions/, /^Galleries/, /^Messages/, /^Contracts/, /^Invoices/, /^Questionnaires/])
    await expect(page.getByRole('link', { name: /Shot lists/ })).toHaveCount(0)
    await expect(page.getByTestId('nav-count')).toHaveCount(0)
  })

  test('each section shows a number for what is waiting and Sessions counts unopened shot lists', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const s = await seedBusyClient()
    await page.goto(`/client/${s.client.portal_token}/home`)
    await ready(page)

    const badge = name => page.locator('aside nav a', { hasText: name }).getByTestId('nav-count')
    await expect(badge('Contracts')).toHaveText('1')
    await expect(badge('Invoices')).toHaveText('1')
    await expect(badge('Questionnaires')).toHaveText('1')
    await expect(badge('Sessions')).toHaveText('1')
    await expect(badge('Home')).toHaveCount(0)

    // Opening the shot list clears the Sessions number.
    await joinPortalShotList(s.sl.list.id, s.client)
    await page.reload()
    await ready(page)
    await expect(badge('Sessions')).toHaveCount(0)
    await expect(badge('Contracts')).toHaveText('1')
  })

  test('the link for the page you are on is marked, and the links go where they say', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const client = await createPortalClient(pid)
    await page.goto(`/client/${client.portal_token}/home`)
    await ready(page)
    await expect(page.locator('aside nav a', { hasText: 'Home' })).toHaveAttribute('aria-current', 'page')

    for (const [name, path] of [['Sessions', 'sessions'], ['Galleries', 'galleries'], ['Messages', 'messages'], ['Contracts', 'contracts'], ['Invoices', 'invoices'], ['Questionnaires', 'questionnaires']]) {
      await page.locator('aside nav a', { hasText: name }).click()
      await expect(page).toHaveURL(`/client/${client.portal_token}/${path}`)
      await expect(page.locator('aside nav a', { hasText: name })).toHaveAttribute('aria-current', 'page')
    }
  })

  test('a bare portal link lands on Home', async ({ page }) => {
    const client = await createPortalClient(pid)
    await page.goto(`/client/${client.portal_token}`)
    await expect(page).toHaveURL(`/client/${client.portal_token}/home`)
  })
})

test.describe('Client portal: Auto / Light / Dark', () => {
  const root = page => page.locator('.fv-portal').first()

  test('the switch changes the look, is remembered on this device and Auto follows the device', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.emulateMedia({ colorScheme: 'light' })
    const client = await createPortalClient(pid)
    await page.goto(`/client/${client.portal_token}/home`)
    await ready(page)

    await expect(page.getByTestId('portal-theme-auto')).toHaveAttribute('aria-checked', 'true')
    await expect(root(page)).toHaveAttribute('data-pt', 'light')

    await page.getByTestId('portal-theme-dark').click()
    await expect(root(page)).toHaveAttribute('data-pt', 'dark')
    await expect(page.getByTestId('portal-theme-dark')).toHaveAttribute('aria-checked', 'true')
    expect(await page.evaluate(() => localStorage.getItem('fv-portal-theme'))).toBe('dark')

    // Remembered after a reload and on the other pages.
    await page.reload()
    await ready(page)
    await expect(root(page)).toHaveAttribute('data-pt', 'dark')
    await page.locator('aside nav a', { hasText: 'Sessions' }).click()
    await expect(root(page)).toHaveAttribute('data-pt', 'dark')

    await page.getByTestId('portal-theme-light').click()
    await expect(root(page)).toHaveAttribute('data-pt', 'light')
    expect(await page.evaluate(() => localStorage.getItem('fv-portal-theme'))).toBe('light')

    // Auto follows the device, and changes with it.
    await page.getByTestId('portal-theme-auto').click()
    expect(await page.evaluate(() => localStorage.getItem('fv-portal-theme'))).toBeNull()
    await expect(root(page)).toHaveAttribute('data-pt', 'light')
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect(root(page)).toHaveAttribute('data-pt', 'dark')
    await page.emulateMedia({ colorScheme: 'light' })
    await expect(root(page)).toHaveAttribute('data-pt', 'light')
  })

  test('a device in dark mode opens the portal dark with Auto selected', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    const client = await createPortalClient(pid)
    await page.goto(`/client/${client.portal_token}/home`)
    await ready(page)
    await expect(root(page)).toHaveAttribute('data-pt', 'dark')
    await expect(page.getByTestId('portal-theme-auto')).toHaveAttribute('aria-checked', 'true')
  })
})

test.describe('Client portal: phone bottom bar and More', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('the bar has Home, Sessions, Galleries, Messages and More, and the sidebar is hidden', async ({ page }) => {
    const client = await createPortalClient(pid)
    await page.goto(`/client/${client.portal_token}/home`)
    await ready(page)

    // The sidebar is the first <aside> on the page. Home can show a second one
    // (the next shoot / messages column), so a bare 'aside' matches both.
    await expect(page.locator('aside').first()).toBeHidden()
    const bar = page.locator('nav.fixed.bottom-0')
    await expect(bar.getByRole('link')).toHaveText([/Home/, /Sessions/, /Galleries/, /Messages/, /More/])
    await expect(bar.getByRole('link', { name: /Shot lists/ })).toHaveCount(0)

    await bar.getByRole('link', { name: /Sessions/ }).click()
    await expect(page).toHaveURL(`/client/${client.portal_token}/sessions`)
    await bar.getByRole('link', { name: /More/ }).click()
    await expect(page).toHaveURL(`/client/${client.portal_token}/more`)
  })

  test('badges on the bar: Sessions counts shot lists, More adds up what is inside it', async ({ page }) => {
    const s = await seedBusyClient()
    await page.goto(`/client/${s.client.portal_token}/home`)
    await ready(page)

    const bar = page.locator('nav.fixed.bottom-0')
    await expect(bar.getByRole('link', { name: /Sessions/ }).getByTestId('nav-count')).toHaveText('1')
    // Contracts 1 + Invoices 1 + Questionnaires 1.
    await expect(bar.getByRole('link', { name: /More/ }).getByTestId('nav-count')).toHaveText('3')
  })

  test('More lists Contracts, Invoices and Questionnaires with what is waiting, and the Appearance switch', async ({ page }) => {
    const s = await seedBusyClient()
    await page.goto(`/client/${s.client.portal_token}/more`)
    await ready(page)

    const main = page.locator('main')
    await expect(main.getByRole('heading', { name: 'More' })).toBeVisible()
    const row = name => main.getByRole('link', { name: new RegExp(`^${name}`) })
    await expect(row('Contracts')).toContainText('1 to sign')
    await expect(row('Invoices')).toContainText('$120.00 due')
    await expect(row('Questionnaires')).toContainText('1 to fill in')
    await expect(main.getByRole('link', { name: /Shot lists/ })).toHaveCount(0)

    await row('Contracts').click()
    await expect(page).toHaveURL(`/client/${s.client.portal_token}/contracts`)

    await page.goto(`/client/${s.client.portal_token}/more`)
    await ready(page)
    await expect(main.getByText('Appearance')).toBeVisible()
    await main.getByTestId('portal-theme-dark').click()
    await expect(page.locator('.fv-portal').first()).toHaveAttribute('data-pt', 'dark')
  })

  test('a client with nothing waiting sees "Nothing to ..." on More and no badges', async ({ page }) => {
    const client = await createPortalClient(pid)
    await page.goto(`/client/${client.portal_token}/more`)
    await ready(page)
    const main = page.locator('main')
    await expect(main).toContainText('Nothing to sign')
    await expect(main).toContainText('Nothing to pay')
    await expect(main).toContainText('Nothing to fill in')
    await expect(page.getByTestId('nav-count')).toHaveCount(0)
  })

  test('the old Shot lists link lands on Sessions, or on the session when there is one list', async ({ page }) => {
    const client = await createPortalClient(pid)
    await page.goto(`/client/${client.portal_token}/shot-lists`)
    await expect(page).toHaveURL(`/client/${client.portal_token}/sessions`)

    const session = await createPortalSession(pid, client.id, 'One list', { session_date: '2027-08-01' })
    await createPortalShotList(pid, session.id, { poses: [{ title: 'A' }] })
    await page.goto(`/client/${client.portal_token}/shot-lists`)
    await expect(page).toHaveURL(`/client/${client.portal_token}/sessions/${session.id}`)
  })
})

test.describe('Client portal: Home', () => {
  test('greets the client by first name and says when everything is done', async ({ page }) => {
    const client = await createPortalClient(pid)
    await page.goto(`/client/${client.portal_token}/home`)
    await ready(page)
    await expect(page.getByTestId('portal-home').getByRole('heading', { level: 1 })).toHaveText('Hi PWPortalV172')
    await expect(page.getByTestId('home-all-set')).toContainText('You are all set')
    await expect(page.getByTestId('home-attention-card')).toHaveCount(0)
  })

  test('shows a card for each session that needs something, with its to-dos', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const s = await seedBusyClient()
    await page.goto(`/client/${s.client.portal_token}/home`)
    await ready(page)

    await expect(page.getByTestId('home-all-set')).toHaveCount(0)
    const card = page.getByTestId('home-attention-card')
    await expect(card).toHaveCount(1)
    await expect(card.getByTestId('home-session-link')).toContainText(s.session.name)
    await expect(card.getByTestId('home-todo-contract')).toContainText('Sign your agreement')
    await expect(card.getByTestId('home-todo-invoice')).toContainText('$120.00')
    await expect(card.getByTestId('home-todo-questionnaire')).toContainText('Complete your Questionnaire')
    await expect(card.getByTestId('home-todo-shotlist')).toContainText('Join your shot list')

    await card.getByTestId('home-session-link').click()
    await expect(page).toHaveURL(`/client/${s.client.portal_token}/sessions/${s.session.id}`)
  })

  test('a to-do on Home goes straight to its page, and finished sessions are summarised', async ({ page }) => {
    const s = await seedBusyClient()
    await createPortalSession(pid, s.client.id, 'Quiet one', { session_date: '2025-01-05', status: 'completed' })
    await page.goto(`/client/${s.client.portal_token}/home`)
    await ready(page)

    await expect(page.getByText('1 other session is all done.')).toBeVisible()
    await page.getByRole('link', { name: 'View all sessions' }).click()
    await expect(page).toHaveURL(`/client/${s.client.portal_token}/sessions`)

    await page.goto(`/client/${s.client.portal_token}/home`)
    await ready(page)
    await page.getByTestId('home-todo-contract').getByRole('link', { name: 'Sign' }).click()
    await expect(page).toHaveURL(`/client/${s.client.portal_token}/contracts/${s.contract.id}`)
  })

  test('the next shoot card shows the date, time and a map link, and Pending for an inquiry', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const s = await seedBusyClient()
    await page.goto(`/client/${s.client.portal_token}/home`)
    await ready(page)

    const next = page.getByTestId('home-next-shoot')
    await expect(next).toContainText('Next shoot')
    await expect(next).toContainText(s.session.name)
    await expect(next.getByTestId('session-when-line')).toContainText(/Jul 4/)
    await expect(next.getByTestId('session-when-line')).toContainText('9:00 AM to 10:00 AM')
    await expect(next.getByTestId('session-place-link')).toHaveAttribute('href', /google\.com\/maps.*1%20Test%20Way/)
    await expect(next).not.toContainText('Pending')

    // An earlier inquiry becomes the next shoot, marked Pending.
    const inquiry = await createPortalSession(pid, s.client.id, 'Earlier inquiry', { session_date: '2027-06-01', status: 'inquiry' })
    await page.reload()
    await ready(page)
    await expect(next).toContainText(inquiry.name)
    await expect(next).toContainText('Pending')
    await expect(next).toContainText('Waiting for your photographer to confirm this one.')
  })
})
