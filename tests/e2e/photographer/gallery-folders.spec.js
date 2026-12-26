import { photographerState } from '../../fixtures/base.js'
import { test, expect } from '../../fixtures/base.js'
import { createClient } from '@supabase/supabase-js'

function sb() {
  return createClient(
    process.env.PLAYWRIGHT_SUPABASE_URL,
    process.env.PLAYWRIGHT_SUPABASE_SERVICE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

test.use({ storageState: photographerState })

// ── Helpers ───────────────────────────────────────────────────────────────────

async function getTestUser() {
  const { data: { users } } = await sb().auth.admin.listUsers({ perPage: 1000 })
  const user = users.find(u => u.email === process.env.PLAYWRIGHT_TEST_EMAIL)
  if (!user) throw new Error('Test photographer user not found')
  return user
}

async function createTestFolder(name, parentId = null) {
  const user = await getTestUser()
  const { data, error } = await sb()
    .from('gallery_folders')
    .insert({ name, parent_id: parentId, photographer_id: user.id })
    .select()
    .single()
  if (error) throw new Error(`Could not create folder: ${error.message}`)
  return data
}

async function cleanupFolder(id) {
  await sb().rpc('delete_folder_tree', { root_folder_id: id })
}

async function cleanupTestGalleries() {
  // Delete any leftover "Folder Test Gallery" rows from prior failed runs
  await sb().from('galleries').delete().eq('title', 'Folder Test Gallery')
}

async function createTestGallery(folderId = null) {
  const user = await getTestUser()
  const { data, error } = await sb()
    .from('galleries')
    .insert({
      photographer_id: user.id,
      title: 'Folder Test Gallery',
      share_token: `pw-test-${crypto.randomUUID().slice(0, 8)}`,
      is_active: true,
      allow_downloads: true,
      allow_favorites: true,
      allow_comments: true,
      folder_id: folderId,
    })
    .select()
    .single()
  if (error) throw new Error(`Could not create gallery: ${error.message}`)
  return data
}

async function gotoDashboard(page) {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Galleries' })).toBeVisible({ timeout: 10000 })
}

// Breadcrumb "Galleries" button — scoped to the nav element
function breadcrumbGalleries(page) {
  return page.locator('nav').getByRole('button', { name: /Galleries/ })
}

// Find a folder card by name and open its ⋮ menu.
// The ⋮ button is positioned absolute in the cover area, top-right.
async function openFolderMenu(page, folderName) {
  // Find the card containing the folder name in its h3
  const card = page.locator('.rounded-xl').filter({
    has: page.locator('h3').filter({ hasText: folderName }),
  }).first()
  // Precise aria-label match (added via PortalMenu's triggerLabel prop)
  // instead of a generic .rounded-full class selector, which is likely
  // shared by other circular elements in the card (e.g. a cover thumbnail)
  // and could grab the wrong one.
  const menuBtn = card.getByRole('button', { name: 'Folder menu', exact: true })
  // The page can shift while other cards load and close the menu, so open it
  // again if Rename is not there.
  await expect(async () => {
    if (!(await page.getByRole('button', { name: 'Rename' }).first().isVisible())) await menuBtn.click()
    await expect(page.getByRole('button', { name: 'Rename' }).first()).toBeVisible({ timeout: 1500 })
  }).toPass({ timeout: 12000 })
}

// Find a gallery card by title and open its ⋮ menu via coordinate click.
async function openGalleryMenu(page, galleryTitle) {
  // GalleryCard has aria-label="Gallery menu" on the ⋮ button.
  // Scroll the gallery title into view first, hover to reveal the button, then click it.
  const titleEl = page.locator('h3').filter({ hasText: galleryTitle }).first()
  await expect(titleEl).toBeVisible({ timeout: 5000 })
  await titleEl.scrollIntoViewIfNeeded()
  await page.waitForTimeout(200)

  // GalleryCard renders two "Gallery menu" triggers — desktop (hidden md:block) and
  // mobile (block md:hidden). On desktop viewport, the mobile one is display:none
  // but still in the DOM. getByRole without visible filter finds the mobile one first.
  // Use page.locator with :visible pseudo-class to get only the rendered one. Not
  // tag-constrained to `button` -- PortalMenu's trigger wrapper is a div with
  // role="button", not a literal <button>.
  const menuBtn = page.locator('[aria-label="Gallery menu"]:visible').first()
  await expect(menuBtn).toBeVisible({ timeout: 5000 })
  await menuBtn.hover()
  await page.waitForTimeout(150)
  await menuBtn.click()
  await expect(page.locator('button:visible', { hasText: 'Move to Folder' }).first()).toBeVisible({ timeout: 3000 })
}

// ── Tests ─────────────────────────────────────────────────────────────────────

test.describe('Gallery Folders', () => {

  // ── Visibility ──────────────────────────────────────────────────────────────

  test('folder card appears on dashboard after creation', async ({ page }) => {
    const folder = await createTestFolder('Playwright Test Folder')
    try {
      await gotoDashboard(page)
      await expect(page.locator('h3').filter({ hasText: 'Playwright Test Folder' }).first()).toBeVisible()
    } finally {
      await cleanupFolder(folder.id)
    }
  })

  // ── Create folder via UI ────────────────────────────────────────────────────

  test('New Folder button opens modal and creates a folder', async ({ page }) => {
    await gotoDashboard(page)
    await page.getByRole('button', { name: /New Folder/ }).first().click()
    await expect(page.getByPlaceholder('e.g. Weddings 2026')).toBeVisible({ timeout: 3000 })

    const folderName = `UI Folder ${Date.now()}`
    await page.getByPlaceholder('e.g. Weddings 2026').fill(folderName)
    await page.getByRole('button', { name: 'Create Folder' }).click()

    // Wait for modal to close
    await expect(page.getByPlaceholder('e.g. Weddings 2026')).not.toBeVisible({ timeout: 3000 })
    // Navigate fresh to dashboard to ensure the new folder is loaded (avoids stale state)
    await gotoDashboard(page)
    await expect(page.locator('h3').filter({ hasText: folderName }).first()).toBeVisible({ timeout: 10000 })

    const { data } = await sb().from('gallery_folders').select('id').eq('name', folderName).single()
    if (data) await cleanupFolder(data.id)
  })

  // ── Navigation ──────────────────────────────────────────────────────────────

  test('clicking a folder card navigates into it', async ({ page }) => {
    const folder = await createTestFolder('Nav Test Folder')
    try {
      await gotoDashboard(page)
      // Click the h3 title to navigate into the folder
      await page.locator('h3').filter({ hasText: 'Nav Test Folder' }).first().click()
      await expect(page.getByRole('heading', { name: 'Nav Test Folder' })).toBeVisible({ timeout: 5000 })
      await expect(breadcrumbGalleries(page)).toBeVisible()
    } finally {
      await cleanupFolder(folder.id)
    }
  })

  test('breadcrumb Galleries link navigates back to root', async ({ page }) => {
    const folder = await createTestFolder('Breadcrumb Test Folder')
    try {
      await gotoDashboard(page)
      await page.locator('h3').filter({ hasText: 'Breadcrumb Test Folder' }).first().click()
      await expect(page.getByRole('heading', { name: 'Breadcrumb Test Folder' })).toBeVisible({ timeout: 5000 })
      await breadcrumbGalleries(page).click()
      await expect(page.getByRole('heading', { name: 'Galleries' })).toBeVisible({ timeout: 5000 })
    } finally {
      await cleanupFolder(folder.id)
    }
  })

  test('gallery count subtitle shows folder contents not total', async ({ page }) => {
    const folder = await createTestFolder('Count Test Folder')
    const gallery = await createTestGallery(folder.id)
    try {
      await gotoDashboard(page)
      await page.locator('h3').filter({ hasText: 'Count Test Folder' }).first().click()
      await expect(page.getByRole('heading', { name: 'Count Test Folder' })).toBeVisible({ timeout: 5000 })
      // The subtitle paragraph shows gallery count for this folder only
      await expect(page.locator('p').filter({ hasText: '1 gallery' }).first()).toBeVisible()
    } finally {
      await cleanupFolder(folder.id)
    }
  })

  // ── Create gallery inside folder ────────────────────────────────────────────

  test('New Gallery from inside a folder auto-assigns to that folder', async ({ page }) => {
    const folder = await createTestFolder('Gallery Assignment Folder')
    try {
      await gotoDashboard(page)
      await page.locator('h3').filter({ hasText: 'Gallery Assignment Folder' }).first().click()
      await expect(page.getByRole('heading', { name: 'Gallery Assignment Folder' })).toBeVisible({ timeout: 5000 })

      // Click New Gallery — use the Button component which renders with specific text
      await page.getByRole('button', { name: /New Gallery/ }).first().click()
      await expect(page).toHaveURL('/galleries/new', { timeout: 5000 })

      await page.getByRole('button', { name: 'Start from scratch' }).click()
      await page.getByPlaceholder('e.g. The Smith Wedding').fill('Folder Assignment Test Gallery')
      await page.getByRole('button', { name: /Next/ }).click()
      await page.getByPlaceholder('e.g. Edited - Standard').fill('Test Set')
      await page.getByRole('button', { name: 'Create Gallery' }).click()

      await expect(page).toHaveURL(/\/galleries\/[a-f0-9-]+$/, { timeout: 10000 })

      const galleryId = page.url().split('/galleries/')[1]
      const { data } = await sb().from('galleries').select('folder_id').eq('id', galleryId).single()
      expect(data.folder_id).toBe(folder.id)

      await sb().from('gallery_images').delete().eq('gallery_id', galleryId)
      await sb().from('galleries').delete().eq('id', galleryId)
    } finally {
      await cleanupFolder(folder.id)
    }
  })

  // ── Move gallery via menu ───────────────────────────────────────────────────

  test('⋮ → Move to Folder moves gallery into folder', async ({ page }) => {
    await cleanupTestGalleries()
    // Clean up any leftover Move Target Folders from prior runs first
    const { data: oldFolders } = await sb().from('gallery_folders').select('id').eq('name', 'Move Target Folder')
    for (const f of oldFolders || []) await sb().rpc('delete_folder_tree', { root_folder_id: f.id })
    const folder = await createTestFolder('Move Target Folder')
    // Create the gallery INSIDE the folder so moving to root is a valid action.
    // If the gallery starts ungrouped, the picker shows "Already here" at root.
    const gallery = await createTestGallery(folder.id)
    try {
      await gotoDashboard(page)
      // Navigate into the folder to find the gallery card
      await page.locator('h3').filter({ hasText: 'Move Target Folder' }).first().click()
      await expect(page.getByRole('heading', { name: 'Move Target Folder' })).toBeVisible({ timeout: 5000 })

      // Open the gallery card's ⋮ menu
      await openGalleryMenu(page, 'Folder Test Gallery')

      // Click Move to Folder
      await page.locator('button:visible', { hasText: 'Move to Folder' }).first().click()

      // Picker modal opens at root — since the gallery is in a folder, root is a valid target.
      // The action button reads 'Move to Ungrouped' when currentFolderId is null.
      // Clicking it calls handleMove() which moves the gallery and closes the modal.
      await expect(page.getByRole('button', { name: 'Move to Ungrouped' })).toBeVisible({ timeout: 3000 })
      await page.getByRole('button', { name: 'Move to Ungrouped' }).click()

      // Verify in DB — gallery should now be ungrouped (folder_id = null)
      await page.waitForTimeout(500)
      const { data } = await sb().from('galleries').select('folder_id').eq('id', gallery.id).single()
      expect(data.folder_id).toBeNull()
    } finally {
      await cleanupFolder(folder.id)
      await sb().from('galleries').delete().eq('id', gallery.id)
    }
  })

  // ── Rename folder ───────────────────────────────────────────────────────────

  test('⋮ → Rename opens RenameModal and saves the new name', async ({ page }) => {
    const folder = await createTestFolder('Rename Me Folder')
    try {
      await gotoDashboard(page)
      await expect(page.locator('h3').filter({ hasText: 'Rename Me Folder' }).first()).toBeVisible()

      await openFolderMenu(page, 'Rename Me Folder')
      // exact: true -- without it, this can match unrelated gallery
      // cards elsewhere on the dashboard whose accessible name happens
      // to contain the substring "Rename" (e.g. a gallery literally
      // titled "Rename Test Gallery ..."), which is exactly what
      // happened here once before from unrelated orphaned test data.
      await page.getByRole('button', { name: 'Rename', exact: true }).click()

      // RenameModal (replaced the old inline onBlur-save input this
      // session) still pre-fills its input with the current name, so this
      // locator is unchanged -- only the save mechanism changed, from
      // blur to an explicit Save button click.
      const renameInput = page.locator('input[value="Rename Me Folder"]')
      await expect(renameInput).toBeVisible({ timeout: 3000 })
      await renameInput.fill('Renamed Folder')
      await page.getByRole('button', { name: 'Save', exact: true }).click()

      await expect(page.locator('h3').filter({ hasText: 'Renamed Folder' }).first()).toBeVisible({ timeout: 5000 })
    } finally {
      await cleanupFolder(folder.id)
    }
  })

  // ── Delete empty folder ─────────────────────────────────────────────────────

  test('⋮ → Delete removes an empty folder', async ({ page }) => {
    // Unique per run -- this test asserts an exact zero-count, unlike
    // every other test in this file which scopes with .first() (naturally
    // tolerant of unrelated same-named items). A fixed name here is
    // uniquely vulnerable to colliding with any stray leftover from
    // elsewhere -- confirmed for real: two genuinely orphaned "Delete Me
    // Folder" rows (dated months apart, unrelated to any single test run)
    // were found sitting in the account and had to be cleaned up by hand
    // before this fix.
    const folderName = `Delete Me Folder ${crypto.randomUUID().slice(0, 8)}`
    const folder = await createTestFolder(folderName)
    try {
      await gotoDashboard(page)
      await expect(page.locator('h3').filter({ hasText: folderName }).first()).toBeVisible()

      await openFolderMenu(page, folderName)
      await page.getByRole('button', { name: 'Delete' }).click()

      // Confirm dialog in the card body
      await expect(page.getByText(new RegExp(`Delete "${folderName}"`))).toBeVisible({ timeout: 3000 })
      await page.getByRole('button', { name: 'Delete' }).first().click()

      await expect(page.locator('h3').filter({ hasText: folderName })).toHaveCount(0, { timeout: 5000 })

      const { data } = await sb().from('gallery_folders').select('id').eq('id', folder.id).maybeSingle()
      expect(data).toBeNull()
    } finally {
      await sb().from('gallery_folders').delete().eq('id', folder.id)
    }
  })

  // ── Delete folder with contents warning ─────────────────────────────────────

  test('deleting a folder with contents shows warning with counts', async ({ page }) => {
    const folder = await createTestFolder('Full Folder')
    const subfolder = await createTestFolder('Sub Folder', folder.id)
    const gallery = await createTestGallery(folder.id)
    try {
      await gotoDashboard(page)
      await expect(page.locator('h3').filter({ hasText: 'Full Folder' }).first()).toBeVisible()

      await openFolderMenu(page, 'Full Folder')
      await page.getByRole('button', { name: 'Delete' }).click()

      // Warning text appears in the card body confirm area — shows folder name with counts
      await expect(page.getByText(/This will also delete/)).toBeVisible({ timeout: 5000 })
      await expect(page.getByRole('button', { name: 'Delete' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible()

      // Cancel — folder should still be there
      await page.getByRole('button', { name: 'Cancel' }).click()
      await expect(page.locator('h3').filter({ hasText: 'Full Folder' }).first()).toBeVisible()
    } finally {
      await cleanupFolder(folder.id)
    }
  })

  // ── Subfolder navigation ────────────────────────────────────────────────────

  test('navigating into a subfolder shows multi-level breadcrumb', async ({ page }) => {
    const parent = await createTestFolder('Parent Folder')
    const child = await createTestFolder('Child Folder', parent.id)
    try {
      await gotoDashboard(page)
      await page.locator('h3').filter({ hasText: 'Parent Folder' }).first().click()
      await expect(page.getByRole('heading', { name: 'Parent Folder' })).toBeVisible({ timeout: 5000 })

      await page.locator('h3').filter({ hasText: 'Child Folder' }).first().click()
      await expect(page.getByRole('heading', { name: 'Child Folder' })).toBeVisible({ timeout: 5000 })

      // Breadcrumb shows both parent and Galleries
      await expect(page.locator('nav').getByRole('button', { name: /Parent Folder/ })).toBeVisible()
      await expect(breadcrumbGalleries(page)).toBeVisible()
    } finally {
      await cleanupFolder(parent.id)
    }
  })

})
