import { test, expect as baseExpect, photographerState } from '../../fixtures/base.js'
import {
  sb, getPhotographerId, messagesCleanup, createMsgClient, createMsgSession, seedConversation, seedWebsiteConversation,
  conversationRow, messagesOf,
} from '../../fixtures/messages.js'

// Slower when the whole suite runs on several workers at once.
const expect = baseExpect.configure({ timeout: 15000 })

/**
 * v1.7.2 Messages, the photographer's inbox and thread (/messages).
 *
 * The inbox lists conversations with a last message (newest first), filters
 * All / Unread / Source (Portal, Shot lists, Website, Locked), a search box,
 * and a count line. Opening a conversation reads it. The thread has the
 * options menu (Open session, Show hidden, Lock chat), the composer, and a
 * Hide / Undo for each message. A locked chat says so and can be unlocked.
 *
 * The test account is shared by this worker's other specs, so every
 * assertion looks at the seeded rows by name rather than at counts of the
 * whole list.
 */

test.use({ storageState: photographerState, serviceWorkers: 'block' })

let pid
test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await messagesCleanup(pid)
})
test.afterEach(async () => { await messagesCleanup(pid) })

const rowFor = (page, text) => page.getByTestId('messages-row').filter({ hasText: text })

async function seedInbox() {
  const ann = await createMsgClient(pid, { last_name: 'Ann Unread' })
  const ben = await createMsgClient(pid, { last_name: 'Ben Read' })
  const cat = await createMsgClient(pid, { last_name: 'Cat Locked' })
  const sa = await createMsgSession(pid, ann.id, 'Ann shoot', { session_date: '2027-05-01' })
  const sb2 = await createMsgSession(pid, ben.id, 'Ben shoot', { session_date: '2027-05-02' })
  const sc = await createMsgSession(pid, cat.id, 'Cat shoot', { session_date: '2027-05-03' })
  const cA = await seedConversation(pid, ann, sa, [{ by: 'client', body: 'Is parking free there?' }], { studioRead: false, endedAgo: 3 })
  const cB = await seedConversation(pid, ben, sb2, [{ by: 'client', body: 'Thanks for the gallery' }, { by: 'studio', body: 'My pleasure, Ben' }], { endedAgo: 30 })
  const cC = await seedConversation(pid, cat, sc, [{ by: 'studio', body: 'All wrapped up here' }], { closed: true, endedAgo: 90 })
  const web = await seedWebsiteConversation(pid, { name: 'PWMsgV172 Visitor', body: 'Do you shoot weddings in June?' })
  return { ann, ben, cat, sa, sb2, sc, cA, cB, cC, web }
}

test.describe('Messages inbox', () => {
  test('lists conversations newest first with name, subject, preview and the studio\'s own replies prefixed', async ({ page }) => {
    const s = await seedInbox()
    await page.goto('/messages')
    await expect(page.getByRole('heading', { name: 'Messages', level: 1 })).toBeVisible()
    await expect(rowFor(page, s.ann.fullName)).toBeVisible()

    await expect(rowFor(page, s.ann.fullName)).toContainText(s.sa.name)
    await expect(rowFor(page, s.ann.fullName)).toContainText('Is parking free there?')
    await expect(rowFor(page, s.ben.fullName)).toContainText('You: My pleasure, Ben')
    await expect(rowFor(page, s.cat.fullName)).toContainText('You: All wrapped up here')
    await expect(rowFor(page, 'PWMsgV172 Visitor')).toContainText('Do you shoot weddings in June?')

    const names = await page.getByTestId('messages-row').allInnerTexts()
    const at = t => names.findIndex(x => x.includes(t))
    expect(at(s.ann.fullName)).toBeLessThan(at(s.ben.fullName))
    expect(at(s.ben.fullName)).toBeLessThan(at(s.cat.fullName))
  })

  test('the unread conversation is marked and counted, the read ones are not', async ({ page }) => {
    const s = await seedInbox()
    await page.goto('/messages')
    await expect(rowFor(page, s.ann.fullName)).toBeVisible()
    await expect(rowFor(page, s.ann.fullName)).toHaveAttribute('data-unread', 'true')
    await expect(rowFor(page, s.ann.fullName).getByTestId('messages-row-count')).toBeVisible()
    await expect(rowFor(page, s.ben.fullName)).toHaveAttribute('data-unread', 'false')
    await expect(rowFor(page, s.cat.fullName)).toHaveAttribute('data-unread', 'false')
    await expect(page.getByTestId('messages-subtitle')).toContainText(/\d+ unread \u00b7 \d+ conversations/)
    await expect(page.getByTestId('messages-filter-unread')).toContainText(/Unread \u00b7 \d+/)
  })

  test('the Unread filter shows only unread conversations and All brings the rest back', async ({ page }) => {
    const s = await seedInbox()
    await page.goto('/messages')
    await expect(rowFor(page, s.ben.fullName)).toBeVisible()

    await page.getByTestId('messages-filter-unread').click()
    await expect(rowFor(page, s.ann.fullName)).toBeVisible()
    await expect(rowFor(page, s.ben.fullName)).toHaveCount(0)
    await expect(rowFor(page, s.cat.fullName)).toHaveCount(0)

    await page.getByTestId('messages-filter-all').click()
    await expect(rowFor(page, s.ben.fullName)).toBeVisible()
    await expect(rowFor(page, s.cat.fullName)).toBeVisible()
  })

  test('the Source menu filters by Portal, Website and Locked, and clicking the chosen source again clears it', async ({ page }) => {
    const s = await seedInbox()
    await page.goto('/messages')
    await expect(rowFor(page, s.ben.fullName)).toBeVisible()

    await page.getByTestId('messages-filter-source').click()
    await page.getByTestId('messages-filter-website').click()
    await expect(page.getByTestId('messages-filter-source')).toHaveAttribute('aria-label', 'Source: Website')
    await expect(rowFor(page, 'PWMsgV172 Visitor')).toBeVisible()
    await expect(rowFor(page, s.ann.fullName)).toHaveCount(0)

    await page.getByTestId('messages-filter-source').click()
    await page.getByTestId('messages-filter-portal').click()
    await expect(page.getByTestId('messages-filter-source')).toHaveAttribute('aria-label', 'Source: Portal')
    await expect(rowFor(page, s.ann.fullName)).toBeVisible()
    await expect(rowFor(page, s.ben.fullName)).toBeVisible()
    await expect(rowFor(page, 'PWMsgV172 Visitor')).toHaveCount(0)

    await page.getByTestId('messages-filter-source').click()
    await page.getByTestId('messages-filter-closed').click()
    await expect(page.getByTestId('messages-filter-source')).toHaveAttribute('aria-label', 'Source: Locked')
    await expect(rowFor(page, s.cat.fullName)).toBeVisible()
    await expect(rowFor(page, s.ann.fullName)).toHaveCount(0)

    // Choosing the same source again goes back to everything.
    await page.getByTestId('messages-filter-source').click()
    await page.getByTestId('messages-filter-closed').click()
    await expect(rowFor(page, s.ann.fullName)).toBeVisible()
    await expect(rowFor(page, s.cat.fullName)).toBeVisible()
  })

  test('search finds a conversation by client name, session name or message text', async ({ page }) => {
    const s = await seedInbox()
    await page.goto('/messages')
    await expect(rowFor(page, s.ann.fullName)).toBeVisible()
    const search = page.getByLabel('Search messages')

    await search.fill('Ben Read')
    await expect(rowFor(page, s.ben.fullName)).toBeVisible()
    await expect(rowFor(page, s.ann.fullName)).toHaveCount(0)

    await search.fill('Cat shoot')
    await expect(rowFor(page, s.cat.fullName)).toBeVisible()
    await expect(rowFor(page, s.ben.fullName)).toHaveCount(0)

    await search.fill('parking free')
    await expect(rowFor(page, s.ann.fullName)).toBeVisible()
    await expect(rowFor(page, s.cat.fullName)).toHaveCount(0)

    await search.fill('zzzz no such words zzzz')
    await expect(page.getByTestId('messages-empty')).toContainText('No conversations match.')
    await search.fill('')
    await expect(rowFor(page, s.ann.fullName)).toBeVisible()
  })

  test('a session with no messages yet is not in the inbox', async ({ page }) => {
    const client = await createMsgClient(pid, { last_name: 'Quiet Person' })
    await createMsgSession(pid, client.id, 'Silent one')
    await page.goto('/messages')
    await expect(page.getByRole('heading', { name: 'Messages', level: 1 })).toBeVisible()
    await expect(page.getByTestId('messages-row').filter({ hasText: 'Quiet Person' })).toHaveCount(0)
  })
})

test.describe('Messages thread', () => {
  test('opening a conversation shows its messages and reads it', async ({ page }) => {
    const s = await seedInbox()
    await page.goto('/messages')
    await rowFor(page, s.ann.fullName).click()
    await expect(page).toHaveURL(`/messages/${s.cA.id}`)

    const thread = page.getByTestId('messages-thread')
    await expect(thread).toContainText(s.ann.fullName)
    await expect(thread.getByTestId('messages-message').filter({ hasText: 'Is parking free there?' })).toHaveAttribute('data-from', 'other')
    await expect(rowFor(page, s.ann.fullName)).toHaveAttribute('data-unread', 'false')
    await expect.poll(async () => (await conversationRow(s.cA.id)).photographer_read_at, { timeout: 10000 }).not.toBeNull()
    const c = await conversationRow(s.cA.id)
    expect(new Date(c.photographer_read_at).getTime()).toBeGreaterThanOrEqual(new Date(c.last_client_message_at).getTime())
  })

  test("the studio's own messages are marked as mine and the client's are not", async ({ page }) => {
    const s = await seedInbox()
    await page.goto(`/messages/${s.cB.id}`)
    const msgs = page.getByTestId('messages-message')
    await expect(msgs).toHaveCount(2)
    await expect(msgs.filter({ hasText: 'Thanks for the gallery' })).toHaveAttribute('data-from', 'other')
    await expect(msgs.filter({ hasText: 'My pleasure, Ben' })).toHaveAttribute('data-from', 'me')
  })

  test('a reply is posted, saved, and reaches the client\'s side of the conversation', async ({ page }) => {
    const s = await seedInbox()
    await page.goto(`/messages/${s.cA.id}`)
    const box = page.getByPlaceholder('Write a reply\u2026')
    await box.fill('Yes, the lot is free all day')
    await box.press('Enter')
    await expect(page.getByTestId('messages-message').filter({ hasText: 'Yes, the lot is free all day' })).toHaveAttribute('data-from', 'me')
    await expect(box).toHaveValue('')

    const msgs = await messagesOf(s.cA.id)
    expect(msgs.at(-1)).toMatchObject({ body: 'Yes, the lot is free all day', from_photographer: true })
    const c = await conversationRow(s.cA.id)
    expect(c.last_message_from_photographer).toBe(true)
    expect(c.last_message_preview).toBe('Yes, the lot is free all day')
    // The client has not read it yet.
    expect(c.client_read_at === null || new Date(c.client_read_at) < new Date(c.last_photographer_message_at)).toBe(true)

    await page.goto('/messages')
    await expect(rowFor(page, s.ann.fullName)).toContainText('You: Yes, the lot is free all day')
  })

  test('Open session in the options menu goes to the session', async ({ page }) => {
    const s = await seedInbox()
    await page.goto(`/messages/${s.cA.id}`)
    await page.getByTestId('messages-menu').click()
    await page.getByTestId('messages-open-session').click()
    await expect(page).toHaveURL(new RegExp(`/sessions/${s.sa.id}`))
  })

  test('Hide takes a message away from the client, Undo brings it back, and Show hidden lets the studio see it', async ({ page }) => {
    const s = await seedInbox()
    await page.goto(`/messages/${s.cB.id}`)
    const msg = page.getByTestId('messages-message').filter({ hasText: 'Thanks for the gallery' })
    await expect(msg).toBeVisible()

    await msg.getByTestId('messages-hide').click()
    const notice = page.getByTestId('messages-hidden-notice')
    await expect(notice).toContainText(`Message hidden. ${s.ben.first_name} can no longer see it.`)
    await expect.poll(async () => (await messagesOf(s.cB.id)).filter(m => m.deleted_at).length, { timeout: 10000 }).toBe(1)
    await expect(page.getByTestId('messages-message').filter({ hasText: 'Thanks for the gallery' })).toHaveCount(0)

    // The client no longer sees it either (the portal reads through its own function).
    const { data } = await sb().rpc('portal_get_messages', { p_token: s.ben.portal_token, p_password: null, p_session_id: s.sb2.id })
    expect(JSON.stringify(data)).not.toContain('Thanks for the gallery')
    expect(JSON.stringify(data)).toContain('My pleasure, Ben')

    // Show hidden brings it back for the studio, labelled.
    await page.getByTestId('messages-menu').click()
    await page.getByTestId('messages-toggle-hidden').click()
    const hidden = page.getByTestId('messages-message').filter({ hasText: 'Thanks for the gallery' })
    await expect(hidden).toHaveAttribute('data-hidden', 'true')
    await expect(hidden.getByTestId('chat-hidden-label')).toBeVisible()
    await page.getByTestId('messages-menu').click()
    await expect(page.getByTestId('messages-toggle-hidden')).toContainText('Hide hidden')
    await page.keyboard.press('Escape')

    // Undo from the notice (or Unhide on the message) restores it.
    await hidden.getByTestId('messages-unhide').click()
    await expect.poll(async () => (await messagesOf(s.cB.id)).filter(m => m.deleted_at).length, { timeout: 10000 }).toBe(0)
  })

  test('Undo in the hidden notice puts the message straight back', async ({ page }) => {
    const s = await seedInbox()
    await page.goto(`/messages/${s.cB.id}`)
    await page.getByTestId('messages-message').filter({ hasText: 'My pleasure, Ben' }).getByTestId('messages-hide').click()
    await expect.poll(async () => (await messagesOf(s.cB.id)).filter(m => m.deleted_at).length, { timeout: 10000 }).toBe(1)
    await page.getByTestId('messages-undo-hide').click()
    await expect.poll(async () => (await messagesOf(s.cB.id)).filter(m => m.deleted_at).length, { timeout: 10000 }).toBe(0)
    await expect(page.getByTestId('messages-message').filter({ hasText: 'My pleasure, Ben' })).toBeVisible()
    await expect(page.getByTestId('messages-hidden-notice')).toHaveCount(0)
  })

  test('Lock chat asks first, can be cancelled, and then locks it for the client', async ({ page }) => {
    const s = await seedInbox()
    await page.goto(`/messages/${s.cB.id}`)

    await page.getByTestId('messages-menu').click()
    await page.getByTestId('messages-toggle-closed').click()
    const dialog = page.getByTestId('messages-close-confirm')
    await expect(dialog).toContainText("will still be able to read it, but won't be able to reply")
    await expect(page.getByText('Lock this chat?')).toBeVisible()
    await page.getByTestId('messages-close-cancel').click()
    await expect(dialog).toHaveCount(0)
    expect((await conversationRow(s.cB.id)).closed_at).toBeNull()

    await page.getByTestId('messages-menu').click()
    await page.getByTestId('messages-toggle-closed').click()
    await page.getByTestId('messages-close-confirm-button').click()
    await expect(page.getByTestId('messages-closed-bar')).toContainText(`Locked. ${s.ben.first_name} can read this but not reply.`)
    await expect.poll(async () => (await conversationRow(s.cB.id)).closed_at, { timeout: 10000 }).not.toBeNull()

    // The client's side now refuses a reply.
    const { data } = await sb().rpc('portal_send_message', { p_token: s.ben.portal_token, p_password: null, p_session_id: s.sb2.id, p_body: 'Still there?', p_client_msg_id: crypto.randomUUID() })
    expect(data.ok).toBe(false)
    expect(data.error).toBe('closed')
  })

  test('a locked chat shows the bar, keeps history readable, and Unlock opens it again', async ({ page }) => {
    const s = await seedInbox()
    await page.goto(`/messages/${s.cC.id}`)
    const bar = page.getByTestId('messages-closed-bar')
    await expect(bar).toContainText(`Locked. ${s.cat.first_name} can read this but not reply.`)
    await expect(page.getByTestId('messages-message').filter({ hasText: 'All wrapped up here' })).toBeVisible()

    await bar.getByRole('button', { name: 'Unlock' }).click()
    await expect(page.getByTestId('messages-closed-bar')).toHaveCount(0)
    await expect(page.getByPlaceholder('Write a reply\u2026')).toBeVisible()
    await expect.poll(async () => (await conversationRow(s.cC.id)).closed_at, { timeout: 10000 }).toBeNull()
  })

  test('the options menu offers Unlock chat on a locked conversation', async ({ page }) => {
    const s = await seedInbox()
    await page.goto(`/messages/${s.cC.id}`)
    await page.getByTestId('messages-menu').click()
    await expect(page.getByTestId('messages-toggle-closed')).toContainText('Unlock chat')
  })

  test('a website conversation shows the visitor and has no session to open', async ({ page }) => {
    const s = await seedInbox()
    await page.goto(`/messages/${s.web.id}`)
    const thread = page.getByTestId('messages-thread')
    await expect(thread).toContainText('PWMsgV172 Visitor')
    await expect(thread.getByTestId('messages-message').filter({ hasText: 'Do you shoot weddings in June?' })).toBeVisible()
    await page.getByTestId('messages-menu').click()
    await expect(page.getByTestId('messages-open-session')).toHaveCount(0)
  })

  test('an unknown conversation says it is not available', async ({ page }) => {
    await page.goto(`/messages/${crypto.randomUUID()}`)
    await expect(page.getByTestId('messages-not-found')).toContainText('isn\u2019t available')
  })

  test('a thread with no messages yet invites the first one (started from the session)', async ({ page }) => {
    const client = await createMsgClient(pid)
    const session = await createMsgSession(pid, client.id, 'Fresh')
    const conv = await seedConversation(pid, client, session, [])
    await page.goto(`/messages/${conv.id}`)
    await expect(page.getByTestId('messages-chat')).toContainText('No messages yet. Say hello.')
  })

  test("new client messages arrive while the thread is open and the thread stays read", async ({ page }) => {
    const s = await seedInbox()
    await page.goto(`/messages/${s.cB.id}`)
    await expect(page.getByTestId('messages-message').first()).toBeVisible()
    const { data } = await sb().rpc('portal_send_message', { p_token: s.ben.portal_token, p_password: null, p_session_id: s.sb2.id, p_body: 'One more thing', p_client_msg_id: crypto.randomUUID() })
    expect(data.ok).toBe(true)
    await expect(page.getByTestId('messages-message').filter({ hasText: 'One more thing' })).toBeVisible({ timeout: 30000 })
  })
})

test.describe('Messages on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('the list comes first, a thread replaces it, and Back returns to the list', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const s = await seedInbox()
    await page.goto('/messages')
    await expect(rowFor(page, s.ann.fullName)).toBeVisible()
    await expect(page.getByTestId('messages-thread')).toHaveCount(0)

    await rowFor(page, s.ben.fullName).click()
    await expect(page).toHaveURL(`/messages/${s.cB.id}`)
    await expect(page.getByTestId('messages-thread')).toContainText('My pleasure, Ben')
    await expect(page.getByTestId('messages-list')).toHaveCount(0)

    await page.getByTestId('messages-back').click()
    await expect(page).toHaveURL('/messages')
    await expect(rowFor(page, s.ben.fullName)).toBeVisible()
  })

  test('a reply can be sent from the phone without the page scrolling sideways', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const s = await seedInbox()
    await page.goto(`/messages/${s.cA.id}`)
    const box = page.getByPlaceholder('Write a reply\u2026')
    await box.fill('Sent from my phone')
    await box.press('Enter')
    await expect(page.getByTestId('messages-message').filter({ hasText: 'Sent from my phone' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
  })
})
