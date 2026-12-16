import { photographerState, test, expect } from '../../fixtures/base.js'
import {
  sb, createInvoiceClient, createInvoiceSession, createInvoice, cleanupInvoices, isoDaysFromToday,
} from '../../fixtures/invoices.js'

/**
 * v1.7.0 (Dec 15): the "New UI" switch in the header shows the redesigned
 * Session page (layout A): a title card with a status dropdown and links to
 * each section, and every section with the same header (icon, title,
 * one-line summary). The switch is remembered per browser; off, the page is
 * as before. On phones the sections fold to one line, each section's main
 * button sits full width at the bottom of the open section, and the status
 * opens as a list in the slide-up sheet. The title card has the page's
 * only Edit button.
 */

test.use({ storageState: photographerState })

test('the New UI switch shows the redesigned Session page, and remembers it', async ({ page }) => {
  const client = await createInvoiceClient()
  const session = await createInvoiceSession(client.id, { location: 'PW Riverside Park' })
  await createInvoice({
    clientId: client.id, sessionId: session.id,
    lines: [{ title: 'PW Session Fee', unit_price: 300 }],
    payments: [{ amount: 100, paid_date: isoDaysFromToday(-3) }],
  })
  try {
    await page.goto(`/sessions/${session.id}`)
    const toggle = page.getByTestId('new-ui-toggle')
    await expect(toggle).toHaveAttribute('aria-pressed', 'false', { timeout: 15000 })
    await expect(page.getByTestId('session-title-card')).toHaveCount(0)

    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-pressed', 'true')
    const title = page.getByTestId('session-title-card')
    await expect(title).toContainText(session.name)
    await expect(title).toContainText('PW Riverside Park')
    await expect(page.getByTestId('session-invoices-card')).toContainText('$100.00 of $300.00 paid')

    // Status from the dropdown. Menus close when the page scrolls, and the
    // page shifts while its cards load, so opening it is retried.
    await page.waitForLoadState('networkidle').catch(() => {})
    await expect(async () => {
      if (!(await page.getByRole('button', { name: 'Completed', exact: true }).isVisible())) await title.getByTestId('session-status-menu').click()
      await page.getByRole('button', { name: 'Completed', exact: true }).click({ timeout: 2000 })
    }).toPass({ timeout: 15000 })
    await expect(title.getByTestId('session-status-menu')).toHaveAccessibleName('Status: Completed')
    // One Edit button: on the title card, not again on Overview.
    await expect(page.locator('#session-overview').getByRole('button', { name: 'Edit' })).toHaveCount(0)
    await expect.poll(async () => (await sb().from('sessions').select('status').eq('id', session.id).single()).data.status).toBe('completed')

    // A section link scrolls to that section.
    await title.getByTestId('session-jump').filter({ hasText: 'Shot list' }).click()
    await expect(page.getByTestId('shot-list-card')).toBeInViewport()

    // Remembered after a reload; off again shows the page as before.
    await page.reload()
    await expect(page.getByTestId('session-title-card')).toBeVisible({ timeout: 15000 })
    await page.getByTestId('new-ui-toggle').click()
    await expect(page.getByTestId('session-title-card')).toHaveCount(0)
    await expect(page.getByTestId('session-invoices-card')).toContainText('Invoices')
  } finally {
    await page.evaluate(() => localStorage.removeItem('fv-new-ui')).catch(() => {})
    await cleanupInvoices({ clientIds: [client.id], sessionIds: [session.id] })
  }
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true })

  test('sections fold to one line and open when tapped', async ({ page }) => {
    const client = await createInvoiceClient()
    const session = await createInvoiceSession(client.id)
    try {
      await page.goto(`/sessions/${session.id}?layout=new`)
      await expect(page.getByTestId('session-title-card')).toBeVisible({ timeout: 15000 })
      const invoices = page.getByTestId('session-invoices-card')
      await expect(invoices).toContainText('None yet')
      await expect(page.getByTestId('session-new-invoice')).toHaveCount(0)
      await page.getByTestId('session-invoices-card-toggle').click()
      const newInvoice = page.getByTestId('session-new-invoice')
      await expect(newInvoice).toBeVisible()
      await expect(invoices).toContainText('No invoices yet.')
      // The button is full width, below the section's content.
      const [cardBox, buttonBox] = [await invoices.boundingBox(), await newInvoice.boundingBox()]
      expect(buttonBox.width).toBeGreaterThan(cardBox.width - 48)
      expect(buttonBox.y).toBeGreaterThan((await invoices.getByText('No invoices yet.').boundingBox()).y)

      // Status: a list in the slide-up sheet, the current one checked.
      await page.getByTestId('session-status-menu').click()
      const sheet = page.getByTestId('bottom-sheet')
      // (createInvoiceSession starts the session as Booked.)
      await expect(sheet.getByRole('menuitemradio', { name: 'Booked' })).toHaveAttribute('aria-checked', 'true')
      await expect(sheet.getByRole('menuitemradio', { name: 'Inquiry' })).toHaveAttribute('aria-checked', 'false')
      await sheet.getByRole('menuitemradio', { name: 'Completed' }).click()
      await expect(page.getByTestId('session-status-menu')).toHaveAccessibleName('Status: Completed')
      await expect.poll(async () => (await sb().from('sessions').select('status').eq('id', session.id).single()).data.status).toBe('completed')
    } finally {
      await page.evaluate(() => localStorage.removeItem('fv-new-ui')).catch(() => {})
      await cleanupInvoices({ clientIds: [client.id], sessionIds: [session.id] })
    }
  })
})
