import { photographerState, test, expect } from '../../fixtures/base.js'
import { sb, getPhotographerId } from '../../fixtures/invoices.js'
import { enterGalleryAsClient } from '../../fixtures/fixtures.js'

/**
 * v1.7.0 (sql/145, 146): downloads can be turned off for a set or a single
 * photo, and the gallery's watermark can be changed (or turned off) in
 * Gallery Settings.
 *
 * Each test seeds its own gallery ("pw-dl …") with two sets -- Previews
 * (downloads off) and Finals -- and two photos in each. The photo rows
 * point at files that don't exist in storage, which is fine: the image
 * server's download check runs before it looks for the file, so an
 * allowed photo comes back "File not found" and a blocked one is refused.
 */

test.use({ storageState: photographerState })

const WORKER_URL = process.env.VITE_R2_WORKER_URL
let pid

async function cleanup() {
  await sb().from('galleries').delete().eq('photographer_id', pid).like('title', 'pw-dl %')
  await sb().from('gallery_templates').delete().eq('photographer_id', pid).like('name', 'pw-dl %')
  await sb().from('watermarks').delete().eq('photographer_id', pid).like('label', 'pw-dl %')
}

async function seedGallery() {
  const tag = crypto.randomUUID().slice(0, 8)
  const { data: gallery, error } = await sb().from('galleries').insert({
    photographer_id: pid, title: `pw-dl ${tag}`, client_name: 'PW', share_token: `pwdl${tag}${crypto.randomUUID().slice(0, 8)}`,
    is_active: true, allow_downloads: true, download_watermarked: true, allow_hires_download: true,
    allow_favorites: true, allow_comments: true, require_password: false, require_download_pin: false, show_guide: false,
  }).select().single()
  if (error) throw error
  const { data: sets, error: setsError } = await sb().from('gallery_sets').insert([
    { gallery_id: gallery.id, name: 'Previews', sort_order: 0, allow_downloads: false },
    // Every row lists allow_downloads: in a multi-row insert a column left
    // out of one row is sent as null, not as the column default.
    { gallery_id: gallery.id, name: 'Finals', sort_order: 1, allow_downloads: true },
  ]).select().order('sort_order')
  if (setsError) throw setsError
  const rows = [0, 1, 2, 3].map(n => {
    const id = crypto.randomUUID()
    return {
      id, gallery_id: gallery.id, photographer_id: pid, set_id: n < 2 ? sets[0].id : sets[1].id,
      original_r2_key: `photographers/${pid}/galleries/${gallery.id}/original/${id}.jpg`,
      preview_r2_key: `photographers/${pid}/galleries/${gallery.id}/preview/${id}.webp`,
      file_name: `pw-${n}.jpg`, file_size: 1000, width: 40, height: 20, sort_order: n,
    }
  })
  const { error: imagesError } = await sb().from('gallery_images').insert(rows)
  if (imagesError) throw imagesError
  return { gallery, sets, images: rows }
}

async function dbValue(table, id, column) {
  const { data } = await sb().from(table).select(column).eq('id', id).single()
  return data?.[column]
}

async function chooseFromMenu(page, trigger, testId) {
  await expect(async () => {
    if (!(await page.getByTestId(testId).isVisible())) await trigger.click()
    await page.getByTestId(testId).click({ timeout: 2000 })
  }).toPass({ timeout: 15000 })
}

test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(cleanup)
test.afterEach(cleanup)

test('downloads can be turned off for a photo and for a set', async ({ page }) => {
  const { gallery, sets, images } = await seedGallery()
  await page.goto(`/galleries/${gallery.id}`)
  // Previews starts with downloads off: its tab and its photos say so.
  await expect(page.getByTestId('set-downloads-off')).toHaveCount(1, { timeout: 15000 })
  await expect(page.getByTestId('image-downloads-off-badge')).toHaveCount(2)
  // In a view-only set the photos have no downloads switch of their own.
  await page.getByRole('button', { name: 'Image menu' }).first().click()
  await expect(page.getByText('Replace Photo')).toBeVisible()
  await expect(page.getByTestId('image-downloads-off')).toHaveCount(0)
  await expect(page.getByTestId('image-downloads-on')).toHaveCount(0)
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: /^Finals/ }).first().click()
  await expect(page.getByTestId('image-downloads-off-badge')).toHaveCount(0)

  // One photo off on its own.
  await chooseFromMenu(page, page.getByRole('button', { name: 'Image menu' }).first(), 'image-downloads-off')
  await expect.poll(() => dbValue('gallery_images', images[2].id, 'allow_downloads')).toBe(false)
  await expect(page.getByTestId('image-downloads-off-badge')).toHaveCount(1)

  // Then the whole set.
  await chooseFromMenu(page, page.getByRole('button', { name: 'Finals set options' }), 'set-downloads-off-item')
  await expect.poll(() => dbValue('gallery_sets', sets[1].id, 'allow_downloads')).toBe(false)
  await expect(page.getByTestId('set-downloads-off')).toHaveCount(2)

  // And back on.
  await chooseFromMenu(page, page.getByRole('button', { name: 'Finals set options' }), 'set-downloads-on')
  await expect.poll(() => dbValue('gallery_sets', sets[1].id, 'allow_downloads')).toBe(true)
})

test('clients see no download button on blocked photos', async ({ page }) => {
  const { gallery, images } = await seedGallery()
  await sb().from('gallery_images').update({ allow_downloads: false }).eq('id', images[3].id)
  await enterGalleryAsClient(page, gallery.share_token)
  // Previews (the first tab) is view only.
  await expect(page.getByRole('button', { name: 'Previews' }).first()).toBeVisible({ timeout: 15000 })
  await expect(page.getByTestId('client-image-download')).toHaveCount(0)
  // Finals: one of its two photos is off on its own.
  await page.getByRole('button', { name: 'Finals' }).first().click()
  await expect(page.getByTestId('client-image-download')).toHaveCount(1)
})

test('the image server refuses blocked photos even with a direct link', async () => {
  test.skip(!WORKER_URL, 'VITE_R2_WORKER_URL is not set')
  const { gallery, images } = await seedGallery()
  const download = key => fetch(`${WORKER_URL}/download/${encodeURIComponent(key)}?size=hires`, {
    headers: { 'X-Share-Token': gallery.share_token },
  })
  const blocked = await download(images[0].original_r2_key) // Previews
  expect(blocked.status).toBe(403)
  expect((await blocked.json()).error).toMatch(/aren't available/)
  // Allowed: passes the check, then there's no file behind this test row.
  const allowed = await download(images[2].original_r2_key) // Finals
  expect(allowed.status).toBe(404)

  // A ZIP asking for a blocked photo is refused as a whole.
  const zip = await fetch(`${WORKER_URL}/download-zip`, {
    method: 'POST',
    headers: { 'X-Share-Token': gallery.share_token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageKeys: [images[2].original_r2_key, images[0].original_r2_key], fileNames: ['a.jpg', 'b.jpg'], size: 'hires' }),
  })
  expect(zip.status).toBe(403)
})

// Redoing photos runs in the browser: it fetches each original, draws the
// watermark and uploads new copies. The image server is stood in for here
// (these test photos have no files), so the test sees exactly what is sent.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAFElEQVR4XmM8kWLEAANMcBYDAwMAIbQBYmQOUZwAAAAASUVORK5CYII=', 'base64')
async function fakeImageServer(page) {
  const uploads = []
  await page.route(url => WORKER_URL && url.href.startsWith(WORKER_URL) && /\/(original|watermark)\//.test(url.pathname),
    route => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }))
  await page.route(url => WORKER_URL && url.href.startsWith(WORKER_URL) && url.pathname.endsWith('/upload'), async route => {
    const key = route.request().postDataBuffer().toString('latin1').match(/name="key"\r\n\r\n([^\r]+)/)?.[1]
    uploads.push(key)
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, key }) })
  })
  return uploads
}

test('the gallery watermark can be changed, and existing photos redone right there', async ({ page }) => {
  test.skip(!WORKER_URL, 'VITE_R2_WORKER_URL is not set')
  const { gallery, images } = await seedGallery()
  // Two of the photos have a web-size copy, which is redone too.
  for (const img of images.slice(0, 2)) {
    await sb().from('gallery_images').update({ web_r2_key: `photographers/${pid}/galleries/${gallery.id}/web/${img.id}.jpg` }).eq('id', img.id)
  }
  const { data: marks, error } = await sb().from('watermarks').insert([
    { photographer_id: pid, label: 'pw-dl mark', r2_key: `photographers/${pid}/watermarks/pw-dl.png`, opacity: 0.3, position: 'center' },
    { photographer_id: pid, label: 'pw-dl big mark', r2_key: `photographers/${pid}/watermarks/pw-dl-big.png`, opacity: 0.5, position: 'center' },
  ]).select()
  if (error) throw error
  const wm = marks.find(m => m.label === 'pw-dl mark')
  const big = marks.find(m => m.label === 'pw-dl big mark')
  const uploads = await fakeImageServer(page)
  const watermarkIds = async () => {
    const { data } = await sb().from('gallery_images').select('watermark_id').eq('gallery_id', gallery.id)
    return [...new Set(data.map(r => r.watermark_id))]
  }

  await page.goto(`/galleries/${gallery.id}/settings`)
  await page.getByRole('button', { name: 'Display' }).first().click()
  const picker = page.getByTestId('gallery-watermark')
  await expect(picker.locator(`option[value="${wm.id}"]`)).toBeAttached({ timeout: 15000 })

  // Only new uploads: saved, photos untouched.
  await picker.selectOption(wm.id)
  await expect(page.getByTestId('rewatermark-ask')).toContainText('4 photos')
  await page.getByRole('button', { name: 'Only new uploads' }).click()
  await expect(page.getByTestId('rewatermark-ask')).toBeHidden()
  await expect.poll(() => dbValue('galleries', gallery.id, 'watermark_id')).toBe(wm.id)
  expect(uploads).toHaveLength(0)

  // Redo all: done here, without leaving Settings.
  await picker.selectOption(big.id)
  await expect.poll(() => dbValue('galleries', gallery.id, 'watermark_id')).toBe(big.id)
  await page.getByRole('button', { name: 'Redo all 4 photos' }).click()
  await expect(page.getByText('Watermark updated on 4 photos')).toBeVisible({ timeout: 20000 })
  await expect(page.getByTestId('rewatermark-ask')).toBeHidden()
  await expect(page).toHaveURL(new RegExp(`/galleries/${gallery.id}/settings`))
  expect(await watermarkIds()).toEqual([big.id])
  // 4 previews and the 2 web-size copies.
  expect(uploads.filter(k => k.includes('/preview/'))).toHaveLength(4)
  expect(uploads.filter(k => k.includes('/web/'))).toHaveLength(2)

  // No watermark: new uploads go up without one, and it comes off the rest.
  uploads.length = 0
  await picker.selectOption('none')
  await expect.poll(() => dbValue('galleries', gallery.id, 'no_watermark')).toBe(true)
  expect(await dbValue('galleries', gallery.id, 'watermark_id')).toBeNull()
  await page.getByRole('button', { name: 'Remove from all 4 photos' }).click()
  await expect(page.getByText('Watermark removed from 4 photos')).toBeVisible({ timeout: 20000 })
  expect(await watermarkIds()).toEqual([null])
  expect(uploads).toHaveLength(6)

  // Settings shows it after a reload, and choosing a watermark again clears it.
  await page.reload()
  await page.getByRole('button', { name: 'Display' }).first().click()
  await expect(picker).toHaveValue('none', { timeout: 15000 })
  await picker.selectOption(wm.id)
  await expect.poll(() => dbValue('galleries', gallery.id, 'no_watermark')).toBe(false)
  await page.getByRole('button', { name: 'Only new uploads' }).click()
})

test('the watermark dialog on the gallery page can remove a watermark', async ({ page }) => {
  test.skip(!WORKER_URL, 'VITE_R2_WORKER_URL is not set')
  const { gallery, images } = await seedGallery()
  const uploads = await fakeImageServer(page)
  await page.goto(`/galleries/${gallery.id}`)
  await chooseFromMenu(page, page.getByRole('button', { name: 'Image menu' }).first(), 'image-menu-watermark')
  await page.getByTestId('watermark-select').selectOption('none')
  await page.getByRole('button', { name: 'Remove Watermark' }).click()
  await expect(page.getByText('Watermark removed from 1 image')).toBeVisible({ timeout: 20000 })
  expect(uploads).toEqual([images[0].preview_r2_key])
  expect(await dbValue('gallery_images', images[0].id, 'watermark_id')).toBeNull()
})

test('a gallery template can start a set with downloads off', async ({ page }) => {
  const name = `pw-dl template ${crypto.randomUUID().slice(0, 6)}`
  await page.goto('/account?tab=templates')
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: 'New', exact: true }).first().click()
  await page.getByPlaceholder('e.g. Wedding Delivery').fill(name)
  await page.getByPlaceholder('Set name').fill('Previews')
  await page.getByTestId('set-downloads-toggle').first().click()
  await expect(page.getByTestId('set-downloads-toggle').first()).toHaveText('View only')
  await page.getByRole('button', { name: 'Save Template' }).click()
  await expect.poll(async () => {
    const { data } = await sb().from('gallery_templates').select('sets, no_download_sets').eq('name', name).maybeSingle()
    return data && JSON.stringify([data.sets, data.no_download_sets])
  }, { timeout: 10000 }).toBe(JSON.stringify([['Previews'], ['Previews']]))
})
