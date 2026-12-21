import { test, expect, photographerState } from '../../fixtures/base.js'
import { sb, getPhotographerId } from '../../fixtures/invoices.js'

/**
 * The page must scroll again once every overlay is closed (Dec 14 bug).
 * Gallery Detail locks scrolling while any of its dialogs is open, and the
 * Quick edit dialog locks it too. Before useScrollLock counted its locks,
 * closing the dialog undid the two locks in the wrong order and left
 * <html> at overflow: hidden, so the page could no longer scroll.
 */

test.use({ storageState: photographerState })

const overflow = page => page.evaluate(() => [document.documentElement.style.overflow, document.body.style.overflow])

test('closing a dialog on Gallery Detail leaves the page scrollable', async ({ page }) => {
  const pid = await getPhotographerId()
  const uid = crypto.randomUUID().slice(0, 8)
  const { data: gallery, error } = await sb().from('galleries').insert({
    photographer_id: pid, title: `PW Scroll Lock ${uid}`, share_token: `pw-scroll-${uid}`,
    is_active: true, updated_at: new Date().toISOString(),
  }).select().single()
  if (error) throw new Error(error.message)
  try {
    await page.goto(`/galleries/${gallery.id}`)
    await page.getByRole('button', { name: 'Quick edit gallery info' }).first().click()
    const cancel = page.getByRole('button', { name: 'Cancel' })
    await expect(cancel).toBeVisible()
    expect(await overflow(page)).toEqual(['hidden', 'hidden'])

    await cancel.click()
    await expect(cancel).toHaveCount(0)
    await expect.poll(() => overflow(page)).toEqual(['', ''])

    // Twice in a row, to be sure nothing builds up.
    await page.getByRole('button', { name: 'Quick edit gallery info' }).first().click()
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect.poll(() => overflow(page)).toEqual(['', ''])
  } finally {
    await sb().from('galleries').delete().eq('id', gallery.id)
  }
})
