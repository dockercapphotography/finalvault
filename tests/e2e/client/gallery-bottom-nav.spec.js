import { test, expect } from '../../fixtures/base.js'
import { sb, getPhotographerId } from '../../fixtures/invoices.js'
import { enterGalleryAsClient } from '../../fixtures/fixtures.js'

/**
 * v1.7.0: on phones the client gallery has a bottom bar (the same
 * MobileBottomNav as the shot list page): Photos, Sets (a sheet in place of
 * the sideways tabs), Favorites (the client's hearted photos) and Download
 * (a sheet: all photos or just favorites). Each item only shows when the
 * gallery offers it, and with nothing beyond Photos there's no bar. On
 * desktop, a "My favorites" toggle sits by the set tabs.
 *
 * Each test seeds its own gallery ("pw-nav …"): Previews (view only) and
 * Finals, two photos each. The files don't exist; nothing here downloads.
 */

test.use({ storageState: { cookies: [], origins: [] } })

let pid

async function cleanup() {
  await sb().from('galleries').delete().eq('photographer_id', pid).like('title', 'pw-nav %')
}

async function seedGallery(overrides = {}, setNames = ['Previews', 'Finals']) {
  const tag = crypto.randomUUID().slice(0, 8)
  const { data: gallery, error } = await sb().from('galleries').insert({
    photographer_id: pid, title: `pw-nav ${tag}`, client_name: 'PW', share_token: `pwnav${tag}${crypto.randomUUID().slice(0, 8)}`,
    is_active: true, allow_downloads: true, download_watermarked: true, allow_hires_download: true,
    allow_favorites: true, allow_comments: true, require_password: false, require_download_pin: false, show_guide: false,
    ...overrides,
  }).select().single()
  if (error) throw error
  // Every row lists allow_downloads (a column missing from one row of a
  // multi-row insert is sent as null, not the default).
  const { data: sets, error: setsError } = await sb().from('gallery_sets').insert(
    setNames.map((name, i) => ({ gallery_id: gallery.id, name, sort_order: i, allow_downloads: name !== 'Previews' })),
  ).select().order('sort_order')
  if (setsError) throw setsError
  const rows = [0, 1, 2, 3].map(n => {
    const id = crypto.randomUUID()
    return {
      id, gallery_id: gallery.id, photographer_id: pid, set_id: sets[Math.min(sets.length - 1, n < 2 ? 0 : 1)].id,
      original_r2_key: `photographers/${pid}/galleries/${gallery.id}/original/${id}.jpg`,
      preview_r2_key: `photographers/${pid}/galleries/${gallery.id}/preview/${id}.webp`,
      file_name: `pw-${n}.jpg`, file_size: 1000, width: 40, height: 20, sort_order: n,
    }
  })
  const { error: imagesError } = await sb().from('gallery_images').insert(rows)
  if (imagesError) throw imagesError
  return gallery
}

// Heart the first photo in the grid from its larger view.
async function favoriteFirstPhoto(page) {
  await page.getByTestId('client-image').first().click()
  await page.getByTestId('lightbox-favorite').click()
  await expect(page.getByTestId('lightbox-favorite')).toHaveAttribute('aria-label', 'Remove from favorites')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('lightbox-favorite')).toHaveCount(0)
}

test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(cleanup)
test.afterEach(cleanup)

test.describe('phones', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('the bottom bar switches sets, shows favorites and offers downloads', async ({ page }) => {
    const gallery = await seedGallery()
    await enterGalleryAsClient(page, gallery.share_token)

    await expect(page.getByTestId('gallery-nav-photos')).toBeVisible({ timeout: 15000 })
    await expect(page.getByTestId('gallery-nav-sets')).toBeVisible()
    // The sheet replaces the sideways tabs; the header names the set.
    await expect(page.getByRole('button', { name: 'Finals', exact: true })).toHaveCount(0)
    await expect(page.getByTestId('gallery-view-label')).toHaveText('· Previews')

    await page.getByTestId('gallery-nav-sets').click()
    const setsSheet = page.getByTestId('gallery-sets-sheet')
    await expect(setsSheet).toContainText('Previews')
    await setsSheet.getByRole('button', { name: /Finals/ }).click()
    await expect(setsSheet).toBeHidden()
    await expect(page.getByTestId('gallery-view-label')).toHaveText('· Finals')
    await expect(page.getByTestId('client-image')).toHaveCount(2)

    // No favorites yet.
    await page.getByTestId('gallery-nav-favorites').click()
    await expect(page.getByTestId('gallery-favorites-empty')).toBeVisible()
    await expect(page.getByTestId('gallery-nav-favorites-badge')).toHaveCount(0)

    // Heart a Finals photo; Favorites counts it and shows just that one.
    await page.getByTestId('gallery-nav-photos').click()
    await favoriteFirstPhoto(page)
    await expect(page.getByTestId('gallery-nav-favorites-badge')).toHaveText('1')
    await page.getByTestId('gallery-nav-favorites').click()
    await expect(page.getByTestId('gallery-view-label')).toHaveText('· My favorites')
    await expect(page.getByTestId('client-image')).toHaveCount(1)

    // Download sheet: all downloadable photos (the two Finals) or favorites;
    // the view-only Previews are left out and the header icon isn't shown.
    await page.getByTestId('gallery-nav-download').click()
    const dl = page.getByTestId('gallery-download-sheet')
    await expect(page.getByTestId('gallery-download-all')).toContainText('All photos · 2')
    await expect(page.getByTestId('gallery-download-favorites')).toContainText('My favorites · 1')
    await expect(dl.getByRole('button', { name: 'Hi-res' })).toHaveCount(2)
    await expect(dl).toContainText('2 view-only photos are left out.')
  })

  test('no bar when the gallery offers nothing beyond the photos', async ({ page }) => {
    // Comments is a tab of its own now (1.7.3), so it has to be off too.
    const gallery = await seedGallery({ allow_favorites: false, allow_downloads: false, allow_comments: false }, ['Finals'])
    await enterGalleryAsClient(page, gallery.share_token)
    await expect(page.getByTestId('client-image')).toHaveCount(4, { timeout: 15000 })
    await expect(page.getByTestId('gallery-nav-photos')).toHaveCount(0)
    // A single set keeps its tab.
    await expect(page.getByRole('button', { name: 'Finals', exact: true })).toBeVisible()
  })
})

test('desktop: a My favorites toggle by the set tabs', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const gallery = await seedGallery()
  await enterGalleryAsClient(page, gallery.share_token)
  await expect(page.getByTestId('gallery-favorites-toggle')).toBeVisible({ timeout: 15000 })
  await expect(page.getByTestId('gallery-nav-photos')).toHaveCount(0)

  await favoriteFirstPhoto(page)
  await expect(page.getByTestId('gallery-favorites-toggle')).toHaveText('My favorites (1)')
  await page.getByTestId('gallery-favorites-toggle').click()
  await expect(page.getByTestId('gallery-favorites-toggle')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('client-image')).toHaveCount(1)

  // Picking a set leaves the favorites view.
  await page.getByRole('button', { name: 'Finals', exact: true }).click()
  await expect(page.getByTestId('gallery-favorites-toggle')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByTestId('client-image')).toHaveCount(2)
})
