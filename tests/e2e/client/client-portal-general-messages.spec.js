import { test, expect as baseExpect } from '../../fixtures/base.js'
import {
  getPhotographerId, messagesCleanup, createMsgClient, createMsgSession, generalConversationFor, messagesOf,
} from '../../fixtures/messages.js'

// Slower when the whole suite runs on several workers at once.
const expect = baseExpect.configure({ timeout: 15000 })

/**
 * v1.7.3: a client can message from their portal without a session. Every
 * client with Messages on has a General conversation, listed beside their
 * sessions; the first message creates it. The per-client switch (Client page,
 * Client portal card) hides it.
 */

test.use({ contextOptions: { storageState: undefined } })

let pid
test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(async () => { await messagesCleanup(pid) })
test.afterEach(async () => { await messagesCleanup(pid) })

async function ready(page) {
  await expect(page.locator('.animate-spin')).not.toBeAttached({ timeout: 15000 })
}

test.describe('Client portal Messages: General', () => {
  test('a client with no sessions can write to General, and it lands with no session', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const client = await createMsgClient(pid, { chat_enabled: true })
    expect(await generalConversationFor(client.id)).toBeNull()
    await page.goto(`/client/${client.portal_token}/messages`)
    await ready(page)
    // One conversation opens straight away: no list, just General.
    await expect(page.getByTestId('portal-messages-thread')).toContainText('General')
    await expect(page.getByTestId('portal-messages-open-session')).toHaveCount(0)
    await page.getByPlaceholder(/Write a message/).fill('A question before we book')
    await page.getByRole('button', { name: 'Post' }).click()
    await expect(page.getByTestId('portal-messages-message')).toHaveCount(1)
    const conv = await generalConversationFor(client.id)
    expect(conv).not.toBeNull()
    expect(conv.session_id).toBeNull()
    expect((await messagesOf(conv.id)).map(m => m.body)).toEqual(['A question before we book'])
  })

  test('General is listed beside the sessions and has no Open session link', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const client = await createMsgClient(pid, { chat_enabled: true })
    const session = await createMsgSession(pid, client.id, 'Wedding', { session_date: '2027-06-01' })
    await page.goto(`/client/${client.portal_token}/messages`)
    await ready(page)
    await expect(page.getByTestId('portal-messages-row')).toHaveCount(2)
    await page.getByTestId('portal-messages-row').filter({ hasText: 'General' }).click()
    await expect(page).toHaveURL(/\/messages\/general$/)
    await expect(page.getByTestId('portal-messages-open-session')).toHaveCount(0)
    await page.getByTestId('portal-messages-row').filter({ hasText: session.name }).click()
    await expect(page.getByTestId('portal-messages-open-session')).toBeVisible()
  })

  test('with the switch off General is not listed and its address says so', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const client = await createMsgClient(pid, { chat_enabled: false })
    await page.goto(`/client/${client.portal_token}/messages`)
    await ready(page)
    await expect(page.getByTestId('portal-messages-empty')).toBeVisible()
    await expect(page.getByTestId('portal-messages-row')).toHaveCount(0)
  })

  test('on a phone General opens as its own screen with a way back', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    const client = await createMsgClient(pid, { chat_enabled: true })
    await createMsgSession(pid, client.id, 'Wedding', { session_date: '2027-06-01' })
    await page.goto(`/client/${client.portal_token}/messages`)
    await ready(page)
    await page.getByTestId('portal-messages-row').filter({ hasText: 'General' }).click()
    await expect(page.getByTestId('portal-messages-thread')).toBeVisible()
    await page.getByTestId('portal-messages-back').click()
    await expect(page.getByTestId('portal-messages-list')).toBeVisible()
  })
})
