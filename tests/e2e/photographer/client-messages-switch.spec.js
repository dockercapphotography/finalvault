import { test, expect as baseExpect, photographerState } from '../../fixtures/base.js'
import { sb, getPhotographerId, messagesCleanup, createMsgClient } from '../../fixtures/messages.js'

// Slower when the whole suite runs on several workers at once.
const expect = baseExpect.configure({ timeout: 15000 })

/**
 * v1.7.3: the Messages switch on the Client page (Client portal card) turns the
 * client's General conversation on and off.
 */

test.use({ storageState: photographerState, serviceWorkers: 'block' })

let pid
test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(async () => { await messagesCleanup(pid) })
test.afterEach(async () => { await messagesCleanup(pid) })

test('the Messages switch on the Client page changes the client', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const client = await createMsgClient(pid, { chat_enabled: true })
  await page.goto(`/clients/${client.id}`)
  const toggle = page.getByTestId('client-chat-toggle')
  await expect(toggle).toBeChecked()
  await toggle.evaluate(el => el.click())
  await expect(toggle).not.toBeChecked()
  await expect.poll(async () => (await sb().from('clients').select('chat_enabled').eq('id', client.id).single()).data.chat_enabled).toBe(false)
  await toggle.evaluate(el => el.click())
  await expect.poll(async () => (await sb().from('clients').select('chat_enabled').eq('id', client.id).single()).data.chat_enabled).toBe(true)
})
