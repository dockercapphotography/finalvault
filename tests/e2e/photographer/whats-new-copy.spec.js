import { test, expect, photographerState } from '../../fixtures/base.js'

/**
 * What's New has a Copy button that puts the newest version's notes on the
 * clipboard as plain text, ready for Discord or Instagram.
 */

test.use({ storageState: photographerState, serviceWorkers: 'block' })

test.describe("What's New copy", () => {
  test.beforeEach(async ({ context, page }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/')
    await page.getByRole('button', { name: /Build:/ }).click()
    await expect(page.getByText("What's New")).toBeVisible()
  })

  test('Copy puts the newest version on the clipboard as plain text', async ({ page }) => {
    await page.getByTestId('whats-new-copy').click()
    await expect(page.getByTestId('whats-new-copy')).toHaveText('Copied')
    const text = await page.evaluate(() => navigator.clipboard.readText())
    expect(text).toMatch(/^FinalVault v\d+\.\d+\.\d+ \(.+\)\n/)
    expect(text).toContain('\n- ')
    // only the newest version
    expect((text.match(/FinalVault v/g) || []).length).toBe(1)
    // no markup or the bullet dot leaked in
    expect(text).not.toContain('<')
    expect(text).not.toContain('\u00b7')
  })

  test('the button goes back to Copy after a moment', async ({ page }) => {
    await page.getByTestId('whats-new-copy').click()
    await expect(page.getByTestId('whats-new-copy')).toHaveText('Copied')
    await expect(page.getByTestId('whats-new-copy')).toHaveText('Copy', { timeout: 5000 })
  })

  test('Copy does not close the dialog', async ({ page }) => {
    await page.getByTestId('whats-new-copy').click()
    await expect(page.getByText("What's New")).toBeVisible()
  })
})
