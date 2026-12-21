import { photographerState } from '../../fixtures/base.js'
import { test, expect } from '../../fixtures/base.js'
import { createClient } from '@supabase/supabase-js'

/**
 * Push Notifications (Account → Notifications tab)
 *
 * Chromium-only: PushManager/Notification behavior differs meaningfully
 * across browser engines (WebKit push requires a Home Screen install
 * that isn't achievable in an automated context; Firefox's push
 * internals differ enough to not be worth mirroring here). Also
 * excluded on mobile-chrome via the project's existing
 * testIgnore: /photographer\// pattern.
 *
 * NOT covered here: cross-tenant RLS isolation. The suite runs against
 * live production Supabase (no separate test environment) -- properly
 * verifying that one photographer can't see another's push_subscriptions
 * rows would mean writing test data against a real second photographer's
 * account, or standing up a throwaway second auth user, either of which
 * is more invasive than this feature warrants. The RLS policies
 * themselves (auth.uid() = photographer_id on select/insert/delete) were
 * confirmed directly via the SQL Editor when the migration was written.
 */

function adminClient() {
  return createClient(
    process.env.PLAYWRIGHT_SUPABASE_URL,
    process.env.PLAYWRIGHT_SUPABASE_SERVICE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

test.use({ storageState: photographerState })

test.describe('Push notifications', () => {
  let sb
  let photographerId

  test.beforeAll(async () => {
    sb = adminClient()
    const { data: { users } } = await sb.auth.admin.listUsers({ perPage: 1000 })
    const user = users.find(u => u.email === process.env.PLAYWRIGHT_TEST_EMAIL)
    if (!user) throw new Error(`Test photographer not found (looking for ${process.env.PLAYWRIGHT_TEST_EMAIL})`)
    photographerId = user.id
  })

  test.beforeEach(async ({ browserName }) => {
    if (browserName !== 'chromium') test.skip()
    // Clean slate -- any leftover subscription/preference row from a
    // prior failed run would make these tests flaky rather than reliably
    // red/green.
    await sb.from('push_subscriptions').delete().eq('photographer_id', photographerId)
    await sb.from('push_notification_preferences').delete().eq('photographer_id', photographerId)
  })

  test.afterEach(async () => {
    await sb.from('push_subscriptions').delete().eq('photographer_id', photographerId)
    await sb.from('push_notification_preferences').delete().eq('photographer_id', photographerId)
  })

  // Scopes to the specific SettingsSection whose heading is "Push
  // Notifications" -- the Notifications tab also has an Activity Digest
  // section with its own checkboxes above this one, so a bare
  // getByRole('checkbox') would be ambiguous.
  // Toggle.jsx renders the real <input type="checkbox"> as sr-only
  // (visually hidden) with a styled div layered on top as the visible
  // switch -- standard pattern for custom-styled toggles. Playwright's
  // default actionability check correctly refuses to click something a
  // real mouse can't visually reach, so force: true is needed here; the
  // checkbox is still the right, functional element (confirmed via the
  // locator resolving to it), just intentionally hidden by design.
  // Scoped to pushSection specifically -- the new Bell Notifications
  // section (this session) intentionally reuses several of the same
  // row labels (New booking, Contract signed, etc.) for consistency
  // between the two sections, so a page-wide text search is now
  // ambiguous between them.
  function preferenceRow(page, label) {
    return pushSection(page).getByText(label, { exact: true }).locator('xpath=../..')
  }

  function pushSection(page) {
    return page.locator('div.rounded-xl.overflow-hidden', {
      has: page.getByRole('heading', { name: 'Push Notifications', level: 3 }),
    })
  }

  // context.grantPermissions(['notifications']) does not reliably
  // override headless Chromium's default-denied Notification.permission
  // (confirmed empirically -- CDP's permission grant for 'notifications'
  // has known flakiness in headless mode independent of anything in this
  // app). Real OS/browser permission integration was already verified
  // manually against a real Chrome window earlier this session; what
  // these tests need to verify deterministically is our app's own logic
  // once permission is granted, so we mock the Notification API directly
  // at the JS level, before any app code runs.
  //
  // Also mocks PushManager.subscribe/getSubscription and the returned
  // subscription's unsubscribe() -- reg.pushManager.subscribe() makes a
  // real network round-trip to the browser's push service (Google's FCM
  // for Chrome) even in an automated context, and that round-trip proved
  // unreliable enough in this environment to make the tests flaky
  // (confirmed: DB poll timing out with zero rows created, independent of
  // how generous the timeout was). The real end-to-end push path --
  // real subscribe, real VAPID signing, real delivery -- was already
  // verified manually on a real device earlier this session; these tests
  // exist to verify our own subscribe/unsubscribe/UI logic
  // deterministically, not to re-prove third-party push infrastructure
  // works.
  async function mockPushAPIs(page) {
    await page.addInitScript(() => {
      Object.defineProperty(Notification, 'permission', { get: () => 'granted', configurable: true })
      Notification.requestPermission = () => Promise.resolve('granted')

      // addInitScript re-runs fresh on every navigation, including
      // page.reload() -- a plain JS variable here would reset on reload,
      // unlike a real subscription, which persists. sessionStorage
      // survives reloads within the same tab/context (and is cleared
      // when the context closes), matching the behavior we're mocking.
      const STORAGE_KEY = '__pw_fake_push_subscription__'

      function readFakeSub() {
        const raw = sessionStorage.getItem(STORAGE_KEY)
        if (!raw) return null
        const parsed = JSON.parse(raw)
        return {
          endpoint: parsed.endpoint,
          toJSON: () => parsed,
          unsubscribe: () => { sessionStorage.removeItem(STORAGE_KEY); return Promise.resolve(true) },
        }
      }

      function createFakeSub() {
        const endpoint = 'https://fake-push-service.test/' + Math.random().toString(36).slice(2)
        const parsed = { endpoint, keys: { p256dh: 'fake-p256dh-key', auth: 'fake-auth-key' } }
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(parsed))
        return { endpoint, toJSON: () => parsed, unsubscribe: () => { sessionStorage.removeItem(STORAGE_KEY); return Promise.resolve(true) } }
      }

      if (window.PushManager) {
        PushManager.prototype.subscribe = function () {
          return Promise.resolve(readFakeSub() || createFakeSub())
        }
        PushManager.prototype.getSubscription = function () {
          return Promise.resolve(readFakeSub())
        }
      }
    })
  }

  async function gotoNotificationsTab(page) {
    await mockPushAPIs(page)
    await page.goto('/account?tab=notifications')
    await expect(page.getByRole('heading', { name: 'Account' })).toBeVisible({ timeout: 10000 })
    await expect(pushSection(page)).toBeVisible()
  }

  test('enabling creates a push_subscriptions row with the expected shape', async ({ page }) => {
    await gotoNotificationsTab(page)

    await pushSection(page).getByRole('checkbox').click({ force: true })

    await expect
      .poll(async () => {
        const { data } = await sb
          .from('push_subscriptions')
          .select('*')
          .eq('photographer_id', photographerId)
        return data?.length ?? 0
      }, { timeout: 20000 })
      .toBe(1)

    const { data } = await sb
      .from('push_subscriptions')
      .select('*')
      .eq('photographer_id', photographerId)
      .single()

    expect(data.endpoint).toBeTruthy()
    expect(data.p256dh).toBeTruthy()
    expect(data.auth).toBeTruthy()
    expect(data.user_agent).toBeTruthy()
  })

  test('"This device" appears in the subscribed devices list after enabling', async ({ page }) => {
    await gotoNotificationsTab(page)

    await pushSection(page).getByRole('checkbox').click({ force: true })
    await expect(pushSection(page).getByText('This device', { exact: true })).toBeVisible({ timeout: 10000 })
  })

  test('disabling deletes the push_subscriptions row', async ({ page }) => {
    await gotoNotificationsTab(page)

    const checkbox = pushSection(page).getByRole('checkbox').first()
    await checkbox.click({ force: true })
    await expect(pushSection(page).getByText('This device', { exact: true })).toBeVisible({ timeout: 10000 })

    await checkbox.click({ force: true })

    await expect
      .poll(async () => {
        const { data } = await sb
          .from('push_subscriptions')
          .select('*')
          .eq('photographer_id', photographerId)
        return data?.length ?? 0
      }, { timeout: 20000 })
      .toBe(0)

    await expect(pushSection(page).getByText('This device', { exact: true })).not.toBeVisible({ timeout: 15000 })
  })

  test('subscription persists across a page reload', async ({ page }) => {
    await gotoNotificationsTab(page)

    await pushSection(page).getByRole('checkbox').click({ force: true })
    await expect(pushSection(page).getByText('This device', { exact: true })).toBeVisible({ timeout: 10000 })

    await page.reload()
    await expect(pushSection(page)).toBeVisible()
    await expect(pushSection(page).getByText('This device', { exact: true })).toBeVisible({ timeout: 10000 })

    const { data, error } = await sb
      .from('push_subscriptions')
      .select('*')
      .eq('photographer_id', photographerId)
    if (error || data?.length !== 1) {
      console.log('[debug] push_subscriptions query error:', error)
      console.log('[debug] push_subscriptions rows:', JSON.stringify(data, null, 2))
    }
    expect(data?.length).toBe(1)
  })

  test('per-event preference toggles appear once push is enabled, defaulting to on', async ({ page }) => {
    await gotoNotificationsTab(page)

    await pushSection(page).getByRole('checkbox').click({ force: true })
    await expect(pushSection(page).getByText('This device', { exact: true })).toBeVisible({ timeout: 10000 })

    // Preferences use lazy row creation -- no push_notification_preferences
    // row exists yet at this point (nothing's been toggled), so "on by
    // default" is verified via the UI's own checked state, not the DB.
    for (const label of ['New booking', 'Contract signed', 'Questionnaire response']) {
      const row = preferenceRow(page, label)
      await expect(row).toBeVisible({ timeout: 10000 })
      await expect(row.getByRole('checkbox')).toBeChecked()
    }
  })

  test('toggling a preference off persists to push_notification_preferences', async ({ page }) => {
    await gotoNotificationsTab(page)

    await pushSection(page).getByRole('checkbox').click({ force: true })
    await expect(pushSection(page).getByText('This device', { exact: true })).toBeVisible({ timeout: 10000 })

    const contractRow = preferenceRow(page, 'Contract signed')
    await expect(contractRow).toBeVisible({ timeout: 10000 })
    await contractRow.getByRole('checkbox').click({ force: true })

    await expect
      .poll(async () => {
        const { data } = await sb
          .from('push_notification_preferences')
          .select('contract_signed')
          .eq('photographer_id', photographerId)
          .maybeSingle()
        return data?.contract_signed
      }, { timeout: 15000 })
      .toBe(false)

    // Untouched toggles stay checked in the UI -- confirms the write
    // above was scoped to the one preference clicked, not a blanket
    // overwrite of all three.
    await expect(preferenceRow(page, 'New booking').getByRole('checkbox')).toBeChecked()
    await expect(preferenceRow(page, 'Questionnaire response').getByRole('checkbox')).toBeChecked()
  })

  test('new event rows (inquiry, favorites, comments, downloads) appear with correct defaults', async ({ page }) => {
    await gotoNotificationsTab(page)

    await pushSection(page).getByRole('checkbox').click({ force: true })
    await expect(pushSection(page).getByText('This device', { exact: true })).toBeVisible({ timeout: 10000 })

    // inquiry defaults on, matching claim/contract/questionnaire.
    await expect(preferenceRow(page, 'New inquiry').getByRole('checkbox')).toBeChecked()

    // favorite/comment/download all default off (019) -- higher-volume,
    // opt-in events, unlike the other four.
    for (const label of ['Client favorites', 'Client comments', 'Client downloads']) {
      const row = preferenceRow(page, label)
      await expect(row).toBeVisible({ timeout: 10000 })
      await expect(row.getByRole('checkbox')).not.toBeChecked()
    }
  })

  test('batch minutes input is hidden until favorites, downloads or shot lists is turned on', async ({ page }) => {
    await gotoNotificationsTab(page)

    await pushSection(page).getByRole('checkbox').click({ force: true })
    await expect(pushSection(page).getByText('This device', { exact: true })).toBeVisible({ timeout: 10000 })

    // Shot list activity (v1.7.0) is batched too and defaults on; turn it
    // off so none of the batched kinds are on.
    await expect(pushSection(page).getByText('Batch favorites, downloads & shot lists')).toBeVisible({ timeout: 10000 })
    await preferenceRow(page, 'Shot list activity').getByRole('checkbox').click({ force: true })

    await expect(pushSection(page).getByText('Batch favorites, downloads & shot lists')).not.toBeVisible()
    // A second toggle is ignored while the first is still saving.
    await expect
      .poll(async () => (await sb.from('push_notification_preferences').select('shot_list').eq('photographer_id', photographerId).maybeSingle()).data?.shot_list)
      .toBe(false)

    // The saved value lands just before the toggle is free again, so the
    // click is retried until it takes.
    const favorites = preferenceRow(page, 'Client favorites').getByRole('checkbox')
    await expect(async () => {
      if (!(await favorites.isChecked())) await favorites.click({ force: true })
      await expect(favorites).toBeChecked({ timeout: 1000 })
    }).toPass({ timeout: 10000 })

    await expect(pushSection(page).getByText('Batch favorites, downloads & shot lists')).toBeVisible({ timeout: 10000 })
  })

  test('batch minutes defaults to 5 and persists a changed value on blur', async ({ page }) => {
    await gotoNotificationsTab(page)

    await pushSection(page).getByRole('checkbox').click({ force: true })
    await expect(pushSection(page).getByText('This device', { exact: true })).toBeVisible({ timeout: 10000 })
    await preferenceRow(page, 'Client favorites').getByRole('checkbox').click({ force: true })

    const batchRow = pushSection(page).getByText('Batch favorites, downloads & shot lists').locator('xpath=../..')
    const input = batchRow.locator('input[type="number"]')
    await expect(input).toHaveValue('5', { timeout: 10000 })

    await input.fill('2')
    await input.blur()

    await expect
      .poll(async () => {
        const { data } = await sb
          .from('push_notification_preferences')
          .select('activity_batch_minutes')
          .eq('photographer_id', photographerId)
          .maybeSingle()
        return data?.activity_batch_minutes
      }, { timeout: 15000 })
      .toBe(2)
  })
})
