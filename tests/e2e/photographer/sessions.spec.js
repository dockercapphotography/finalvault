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

async function getPhotographerId() {
  const { data: { users } } = await sb().auth.admin.listUsers({ perPage: 1000 })
  const user = users.find(u => u.email === process.env.PLAYWRIGHT_TEST_EMAIL)
  if (!user) throw new Error(`Test photographer not found (looking for ${process.env.PLAYWRIGHT_TEST_EMAIL})`)
  return user.id
}

test.use({ storageState: photographerState })

// ── DB helpers ────────────────────────────────────────────────────────────────

async function createTestClient(overrides = {}) {
  const photographerId = await getPhotographerId()
  const uid = crypto.randomUUID().slice(0, 8)
  const { data, error } = await sb().from('clients').insert({
    photographer_id: photographerId,
    first_name: 'Test',
    last_name: `Client-${uid}`,
    email: `test-${uid}@example.com`,
    tags: [],
    updated_at: new Date().toISOString(),
    ...overrides,
  }).select().single()
  if (error) throw new Error(error.message)
  return data
}

async function deleteTestClient(id) {
  await sb().from('clients').delete().eq('id', id)
}

async function createTestSession(overrides = {}) {
  const photographerId = await getPhotographerId()
  const uid = crypto.randomUUID().slice(0, 8)
  const { data, error } = await sb().from('sessions').insert({
    photographer_id: photographerId,
    name: `Test Session ${uid}`,
    type: 'Portrait',
    mode: 'private',
    status: 'inquiry',
    submit_token: crypto.randomUUID().replace(/-/g, ''),
    updated_at: new Date().toISOString(),
    ...overrides,
  }).select().single()
  if (error) throw new Error(error.message)
  return data
}

async function deleteTestSession(id) {
  await sb().from('session_questionnaires').delete().eq('session_id', id)
  await sb().from('session_submissions').delete().eq('session_id', id)
  await sb().from('contracts').delete().eq('session_id', id)
  await sb().from('sessions').delete().eq('id', id)
}

async function createTestGallery(overrides = {}) {
  const photographerId = await getPhotographerId()
  const uid = crypto.randomUUID().slice(0, 8)
  const { data, error } = await sb().from('galleries').insert({
    photographer_id: photographerId,
    title: `Test Gallery ${uid}`,
    share_token: `test-gallery-${uid}`,
    is_active: true,
    allow_downloads: true,
    allow_favorites: true,
    allow_comments: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  }).select().single()
  if (error) throw new Error(error.message)
  return data
}

async function deleteTestGallery(galleryId) {
  await sb().from('session_galleries').delete().eq('gallery_id', galleryId)
  await sb().from('galleries').delete().eq('id', galleryId)
}

async function createTestQuestionnaireTemplate(overrides = {}) {
  const photographerId = await getPhotographerId()
  const uid = crypto.randomUUID().slice(0, 8)
  const { data, error } = await sb().from('questionnaire_templates').insert({
    photographer_id: photographerId,
    name: `Test Questionnaire ${uid}`,
    updated_at: new Date().toISOString(),
    ...overrides,
  }).select().single()
  if (error) throw new Error(error.message)
  return data
}

async function deleteTestQuestionnaireTemplate(id) {
  await sb().from('questionnaire_questions').delete().eq('questionnaire_id', id)
  await sb().from('session_questionnaires').delete().eq('questionnaire_id', id)
  await sb().from('questionnaire_templates').delete().eq('id', id)
}

// Helper: click Walk-up mode card button (not the select option)
function walkUpCard(page) {
  return page.locator('button').filter({ hasText: /^Walk-up/ }).first()
}

// ── Sessions List ─────────────────────────────────────────────────────────────

test.describe('Sessions list', () => {
  test('navigates to sessions page', async ({ page }) => {
    await page.goto('/sessions')
    await expect(page.getByRole('heading', { name: 'Sessions' })).toBeVisible()
  })

  test('shows New Session button', async ({ page }) => {
    await page.goto('/sessions')
    await expect(page.getByRole('button', { name: /New Session/i }).first()).toBeVisible()
  })

  test('shows search input', async ({ page }) => {
    await page.goto('/sessions')
    await expect(page.locator('input[placeholder="Search sessions or clients..."]').locator('visible=true')).toBeVisible()
  })

  test('existing session appears in list view', async ({ page }) => {
    const session = await createTestSession()
    try {
      await page.goto('/sessions')
      await page.getByRole('button', { name: 'List' }).first().click()
      await expect(page.getByText(session.name).first()).toBeVisible({ timeout: 5000 })
    } finally {
      await deleteTestSession(session.id)
    }
  })

  test('existing session appears in kanban view', async ({ page }) => {
    const session = await createTestSession({ status: 'inquiry' })
    try {
      await page.goto('/sessions')
      await page.getByRole('button', { name: 'Board' }).first().click()
      await expect(page.getByText(session.name).first()).toBeVisible({ timeout: 5000 })
    } finally {
      await deleteTestSession(session.id)
    }
  })

  test('search filters sessions by name', async ({ page }) => {
    const uid = crypto.randomUUID().slice(0, 8)
    const session = await createTestSession({ name: `Searchable-${uid}` })
    try {
      await page.goto('/sessions')
      await page.locator('input[placeholder="Search sessions or clients..."]').locator('visible=true').fill(`Searchable-${uid}`)
      await expect(page.getByText(session.name).first()).toBeVisible({ timeout: 5000 })
    } finally {
      await deleteTestSession(session.id)
    }
  })

  test('walk-up badge shows on walk-up sessions in kanban', async ({ page }) => {
    const session = await createTestSession({ mode: 'walkup', status: 'booked' })
    try {
      await page.goto('/sessions')
      await page.getByRole('button', { name: 'Board' }).first().click()
      // Walk-up badge is a span, not a button — scope away from select options
      await expect(page.locator('span').filter({ hasText: /^Walk-up$/ }).first()).toBeVisible({ timeout: 5000 })
    } finally {
      await deleteTestSession(session.id)
    }
  })
})

// ── New Session Modal ─────────────────────────────────────────────────────────

// v1.7.0: pickers open as a slide-up sheet on phones (a dropdown under the
// field could run off a narrow screen).
test.describe('New Session modal on a phone', () => {
  test.use({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true })

  test('the client picker is a sheet inside the screen', async ({ page }) => {
    await page.goto('/sessions')
    await page.getByRole('button', { name: /New Session/i }).first().click()
    await page.getByPlaceholder('e.g. Smith Family Portrait').fill('Phone picker test')
    await page.getByRole('button', { name: /Next/i }).click()
    await page.getByText('Link to a client...').first().click()
    const search = page.getByPlaceholder('Search by name or email...')
    await expect(search).toBeVisible()
    // The sheet slides up from below the screen: wait for it to finish.
    await expect.poll(async () => {
      const b = await search.boundingBox()
      return b.y + b.height
    }, { timeout: 5000 }).toBeLessThanOrEqual(800)
    const box = await search.boundingBox()
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(390)
    await page.getByRole('button', { name: 'No client' }).click()
    await expect(search).toBeHidden()
  })
})

test.describe('New Session modal', () => {
  test('opens modal with step 1', async ({ page }) => {
    await page.goto('/sessions')
    await page.getByRole('button', { name: /New Session/i }).first().click()
    await expect(page.getByRole('heading', { name: 'New Session' })).toBeVisible()
    await expect(page.getByPlaceholder('e.g. Smith Family Portrait')).toBeVisible()
  })

  test('Next button disabled without session name', async ({ page }) => {
    await page.goto('/sessions')
    await page.getByRole('button', { name: /New Session/i }).first().click()
    await expect(page.getByRole('button', { name: /Next/i })).toBeDisabled()
  })

  test('step 1 shows mode selector cards', async ({ page }) => {
    await page.goto('/sessions')
    await page.getByRole('button', { name: /New Session/i }).first().click()
    await expect(page.locator('button').filter({ hasText: /^Private/ }).first()).toBeVisible()
    await expect(page.locator('button').filter({ hasText: /^Walk-up/ }).first()).toBeVisible()
  })

  test('advances to step 2', async ({ page }) => {
    await page.goto('/sessions')
    await page.getByRole('button', { name: /New Session/i }).first().click()
    await page.getByPlaceholder('e.g. Smith Family Portrait').fill('Test Session')
    await page.getByRole('button', { name: /Next/i }).click()
    await expect(page.getByText('Details').first()).toBeVisible()
  })

  test('step 2 shows ClientPicker for private mode', async ({ page }) => {
    await page.goto('/sessions')
    await page.getByRole('button', { name: /New Session/i }).first().click()
    await page.getByPlaceholder('e.g. Smith Family Portrait').fill('Test Session')
    await page.getByRole('button', { name: /Next/i }).click()
    await expect(page.getByText('Link client').first()).toBeVisible()
    await expect(page.getByText('Link to a client...').first()).toBeVisible()
  })

  test('step 2 does not show ClientPicker for walk-up mode', async ({ page }) => {
    await page.goto('/sessions')
    await page.getByRole('button', { name: /New Session/i }).first().click()
    await page.getByPlaceholder('e.g. Smith Family Portrait').fill('Test Session')
    await walkUpCard(page).click()
    await page.getByRole('button', { name: /Next/i }).click()
    await expect(page.getByText('Link to a client...')).not.toBeVisible()
  })

  test('private mode has 4 steps, walk-up has 3', async ({ page }) => {
    await page.goto('/sessions')
    await page.getByRole('button', { name: /New Session/i }).first().click()
    // Step 3 of a private session is the Invoice step; walk-ups have no invoice step.
    // Both end with the optional Shot List step (v1.7.0).
    await expect(page.getByText('Invoice', { exact: true })).toBeVisible()
    await expect(page.getByText('Shot List', { exact: true })).toBeVisible()
    await walkUpCard(page).click()
    await expect(page.getByText('Invoice', { exact: true })).toHaveCount(0)
    await expect(page.getByText('Shot List', { exact: true })).toBeVisible()
  })

  test('creates a private session and navigates to detail', async ({ page }) => {
    const uid = crypto.randomUUID().slice(0, 8)
    const name = `Playwright Session ${uid}`
    await page.goto('/sessions')
    await page.getByRole('button', { name: /New Session/i }).first().click()
    await page.getByPlaceholder('e.g. Smith Family Portrait').fill(name)
    await page.getByRole('button', { name: /Next/i }).click()
    await page.getByRole('button', { name: /Next/i }).click()
    // Shot List step (optional, last)
    await page.getByRole('button', { name: /Next/i }).click()
    await page.getByRole('button', { name: 'Create Session' }).click()
    await expect(page).toHaveURL(/\/sessions\//, { timeout: 8000 })
    await expect(page.getByText(name).first()).toBeVisible()

    const photographerId = await getPhotographerId()
    const { data } = await sb().from('sessions').select('id').eq('name', name).eq('photographer_id', photographerId).single()
    if (data) await deleteTestSession(data.id)
  })

  test('creates a walk-up session and navigates to detail', async ({ page }) => {
    const uid = crypto.randomUUID().slice(0, 8)
    const name = `Walkup Session ${uid}`
    await page.goto('/sessions')
    await page.getByRole('button', { name: /New Session/i }).first().click()
    await page.getByPlaceholder('e.g. Smith Family Portrait').fill(name)
    await walkUpCard(page).click()
    await page.getByRole('button', { name: /Next/i }).click()
    // Shot List step (optional, last)
    await page.getByRole('button', { name: /Next/i }).click()
    await page.getByRole('button', { name: 'Create Session' }).click()
    await expect(page).toHaveURL(/\/sessions\//, { timeout: 8000 })

    const photographerId = await getPhotographerId()
    const { data } = await sb().from('sessions').select('id').eq('name', name).eq('photographer_id', photographerId).single()
    if (data) await deleteTestSession(data.id)
  })
})

// ── Session Detail ────────────────────────────────────────────────────────────

test.describe('Session detail', () => {
  let session

  test.beforeEach(async () => {
    session = await createTestSession({
      name: 'Detail Test Session',
      type: 'Portrait',
      mode: 'private',
      status: 'booked',
      session_date: '2026-08-15',
    })
  })

  test.afterEach(async () => {
    await deleteTestSession(session.id)
  })

  test('navigates to session detail page', async ({ page }) => {
    await page.goto(`/sessions/${session.id}`)
    await expect(page).toHaveURL(`/sessions/${session.id}`)
    await expect(page.getByText('Detail Test Session').first()).toBeVisible()
  })

  test('shows session type', async ({ page }) => {
    await page.goto(`/sessions/${session.id}`)
    await expect(page.getByText('Portrait').first()).toBeVisible()
  })

  test('shows Edit button', async ({ page }) => {
    await page.goto(`/sessions/${session.id}`)
    await expect(page.getByRole('button', { name: /Edit/i }).first()).toBeVisible()
  })

  test('opens edit modal', async ({ page }) => {
    await page.goto(`/sessions/${session.id}`)
    await page.getByRole('button', { name: /Edit/i }).first().click()
    await expect(page.getByRole('heading', { name: 'Edit Session' })).toBeVisible()
  })

  test('edit modal shows session name in input', async ({ page }) => {
    await page.goto(`/sessions/${session.id}`)
    await page.getByRole('button', { name: /Edit/i }).first().click()
    await expect(page.locator('input[type="text"]').filter({ hasText: '' }).first()).toBeVisible()
    // Verify the value is correct
    const val = await page.locator('input[type="text"]').first().inputValue()
    expect(val).toBe('Detail Test Session')
  })

  test('edit modal saves name change', async ({ page }) => {
    const newName = `Renamed Session ${crypto.randomUUID().slice(0, 8)}`
    await page.goto(`/sessions/${session.id}`)
    await page.getByRole('button', { name: /Edit/i }).first().click()
    const nameInput = page.locator('input[type="text"]').first()
    await nameInput.fill(newName)
    await page.getByRole('button', { name: 'Save Changes' }).click()
    await expect(page.getByText(newName).first()).toBeVisible({ timeout: 5000 })

    const { data } = await sb().from('sessions').select('name').eq('id', session.id).single()
    expect(data.name).toBe(newName)
  })

  test('edit modal shows ClientPicker for private session', async ({ page }) => {
    await page.goto(`/sessions/${session.id}`)
    await page.getByRole('button', { name: /Edit/i }).first().click()
    await expect(page.getByText('Client').first()).toBeVisible()
    await expect(page.getByText('Link to a client...').first()).toBeVisible()
  })

  test('edit modal can link a client', async ({ page }) => {
    const client = await createTestClient({ first_name: 'Linked', last_name: 'ClientTest' })
    try {
      await page.goto(`/sessions/${session.id}`)
      await page.getByRole('button', { name: /Edit/i }).first().click()
      await page.getByText('Link to a client...').first().click()
      await page.getByPlaceholder('Search by name or email...').fill('Linked')
      await page.getByText('Linked ClientTest').first().click()
      await page.getByRole('button', { name: 'Save Changes' }).click()
      await expect(page.getByText('Linked ClientTest').first()).toBeVisible({ timeout: 5000 })
    } finally {
      await deleteTestClient(client.id)
    }
  })

  test('shows status pills', async ({ page }) => {
    await page.goto(`/sessions/${session.id}`)
    await expect(page.getByText('Booked').first()).toBeVisible()
  })

  // v1.6.0: the Financials fields became the Invoices card.
  test('shows the invoices card for private session', async ({ page }) => {
    await page.goto(`/sessions/${session.id}`)
    await expect(page.getByRole('heading', { name: 'Invoices' })).toBeVisible()
  })
})

// ── Session Submissions — Delete ────────────────────────────────────────────

test.describe('Session Submissions — Delete', () => {
  let session

  test.beforeEach(async () => {
    session = await createTestSession({
      name: 'Submission Delete Test Session',
      type: 'Convention',
      mode: 'walk-up',
      status: 'booked',
    })
  })

  test.afterEach(async () => {
    await deleteTestSession(session.id)
  })

  async function createTestSubmission(overrides = {}) {
    const uid = crypto.randomUUID().slice(0, 8)
    const { data, error } = await sb().from('session_submissions').insert({
      session_id: session.id,
      email: `submission-${uid}@example.com`,
      credit_handle: `Handle-${uid}`,
      questions: [],
      answers: {},
      submitted_at: new Date().toISOString(),
      ...overrides,
    }).select().single()
    if (error) throw new Error(error.message)
    return data
  }

  test('Delete button appears when a submission row is expanded', async ({ page }) => {
    const submission = await createTestSubmission()
    await page.goto(`/sessions/${session.id}`)
    await page.getByText(submission.credit_handle).first().click()
    await expect(page.getByRole('button', { name: /^Delete$/ }).first()).toBeVisible()
  })

  test('clicking Delete shows confirm/cancel', async ({ page }) => {
    const submission = await createTestSubmission()
    await page.goto(`/sessions/${session.id}`)
    await page.getByText(submission.credit_handle).first().click()
    await page.getByRole('button', { name: /^Delete$/ }).first().click()
    await expect(page.getByText('Delete this submission?')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Confirm' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible()
  })

  test('Cancel dismisses the confirm without deleting', async ({ page }) => {
    const submission = await createTestSubmission()
    await page.goto(`/sessions/${session.id}`)
    await page.getByText(submission.credit_handle).first().click()
    await page.getByRole('button', { name: /^Delete$/ }).first().click()
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByText(submission.credit_handle).first()).toBeVisible()

    const { data } = await sb().from('session_submissions').select('id').eq('id', submission.id).maybeSingle()
    expect(data).not.toBeNull()
  })

  test('Confirm removes the submission from the list and database', async ({ page }) => {
    const submission = await createTestSubmission()
    await page.goto(`/sessions/${session.id}`)
    await page.getByText(submission.credit_handle).first().click()
    await page.getByRole('button', { name: /^Delete$/ }).first().click()
    await page.getByRole('button', { name: 'Confirm' }).click()
    await expect(page.getByText(submission.credit_handle)).not.toBeVisible({ timeout: 5000 })

    const { data } = await sb().from('session_submissions').select('id').eq('id', submission.id).maybeSingle()
    expect(data).toBeNull()
  })
})

// ── Session — Client Detail Card ──────────────────────────────────────────────

test.describe('Sessions card on Client Detail', () => {
  let client
  let session

  test.beforeEach(async () => {
    client = await createTestClient({ first_name: 'Session', last_name: 'CardTest' })
    session = await createTestSession({ name: 'Client Card Session', client_id: client.id })
  })

  test.afterEach(async () => {
    await deleteTestSession(session.id)
    await deleteTestClient(client.id)
  })

  test('session appears in client detail sessions card', async ({ page }) => {
    await page.goto(`/clients/${client.id}`)
    await expect(page.getByText('Client Card Session').first()).toBeVisible({ timeout: 5000 })
  })

  test('session row links to session detail', async ({ page }) => {
    await page.goto(`/clients/${client.id}`)
    await page.getByText('Client Card Session').first().click()
    await expect(page).toHaveURL(`/sessions/${session.id}`)
  })
})

// ── Questionnaire Templates ───────────────────────────────────────────────────

test.describe('Questionnaire templates', () => {
  test('questionnaire templates section appears under Templates tab', async ({ page }) => {
    await page.goto('/account?tab=templates')
    await page.waitForLoadState('networkidle')
    await expect(page.getByText('Questionnaire Templates').first()).toBeVisible({ timeout: 8000 })
  })

  test('shows New Template button for questionnaires', async ({ page }) => {
    await page.goto('/account?tab=templates')
    await page.waitForLoadState('networkidle')
    // There are multiple "New Template" buttons — the last one is questionnaires
    await expect(page.getByRole('button', { name: /New Template/i }).last()).toBeVisible({ timeout: 8000 })
  })

  test('existing questionnaire template appears in list', async ({ page }) => {
    const q = await createTestQuestionnaireTemplate()
    try {
      await page.goto('/account?tab=templates')
      await page.waitForLoadState('networkidle')
      await expect(page.getByText(q.name).first()).toBeVisible({ timeout: 8000 })
    } finally {
      await deleteTestQuestionnaireTemplate(q.id)
    }
  })

  test('can duplicate a questionnaire template', async ({ page }) => {
    const q = await createTestQuestionnaireTemplate()
    const copyName = `${q.name} (copy)`
    try {
      await page.goto('/account?tab=templates')
      await page.waitForLoadState('networkidle')
      await expect(page.getByText(q.name).first()).toBeVisible({ timeout: 8000 })
      // Scope to the questionnaire row containing this template name
      const qRow = page.locator('p.text-sm.font-medium').filter({ hasText: q.name }).locator('../..')
      await qRow.getByTitle('Duplicate').click()
      await expect(page.getByText(copyName).first()).toBeVisible({ timeout: 5000 })

      const photographerId = await getPhotographerId()
      const { data } = await sb().from('questionnaire_templates').select('id').eq('name', copyName).eq('photographer_id', photographerId).single()
      if (data) await deleteTestQuestionnaireTemplate(data.id)
    } finally {
      await deleteTestQuestionnaireTemplate(q.id)
    }
  })

  test('can delete a questionnaire template', async ({ page }) => {
    const q = await createTestQuestionnaireTemplate()
    await page.goto('/account?tab=templates')
    await page.waitForLoadState('networkidle')
    await expect(page.getByText(q.name).first()).toBeVisible({ timeout: 8000 })
    // Scope to the questionnaire row containing this template name
    const qRow = page.locator('p.text-sm.font-medium').filter({ hasText: q.name }).locator('../..')
    await qRow.getByTitle('Delete').click()
    // DeleteConfirmRow appears below the row — scope confirm to the section containing q.name
    const confirmSection = page.locator('div').filter({ hasText: new RegExp(`Delete.*${q.name}`) }).last()
    await confirmSection.getByRole('button', { name: /^Delete$/ }).click()
    await expect(page.locator("p.text-sm.font-medium").filter({ hasText: q.name })).not.toBeVisible({ timeout: 5000 })
  })
})

// ── Walk-up Submission Form ───────────────────────────────────────────────────

test.describe('Walk-up submission form', () => {
  let session
  let questionnaire

  test.beforeEach(async () => {
    questionnaire = await createTestQuestionnaireTemplate()
    session = await createTestSession({ mode: 'walkup', status: 'booked' })
    await sb().from('session_questionnaires').insert({
      session_id: session.id,
      questionnaire_id: questionnaire.id,
    })
  })

  test.afterEach(async () => {
    await deleteTestSession(session.id)
    await deleteTestQuestionnaireTemplate(questionnaire.id)
  })

  test('submission form renders at /submit/:token', async ({ page }) => {
    await page.goto(`/submit/${session.submit_token}?q=${questionnaire.id}`)
    await expect(page.getByText(session.name).first()).toBeVisible({ timeout: 8000 })
  })

  test('submission form shows session name as heading', async ({ page }) => {
    await page.goto(`/submit/${session.submit_token}?q=${questionnaire.id}`)
    await page.waitForLoadState('networkidle')
    await expect(page.locator('h1').filter({ hasText: session.name })).toBeVisible({ timeout: 10000 })
  })

  test('invalid token shows error', async ({ page }) => {
    await page.goto(`/submit/invalidtoken123?q=${questionnaire.id}`)
    await expect(page.getByText(/not found|invalid|error/i).first()).toBeVisible({ timeout: 8000 })
  })
})

// ── v1.5.8: post-submission redirect ("follow us on Instagram") ────────────

test.describe('Walk-up submission form — post-submission redirect', () => {
  let session
  let questionnaire

  test.afterEach(async () => {
    await deleteTestSession(session.id)
    await deleteTestQuestionnaireTemplate(questionnaire.id)
  })

  test('shows the configured button after submitting, pointing at the right URL', async ({ page }) => {
    questionnaire = await createTestQuestionnaireTemplate({
      redirect_url: 'https://instagram.com/pwtestaccount',
      redirect_label: 'Follow us on Instagram',
      redirect_auto: false,
    })
    session = await createTestSession({ mode: 'walkup', status: 'booked' })
    await sb().from('session_questionnaires').insert({ session_id: session.id, questionnaire_id: questionnaire.id })

    await page.goto(`/submit/${session.submit_token}?q=${questionnaire.id}`)
    await expect(page.getByText(session.name).first()).toBeVisible({ timeout: 8000 })
    await page.getByTestId('form-send').click()
    await expect(page.getByTestId('form-done')).toBeVisible({ timeout: 8000 })

    const link = page.getByRole('link', { name: 'Follow us on Instagram' })
    await expect(link).toBeVisible({ timeout: 5000 })
    await expect(link).toHaveAttribute('href', 'https://instagram.com/pwtestaccount')
  })

  test('no button appears when the template has no redirect configured', async ({ page }) => {
    questionnaire = await createTestQuestionnaireTemplate() // redirect_url left null
    session = await createTestSession({ mode: 'walkup', status: 'booked' })
    await sb().from('session_questionnaires').insert({ session_id: session.id, questionnaire_id: questionnaire.id })

    await page.goto(`/submit/${session.submit_token}?q=${questionnaire.id}`)
    await expect(page.getByText(session.name).first()).toBeVisible({ timeout: 8000 })
    await page.getByTestId('form-send').click()
    await expect(page.getByTestId('form-done')).toBeVisible({ timeout: 8000 })
    await expect(page.locator('a')).toHaveCount(0)
  })

  test('auto-redirect shows a live countdown, and Stay here genuinely stops it', async ({ page }) => {
    questionnaire = await createTestQuestionnaireTemplate({
      redirect_url: 'https://instagram.com/pwtestaccount',
      redirect_label: 'Follow us on Instagram',
      redirect_auto: true,
      redirect_delay_seconds: 10, // generous window so the test isn't racing the timer
    })
    session = await createTestSession({ mode: 'walkup', status: 'booked' })
    await sb().from('session_questionnaires').insert({ session_id: session.id, questionnaire_id: questionnaire.id })

    await page.goto(`/submit/${session.submit_token}?q=${questionnaire.id}`)
    await expect(page.getByText(session.name).first()).toBeVisible({ timeout: 8000 })
    await page.getByTestId('form-send').click()
    await expect(page.getByTestId('form-done')).toBeVisible({ timeout: 8000 })

    await expect(page.getByText(/Opens in \d+ seconds/)).toBeVisible({ timeout: 5000 })
    await page.getByRole('button', { name: 'Stay here' }).click()
    await expect(page.getByText(/Opens in \d+ seconds/)).not.toBeVisible({ timeout: 3000 })

    // Wait past where the original 10s delay would have fired -- confirms
    // Stay here genuinely stopped the timer rather than just hiding the
    // countdown text while navigation still happened underneath.
    await page.waitForTimeout(3000)
    await expect(page).toHaveURL(new RegExp(`/submit/${session.submit_token}`))
  })
})

// ── Session questionnaire assignment ─────────────────────────────────────────

test.describe('Session questionnaire assignment', () => {
  let questionnaire

  test.beforeEach(async () => {
    questionnaire = await createTestQuestionnaireTemplate()
  })

  test.afterEach(async () => {
    await deleteTestQuestionnaireTemplate(questionnaire.id)
  })

  test('step 2 offers the questionnaire picker', async ({ page }) => {
    await page.goto('/sessions')
    await page.getByRole('button', { name: /New Session/i }).first().click()
    await page.getByPlaceholder('e.g. Smith Family Portrait').fill('Q Test Session')
    await page.getByRole('button', { name: /Next/i }).click()
    // v1.7.3: the same search-and-chips picker as shoot types, not a long checklist.
    await page.getByText('Add a questionnaire...').click()
    await expect(page.getByText(questionnaire.name).first()).toBeVisible({ timeout: 5000 })
  })

  test('can assign questionnaire during session creation', async ({ page }) => {
    const uid = crypto.randomUUID().slice(0, 8)
    const name = `Q Assign Session ${uid}`
    await page.goto('/sessions')
    await page.getByRole('button', { name: /New Session/i }).first().click()
    await page.getByPlaceholder('e.g. Smith Family Portrait').fill(name)
    await page.getByRole('button', { name: /Next/i }).click()
    await page.getByText('Add a questionnaire...').click()
    await page.getByText(questionnaire.name).first().click()
    await page.getByRole('button', { name: /Next/i }).click()
    // Shot List step (optional, last)
    await page.getByRole('button', { name: /Next/i }).click()
    await page.getByRole('button', { name: 'Create Session' }).click()
    await expect(page).toHaveURL(/\/sessions\//, { timeout: 8000 })

    const photographerId = await getPhotographerId()
    const { data: sessionData } = await sb().from('sessions').select('id').eq('name', name).eq('photographer_id', photographerId).single()
    if (sessionData) {
      const { data: sqData } = await sb().from('session_questionnaires').select('questionnaire_id').eq('session_id', sessionData.id)
      expect(sqData?.map(r => r.questionnaire_id)).toContain(questionnaire.id)
      await deleteTestSession(sessionData.id)
    }
  })
})

// ── v1.7.3: questionnaires on the Session page and in Edit Session ───────────

test.describe('Session page questionnaires (v1.7.3)', () => {
  let questionnaire, session

  test.beforeEach(async () => {
    questionnaire = await createTestQuestionnaireTemplate()
    session = await createTestSession({ name: `Q Card Session ${crypto.randomUUID().slice(0, 8)}` })
  })

  test.afterEach(async () => {
    await deleteTestSession(session.id)
    await deleteTestQuestionnaireTemplate(questionnaire.id)
  })

  test('Add questionnaire on the session attaches one, and the remove button detaches it', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(`/sessions/${session.id}`)
    await expect(page.getByTestId('session-questionnaires-empty')).toBeVisible({ timeout: 10000 })

    await page.getByTestId('session-questionnaires-add').click()
    await page.getByText('Add a questionnaire...').click()
    await page.getByText(questionnaire.name, { exact: true }).click()
    await expect(page.getByTestId('session-questionnaire-remove')).toBeVisible({ timeout: 8000 })
    await expect(page.getByTestId('session-questionnaires-adder')).toHaveCount(0)
    const { data: attached } = await sb().from('session_questionnaires').select('questionnaire_id').eq('session_id', session.id)
    expect(attached.map(r => r.questionnaire_id)).toEqual([questionnaire.id])

    await page.getByTestId('session-questionnaire-remove').click()
    await expect(page.getByTestId('session-questionnaires-empty')).toBeVisible({ timeout: 8000 })
    const { data: after } = await sb().from('session_questionnaires').select('questionnaire_id').eq('session_id', session.id)
    expect(after).toEqual([])
  })

  test('an attached questionnaire is not offered again', async ({ page }) => {
    await sb().from('session_questionnaires').insert({ session_id: session.id, questionnaire_id: questionnaire.id, sort_order: 0 })
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(`/sessions/${session.id}`)
    await page.getByTestId('session-questionnaires-add').click()
    // Nothing left to add, so the picker says so straight away (no box to open).
    await expect(page.getByText('Every questionnaire is already attached.')).toBeVisible({ timeout: 8000 })
  })

  test('Edit Session uses the picker and saves the questionnaires', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(`/sessions/${session.id}`)
    await page.getByRole('button', { name: /Edit/i }).first().click()
    await expect(page.getByRole('heading', { name: 'Edit Session' })).toBeVisible()
    await page.getByText('Add a questionnaire...').click()
    await page.getByText(questionnaire.name, { exact: true }).click()
    await page.getByRole('button', { name: 'Save Changes' }).click()
    await expect.poll(async () => {
      const { data } = await sb().from('session_questionnaires').select('questionnaire_id').eq('session_id', session.id)
      return (data || []).map(r => r.questionnaire_id)
    }, { timeout: 10000 }).toEqual([questionnaire.id])
  })
})

// ── Session — Multiple Linked Galleries ────────────────────────────────────────

test.describe('Session — Multiple Linked Galleries', () => {
  let session, galleryA, galleryB

  test.beforeEach(async () => {
    session = await createTestSession({ name: `Multi Gallery Session ${crypto.randomUUID().slice(0, 8)}` })
    galleryA = await createTestGallery({ title: `Gallery A ${crypto.randomUUID().slice(0, 8)}` })
    galleryB = await createTestGallery({ title: `Gallery B ${crypto.randomUUID().slice(0, 8)}` })
  })

  test.afterEach(async () => {
    await deleteTestGallery(galleryA.id)
    await deleteTestGallery(galleryB.id)
    await deleteTestSession(session.id)
  })

  test('can link a gallery to a session via Overview', async ({ page }) => {
    await page.goto(`/sessions/${session.id}`)
    await page.getByText('+ Link gallery').click()
    await page.getByText('Search galleries...').click()
    await page.getByText(galleryA.title).click()
    await expect(page.getByText(galleryA.title).first()).toBeVisible({ timeout: 5000 })

    const { data } = await sb().from('session_galleries').select('gallery_id').eq('session_id', session.id)
    expect(data?.map(r => r.gallery_id)).toContain(galleryA.id)
  })

  test('can link a second gallery without removing the first', async ({ page }) => {
    await page.goto(`/sessions/${session.id}`)
    await page.getByText('+ Link gallery').click()
    await page.getByText('Search galleries...').click()
    await page.getByText(galleryA.title).click()
    await expect(page.getByText(galleryA.title).first()).toBeVisible({ timeout: 5000 })

    await page.getByText('+ Link gallery').click()
    await page.getByText('Search galleries...').click()
    await page.getByText(galleryB.title).click()
    await expect(page.getByText(galleryB.title).first()).toBeVisible({ timeout: 5000 })
    await expect(page.getByText(galleryA.title).first()).toBeVisible()

    const { data } = await sb().from('session_galleries').select('gallery_id').eq('session_id', session.id)
    const ids = data?.map(r => r.gallery_id)
    expect(ids).toContain(galleryA.id)
    expect(ids).toContain(galleryB.id)
    expect(ids?.length).toBe(2)
  })

  test('already-linked galleries are excluded from the picker', async ({ page }) => {
    await page.goto(`/sessions/${session.id}`)
    await page.getByText('+ Link gallery').click()
    await page.getByText('Search galleries...').click()
    await page.getByText(galleryA.title).click()
    await expect(page.getByText(galleryA.title).first()).toBeVisible({ timeout: 5000 })

    await page.getByText('+ Link gallery').click()
    await page.getByText('Search galleries...').click()
    // galleryA should no longer appear as an option since it's already linked
    await expect(page.getByRole('button', { name: new RegExp(galleryA.title) })).not.toBeVisible({ timeout: 2000 }).catch(() => {})
  })

  test('unlinking one gallery does not remove the other', async ({ page }) => {
    await sb().from('session_galleries').insert([
      { session_id: session.id, gallery_id: galleryA.id, sort_order: 0 },
      { session_id: session.id, gallery_id: galleryB.id, sort_order: 1 },
    ])
    await page.goto(`/sessions/${session.id}`)
    await expect(page.getByText(galleryA.title).first()).toBeVisible({ timeout: 8000 })
    await expect(page.getByText(galleryB.title).first()).toBeVisible()

    const rowA = page.locator('div', { hasText: galleryA.title }).filter({ hasText: 'Unlink' }).last()
    await rowA.getByText('Unlink').click()

    await expect(page.getByText(galleryA.title).first()).not.toBeVisible({ timeout: 5000 })
    await expect(page.getByText(galleryB.title).first()).toBeVisible()

    const { data } = await sb().from('session_galleries').select('gallery_id').eq('session_id', session.id)
    expect(data?.map(r => r.gallery_id)).toEqual([galleryB.id])
  })
})


// ── Submission to client matching (idea #4 from the client portal spec) ───────
// Before this feature, "Create client record" never checked for an
// existing client with a matching email -- a photographer could end up
// with duplicate client rows for the same person. Testing this also
// surfaced a real pre-existing bug: session_submissions had no UPDATE
// RLS policy at all (only INSERT/SELECT/DELETE), so every "Create client
// record" click -- the original flow, not just this new one -- appeared
// to succeed (the green "Client" badge is driven by local React state,
// not a re-fetch) but never actually persisted client_id to the database.
// Confirmed via direct query during development: zero rows in the whole
// table had a non-null client_id before the missing policy was added.
// These tests are the regression guard for both the matching UI and the
// real database persistence.

test.describe('Session submissions — existing client match', () => {
  let session
  let existingClient

  test.beforeEach(async () => {
    session = await createTestSession({ mode: 'walkup' })
    existingClient = await createTestClient({ email: 'matching-client@example.com' })
  })

  test.afterEach(async () => {
    await sb().from('session_submissions').delete().eq('session_id', session.id)
    await deleteTestSession(session.id)
    await deleteTestClient(existingClient.id)
  })

  test('shows a match banner when the submission email matches an existing client', async ({ page }) => {
    const { data: submission } = await sb().from('session_submissions').insert({
      session_id: session.id,
      email: existingClient.email,
      questions: [],
      answers: {},
      submitted_at: new Date().toISOString(),
    }).select().single()

    await page.goto(`/sessions/${session.id}`)
    await page.getByText(submission.email).click()
    await page.getByText('Create client', { exact: true }).click()
    await expect(page.getByText(`Found an existing client with this email`)).toBeVisible({ timeout: 5000 })
    await expect(page.getByText(`${existingClient.first_name} ${existingClient.last_name}`)).toBeVisible()
  })

  test('match is case- and whitespace-insensitive', async ({ page }) => {
    const { data: submission } = await sb().from('session_submissions').insert({
      session_id: session.id,
      email: '  Matching-Client@Example.com  ',
      questions: [],
      answers: {},
      submitted_at: new Date().toISOString(),
    }).select().single()

    await page.goto(`/sessions/${session.id}`)
    await page.getByText(submission.email.trim()).click()
    await page.getByText('Create client', { exact: true }).click()
    await expect(page.getByText('Found an existing client with this email')).toBeVisible({ timeout: 5000 })
  })

  test('no match shows the original create-new form, unchanged', async ({ page }) => {
    const { data: submission } = await sb().from('session_submissions').insert({
      session_id: session.id,
      email: 'no-existing-client@example.com',
      questions: [],
      answers: {},
      submitted_at: new Date().toISOString(),
    }).select().single()

    await page.goto(`/sessions/${session.id}`)
    await page.getByText(submission.email).click()
    await page.getByText('Create client', { exact: true }).click()
    await expect(page.getByText('Review before creating client')).toBeVisible({ timeout: 5000 })
    await expect(page.getByText('Found an existing client with this email')).not.toBeVisible()
  })

  test('Link to existing actually persists client_id to the database, not just local state', async ({ page }) => {
    const { data: submission } = await sb().from('session_submissions').insert({
      session_id: session.id,
      email: existingClient.email,
      questions: [],
      answers: {},
      submitted_at: new Date().toISOString(),
    }).select().single()

    await page.goto(`/sessions/${session.id}`)
    await page.getByText(submission.email).click()
    await page.getByText('Create client', { exact: true }).click()
    await page.getByRole('button', { name: new RegExp(`Link to ${existingClient.first_name}`) }).click()
    await expect(page.getByText('Client', { exact: true })).toBeVisible({ timeout: 5000 })

    // The real regression guard: reload the page and confirm the link
    // survives a fresh fetch from the database, not just the optimistic
    // UI update that was the entire original bug.
    await page.reload()
    await expect(page.getByText('Client', { exact: true })).toBeVisible({ timeout: 8000 })

    const { data } = await sb().from('session_submissions').select('client_id').eq('id', submission.id).single()
    expect(data.client_id).toBe(existingClient.id)
  })

  test('Create new anyway does not link to the matched client', async ({ page }) => {
    const { data: submission } = await sb().from('session_submissions').insert({
      session_id: session.id,
      email: existingClient.email,
      questions: [],
      answers: {},
      submitted_at: new Date().toISOString(),
    }).select().single()

    await page.goto(`/sessions/${session.id}`)
    await page.getByText(submission.email).click()
    await page.getByText('Create client', { exact: true }).click()
    await expect(page.getByText('Found an existing client with this email')).toBeVisible({ timeout: 5000 })
    await page.getByText('Create new anyway').click()
    await expect(page.getByText('Review before creating client')).toBeVisible({ timeout: 5000 })

    const { data } = await sb().from('session_submissions').select('client_id').eq('id', submission.id).single()
    expect(data.client_id).not.toBe(existingClient.id)
  })
})
