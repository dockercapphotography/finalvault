import { test, expect } from '../../fixtures/base.js'
import {
  sb, getPhotographerId, portalCleanup, createPortalClient, createPortalSession, createPortalShotList, joinPortalShotList,
} from '../../fixtures/portal.js'
import { seedLockedFolder, cleanupLocks } from '../../fixtures/poseLock.js'

/**
 * v1.7.2 portal refresh: the Sessions list, the Session page and the shot
 * list card on it.
 *
 * Sessions list: one row per session (date tile, name, date and time, address,
 * shot list line, status chip, open items), All / Upcoming / Delivered / Past
 * pills with counts, search, empty states. A session the photographer hasn't
 * booked yet (an inquiry) shows as Pending.
 *
 * Session page: header with date, time and a map link on the address, a
 * "Getting ready" card, Paperwork, Photos and the shot list card.
 *
 * Shot list card: laid out like the photographer's card. Header (title,
 * status, summary, access code, action), progress bar, Poses / Picked tabs,
 * poses grouped by the photographer's sections with pose name and note,
 * hearts on the client's picks and comment counts, and a locked state
 * for a list whose code the photographer keeps.
 */

test.use({ contextOptions: { storageState: undefined } })

let pid
test.beforeAll(async () => { pid = await getPhotographerId() })
test.beforeEach(async () => { await portalCleanup(pid) })
test.afterEach(async () => { await portalCleanup(pid) })

async function ready(page) {
  await expect(page.locator('.animate-spin')).not.toBeAttached({ timeout: 15000 })
}

// A client with five sessions, one of each kind, and a shot list on the engagement.
async function seedSessions() {
  const client = await createPortalClient(pid)
  const engagement = await createPortalSession(pid, client.id, 'Engagement', {
    session_date: '2027-03-01', start_time: '10:00', end_time: '11:00', location: '123 Main St, Columbus, OH',
  })
  const undated = await createPortalSession(pid, client.id, 'Undated')
  const delivered = await createPortalSession(pid, client.id, 'Delivered', { session_date: '2026-05-01', status: 'delivered' })
  const old = await createPortalSession(pid, client.id, 'Old', { session_date: '2025-05-10', status: 'completed' })
  const inquiry = await createPortalSession(pid, client.id, 'Inquiry', { session_date: '2027-04-01', status: 'inquiry' })
  const sl = await createPortalShotList(pid, engagement.id, {
    poses: [{ title: 'Lean' }, { title: 'Dip' }, { title: 'Twirl' }],
  })
  await joinPortalShotList(sl.list.id, client, { picks: [sl.items[0].id] })
  return { client, engagement, undated, delivered, old, inquiry, sl }
}

test.describe('Client portal: Sessions list', () => {
  test('one row per session with date, time, address, shot list line and a status chip', async ({ page }) => {
    const s = await seedSessions()
    await page.goto(`/client/${s.client.portal_token}/sessions`)
    await ready(page)

    await expect(page.getByTestId('portal-sessions')).toBeVisible()
    const rows = page.getByTestId('sessions-row')
    await expect(rows).toHaveCount(5)

    const row = rows.filter({ hasText: s.engagement.name })
    await expect(row).toContainText('Booked')
    await expect(row.getByTestId('sessions-row-when')).toContainText(/Mar 1/)
    await expect(row.getByTestId('sessions-row-when')).toContainText('10:00 AM to 11:00 AM')
    await expect(row.getByTestId('sessions-row-place')).toContainText('123 Main St, Columbus, OH')
    await expect(row.getByTestId('sessions-row-shotlist')).toContainText('Shot list: 1 of 3 picked')

    await expect(rows.filter({ hasText: s.undated.name }).getByTestId('sessions-row-when')).toContainText('No date yet')
    await expect(rows.filter({ hasText: s.undated.name }).getByTestId('sessions-row-place')).toHaveCount(0)
    await expect(rows.filter({ hasText: s.undated.name }).getByTestId('sessions-row-shotlist')).toHaveCount(0)
    await expect(rows.filter({ hasText: s.delivered.name })).toContainText('Delivered')
    await expect(rows.filter({ hasText: s.old.name })).toContainText('Past')
    await expect(rows.filter({ hasText: s.inquiry.name })).toContainText('Pending')
  })

  test('the filter pills carry counts and narrow the list', async ({ page }) => {
    const s = await seedSessions()
    await page.goto(`/client/${s.client.portal_token}/sessions`)
    await ready(page)

    // Pending inquiries and undated sessions count as upcoming.
    await expect(page.getByTestId('sessions-filter-all')).toContainText('5')
    await expect(page.getByTestId('sessions-filter-upcoming')).toContainText('3')
    await expect(page.getByTestId('sessions-filter-delivered')).toContainText('1')
    await expect(page.getByTestId('sessions-filter-past')).toContainText('1')

    await page.getByTestId('sessions-filter-upcoming').click()
    await expect(page.getByTestId('sessions-row')).toHaveCount(3)
    await expect(page.getByTestId('sessions-filter-upcoming')).toHaveAttribute('aria-selected', 'true')
    await page.getByTestId('sessions-filter-delivered').click()
    await expect(page.getByTestId('sessions-row')).toHaveCount(1)
    await expect(page.getByTestId('sessions-row')).toContainText(s.delivered.name)
    await page.getByTestId('sessions-filter-past').click()
    await expect(page.getByTestId('sessions-row')).toHaveCount(1)
    await expect(page.getByTestId('sessions-row')).toContainText(s.old.name)
    await page.getByTestId('sessions-filter-all').click()
    await expect(page.getByTestId('sessions-row')).toHaveCount(5)
  })

  test('search finds a session by name and says so when nothing matches', async ({ page }) => {
    const s = await seedSessions()
    await page.goto(`/client/${s.client.portal_token}/sessions`)
    await ready(page)

    await page.getByTestId('sessions-search').fill('Engagement')
    await expect(page.getByTestId('sessions-row')).toHaveCount(1)
    await expect(page.getByTestId('sessions-row')).toContainText(s.engagement.name)

    await page.getByTestId('sessions-search').fill('zzz no such session')
    await expect(page.getByTestId('sessions-row')).toHaveCount(0)
    await expect(page.getByTestId('sessions-empty')).toContainText('No sessions match.')

    await page.getByTestId('sessions-search').fill('')
    await expect(page.getByTestId('sessions-row')).toHaveCount(5)
  })

  test('a client with no sessions sees "No sessions yet."', async ({ page }) => {
    const client = await createPortalClient(pid)
    await page.goto(`/client/${client.portal_token}/sessions`)
    await ready(page)
    await expect(page.getByTestId('sessions-empty')).toContainText('No sessions yet.')
    await expect(page.getByTestId('sessions-row')).toHaveCount(0)
  })

  test("a row opens its session and another client's sessions never show", async ({ page }) => {
    const s = await seedSessions()
    const other = await createPortalClient(pid)
    const theirs = await createPortalSession(pid, other.id, 'Theirs', { session_date: '2027-05-05' })
    await page.goto(`/client/${s.client.portal_token}/sessions`)
    await ready(page)
    await expect(page.getByText(theirs.name)).toHaveCount(0)

    await page.getByTestId('sessions-row').filter({ hasText: s.engagement.name }).click()
    await expect(page).toHaveURL(`/client/${s.client.portal_token}/sessions/${s.engagement.id}`)
    await expect(page.getByTestId('portal-session')).toContainText(s.engagement.name)

    // The other client's session is not found on this portal.
    await page.goto(`/client/${s.client.portal_token}/sessions/${theirs.id}`)
    await expect(page.getByTestId('session-not-found')).toContainText('Session not found')
    await page.getByRole('link', { name: 'Back to sessions' }).click()
    await expect(page).toHaveURL(`/client/${s.client.portal_token}/sessions`)
  })
})

test.describe('Client portal: Session page', () => {
  test('header shows the status, date, time and an address that links to a map', async ({ page }) => {
    const s = await seedSessions()
    await page.goto(`/client/${s.client.portal_token}/sessions/${s.engagement.id}`)
    await ready(page)

    const root = page.getByTestId('portal-session')
    await expect(root.getByRole('heading', { name: s.engagement.name })).toBeVisible()
    await expect(root).toContainText('Booked')
    await expect(page.getByTestId('session-when-line')).toContainText(/Mar 1/)
    await expect(page.getByTestId('session-when-line')).toContainText('10:00 AM to 11:00 AM')
    const place = page.getByTestId('session-place-link')
    await expect(place).toHaveText('123 Main St, Columbus, OH')
    await expect(place).toHaveAttribute('href', /google\.com\/maps.*123%20Main%20St/)
    await expect(place).toHaveAttribute('target', '_blank')

    await page.getByRole('link', { name: /All sessions/ }).click()
    await expect(page).toHaveURL(`/client/${s.client.portal_token}/sessions`)
  })

  test('a pending inquiry says it is waiting for the photographer', async ({ page }) => {
    const s = await seedSessions()
    await page.goto(`/client/${s.client.portal_token}/sessions/${s.inquiry.id}`)
    await ready(page)
    await expect(page.getByTestId('portal-session')).toContainText('Pending')
    await expect(page.getByTestId('portal-session')).toContainText('Waiting for your photographer to confirm this one.')
  })

  test('a session with no address shows no map link', async ({ page }) => {
    const s = await seedSessions()
    await page.goto(`/client/${s.client.portal_token}/sessions/${s.undated.id}`)
    await ready(page)
    await expect(page.getByTestId('session-when-line')).toContainText('No date yet')
    await expect(page.getByTestId('session-place-link')).toHaveCount(0)
  })

  test('"Getting ready" counts what is done and lists what is left, Paperwork shows the agreement', async ({ page }) => {
    const s = await seedSessions()
    const { data: contract, error } = await sb().from('contracts').insert({
      photographer_id: pid, client_id: s.client.id, session_id: s.engagement.id, title: 'PW session agreement', body: 'Body',
      body_hash: 'abc', status: 'sent', sign_token: crypto.randomUUID().replace(/-/g, ''), sent_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    }).select().single()
    if (error) throw new Error(error.message)

    await page.goto(`/client/${s.client.portal_token}/sessions/${s.engagement.id}`)
    await ready(page)

    // Two things on this session: the agreement (not signed) and the shot list (joined).
    const progress = page.getByTestId('session-progress')
    await expect(progress).toContainText('Getting ready')
    await expect(progress).toContainText('1 of 2 done')
    await expect(page.getByTestId('session-todo-contract')).toContainText('Sign your agreement')
    await expect(page.getByTestId('session-todo-contract')).toContainText('PW session agreement')
    await expect(page.getByTestId('session-todo-shotlist')).toHaveCount(0)

    const paperwork = page.getByTestId('session-paperwork')
    await expect(paperwork).toContainText('PW session agreement')
    await expect(paperwork).toContainText('Needs signature')
    await expect(paperwork.getByRole('link', { name: 'Sign' })).toHaveAttribute('href', `/client/${s.client.portal_token}/contracts/${contract.id}`)
  })

  test('a session with nothing to do has no Getting ready or Paperwork card', async ({ page }) => {
    const s = await seedSessions()
    await page.goto(`/client/${s.client.portal_token}/sessions/${s.old.id}`)
    await ready(page)
    await expect(page.getByTestId('portal-session')).toBeVisible()
    await expect(page.getByTestId('session-progress')).toHaveCount(0)
    await expect(page.getByTestId('session-paperwork')).toHaveCount(0)
    await expect(page.getByTestId('session-shotlist')).toHaveCount(0)
  })
})

test.describe('Client portal: shot list card on the Session page', () => {
  test('header, summary, progress bar and the pose tiles', async ({ page }) => {
    const s = await seedSessions()
    await page.goto(`/client/${s.client.portal_token}/sessions/${s.engagement.id}`)
    await ready(page)

    const card = page.getByTestId('portal-shot-list')
    await expect(card).toBeVisible()
    await expect(card.getByRole('heading', { name: 'Shot list' })).toBeVisible()
    await expect(card).toContainText('Open')
    await expect(card).toContainText('3 poses \u00b7 1 picked \u00b7 0 comments')
    await expect(card.getByRole('link', { name: 'Open shot list' })).toHaveAttribute('href', new RegExp(`/poses/${s.sl.list.share_token}\\?`))
    await expect(page.getByTestId('portal-shot-list-progress')).toHaveAttribute('aria-valuenow', '33')

    const tiles = page.getByTestId('portal-shot-list-poses').getByTestId('portal-shot-list-pose')
    await expect(tiles).toHaveCount(3)
    await expect(tiles.filter({ hasText: 'Lean' })).toHaveCount(1)
    await expect(page.getByTestId('portal-shot-list-pose-picked')).toHaveCount(1)
    await expect(tiles.filter({ hasText: 'Lean' }).getByTestId('portal-shot-list-pose-picked')).toHaveCount(1)
  })

  test('a list that has not been opened says New and asks the client to pick poses', async ({ page }) => {
    const client = await createPortalClient(pid)
    const session = await createPortalSession(pid, client.id, 'Fresh', { session_date: '2027-06-01' })
    const sl = await createPortalShotList(pid, session.id, { poses: [{ title: 'One' }] })
    await page.goto(`/client/${client.portal_token}/sessions/${session.id}`)
    await ready(page)

    const card = page.getByTestId('portal-shot-list')
    await expect(card).toContainText('New')
    await expect(card).toContainText('1 pose')
    await expect(card.getByRole('link', { name: 'Pick your poses' })).toHaveAttribute('href', new RegExp(`/poses/${sl.list.share_token}\\?`))
    // Not joined yet: no progress bar and no Poses / Picked tabs.
    await expect(page.getByTestId('portal-shot-list-progress')).toHaveCount(0)
    await expect(page.getByTestId('portal-shot-list-tab-poses')).toHaveCount(0)
    // The Getting ready card asks them to join.
    await expect(page.getByTestId('session-todo-shotlist')).toContainText('Join your shot list')
  })

  test('poses are grouped by the photographer\'s sections, with names and notes', async ({ page }) => {
    const client = await createPortalClient(pid)
    const session = await createPortalSession(pid, client.id, 'Sections', { session_date: '2027-06-02' })
    const sl = await createPortalShotList(pid, session.id, {
      sections: ['Portraits', 'Details'],
      poses: [
        { title: 'Lean', note: 'By the window' },
        { title: 'Dip', section: 'Portraits' },
        { title: 'Rings', section: 'Details', note: 'Close up on the hands' },
        { title: 'Bouquet', section: 'Details' },
      ],
    })
    await joinPortalShotList(sl.list.id, client)
    await page.goto(`/client/${client.portal_token}/sessions/${session.id}`)
    await ready(page)

    const grid = page.getByTestId('portal-shot-list-poses')
    await expect(grid.getByTestId('portal-shot-list-pose')).toHaveCount(4)
    await expect(grid).toContainText('Portraits')
    await expect(grid).toContainText('Details')
    // Poses with no section come first, then each section in the photographer's order.
    const text = await grid.innerText()
    expect(text.indexOf('Lean')).toBeLessThan(text.indexOf('Portraits'))
    expect(text.indexOf('Portraits')).toBeLessThan(text.indexOf('Details'))
    expect(text.indexOf('Dip')).toBeGreaterThan(text.indexOf('Portraits'))
    expect(text.indexOf('Rings')).toBeGreaterThan(text.indexOf('Details'))

    const notes = page.getByTestId('portal-shot-list-pose-note')
    await expect(notes).toHaveCount(2)
    await expect(notes.first()).toHaveText('By the window')
    await expect(page.getByTestId('portal-shot-list-pose').filter({ hasText: 'Rings' })).toContainText('Close up on the hands')
  })

  test('comments show as a count on the pose, and deleted ones do not', async ({ page }) => {
    const client = await createPortalClient(pid)
    const session = await createPortalSession(pid, client.id, 'Comments', { session_date: '2027-06-03' })
    const sl = await createPortalShotList(pid, session.id, { poses: [{ title: 'Lean' }, { title: 'Dip' }] })
    await joinPortalShotList(sl.list.id, client, {
      picks: [sl.items[1].id],
      comments: [{ itemId: sl.items[0].id, body: 'love this' }, { itemId: sl.items[0].id, body: 'maybe outdoors?' }, { itemId: sl.items[1].id, body: 'gone' }],
    })
    await sb().from('shot_list_comments').update({ deleted_at: new Date().toISOString() }).eq('shot_list_id', sl.list.id).eq('body', 'gone')
    await page.goto(`/client/${client.portal_token}/sessions/${session.id}`)
    await ready(page)

    const counts = page.getByTestId('portal-shot-list-pose-comments')
    await expect(counts).toHaveCount(1)
    await expect(counts).toContainText('2')
    await expect(page.getByTestId('portal-shot-list')).toContainText('2 poses \u00b7 1 picked')
    await expect(page.getByTestId('portal-shot-list-pose').filter({ hasText: 'Dip' }).getByTestId('portal-shot-list-pose-comments')).toHaveCount(0)
  })

  test('the Poses and Picked tabs switch between every pose and the client\'s picks', async ({ page }) => {
    const client = await createPortalClient(pid)
    const session = await createPortalSession(pid, client.id, 'Tabs', { session_date: '2027-06-04' })
    const sl = await createPortalShotList(pid, session.id, { poses: [{ title: 'A' }, { title: 'B' }, { title: 'C' }, { title: 'D' }] })
    await joinPortalShotList(sl.list.id, client, { picks: [sl.items[0].id, sl.items[2].id] })
    await page.goto(`/client/${client.portal_token}/sessions/${session.id}`)
    await ready(page)

    const poses = page.getByTestId('portal-shot-list-tab-poses')
    const picked = page.getByTestId('portal-shot-list-tab-picked')
    await expect(poses).toHaveAttribute('aria-selected', 'true')
    await expect(poses).toContainText('4')
    await expect(picked).toContainText('2')
    await expect(page.getByTestId('portal-shot-list-pose')).toHaveCount(4)

    await picked.click()
    await expect(picked).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByTestId('portal-shot-list-pose')).toHaveCount(2)
    await expect(page.getByTestId('portal-shot-list-pose-picked')).toHaveCount(2)

    await poses.click()
    await expect(page.getByTestId('portal-shot-list-pose')).toHaveCount(4)
  })

  test('the Picked tab says so when nothing is picked yet', async ({ page }) => {
    const client = await createPortalClient(pid)
    const session = await createPortalSession(pid, client.id, 'NoPicks', { session_date: '2027-06-05' })
    const sl = await createPortalShotList(pid, session.id, { poses: [{ title: 'A' }] })
    await joinPortalShotList(sl.list.id, client)
    await page.goto(`/client/${client.portal_token}/sessions/${session.id}`)
    await ready(page)

    await page.getByTestId('portal-shot-list-tab-picked').click()
    await expect(page.getByTestId('portal-shot-list-pose')).toHaveCount(0)
    await expect(page.getByTestId('portal-shot-list')).toContainText('Nothing picked yet')
  })

  test('a locked list shows View only and the access code can be copied', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {})
    const client = await createPortalClient(pid)
    const session = await createPortalSession(pid, client.id, 'Locked', { session_date: '2027-06-06' })
    const sl = await createPortalShotList(pid, session.id, {
      poses: [{ title: 'A' }], list: { is_locked: true, require_access_code: true, access_code: 'PWLOCK1' },
    })
    await joinPortalShotList(sl.list.id, client)
    await page.goto(`/client/${client.portal_token}/sessions/${session.id}`)
    await ready(page)

    const card = page.getByTestId('portal-shot-list')
    await expect(card).toContainText('View only')
    const code = page.getByTestId('portal-shot-list-code')
    await expect(code).toContainText('PWLOCK1')
    await code.click()
    await expect(code).toContainText('PWLOCK1')
  })

  test('a list with locked poses hides them until the client opens it, and never shows the code', async ({ page }) => {
    const client = await createPortalClient(pid)
    const session = await createPortalSession(pid, client.id, 'Gated', { session_date: '2027-06-07' })
    const locked = await seedLockedFolder(pid, { names: ['a'] })
    const { data: list, error } = await sb().from('session_shot_lists')
      .insert({ session_id: session.id, require_access_code: true, access_code: 'PWGATE1' }).select('id, share_token').single()
    if (error) throw new Error(error.message)
    await sb().from('shot_list_items').insert({ shot_list_id: list.id, source: 'library', library_image_id: locked.poses.a.id, sort_order: 0 })

    try {
      await page.goto(`/client/${client.portal_token}/sessions/${session.id}`)
      await ready(page)
      const card = page.getByTestId('portal-shot-list')
      await expect(card).toContainText('Locked')
      await expect(page.getByTestId('portal-shot-list-code-withheld')).toContainText('Enter the code from your photographer')
      await expect(page.getByTestId('portal-shot-list-code')).toHaveCount(0)
      await expect(page.getByTestId('portal-shot-list-unlock')).toBeVisible()
      await expect(page.getByTestId('portal-shot-list-poses')).toHaveCount(0)
      await expect(page.getByTestId('portal-shot-list-progress')).toHaveCount(0)
      await expect(page.locator('body')).not.toContainText('PWGATE1')

      // The Sessions list says locked too.
      await page.goto(`/client/${client.portal_token}/sessions`)
      await ready(page)
      await expect(page.getByTestId('sessions-row-shotlist')).toContainText('Shot list: locked')

      // Once the client has opened the list with the code, the poses show.
      await joinPortalShotList(list.id, client)
      await page.goto(`/client/${client.portal_token}/sessions/${session.id}`)
      await ready(page)
      await expect(page.getByTestId('portal-shot-list-unlock')).toHaveCount(0)
      await expect(page.getByTestId('portal-shot-list-poses').getByTestId('portal-shot-list-pose')).toHaveCount(1)
    } finally {
      await cleanupLocks(pid)
    }
  })

  test('on a phone the card stacks and the poses show three across', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const s = await seedSessions()
    await page.goto(`/client/${s.client.portal_token}/sessions/${s.engagement.id}`)
    await ready(page)

    const tiles = page.getByTestId('portal-shot-list-pose')
    await expect(tiles).toHaveCount(3)
    const boxes = await Promise.all([0, 1, 2].map(i => tiles.nth(i).boundingBox()))
    expect(Math.abs(boxes[0].y - boxes[1].y)).toBeLessThan(2)
    expect(Math.abs(boxes[1].y - boxes[2].y)).toBeLessThan(2)
    // No sideways scrolling.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(1)
  })

  test('on a computer the poses show four across', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    const client = await createPortalClient(pid)
    const session = await createPortalSession(pid, client.id, 'Wide', { session_date: '2027-06-08' })
    const sl = await createPortalShotList(pid, session.id, { poses: ['A', 'B', 'C', 'D', 'E'].map(title => ({ title })) })
    await joinPortalShotList(sl.list.id, client)
    await page.goto(`/client/${client.portal_token}/sessions/${session.id}`)
    await ready(page)

    const tiles = page.getByTestId('portal-shot-list-pose')
    const boxes = await Promise.all([0, 1, 2, 3, 4].map(i => tiles.nth(i).boundingBox()))
    expect(Math.abs(boxes[0].y - boxes[3].y)).toBeLessThan(2)
    expect(boxes[4].y).toBeGreaterThan(boxes[0].y + 20)
  })
})
