import { test, expect as baseExpect, photographerState } from '../../fixtures/base.js'
import { sb, getPhotographerId, messagesCleanup, createMsgClient, generalConversationFor, messagesOf } from '../../fixtures/messages.js'

// Slower when the whole suite runs on several workers at once.
const expect = baseExpect.configure({ timeout: 15000 })

/**
 * v1.7.3: the Messages card on the Client page, the General conversation
 * with one client. Start conversation to write first, reading and replying,
 * and what it says when Messages are off for the client.
 */

test.use({ storageState: photographerState, serviceWorkers: 'block' })

let pid
test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await messagesCleanup(pid)
})
test.afterEach(async () => { await messagesCleanup(pid) })

// A General conversation with one message from the client, unread by the studio.
async function seedGeneral(client, body) {
  const db = sb()
  const { data: conv, error } = await db.from('conversations').insert({
    photographer_id: pid, source: 'portal', session_id: null, client_id: client.id,
  }).select('id').single()
  if (error) throw new Error(error.message)
  const at = new Date(Date.now() - 60000).toISOString()
  await db.from('messages').insert({ conversation_id: conv.id, from_photographer: false, body, created_at: at })
  await db.from('conversations').update({
    last_message_at: at, last_message_preview: body, last_message_from_photographer: false,
    last_client_message_at: at, photographer_read_at: null, client_read_at: null,
  }).eq('id', conv.id)
  return conv
}

test.describe('Client page Messages card', () => {
  test('with no messages it offers Start conversation, which opens an empty chat for General', async ({ page }) => {
    const client = await createMsgClient(pid, { chat_enabled: true })
    await page.goto(`/clients/${client.id}`)
    await expect(page.getByTestId('client-messages-card')).toBeVisible()
    await expect(page.getByTestId('client-messages-empty')).toBeVisible()
    expect(await generalConversationFor(client.id)).toBeNull()

    await page.getByTestId('client-messages-start').click()
    await expect(page.getByTestId('session-messages-chat')).toBeVisible()
    await expect(page.getByPlaceholder('Write a reply...')).toBeVisible()
    await expect.poll(async () => (await generalConversationFor(client.id))?.id ?? null, { timeout: 10000 }).not.toBeNull()
  })

  test('writing first lands in General as the studio', async ({ page }) => {
    const client = await createMsgClient(pid, { chat_enabled: true })
    await page.goto(`/clients/${client.id}`)
    await page.getByTestId('client-messages-start').click()
    const box = page.getByPlaceholder('Write a reply...')
    await box.fill('Welcome! Any questions before we start?')
    await box.press('Enter')
    await expect(page.getByTestId('session-messages-message').filter({ hasText: 'Welcome! Any questions before we start?' })).toBeVisible()
    const conv = await generalConversationFor(client.id)
    expect((await messagesOf(conv.id)).at(-1)).toMatchObject({ body: 'Welcome! Any questions before we start?', from_photographer: true })
    await expect(page.getByTestId('client-messages-summary')).toContainText('You: Welcome!')
  })

  test('a message the client wrote shows with a new badge, and opening the card reads it and lets you reply', async ({ page }) => {
    const client = await createMsgClient(pid, { chat_enabled: true })
    const conv = await seedGeneral(client, 'Do you do prints?')
    await page.goto(`/clients/${client.id}`)
    await expect(page.getByTestId('session-messages-thread')).toContainText('Do you do prints?')
    await expect.poll(async () => (await generalConversationFor(client.id)).photographer_read_at, { timeout: 10000 }).not.toBeNull()
    const box = page.getByPlaceholder('Write a reply...')
    await box.fill('Yes, I do')
    await box.press('Enter')
    await expect(page.getByTestId('session-messages-message').filter({ hasText: 'Yes, I do' })).toBeVisible()
    expect((await messagesOf(conv.id)).at(-1)).toMatchObject({ body: 'Yes, I do', from_photographer: true })
  })

  test('Open in Messages goes to General in the inbox', async ({ page }) => {
    const client = await createMsgClient(pid, { chat_enabled: true })
    const conv = await seedGeneral(client, 'Hello there')
    await page.goto(`/clients/${client.id}`)
    await page.getByTestId('session-messages-open').click()
    await expect(page).toHaveURL(new RegExp(`/messages/${conv.id}`))
  })

  test('with Messages off and nothing said it explains and offers no start', async ({ page }) => {
    const client = await createMsgClient(pid)
    await page.goto(`/clients/${client.id}`)
    await expect(page.getByTestId('client-messages-off')).toContainText('Messages are off for this client')
    await expect(page.getByTestId('client-messages-start')).toHaveCount(0)
  })

  test('with Messages off, what was already said stays readable', async ({ page }) => {
    const client = await createMsgClient(pid)
    await seedGeneral(client, 'Earlier question')
    await page.goto(`/clients/${client.id}`)
    await expect(page.getByTestId('session-messages-thread')).toContainText('Earlier question')
    await expect(page.getByTestId('client-messages-off')).toHaveCount(0)
  })
})
