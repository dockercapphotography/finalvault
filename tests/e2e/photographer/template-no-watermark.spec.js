import { photographerState, test, expect } from '../../fixtures/base.js'
import { sb, getPhotographerId } from '../../fixtures/invoices.js'

/**
 * v1.7.3 (sql/187): a gallery template can be set to "No watermark", and a
 * gallery made from it starts with watermarking off. Before, the template's
 * "No watermark" saved an empty watermark, which a gallery reads as "use my
 * account's default", so the gallery was still watermarked.
 */

test.use({ storageState: photographerState })

let pid

async function cleanup() {
  await sb().from('galleries').delete().eq('photographer_id', pid).like('title', 'pw-tnw %')
  await sb().from('gallery_templates').delete().eq('photographer_id', pid).like('name', 'pw-tnw %')
}

test.beforeAll(async () => { pid = await getPhotographerId(); await cleanup() })
test.afterAll(async () => { await cleanup() })

test('a gallery template can be saved with No watermark', async ({ page }) => {
  const name = `pw-tnw saved ${crypto.randomUUID().slice(0, 6)}`
  await page.goto('/account?tab=templates')
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: 'New', exact: true }).first().click()
  await page.getByPlaceholder('e.g. Wedding Delivery').fill(name)
  await page.getByPlaceholder('Set name').fill('Photos')
  const select = page.getByTestId('template-watermark')
  await expect(select.locator('option').first()).toHaveText('My default watermark')
  await select.selectOption({ label: 'No watermark' })
  await page.getByRole('button', { name: 'Save Template' }).click()
  await expect.poll(async () => {
    const { data } = await sb().from('gallery_templates').select('no_watermark, watermark_id').eq('name', name).maybeSingle()
    return data && JSON.stringify([data.no_watermark, data.watermark_id])
  }, { timeout: 10000 }).toBe(JSON.stringify([true, null]))

  // Opening it again shows the same choice.
  await page.reload()
  await page.waitForLoadState('networkidle')
  await page.getByText(name, { exact: true }).locator('xpath=ancestor::div[contains(@class, "px-5")][1]').getByTitle('Edit').click()
  await expect(page.getByTestId('template-watermark')).toHaveValue('none')
})

test('a gallery made from a No watermark template is created without a watermark', async ({ page }) => {
  const tag = crypto.randomUUID().slice(0, 6)
  const name = `pw-tnw tmpl ${tag}`
  const { error } = await sb().from('gallery_templates').insert({
    photographer_id: pid, name, sets: ['Photos'], no_watermark: true,
  })
  if (error) throw error

  await page.goto('/galleries/new')
  await page.getByText(name).first().click()
  await page.getByRole('button', { name: 'Use Template →' }).click()
  await page.getByPlaceholder('e.g. The Smith Wedding').fill(`pw-tnw gallery ${tag}`)
  await page.getByPlaceholder('e.g. Sarah & James', { exact: true }).fill('PW Client')
  await page.getByRole('button', { name: 'Next: Define Sets →' }).click()
  await page.getByRole('button', { name: 'Create Gallery' }).click()
  await expect(page).toHaveURL(/\/galleries\/[0-9a-f-]{36}/, { timeout: 10000 })

  const { data } = await sb().from('galleries').select('no_watermark, watermark_id').eq('title', `pw-tnw gallery ${tag}`).single()
  expect([data.no_watermark, data.watermark_id]).toEqual([true, null])
})
