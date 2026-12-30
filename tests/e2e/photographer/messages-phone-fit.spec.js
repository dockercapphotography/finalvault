import { test, expect as baseExpect, photographerState } from '../../fixtures/base.js'
import {
  getPhotographerId, messagesCleanup, createMsgClient, createMsgSession, seedConversation,
} from '../../fixtures/messages.js'

const expect = baseExpect.configure({ timeout: 15000 })

/**
 * The Messages thread fits the phone screen: the reply box sits above the
 * bottom menu and the page is as tall as the window (not taller). On an
 * installed Android app 100dvh could be taller than the screen, which put
 * the reply box under the bottom menu.
 */

test.use({ storageState: photographerState, serviceWorkers: 'block', viewport: { width: 390, height: 700 } })

let pid
test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(async () => { await messagesCleanup(pid) })
test.afterEach(async () => { await messagesCleanup(pid) })

async function seedLongThread() {
  const client = await createMsgClient(pid, { last_name: 'Fit Test' })
  const session = await createMsgSession(pid, client.id, 'Fit session', { session_date: '2027-06-01' })
  const messages = []
  for (let i = 0; i < 14; i++) {
    messages.push({ by: i % 2 ? 'studio' : 'client', body: `Message number ${i + 1} in a long conversation` })
  }
  return seedConversation(pid, client, session, messages, { endedAgo: 5 })
}

test.describe('Messages thread on a phone screen', () => {
  test('the reply box sits above the bottom menu', async ({ page }) => {
    const conv = await seedLongThread()
    await page.goto(`/messages/${conv.id}`)
    const box = page.getByPlaceholder('Write a reply\u2026')
    await expect(box).toBeVisible()
    const boxRect = await box.boundingBox()
    const navRect = await page.getByTestId('mobile-nav-more').boundingBox()
    expect(boxRect.y + boxRect.height).toBeLessThanOrEqual(navRect.y + 1)
  })

  test('the page is as tall as the window, and follows it when it changes', async ({ page }) => {
    const conv = await seedLongThread()
    await page.goto(`/messages/${conv.id}`)
    await expect(page.getByTestId('messages-thread')).toBeVisible()
    const sizes = () => page.evaluate(() => ({
      inner: window.innerHeight,
      app: Math.round(document.querySelector('main').parentElement.parentElement.getBoundingClientRect().height),
      doc: document.documentElement.scrollHeight,
    }))
    let s = await sizes()
    expect(s.app).toBe(s.inner)
    expect(s.doc).toBeLessThanOrEqual(s.inner + 1)
    await page.setViewportSize({ width: 390, height: 600 })
    await expect.poll(async () => (await sizes()).app).toBe(600)
    s = await sizes()
    expect(s.doc).toBeLessThanOrEqual(s.inner + 1)
  })
})
