import { test, expect as baseExpect, photographerState } from '../../fixtures/base.js'
import {
  sb, getPhotographerId, messagesCleanup, createMsgClient, createMsgSession, seedConversation,
  conversationRow, messagesOf, portalConversationFor, PW_MSG,
} from '../../fixtures/messages.js'

// Slower when the whole suite runs on several workers at once.
const expect = baseExpect.configure({ timeout: 15000 })

/**
 * v1.7.2 Messages on the Session Detail page, plus the bell entry and the
 * sidebar number that a client's message produces.
 *
 * The Messages card on /sessions/:id: the chat switch (Chat on / Chat off,
 * with toasts), the three quiet states (no client, chat off, nothing said
 * yet with Start conversation), then the live chat with a reply box, the
 * locked note, and Open in Messages.
 */

test.use({ storageState: photographerState, serviceWorkers: 'block' })

let pid
test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await messagesCleanup(pid)
})
test.afterEach(async () => { await messagesCleanup(pid) })

// The card can start folded; open it when it is.
async function openCard(page, sessionId) {
  await page.goto(`/sessions/${sessionId}`)
  const card = page.getByTestId('session-messages-card')
  await expect(card).toBeVisible({ timeout: 15000 })
  const toggle = page.getByTestId('session-messages-card-toggle')
  if (await toggle.count()) {
    if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  }
  return card
}

test.describe('Session Detail Messages card', () => {
  test('a session with no client asks for one and offers no chat', async ({ page }) => {
    const { data: session } = await sb().from('sessions').insert({
      photographer_id: pid, name: `${PW_MSG} No client`, type: 'Portrait', mode: 'private', status: 'booked',
      submit_token: crypto.randomUUID().replace(/-/g, ''),
    }).select('id').single()
    const card = await openCard(page, session.id)
    await expect(card).toContainText('Chat off')
    await expect(page.getByTestId('session-messages-no-client')).toContainText('Link a client to this session to chat with them')
    await expect(page.getByTestId('session-messages-start')).toHaveCount(0)
  })

  test('with a client and no messages it offers Start conversation, which opens an empty chat', async ({ page }) => {
    const client = await createMsgClient(pid)
    const session = await createMsgSession(pid, client.id, 'Start')
    const card = await openCard(page, session.id)
    await expect(card).toContainText('Chat on')
    await expect(page.getByTestId('session-messages-empty')).toBeVisible()

    await page.getByTestId('session-messages-start').click()
    await expect(page.getByTestId('session-messages-chat')).toBeVisible()
    await expect(page.getByPlaceholder('Write a reply...')).toBeVisible()
    await expect.poll(async () => (await portalConversationFor(session.id, client.id))?.id ?? null, { timeout: 10000 }).not.toBeNull()
  })

  test('a reply written on the session lands in the conversation and shows as the studio', async ({ page }) => {
    const client = await createMsgClient(pid)
    const session = await createMsgSession(pid, client.id, 'Reply')
    const conv = await seedConversation(pid, client, session, [{ by: 'client', body: 'What should I wear?' }], { studioRead: false })
    await openCard(page, session.id)

    await expect(page.getByTestId('session-messages-thread')).toContainText('What should I wear?')
    const box = page.getByPlaceholder('Write a reply...')
    await box.fill('Solid colours, nothing with logos')
    await box.press('Enter')
    await expect(page.getByTestId('session-messages-message').filter({ hasText: 'Solid colours, nothing with logos' })).toBeVisible()
    expect((await messagesOf(conv.id)).at(-1)).toMatchObject({ body: 'Solid colours, nothing with logos', from_photographer: true })
  })

  test('opening the card reads the conversation: the new badge clears', async ({ page }) => {
    const client = await createMsgClient(pid)
    const session = await createMsgSession(pid, client.id, 'Reads')
    const conv = await seedConversation(pid, client, session, [{ by: 'client', body: 'Are you free Saturday?' }], { studioRead: false })
    const card = await openCard(page, session.id)
    await expect(page.getByTestId('session-messages-thread')).toContainText('Are you free Saturday?')
    await expect.poll(async () => (await conversationRow(conv.id)).photographer_read_at, { timeout: 10000 }).not.toBeNull()
    await expect(card).not.toContainText('1 new')
  })

  test('Open in Messages goes to this conversation in the inbox', async ({ page }) => {
    const client = await createMsgClient(pid)
    const session = await createMsgSession(pid, client.id, 'Link')
    const conv = await seedConversation(pid, client, session, [{ by: 'studio', body: 'See you then' }])
    await openCard(page, session.id)
    await page.getByTestId('session-messages-open').click()
    await expect(page).toHaveURL(`/messages/${conv.id}`)
    await expect(page.getByTestId('messages-thread')).toContainText('See you then')
  })

  test('a locked chat shows the locked note and no reply box', async ({ page }) => {
    const client = await createMsgClient(pid)
    const session = await createMsgSession(pid, client.id, 'Locked')
    await seedConversation(pid, client, session, [{ by: 'studio', body: 'Closing this out' }], { closed: true })
    await openCard(page, session.id)
    await expect(page.getByTestId('session-messages-locked')).toContainText(`Locked. ${client.first_name} can read this but not reply. Unlock it in Messages.`)
    await expect(page.getByPlaceholder('Write a reply...')).toHaveCount(0)
    await expect(page.getByTestId('session-messages-thread')).toContainText('Closing this out')
  })
})

test.describe('Chat switch', () => {
  test('turning chat off tells the studio, hides the conversation from the client, and turning it on restores it', async ({ page }) => {
    const client = await createMsgClient(pid)
    const session = await createMsgSession(pid, client.id, 'Switch')
    await seedConversation(pid, client, session, [{ by: 'studio', body: 'Hello there' }])
    const card = await openCard(page, session.id)
    const sw = page.getByTestId('session-chat-switch')
    await expect(sw).toHaveAttribute('aria-checked', 'true')
    await expect(sw).toHaveAccessibleName('Chat for this session')

    await sw.click()
    await expect(page.getByText('Chat turned off for this session')).toBeVisible()
    await expect(sw).toHaveAttribute('aria-checked', 'false')
    await expect(page.getByTestId('session-messages-off')).toContainText(`Chat is off for this session, so ${client.first_name} doesn't see it in their portal`)
    await expect(card).toContainText('Chat off')
    const { data: off } = await sb().from('sessions').select('chat_enabled').eq('id', session.id).single()
    expect(off.chat_enabled).toBe(false)
    const { data: list } = await sb().rpc('portal_get_conversations', { p_token: client.portal_token, p_password: null })
    expect(list.conversations.map(c => c.session_id)).not.toContain(session.id)

    await sw.click()
    await expect(page.getByText('Chat turned on for this session')).toBeVisible()
    await expect(sw).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByTestId('session-messages-thread')).toContainText('Hello there')
    const { data: back } = await sb().rpc('portal_get_conversations', { p_token: client.portal_token, p_password: null })
    expect(back.conversations.map(c => c.session_id)).toContain(session.id)
  })

  test('a client who is mid-conversation cannot send once chat is off', async ({ page }) => {
    const client = await createMsgClient(pid)
    const session = await createMsgSession(pid, client.id, 'Refuse')
    const conv = await seedConversation(pid, client, session, [{ by: 'studio', body: 'Question for you' }])
    await openCard(page, session.id)
    await page.getByTestId('session-chat-switch').click()
    await expect(page.getByTestId('session-chat-switch')).toHaveAttribute('aria-checked', 'false')

    const { data } = await sb().rpc('portal_send_message', { p_token: client.portal_token, p_password: null, p_session_id: session.id, p_body: 'Can you hear me?', p_client_msg_id: crypto.randomUUID() })
    expect(data.ok).toBe(false)
    expect(data.error).toBe('not_available')
    expect((await messagesOf(conv.id)).map(m => m.body)).toEqual(['Question for you'])
  })
})

test.describe('A client message reaches the studio', () => {
  test('it makes a bell entry that links to the conversation, and one more message updates that entry', async ({ page }) => {
    const client = await createMsgClient(pid)
    const session = await createMsgSession(pid, client.id, 'Bell')
    const send = body => sb().rpc('portal_send_message', { p_token: client.portal_token, p_password: null, p_session_id: session.id, p_body: body, p_client_msg_id: crypto.randomUUID() })

    expect((await send('First question')).data.ok).toBe(true)
    const conv = await portalConversationFor(session.id, client.id)
    const url = `/messages/${conv.id}`
    const entries = async () => (await sb().from('notifications').select('*').eq('photographer_id', pid).eq('type', 'message').eq('url', url)).data
    await expect.poll(async () => (await entries()).length, { timeout: 10000 }).toBe(1)
    let [n] = await entries()
    expect(n.title).toBe(`${client.first_name} ${client.last_name} sent a message`)
    expect(n.body).toBe(`Messages \u00b7 ${session.name}`)
    expect(n.read_at).toBeNull()

    expect((await send('Second question')).data.ok).toBe(true)
    await expect.poll(async () => (await entries())[0].title, { timeout: 10000 }).toBe(`${client.first_name} ${client.last_name} sent 2 messages`)
    expect(await entries()).toHaveLength(1)

    // The studio answering clears the bell entry.
    await page.goto(`/messages/${conv.id}`)
    const box = page.getByPlaceholder('Write a reply\u2026')
    await box.fill('Answering both')
    await box.press('Enter')
    await expect(page.getByTestId('messages-message').filter({ hasText: 'Answering both' })).toBeVisible()
    await expect.poll(async () => (await entries())[0].read_at, { timeout: 10000 }).not.toBeNull()
  })

  test('the Messages number in the sidebar counts unread conversations and drops when one is opened', async ({ page }) => {
    const c1 = await createMsgClient(pid)
    const c2 = await createMsgClient(pid)
    const s1 = await createMsgSession(pid, c1.id, 'Badge one')
    const s2 = await createMsgSession(pid, c2.id, 'Badge two')
    const k1 = await seedConversation(pid, c1, s1, [{ by: 'client', body: 'badge one question' }], { studioRead: false })
    await seedConversation(pid, c2, s2, [{ by: 'client', body: 'badge two question' }], { studioRead: false, endedAgo: 5 })

    await page.goto('/dashboard')
    const badge = page.getByTestId('sidebar-messages-badge')
    await expect(badge).toBeVisible({ timeout: 15000 })
    const read = async () => Number((await badge.innerText()).replace(/\D+/g, '') || 0)
    await expect.poll(read, { timeout: 15000 }).toBeGreaterThanOrEqual(2)
    const before = await read()

    await page.goto(`/messages/${k1.id}`)
    await expect(page.getByTestId('messages-message').filter({ hasText: 'badge one question' })).toBeVisible()
    await expect.poll(async () => (await page.getByTestId('sidebar-messages-badge').count()) ? Number((await page.getByTestId('sidebar-messages-badge').innerText()).replace(/\D+/g, '') || 0) : 0, { timeout: 15000 }).toBe(before - 1)
  })
})
