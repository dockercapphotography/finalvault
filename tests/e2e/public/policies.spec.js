import { photographerState } from '../../fixtures/base.js'
import { test, expect } from '../../fixtures/base.js'

/**
 * Public Policy Pages — Privacy Policy & Terms of Service
 *
 * Both routes are public (no auth required).
 */

// ---------------------------------------------------------------------------
// Unauthenticated access
// ---------------------------------------------------------------------------

test.describe('Policy pages — unauthenticated access', () => {
  test('/privacy loads without auth and shows Privacy Policy heading', async ({ page }) => {
    await page.goto('/privacy')
    await page.waitForLoadState('networkidle')
    await expect(page.getByRole('heading', { name: /privacy policy/i })).toBeVisible()
  })

  test('/terms loads without auth and shows Terms of Service heading', async ({ page }) => {
    await page.goto('/terms')
    await page.waitForLoadState('networkidle')
    await expect(page.getByRole('heading', { name: /terms of service/i })).toBeVisible()
  })
})

// ---------------------------------------------------------------------------
// Login page footer links
// ---------------------------------------------------------------------------

test.describe('Policy links — login page footer', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/login')
    await page.waitForLoadState('networkidle')
  })

  test('Privacy Policy link on login page navigates to /privacy', async ({ page }) => {
    await page.getByRole('link', { name: /privacy policy/i }).first().click()
    await expect(page).toHaveURL(/\/privacy/)
    await expect(page.getByRole('heading', { name: /privacy policy/i })).toBeVisible()
  })

  test('Terms of Service link on login page navigates to /terms', async ({ page }) => {
    await page.getByRole('link', { name: /terms of service/i }).first().click()
    await expect(page).toHaveURL(/\/terms/)
    await expect(page.getByRole('heading', { name: /terms of service/i })).toBeVisible()
  })
})

// ---------------------------------------------------------------------------
// App footer links (authenticated, desktop only)
// The app footer uses `hidden md:flex` — it is not rendered on mobile viewports.
// ---------------------------------------------------------------------------

test.describe('Policy links — app footer', () => {
  test.use({
    storageState: photographerState,
    viewport: { width: 1280, height: 800 },
  })

  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await page.waitForLoadState('networkidle')
  })

  test('Privacy Policy link in app footer navigates to /privacy', async ({ page }) => {
    await page.getByTestId('app-footer').getByRole('link', { name: /privacy policy/i }).click()
    await expect(page).toHaveURL(/\/privacy/)
    await expect(page.getByRole('heading', { name: /privacy policy/i })).toBeVisible()
  })

  test('Terms of Service link in app footer navigates to /terms', async ({ page }) => {
    await page.getByTestId('app-footer').getByRole('link', { name: /terms of service/i }).click()
    await expect(page).toHaveURL(/\/terms/)
    await expect(page.getByRole('heading', { name: /terms of service/i })).toBeVisible()
  })
})


// ---------------------------------------------------------------------------
// v1.7.2: the policies cover Messages, the Client Portal and shot lists
// ---------------------------------------------------------------------------

test.describe('Policy pages - v1.7.2 updates', () => {
  test('Privacy Policy covers messages, shot lists and push notifications', async ({ page }) => {
    await page.goto('/privacy')
    await page.waitForLoadState('networkidle')
    await expect(page.getByText('Last updated: December 29, 2026')).toBeVisible()
    await expect(page.getByText('Messages sent to a photographer')).toBeVisible()
    await expect(page.getByText('Browser push services')).toBeVisible()
    await expect(page.getByText('A disabled account keeps its data')).toBeVisible()
  })

  test('Terms of Service cover messaging and disabled accounts', async ({ page }) => {
    await page.goto('/terms')
    await page.waitForLoadState('networkidle')
    await expect(page.getByText('Last updated: December 29, 2026')).toBeVisible()
    await expect(page.getByText('messaging between photographers and clients')).toBeVisible()
    await expect(page.getByText('A disabled account cannot sign in')).toBeVisible()
  })
})
