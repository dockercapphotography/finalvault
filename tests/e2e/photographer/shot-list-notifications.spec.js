import { photographerState, test, expect } from '../../fixtures/base.js'
import { sb, getPhotographerId } from '../../fixtures/invoices.js'

/**
 * v1.7.0 step 7b (sql/141): shot list activity in the bell. Everything one
 * person does on a list makes ONE bell entry that updates in place, live,
 * and opens the session at its shot list. The bell setting hides it.
 *
 * Activity is written with the service key, so the database triggers make
 * the entries exactly as they do for real clients. Deleting the session
 * removes the batch before the every-minute push job could send anything.
 */

test.use({ storageState: photographerState })

let pid
const NAME = 'pw-shotlist notify'

async function cleanup() {
  await sb().from('sessions').delete().eq('photographer_id', pid).like('name', `${NAME}%`)
  await sb().from('pose_library_images').delete().eq('photographer_id', pid).like('title', 'pw-sl-notify-%')
  await sb().from('notifications').delete().eq('photographer_id', pid).eq('type', 'shot_list_activity').like('body', `Shot list · ${NAME}%`)
}

async function seed() {
  const tag = crypto.randomUUID().slice(0, 6)
  const { data: session, error } = await sb().from('sessions').insert({
    photographer_id: pid, name: `${NAME} ${tag}`, type: 'Portrait', mode: 'private', status: 'inquiry',
    submit_token: crypto.randomUUID().replace(/-/g, ''),
  }).select('id, name').single()
  if (error) throw error
  const poses = ['a', 'b'].map(n => ({
    id: crypto.randomUUID(), photographer_id: pid, title: `pw-sl-notify-${n}`,
    r2_key: `photographers/${pid}/poses/library/pw-${crypto.randomUUID()}.webp`, file_size: 1000, width: 40, height: 20,
  }))
  await sb().from('pose_library_images').insert(poses)
  const { data: list } = await sb().from('session_shot_lists').insert({ session_id: session.id }).select('id').single()
  const { data: items } = await sb().from('shot_list_items').insert(poses.map((p, n) => ({
    shot_list_id: list.id, source: 'library', library_image_id: p.id, sort_order: n,
  }))).select('id')
  const viewerName = `PWNotify${tag}`
  const { data: viewer } = await sb().from('shot_list_viewers').insert({
    shot_list_id: list.id, session_id: crypto.randomUUID().replace(/-/g, ''), display_name: viewerName, email: `pw-notify-${tag}@example.com`,
  }).select('id').single()
  return { session, list, items, viewer, viewerName }
}

function bellButton(page) {
  return page.locator('button[aria-label="Notifications"]:visible')
}

test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(cleanup)
test.afterEach(cleanup)

test('one bell entry per person that updates live and opens the shot list', async ({ page }) => {
  const { data: prefs } = await sb().from('bell_notification_preferences').select('*').eq('photographer_id', pid).maybeSingle()
  await sb().from('bell_notification_preferences').upsert({ photographer_id: pid, enabled: true, shot_list: true, updated_at: new Date().toISOString() }, { onConflict: 'photographer_id' })
  const { session, list, items, viewer, viewerName } = await seed()
  try {
    await page.goto('/sessions')
    await bellButton(page).click()
    await page.waitForTimeout(2000)

    await sb().from('shot_list_favorites').insert({ shot_list_id: list.id, item_id: items[0].id, viewer_id: viewer.id })
    await expect(page.getByText(`${viewerName} favorited 1 pose`, { exact: true })).toBeVisible({ timeout: 15000 })

    await sb().from('shot_list_comments').insert({ shot_list_id: list.id, item_id: items[1].id, viewer_id: viewer.id, body: 'pw notify comment' })
    const entry = page.getByText(`${viewerName} favorited 1 pose and left a comment`, { exact: true })
    await expect(entry).toBeVisible({ timeout: 15000 })
    await expect(page.getByText(`${viewerName} favorited 1 pose`, { exact: true })).toHaveCount(0)
    await expect(page.getByText(`Shot list · ${session.name}`)).toHaveCount(1)

    // The photographer's own reply changes nothing.
    await sb().from('shot_list_comments').insert({ shot_list_id: list.id, photographer_id: pid, body: 'pw notify reply' })
    const { count } = await sb().from('notifications').select('id', { count: 'exact', head: true })
      .eq('photographer_id', pid).eq('type', 'shot_list_activity').like('title', `${viewerName}%`)
    expect(count).toBe(1)

    await entry.click()
    await expect(page).toHaveURL(new RegExp(`/sessions/${session.id}#shot-list$`), { timeout: 10000 })
    await expect(page.getByTestId('shot-list-card')).toBeInViewport({ timeout: 10000 })
  } finally {
    await sb().from('bell_notification_preferences').delete().eq('photographer_id', pid)
    if (prefs) await sb().from('bell_notification_preferences').insert(prefs)
  }
})

test('with the bell Shot list activity setting off, it does not appear', async ({ page }) => {
  const { data: prefs } = await sb().from('bell_notification_preferences').select('*').eq('photographer_id', pid).maybeSingle()
  await sb().from('bell_notification_preferences').upsert({ photographer_id: pid, enabled: true, shot_list: false, updated_at: new Date().toISOString() }, { onConflict: 'photographer_id' })
  const { list, items, viewer, viewerName } = await seed()
  try {
    await page.goto('/sessions')
    await bellButton(page).click()
    await page.waitForTimeout(2000)
    await sb().from('shot_list_favorites').insert({ shot_list_id: list.id, item_id: items[0].id, viewer_id: viewer.id })
    await page.waitForTimeout(5000)
    await expect(page.getByText(`${viewerName} favorited 1 pose`)).toHaveCount(0)
  } finally {
    await sb().from('bell_notification_preferences').delete().eq('photographer_id', pid)
    if (prefs) await sb().from('bell_notification_preferences').insert(prefs)
  }
})
