import { test, expect as baseExpect } from '../../fixtures/base.js'
import {
  sb, getPhotographerId, messagesCleanup, createMsgClient, createMsgSession, seedConversation,
  conversationRow, messagesOf, portalConversationFor,
} from '../../fixtures/messages.js'

// Slower when the whole suite runs on several workers at once.
const expect = baseExpect.configure({ timeout: 15000 })

/**
 * v1.7.2 Messages, the client portal side.
 *
 * Messages page: every session that has chat on is listed (a session with no
 * messages yet says "Say hello"), newest conversation first, with the last
 * message, a dot when the studio wrote and the client hasn't read it, and the
 * conversation open beside it (a computer) or on its own (a phone). The
 * thread has the session's date and place, an Open session link, the messages
 * (the studio's on the left, the client's on the right) and a box to reply.
 * A locked chat can be read but not answered. A session with chat turned off
 * isn't listed, and a message the studio hid is gone.
 *
 * Also: the Messages dot in the nav, the Messages card on Home, and the
 * Messages card on the Session page.
 */

test.use({ contextOptions: { storageState: undefined } })

let pid
test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(async () => { await messagesCleanup(pid) })
test.afterEach(async () => { await messagesCleanup(pid) })

async function ready(page) {
  await expect(page.locator('.animate-spin')).not.toBeAttached({ timeout: 15000 })
}

const row = (page, session) => page.getByTestId('portal-messages-row').filter({ hasText: session.name })

// A client with three sessions: one with an unread reply from the studio (older),
// one fully read (newest), and one with no messages yet (oldest, so it sorts last).
async function seedThree() {
  const client = await createMsgClient(pid)
  const read = await createMsgSession(pid, client.id, 'Read', { session_date: '2027-02-01', location: '9 Oak Ave, Dayton, OH' })
  const unread = await createMsgSession(pid, client.id, 'Unread', { session_date: '2027-03-01' })
  const quiet = await createMsgSession(pid, client.id, 'Quiet', { session_date: '2027-04-01' })
  await seedConversation(pid, client, unread, [{ by: 'client', body: 'Can we start at nine?' }, { by: 'studio', body: 'Nine works for me' }],
    { clientRead: false, endedAgo: 120 })
  await seedConversation(pid, client, read, [{ by: 'studio', body: 'Here is the plan' }, { by: 'client', body: 'Looks great, thanks' }], { endedAgo: 5 })
  return { client, read, unread, quiet }
}

test.describe('Client portal Messages: the list', () => {
  test('lists every session with its last message, newest conversation first, and the unread dot', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const s = await seedThree()
    await page.goto(`/client/${s.client.portal_token}/messages`)
    await ready(page)

    await expect(page.getByRole('heading', { name: 'Messages', level: 1 })).toBeVisible()
    await expect(page.getByTestId('portal-messages-list')).toContainText('Conversations')
    const rows = page.getByTestId('portal-messages-row')
    await expect(rows).toHaveCount(3)

    await expect(row(page, s.read)).toContainText('Looks great, thanks')
    await expect(row(page, s.unread)).toContainText('Nine works for me')
    await expect(row(page, s.quiet)).toContainText('Apr 1, 2027')
    await expect(row(page, s.quiet)).toHaveAttribute('data-unread', 'false')
    // The read conversation is newer than the unread one.
    const names = await rows.allInnerTexts()
    expect(names.findIndex(t => t.includes(s.read.name))).toBeLessThan(names.findIndex(t => t.includes(s.unread.name)))

    // Only the unread one has the dot.
    await expect(row(page, s.unread)).toHaveAttribute('data-unread', 'true')
    await expect(row(page, s.read)).toHaveAttribute('data-unread', 'false')
    await expect(page.getByTestId('portal-messages-row-count')).toHaveCount(1)
  })

  test('a computer opens the first conversation straight away and the list switches between them', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const s = await seedThree()
    await page.goto(`/client/${s.client.portal_token}/messages`)
    await ready(page)

    // The first row in the list is open (a session with no messages sorts by its date).
    const thread = page.getByTestId('portal-messages-thread')
    const firstRow = await page.getByTestId('portal-messages-row').first().innerText()
    const firstName = [s.read, s.unread, s.quiet].find(x => firstRow.includes(x.name)).name
    await expect(thread).toContainText(firstName)

    await row(page, s.read).click()
    await expect(page).toHaveURL(`/client/${s.client.portal_token}/messages/${s.read.id}`)
    await expect(row(page, s.read)).toHaveAttribute('aria-current', 'true')
    await expect(thread).toContainText('Here is the plan')

    await row(page, s.unread).click()
    await expect(page).toHaveURL(`/client/${s.client.portal_token}/messages/${s.unread.id}`)
    await expect(row(page, s.unread)).toHaveAttribute('aria-current', 'true')
    await expect(thread).toContainText('Can we start at nine?')
    await expect(thread).toContainText('Nine works for me')
    await expect(thread).not.toContainText('Here is the plan')
  })

  test('the thread header shows the date and place and an Open session link', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const s = await seedThree()
    await page.goto(`/client/${s.client.portal_token}/messages/${s.read.id}`)
    await ready(page)

    const thread = page.getByTestId('portal-messages-thread')
    await expect(thread).toContainText(s.read.name)
    await expect(thread).toContainText('Feb 1, 2027')
    await expect(thread).toContainText('9 Oak Ave, Dayton, OH')
    await thread.getByTestId('portal-messages-open-session').click()
    await expect(page).toHaveURL(`/client/${s.client.portal_token}/sessions/${s.read.id}`)
  })

  test('a session with no messages yet opens an empty thread that invites the first message', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const s = await seedThree()
    await page.goto(`/client/${s.client.portal_token}/messages/${s.quiet.id}`)
    await ready(page)
    await expect(page.getByTestId('portal-messages-thread')).toContainText('No messages yet. Write to your photographer below.')
    await expect(page.getByPlaceholder(/Write a message/)).toBeVisible()
  })

  test('a client with no sessions sees the empty state', async ({ page }) => {
    const client = await createMsgClient(pid)
    await page.goto(`/client/${client.portal_token}/messages`)
    await ready(page)
    await expect(page.getByTestId('portal-messages-empty')).toContainText('No messages yet')
    await expect(page.getByTestId('portal-messages-empty')).toContainText('When your photographer has a session with you, you can write to them here.')
  })

  test('a session with chat turned off is not listed and its thread is not available', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const s = await seedThree()
    const off = await createMsgSession(pid, s.client.id, 'Chat off', { chat_enabled: false })
    await page.goto(`/client/${s.client.portal_token}/messages`)
    await ready(page)
    await expect(page.getByTestId('portal-messages-row')).toHaveCount(3)
    await expect(page.getByText(off.name)).toHaveCount(0)

    await page.goto(`/client/${s.client.portal_token}/messages/${off.id}`)
    await ready(page)
    await expect(page.getByTestId('portal-messages-not-found')).toContainText('This conversation is not available.')
    await page.getByTestId('portal-messages-not-found').getByRole('link', { name: 'Back to messages' }).click()
    await expect(page).toHaveURL(`/client/${s.client.portal_token}/messages`)
  })

  test("another client's conversations are never listed or reachable", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const s = await seedThree()
    const other = await createMsgClient(pid)
    const theirs = await createMsgSession(pid, other.id, 'Theirs')
    await seedConversation(pid, other, theirs, [{ by: 'client', body: 'secret other-client words' }])
    await page.goto(`/client/${s.client.portal_token}/messages`)
    await ready(page)
    await expect(page.getByText(theirs.name)).toHaveCount(0)
    await expect(page.locator('body')).not.toContainText('secret other-client words')

    await page.goto(`/client/${s.client.portal_token}/messages/${theirs.id}`)
    await ready(page)
    await expect(page.getByTestId('portal-messages-not-found')).toBeVisible()
    await expect(page.locator('body')).not.toContainText('secret other-client words')
  })
})

test.describe('Client portal Messages: reading', () => {
  test('opening an unread conversation reads it: the dot and the nav number go away', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const s = await seedThree()
    // Open the read one first so the unread one stays unread until the client clicks it.
    await page.goto(`/client/${s.client.portal_token}/messages/${s.read.id}`)
    await ready(page)
    await expect(row(page, s.unread)).toHaveAttribute('data-unread', 'true')
    await expect(page.locator('aside nav a', { hasText: 'Messages' }).getByTestId('nav-count')).toHaveText('1')

    await row(page, s.unread).click()
    await expect(row(page, s.unread)).toHaveAttribute('data-unread', 'false')
    await expect(page.getByTestId('portal-messages-row-count')).toHaveCount(0)
    await expect(page.locator('aside nav a', { hasText: 'Messages' }).getByTestId('nav-count')).toHaveCount(0)
    await expect.poll(async () => (await portalConversationFor(s.unread.id, s.client.id)).client_read_at, { timeout: 10000 }).not.toBeNull()
    const conv = await portalConversationFor(s.unread.id, s.client.id)
    expect(new Date(conv.client_read_at).getTime()).toBeGreaterThan(new Date(conv.last_photographer_message_at).getTime())
  })

  test("the studio's messages are on the left, the client's on the right, and a hidden message is gone", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const client = await createMsgClient(pid)
    const session = await createMsgSession(pid, client.id, 'Mixed')
    await seedConversation(pid, client, session, [
      { by: 'studio', body: 'Studio says hello' },
      { by: 'client', body: 'Client says hi back' },
      { by: 'studio', body: 'A hidden studio note', hidden: true },
      { by: 'studio', body: 'Studio again' },
    ])
    await page.goto(`/client/${client.portal_token}/messages`)
    await ready(page)

    const msgs = page.getByTestId('portal-messages-message')
    await expect(msgs).toHaveCount(3)
    await expect(msgs.filter({ hasText: 'Studio says hello' })).toHaveAttribute('data-from', 'photographer')
    await expect(msgs.filter({ hasText: 'Studio again' })).toHaveAttribute('data-from', 'photographer')
    await expect(msgs.filter({ hasText: 'Client says hi back' })).toHaveAttribute('data-from', 'me')
    await expect(page.locator('body')).not.toContainText('A hidden studio note')
  })
})

test.describe('Client portal Messages: writing', () => {
  test('the client writes a message: it appears on the right, lands in the database and updates the list', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const client = await createMsgClient(pid)
    const session = await createMsgSession(pid, client.id, 'Write')
    await seedConversation(pid, client, session, [{ by: 'studio', body: 'What time suits you?' }])
    await page.goto(`/client/${client.portal_token}/messages`)
    await ready(page)

    const box = page.getByPlaceholder(/Write a message/)
    const post = page.getByRole('button', { name: 'Post' })
    await expect(post).toBeDisabled()
    await box.fill('   ')
    await expect(post).toBeDisabled()
    await box.fill('Ten in the morning works')
    await expect(post).toBeEnabled()
    await post.click()

    const mine = page.getByTestId('portal-messages-message').filter({ hasText: 'Ten in the morning works' })
    await expect(mine).toHaveAttribute('data-from', 'me')
    await expect(box).toHaveValue('')

    const conv = await portalConversationFor(session.id, client.id)
    const msgs = await messagesOf(conv.id)
    expect(msgs.map(m => m.body)).toEqual(['What time suits you?', 'Ten in the morning works'])
    expect(msgs[1].from_photographer).toBe(false)
    const row2 = await conversationRow(conv.id)
    expect(row2.last_message_preview).toBe('Ten in the morning works')
    expect(row2.last_message_from_photographer).toBe(false)
    // The studio has something new to read.
    expect(new Date(row2.last_client_message_at).getTime()).toBeGreaterThan(new Date(row2.photographer_read_at).getTime() - 1)
  })

  test('Enter sends and Shift+Enter makes a new line', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const client = await createMsgClient(pid)
    const session = await createMsgSession(pid, client.id, 'Enter')
    await page.goto(`/client/${client.portal_token}/messages`)
    await ready(page)

    const box = page.getByPlaceholder(/Write a message/)
    await box.fill('first line')
    await box.press('Shift+Enter')
    await box.type('second line')
    await expect(page.getByTestId('portal-messages-message')).toHaveCount(0)
    await box.press('Enter')
    await expect(page.getByTestId('portal-messages-message')).toHaveCount(1)
    const conv = await portalConversationFor(session.id, client.id)
    expect((await messagesOf(conv.id))[0].body).toBe('first line\nsecond line')
  })

  test('the first message creates the conversation, and the box allows 2000 characters', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const client = await createMsgClient(pid)
    const session = await createMsgSession(pid, client.id, 'First')
    expect(await portalConversationFor(session.id, client.id)).toBeNull()
    await page.goto(`/client/${client.portal_token}/messages`)
    await ready(page)

    const box = page.getByPlaceholder(/Write a message/)
    await expect(box).toHaveAttribute('maxlength', '2000')
    await box.fill('x'.repeat(2500))
    expect(await box.inputValue()).toHaveLength(2000)
    await box.fill('Hello there')
    await page.getByRole('button', { name: 'Post' }).click()
    await expect(page.getByTestId('portal-messages-message')).toHaveCount(1)
    expect(await portalConversationFor(session.id, client.id)).not.toBeNull()
  })

  test('a locked chat can be read but not answered', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const client = await createMsgClient(pid)
    const session = await createMsgSession(pid, client.id, 'Locked')
    await seedConversation(pid, client, session, [{ by: 'studio', body: 'This one is wrapped up' }], { closed: true })
    await page.goto(`/client/${client.portal_token}/messages`)
    await ready(page)

    await expect(page.getByTestId('portal-messages-thread')).toContainText('This one is wrapped up')
    await expect(page.getByTestId('portal-messages-closed')).toContainText("This chat is locked. You can still read it, but you can't reply.")
    await expect(page.getByPlaceholder(/Write a message/)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Post' })).toHaveCount(0)
  })

  test('a chat locked while the client has the page open refuses the reply and says so', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const client = await createMsgClient(pid)
    const session = await createMsgSession(pid, client.id, 'Locks mid-write')
    const conv = await seedConversation(pid, client, session, [{ by: 'studio', body: 'Go ahead' }])
    await page.goto(`/client/${client.portal_token}/messages`)
    await ready(page)

    await page.getByPlaceholder(/Write a message/).fill('A reply the studio will not get')
    await sb().from('conversations').update({ closed_at: new Date().toISOString() }).eq('id', conv.id)
    await page.getByRole('button', { name: 'Post' }).click()
    await expect(page.getByRole('alert')).toBeVisible()
    expect((await messagesOf(conv.id)).map(m => m.body)).toEqual(['Go ahead'])
  })

  test('the Open session link from a thread lands on the session', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const s = await seedThree()
    await page.goto(`/client/${s.client.portal_token}/messages/${s.unread.id}`)
    await ready(page)
    await page.getByTestId('portal-messages-open-session').click()
    await expect(page).toHaveURL(`/client/${s.client.portal_token}/sessions/${s.unread.id}`)
    await expect(page.getByTestId('portal-session')).toContainText(s.unread.name)
  })
})

test.describe('Client portal Messages: on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('one session goes straight to its thread with no way back to a list', async ({ page }) => {
    const client = await createMsgClient(pid)
    const session = await createMsgSession(pid, client.id, 'Only one')
    await seedConversation(pid, client, session, [{ by: 'studio', body: 'Just us two' }])
    await page.goto(`/client/${client.portal_token}/messages`)
    await ready(page)
    await expect(page).toHaveURL(`/client/${client.portal_token}/messages/${session.id}`)
    await expect(page.getByTestId('portal-messages-thread')).toContainText('Just us two')
    await expect(page.getByTestId('portal-messages-back')).toHaveCount(0)
    await expect(page.getByTestId('portal-messages-list')).toHaveCount(0)
  })

  test('several sessions show the list first, then the thread with a Back button', async ({ page }) => {
    const s = await seedThree()
    await page.goto(`/client/${s.client.portal_token}/messages`)
    await ready(page)

    await expect(page.getByTestId('portal-messages-list')).toBeVisible()
    await expect(page.getByTestId('portal-messages-thread')).toHaveCount(0)
    await expect(page).toHaveURL(`/client/${s.client.portal_token}/messages`)

    await row(page, s.unread).click()
    await expect(page).toHaveURL(`/client/${s.client.portal_token}/messages/${s.unread.id}`)
    await expect(page.getByTestId('portal-messages-thread')).toContainText('Nine works for me')
    await expect(page.getByTestId('portal-messages-list')).toHaveCount(0)

    await page.getByTestId('portal-messages-back').click()
    await expect(page).toHaveURL(`/client/${s.client.portal_token}/messages`)
    await expect(page.getByTestId('portal-messages-list')).toBeVisible()
    // Reading it cleared its dot.
    await expect(row(page, s.unread)).toHaveAttribute('data-unread', 'false')
  })

  test('a message can be written and sent from the phone', async ({ page }) => {
    const client = await createMsgClient(pid)
    const session = await createMsgSession(pid, client.id, 'Phone write')
    await seedConversation(pid, client, session, [{ by: 'studio', body: 'Hi from the studio' }])
    await page.goto(`/client/${client.portal_token}/messages/${session.id}`)
    await ready(page)
    await page.getByPlaceholder(/Write a message/).fill('Sent from my phone')
    await page.getByRole('button', { name: 'Post' }).click()
    await expect(page.getByTestId('portal-messages-message').filter({ hasText: 'Sent from my phone' })).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(1)
  })
})

test.describe('Client portal Messages: Home and Session page', () => {
  test('the Messages dot on the nav and the Home card show what is waiting', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const s = await seedThree()
    await page.goto(`/client/${s.client.portal_token}/home`)
    await ready(page)

    await expect(page.locator('aside nav a', { hasText: 'Messages' }).getByTestId('nav-count')).toHaveText('1')
    const card = page.getByTestId('home-messages-card')
    await expect(card).toContainText('1 new')
    await expect(page.getByTestId('home-messages-preview')).toContainText('Nine works for me')
    await expect(page.getByTestId('home-messages-preview')).toContainText(s.unread.name)
    await card.getByRole('link', { name: 'Read and reply' }).click()
    await expect(page).toHaveURL(`/client/${s.client.portal_token}/messages/${s.unread.id}`)
  })

  test('with everything read the Home card says Up to date and nothing is badged', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const client = await createMsgClient(pid)
    const session = await createMsgSession(pid, client.id, 'All read')
    await seedConversation(pid, client, session, [{ by: 'studio', body: 'All caught up' }])
    await page.goto(`/client/${client.portal_token}/home`)
    await ready(page)
    await expect(page.getByTestId('home-messages-card')).toContainText('Up to date')
    await expect(page.getByTestId('home-messages-card').getByRole('link', { name: 'Open messages' })).toBeVisible()
    await expect(page.locator('aside nav a', { hasText: 'Messages' }).getByTestId('nav-count')).toHaveCount(0)
  })

  test('the Session page shows the last message and who wrote it, and links to the thread', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const s = await seedThree()
    await page.goto(`/client/${s.client.portal_token}/sessions/${s.unread.id}`)
    await ready(page)

    const card = page.getByTestId('session-messages')
    await expect(card).toContainText('Nine works for me')
    await expect(page.getByTestId('session-messages-who')).toBeVisible()
    await expect(card.getByRole('link', { name: 'Read and reply' })).toHaveAttribute('href', `/client/${s.client.portal_token}/messages/${s.unread.id}`)

    await page.goto(`/client/${s.client.portal_token}/sessions/${s.read.id}`)
    await ready(page)
    await expect(page.getByTestId('session-messages')).toContainText('Looks great, thanks')
    await expect(page.getByTestId('session-messages-who')).toHaveText('You')
    await expect(page.getByTestId('session-messages').getByRole('link', { name: 'Open messages' })).toBeVisible()
  })

  test('a session with chat off has no Messages card', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const client = await createMsgClient(pid)
    const session = await createMsgSession(pid, client.id, 'No chat', { chat_enabled: false })
    await page.goto(`/client/${client.portal_token}/sessions/${session.id}`)
    await ready(page)
    await expect(page.getByTestId('portal-session')).toBeVisible()
    await expect(page.getByTestId('session-messages')).toHaveCount(0)
  })
})
