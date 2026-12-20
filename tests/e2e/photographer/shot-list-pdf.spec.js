import fs from 'node:fs'
import { photographerState, test, expect } from '../../fixtures/base.js'
import { sb, getPhotographerId } from '../../fixtures/invoices.js'

/**
 * v1.7.0 step 10: Download PDF on the Shot List card. The PDF is made in
 * the browser (jsPDF), so the test downloads it and reads its text: the
 * poses in order, the photographer's note, who favorited each pose, and an
 * approved client photo under "From clients". "Favorites only" keeps just
 * the favorited poses. Both menus (the classic card and the New UI) have
 * the item. Previews are answered with a tiny PNG.
 */

test.use({ storageState: photographerState, serviceWorkers: 'block', acceptDownloads: true })

let pid
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAUCAIAAABwJOjsAAAAKElEQVR4nGP4z8BANqJA639KtI5aPGrxqMWjFo9aPGrxqMWjFg8xiwFg7R0O36r+MwAAAABJRU5ErkJggg==', 'base64')
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }

async function cleanup() {
  await sb().from('sessions').delete().eq('photographer_id', pid).like('name', 'pw-shotlist-pdf%')
  await sb().from('notifications').delete().eq('photographer_id', pid).eq('type', 'shot_list_activity').like('body', 'Shot list · pw-shotlist-pdf%')
  await sb().from('pose_library_images').delete().eq('photographer_id', pid).like('title', 'pw-sl-pdf-%')
}

async function seed() {
  const { data: session, error } = await sb().from('sessions').insert({
    photographer_id: pid, name: `pw-shotlist-pdf ${crypto.randomUUID().slice(0, 6)}`, type: 'Portrait', mode: 'private', status: 'inquiry',
    submit_token: crypto.randomUUID().replace(/-/g, ''),
  }).select('id, name').single()
  if (error) throw error
  const poses = ['a', 'b', 'c'].map(n => ({
    id: crypto.randomUUID(), photographer_id: pid, title: `pw-sl-pdf-${n}`,
    r2_key: `photographers/${pid}/poses/library/pw-${crypto.randomUUID()}.webp`, file_size: 1000, width: 40, height: 20,
  }))
  const { error: posesError } = await sb().from('pose_library_images').insert(poses)
  if (posesError) throw posesError
  const { data: list, error: listError } = await sb().from('session_shot_lists').insert({ session_id: session.id }).select('id').single()
  if (listError) throw listError
  const { error: itemsError } = await sb().from('shot_list_items').insert(poses.map((p, n) => ({
    shot_list_id: list.id, source: 'library', library_image_id: p.id, sort_order: n,
  })))
  if (itemsError) throw itemsError
  const { data: items, error: readError } = await sb().from('shot_list_items')
    .select('id').eq('shot_list_id', list.id).order('sort_order')
  if (readError) throw readError
  const { error: noteError } = await sb().from('shot_list_items').update({ note: 'pw note near the water' }).eq('id', items[1].id)
  if (noteError) throw noteError
  const { data: viewer, error: viewerError } = await sb().from('shot_list_viewers').insert({
    shot_list_id: list.id, session_id: crypto.randomUUID().replace(/-/g, ''), display_name: 'PWPdfViewer', email: 'pw-pdf@example.com',
  }).select('id').single()
  if (viewerError) throw viewerError
  const { error: favError } = await sb().from('shot_list_favorites').insert({ shot_list_id: list.id, item_id: items[2].id, viewer_id: viewer.id })
  if (favError) throw favError
  const { error: clientError } = await sb().from('shot_list_items').insert({
    shot_list_id: list.id, source: 'client', status: 'approved', sort_order: 10, uploaded_by_viewer_id: viewer.id,
    r2_key: `photographers/${pid}/poses/lists/${list.id}/pw-${crypto.randomUUID()}.webp`, width: 40, height: 20,
  })
  if (clientError) throw clientError
  return session
}

async function openCard(page, session) {
  await page.route('**/preview/**', route => route.fulfill({ status: 200, contentType: 'image/png', headers: CORS, body: PNG }))
  await page.goto(`/sessions/${session.id}`)
  const card = page.getByTestId('shot-list-card')
  await expect(card).toBeVisible({ timeout: 15000 })
  await page.waitForLoadState('networkidle').catch(() => {})
  await card.scrollIntoViewIfNeeded()
  return card
}

async function chooseFromMenu(page, trigger, itemName) {
  await expect(async () => {
    if (!(await page.getByRole('button', { name: itemName, exact: true }).first().isVisible())) await trigger.click()
    await page.getByRole('button', { name: itemName, exact: true }).first().click({ timeout: 2000 })
  }).toPass({ timeout: 15000 })
}

// Download from the open dialog; returns the file name and the PDF's text.
async function download(page) {
  const dialog = page.getByTestId('shot-list-pdf')
  const [file] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    dialog.getByRole('button', { name: 'Download PDF' }).click(),
  ])
  const text = fs.readFileSync(await file.path()).toString('latin1')
  return { name: file.suggestedFilename(), text }
}

test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(cleanup)
test.afterEach(cleanup)

test('Download PDF: every pose, notes, favorites and client photos', async ({ page }) => {
  const session = await seed()
  const card = await openCard(page, session)
  await chooseFromMenu(page, card.getByRole('button', { name: 'Shot list actions' }), 'Download PDF')
  await expect(page.getByTestId('shot-list-pdf')).toContainText('Just the 1 pose someone favorited (of 4).')

  const { name, text } = await download(page)
  expect(name).toBe(`Shot list - ${session.name}.pdf`)
  expect(text.startsWith('%PDF')).toBe(true)
  expect(text).toContain(`(Shot list - ${session.name}) Tj`)
  expect(text).toContain('4 poses')
  const order = ['(pw-sl-pdf-a) Tj', '(pw-sl-pdf-b) Tj', '(pw-sl-pdf-c) Tj', '(From clients) Tj']
  const at = order.map(s => text.indexOf(s))
  expect(at.every(i => i > 0)).toBe(true)
  expect([...at].sort((x, y) => x - y)).toEqual(at)
  expect(text).toContain('(pw note near the water) Tj')
  expect(text).toContain('(Favorited by PWPdfViewer) Tj')
  expect(text).toContain('(Added by PWPdfViewer) Tj')
  expect(text).toContain('/Subtype /Image')
  await expect(page.getByTestId('shot-list-pdf')).toBeHidden()
})

test('Download PDF from the New UI menu, favorites only', async ({ page }) => {
  const session = await seed()
  await page.addInitScript(() => localStorage.setItem('fv-new-ui', '1'))
  const card = await openCard(page, session)
  await chooseFromMenu(page, card.getByRole('button', { name: 'Shot list actions' }), 'Download PDF')
  await page.getByTestId('shot-list-pdf-favorites').check({ force: true })

  const { name, text } = await download(page)
  expect(name).toBe(`Shot list - ${session.name} (favorites).pdf`)
  expect(text).toContain('Favorites only')
  expect(text).toContain('(pw-sl-pdf-c) Tj')
  expect(text).not.toContain('(pw-sl-pdf-a) Tj')
  expect(text).not.toContain('(pw-sl-pdf-b) Tj')
  expect(text).not.toContain('(From clients) Tj')
})
