import { test, expect } from '../../fixtures/base.js'
import { createClient } from '@supabase/supabase-js'

/**
 * v1.7.0 step 9 (sql/143): a client's shot list in the portal. It shows on
 * the session's page (the old /shot-lists link redirects there). A list
 * whose link is on shows with its pose count, note and access code; Open
 * goes to the shot list with the join form filled in; the sidebar dot and
 * "New" go away once the client has joined. Lists with the link off, and
 * other clients' lists, don't show.
 */

function sb() {
  return createClient(
    process.env.PLAYWRIGHT_SUPABASE_URL,
    process.env.PLAYWRIGHT_SUPABASE_SERVICE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

async function getPhotographerId() {
  const { data: { users } } = await sb().auth.admin.listUsers({ perPage: 1000 })
  const user = users.find(u => u.email === process.env.PLAYWRIGHT_TEST_EMAIL)
  if (!user) throw new Error('Test photographer not found')
  return user.id
}

let pid
const TAG = 'pw-shotlist portal'

async function cleanup() {
  await sb().from('sessions').delete().eq('photographer_id', pid).like('name', `${TAG}%`)
  await sb().from('pose_library_images').delete().eq('photographer_id', pid).like('title', 'pw-sl-portal-%')
  await sb().from('clients').delete().eq('photographer_id', pid).eq('first_name', 'PWPortal')
}

async function seed() {
  const uid = crypto.randomUUID().slice(0, 8)
  const { data: client, error } = await sb().from('clients').insert({
    photographer_id: pid, first_name: 'PWPortal', last_name: `Shot ${uid}`, email: `pw-portal-${uid}@example.com`,
    portal_token: crypto.randomUUID().replace(/-/g, ''), updated_at: new Date().toISOString(),
  }).select().single()
  if (error) throw error
  const session = async (name, extra = {}) => (await sb().from('sessions').insert({
    photographer_id: pid, client_id: client.id, name: `${TAG} ${name} ${uid}`, type: 'Portrait', mode: 'private', status: 'booked',
    submit_token: crypto.randomUUID().replace(/-/g, ''), ...extra,
  }).select('id, name').single()).data
  const on = await session('on', { session_date: '2027-03-01' })
  const off = await session('off')
  const pose = { id: crypto.randomUUID(), photographer_id: pid, title: `pw-sl-portal-${uid}`,
    r2_key: `photographers/${pid}/poses/library/pw-${crypto.randomUUID()}.webp`, file_size: 1000, width: 40, height: 20 }
  await sb().from('pose_library_images').insert(pose)
  const { data: list } = await sb().from('session_shot_lists').insert({
    session_id: on.id, intro_note: 'pw note for the portal', require_access_code: true, access_code: 'PWCODE1',
  }).select('id, share_token').single()
  await sb().from('shot_list_items').insert({ shot_list_id: list.id, source: 'library', library_image_id: pose.id })
  await sb().from('session_shot_lists').insert({ session_id: off.id, is_active: false })
  return { client, on, off, list }
}

test.use({ contextOptions: { storageState: undefined } })
test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(cleanup)
test.afterEach(cleanup)

test('the client sees their shot list, opens it with the form filled in, and the dot clears once joined', async ({ page }) => {
  const { client, on, off, list } = await seed()
  await page.goto(`/client/${client.portal_token}/shot-lists`)

  const cards = page.getByTestId('portal-shot-list')
  await expect(cards).toHaveCount(1, { timeout: 15000 })
  const card = cards.first()
  // The old Shot lists link lands on the session's page, which shows the list.
  await expect(page).toHaveURL(new RegExp(`/client/${client.portal_token}/sessions/${on.id}`))
  await expect(page.getByTestId('portal-session')).toContainText(on.name)
  await expect(card).toContainText('1 pose')
  await expect(card).toContainText('pw note for the portal')
  await expect(card).toContainText('New')
  await expect(card.getByTestId('portal-shot-list-code')).toContainText('PWCODE1')
  await expect(page.getByText(off.name)).toHaveCount(0)

  const open = card.getByRole('link', { name: /Pick your poses/ })
  const href = await open.getAttribute('href')
  expect(href).toContain(`/poses/${list.share_token}?`)
  await page.goto(href)
  const codeForm = page.getByTestId('shot-list-code')
  await codeForm.getByLabel('Access code').fill('PWCODE1')
  await codeForm.getByRole('button', { name: 'Continue' }).click()
  const form = page.getByTestId('shot-list-join')
  await expect(form).toBeVisible({ timeout: 15000 })
  await expect(form.getByLabel('Your name')).toHaveValue(`PWPortal ${client.last_name}`)
  await expect(form.getByLabel('Email')).toHaveValue(client.email)
  await form.getByRole('button', { name: 'See the shot list' }).click()
  await expect(page.getByTestId('client-pose').first()).toBeVisible({ timeout: 15000 })

  await page.goto(`/client/${client.portal_token}/shot-lists`)
  await expect(page.getByTestId('portal-shot-list').first()).toContainText('Open shot list', { timeout: 15000 })
  await expect(page.getByTestId('portal-shot-list').first()).not.toContainText('New')
  await expect(page.getByTestId('portal-shot-list').first()).toContainText('1 pose · 0 picked · 0 comments')
  await expect(page.getByTestId('portal-shot-list-progress')).toBeVisible()
  await expect(page.getByTestId('portal-shot-list-poses').getByTestId('portal-shot-list-pose')).toHaveCount(1)
})
