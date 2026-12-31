import { test, expect } from '../../fixtures/base.js'
import { createClient } from '@supabase/supabase-js'

// ── Helpers ───────────────────────────────────────────────────────────────────
// Session/questionnaire fixture shapes match tests/e2e/photographer/
// sessions.spec.js exactly (submit_token on sessions, name-only minimum
// on questionnaire_templates, FK-safe cleanup order). This suite is
// anonymous/portal-facing though, not the authenticated dashboard, so it
// uses contextOptions: { storageState: undefined } like the other portal
// spec files rather than sessions.spec.js's authenticated storageState.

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

async function createTestClient(overrides = {}) {
  const photographerId = await getPhotographerId()
  const uid = crypto.randomUUID().slice(0, 8)
  const { data, error } = await sb().from('clients').insert({
    photographer_id: photographerId,
    first_name: 'Portal',
    last_name: `Test-${uid}`,
    email: `portal-test-${uid}@example.com`,
    portal_token: crypto.randomUUID().replace(/-/g, ''),
    updated_at: new Date().toISOString(),
    ...overrides,
  }).select().single()
  if (error) throw new Error(error.message)
  return data
}

async function createTestSession(overrides = {}) {
  const photographerId = await getPhotographerId()
  const uid = crypto.randomUUID().slice(0, 8)
  const { data, error } = await sb().from('sessions').insert({
    photographer_id: photographerId,
    name: `Portal Test Session ${uid}`,
    type: 'Portrait',
    mode: 'private',
    status: 'booked',
    submit_token: crypto.randomUUID().replace(/-/g, ''),
    updated_at: new Date().toISOString(),
    ...overrides,
  }).select().single()
  if (error) throw new Error(error.message)
  return data
}

async function createTestQuestionnaireTemplate(overrides = {}) {
  const photographerId = await getPhotographerId()
  const uid = crypto.randomUUID().slice(0, 8)
  const { data, error } = await sb().from('questionnaire_templates').insert({
    photographer_id: photographerId,
    name: `Portal Test Questionnaire ${uid}`,
    updated_at: new Date().toISOString(),
    ...overrides,
  }).select().single()
  if (error) throw new Error(error.message)
  return data
}

async function linkQuestionnaireToSession(sessionId, questionnaireId, sortOrder = 0) {
  const { error } = await sb().from('session_questionnaires').insert({
    session_id: sessionId,
    questionnaire_id: questionnaireId,
    sort_order: sortOrder,
  })
  if (error) throw new Error(error.message)
}

// Simulates a real submission via the public /submit/:token flow's actual
// insert shape (session_submissions.client_id is never populated by that
// flow -- confirmed against 10 real production rows during development --
// only email is reliable, which is exactly the bug the portal's RPC had
// to be fixed to account for).
async function createTestSubmission(sessionId, questionnaireId, email, overrides = {}) {
  const { data, error } = await sb().from('session_submissions').insert({
    session_id: sessionId,
    questionnaire_id: questionnaireId,
    email,
    questions: [],
    answers: {},
    submitted_at: new Date().toISOString(),
    ...overrides,
  }).select().single()
  if (error) throw new Error(error.message)
  return data
}

// FK-safe order, matching deleteTestSession/deleteTestQuestionnaireTemplate
// in sessions.spec.js.
async function cleanup({ clientId, sessionId, questionnaireId } = {}) {
  if (sessionId) {
    await sb().from('session_submissions').delete().eq('session_id', sessionId)
    await sb().from('session_questionnaires').delete().eq('session_id', sessionId)
    await sb().from('sessions').delete().eq('id', sessionId)
  }
  if (questionnaireId) {
    await sb().from('questionnaire_questions').delete().eq('questionnaire_id', questionnaireId)
    await sb().from('questionnaire_templates').delete().eq('id', questionnaireId)
  }
  if (clientId) await sb().from('clients').delete().eq('id', clientId)
}

async function waitForPortalReady(page) {
  await expect(page.locator('.animate-spin')).not.toBeAttached({ timeout: 15000 })
}

test.use({ contextOptions: { storageState: undefined } })

// ── Outstanding detection ──────────────────────────────────────────────────────

test.describe('Client portal — outstanding questionnaires', () => {
  test('a questionnaire attached to the clients session with no submission shows as outstanding', async ({ page }) => {
    const client = await createTestClient()
    const session = await createTestSession({ client_id: client.id })
    const questionnaire = await createTestQuestionnaireTemplate()
    await linkQuestionnaireToSession(session.id, questionnaire.id)

    try {
      await page.goto(`/client/${client.portal_token}/questionnaires`)
      await waitForPortalReady(page)
      await expect(page.getByText(questionnaire.name)).toBeVisible()
      await expect(page.getByText(session.name)).toBeVisible()
    } finally {
      await cleanup({ clientId: client.id, sessionId: session.id, questionnaireId: questionnaire.id })
    }
  })

  test('the submit link includes the correct q= questionnaire id param', async ({ page }) => {
    const client = await createTestClient()
    const session = await createTestSession({ client_id: client.id })
    const questionnaire = await createTestQuestionnaireTemplate()
    await linkQuestionnaireToSession(session.id, questionnaire.id)

    try {
      await page.goto(`/client/${client.portal_token}/questionnaires`)
      await waitForPortalReady(page)
      const link = page.getByRole('link', { name: questionnaire.name })
      await expect(link).toHaveAttribute(
        'href',
        `/submit/${session.submit_token}?q=${questionnaire.id}`
      )
    } finally {
      await cleanup({ clientId: client.id, sessionId: session.id, questionnaireId: questionnaire.id })
    }
  })

  test('no questionnaires shows the "Nothing outstanding" empty state', async ({ page }) => {
    const client = await createTestClient()

    try {
      await page.goto(`/client/${client.portal_token}/questionnaires`)
      await waitForPortalReady(page)
      await expect(page.getByText('Nothing outstanding')).toBeVisible()
    } finally {
      await cleanup({ clientId: client.id })
    }
  })
})

// ── Submission matching (the real bug fix) ────────────────────────────────────
// session_submissions.client_id is never populated by the real submit
// flow -- only email is reliable. The portal RPC originally matched on
// client_id (always null, so nothing was ever detected as complete) before
// being fixed to match by lowercased/trimmed email instead. These tests
// are the regression guard for that exact fix.

test.describe('Client portal — questionnaire completion matching', () => {
  test('a real submission matched by email removes the questionnaire from the outstanding list', async ({ page }) => {
    const client = await createTestClient()
    const session = await createTestSession({ client_id: client.id })
    const questionnaire = await createTestQuestionnaireTemplate()
    await linkQuestionnaireToSession(session.id, questionnaire.id)
    const submission = await createTestSubmission(session.id, questionnaire.id, client.email)

    try {
      await page.goto(`/client/${client.portal_token}/questionnaires`)
      await waitForPortalReady(page)
      // v1.7.3: it moves to the Submitted group instead of disappearing.
      await expect(page.getByTestId('portal-questionnaires-submitted')).toContainText(questionnaire.name)
      await expect(page.getByRole('link', { name: 'Start' })).toHaveCount(0)
    } finally {
      await sb().from('session_submissions').delete().eq('id', submission.id)
      await cleanup({ clientId: client.id, sessionId: session.id, questionnaireId: questionnaire.id })
    }
  })

  test('email match is case- and whitespace-insensitive', async ({ page }) => {
    const client = await createTestClient({ email: 'Jane.Doe@Example.com' })
    const session = await createTestSession({ client_id: client.id })
    const questionnaire = await createTestQuestionnaireTemplate()
    await linkQuestionnaireToSession(session.id, questionnaire.id)
    // Submission recorded with different case and surrounding whitespace
    // than the client's stored email -- the RPC normalizes both sides
    // with lower(trim(...)) before comparing.
    const submission = await createTestSubmission(session.id, questionnaire.id, '  jane.doe@example.com  ')

    try {
      await page.goto(`/client/${client.portal_token}/questionnaires`)
      await waitForPortalReady(page)
      await expect(page.getByTestId('portal-questionnaires-submitted')).toContainText(questionnaire.name)
      await expect(page.getByRole('link', { name: 'Start' })).toHaveCount(0)
    } finally {
      await sb().from('session_submissions').delete().eq('id', submission.id)
      await cleanup({ clientId: client.id, sessionId: session.id, questionnaireId: questionnaire.id })
    }
  })

  test('a submission with a null client_id still correctly resolves as complete (the real-world shape)', async ({ page }) => {
    const client = await createTestClient()
    const session = await createTestSession({ client_id: client.id })
    const questionnaire = await createTestQuestionnaireTemplate()
    await linkQuestionnaireToSession(session.id, questionnaire.id)
    // client_id deliberately omitted/null -- matches every real
    // session_submissions row found in production during development.
    const submission = await createTestSubmission(session.id, questionnaire.id, client.email, { client_id: null })

    try {
      await page.goto(`/client/${client.portal_token}/questionnaires`)
      await waitForPortalReady(page)
      await expect(page.getByTestId('portal-questionnaires-submitted')).toContainText(questionnaire.name)
      await expect(page.getByRole('link', { name: 'Start' })).toHaveCount(0)
    } finally {
      await sb().from('session_submissions').delete().eq('id', submission.id)
      await cleanup({ clientId: client.id, sessionId: session.id, questionnaireId: questionnaire.id })
    }
  })

  test('a different clients submission to the same questionnaire does not mark it complete for this client', async ({ page }) => {
    const client = await createTestClient()
    const otherClient = await createTestClient()
    const session = await createTestSession({ client_id: client.id })
    const questionnaire = await createTestQuestionnaireTemplate()
    await linkQuestionnaireToSession(session.id, questionnaire.id)
    // Wrong email entirely -- a different client's submission must not
    // satisfy this client's outstanding check.
    const submission = await createTestSubmission(session.id, questionnaire.id, otherClient.email)

    try {
      await page.goto(`/client/${client.portal_token}/questionnaires`)
      await waitForPortalReady(page)
      await expect(page.getByText(questionnaire.name)).toBeVisible()
    } finally {
      await sb().from('session_submissions').delete().eq('id', submission.id)
      await cleanup({ clientId: client.id, sessionId: session.id, questionnaireId: questionnaire.id })
      await cleanup({ clientId: otherClient.id })
    }
  })
})

// ── v1.7.3: Submitted and View answers ───────────────────────────────────────

test.describe('Client portal — submitted questionnaires and View answers', () => {
  const QUESTIONS = [
    { id: 'q-venue', type: 'short_text', label: 'Where is the shoot?', options: null },
    { id: 'q-tags', type: 'multi_choice', label: 'Which looks do you want?', options: ['Candid', 'Posed', 'Detail'] },
    { id: 'q-skip', type: 'long_text', label: 'Anything else?', options: null },
  ]

  test('a submitted questionnaire is listed as Submitted with View answers, and the answers page shows the questions', async ({ page }) => {
    const client = await createTestClient()
    const session = await createTestSession({ client_id: client.id })
    const questionnaire = await createTestQuestionnaireTemplate()
    await linkQuestionnaireToSession(session.id, questionnaire.id)
    const submission = await createTestSubmission(session.id, questionnaire.id, client.email, {
      questions: QUESTIONS, answers: { 'q-venue': 'The Old Barn', 'q-tags': ['Candid', 'Detail'] },
    })

    try {
      await page.goto(`/client/${client.portal_token}/questionnaires`)
      await waitForPortalReady(page)
      const row = page.getByTestId('portal-questionnaire-submitted')
      await expect(row).toContainText(questionnaire.name)
      await expect(row).toContainText('Submitted')
      await expect(row).toContainText(session.name)

      await page.getByTestId('portal-questionnaire-view').click()
      await expect(page).toHaveURL(new RegExp(`/client/${client.portal_token}/questionnaires/${submission.id}`))
      await expect(page.getByTestId('portal-questionnaire-answers')).toContainText(questionnaire.name)
      const answers = page.getByTestId('portal-answer')
      await expect(answers).toHaveCount(3)
      await expect(answers.nth(0)).toContainText('Where is the shoot?')
      await expect(answers.nth(0)).toContainText('The Old Barn')
      await expect(answers.nth(1)).toContainText('Candid, Detail')
      await expect(answers.nth(2)).toContainText('No answer')

      await page.getByTestId('portal-answers-back').click()
      await expect(page).toHaveURL(new RegExp(`/client/${client.portal_token}/questionnaires$`))
    } finally {
      await cleanup({ clientId: client.id, sessionId: session.id, questionnaireId: questionnaire.id })
    }
  })

  test('with one submitted and one still to fill in, both groups show', async ({ page }) => {
    const client = await createTestClient()
    const session = await createTestSession({ client_id: client.id })
    const done = await createTestQuestionnaireTemplate({ name: `Done Questionnaire ${crypto.randomUUID().slice(0, 6)}` })
    const todo = await createTestQuestionnaireTemplate({ name: `Todo Questionnaire ${crypto.randomUUID().slice(0, 6)}` })
    await linkQuestionnaireToSession(session.id, done.id, 0)
    await linkQuestionnaireToSession(session.id, todo.id, 1)
    await createTestSubmission(session.id, done.id, client.email, { questions: QUESTIONS, answers: {} })

    try {
      await page.goto(`/client/${client.portal_token}/questionnaires`)
      await waitForPortalReady(page)
      await expect(page.getByTestId('portal-questionnaires-submitted')).toContainText(done.name)
      await expect(page.getByRole('link', { name: todo.name })).toBeVisible()
      await expect(page.getByRole('link', { name: done.name })).toHaveCount(0)
    } finally {
      await cleanup({ clientId: client.id, sessionId: session.id, questionnaireId: done.id })
      await cleanup({ questionnaireId: todo.id })
    }
  })

  test('another clients submission is not listed and its answers page says not found', async ({ page }) => {
    const client = await createTestClient()
    const other = await createTestClient()
    const otherSession = await createTestSession({ client_id: other.id })
    const questionnaire = await createTestQuestionnaireTemplate()
    await linkQuestionnaireToSession(otherSession.id, questionnaire.id)
    const submission = await createTestSubmission(otherSession.id, questionnaire.id, other.email, {
      questions: QUESTIONS, answers: { 'q-venue': 'Secret place' },
    })

    try {
      await page.goto(`/client/${client.portal_token}/questionnaires`)
      await waitForPortalReady(page)
      await expect(page.getByTestId('portal-questionnaires-submitted')).toHaveCount(0)

      await page.goto(`/client/${client.portal_token}/questionnaires/${submission.id}`)
      await expect(page.getByTestId('portal-answers-error')).toContainText('could not be found')
      await expect(page.getByText('Secret place')).toHaveCount(0)
    } finally {
      await cleanup({ clientId: client.id })
      await cleanup({ clientId: other.id, sessionId: otherSession.id, questionnaireId: questionnaire.id })
    }
  })
})

// ── v1.7.3: name and email are filled in from the portal ─────────────────────

test.describe('Client portal — questionnaire form autofill', () => {
  test('Start from the portal fills in the client name and email, and they can be edited', async ({ page }) => {
    const client = await createTestClient({ first_name: 'Ada', last_name: 'Lovelace', email: 'ada.autofill@example.com' })
    const session = await createTestSession({ client_id: client.id })
    const questionnaire = await createTestQuestionnaireTemplate({ collect_email: true, collect_name: true })
    await linkQuestionnaireToSession(session.id, questionnaire.id)

    try {
      await page.goto(`/client/${client.portal_token}/questionnaires`)
      await waitForPortalReady(page)
      await page.getByRole('link', { name: 'Start' }).click()
      await expect(page).toHaveURL(new RegExp(`/submit/${session.submit_token}`))
      const email = page.getByPlaceholder('your@email.com')
      const name = page.getByPlaceholder('Please enter your name')
      await expect(email).toHaveValue('ada.autofill@example.com')
      await expect(name).toHaveValue('Ada Lovelace')
      // Still theirs to change.
      await name.fill('Ada L.')
      await expect(name).toHaveValue('Ada L.')
    } finally {
      await cleanup({ clientId: client.id, sessionId: session.id, questionnaireId: questionnaire.id })
    }
  })

  test('opening the public link directly does not fill in anyone\'s details', async ({ page }) => {
    const client = await createTestClient({ first_name: 'Ada', last_name: 'Lovelace', email: 'ada.autofill@example.com' })
    const session = await createTestSession({ client_id: client.id })
    const questionnaire = await createTestQuestionnaireTemplate({ collect_email: true, collect_name: true })
    await linkQuestionnaireToSession(session.id, questionnaire.id)

    try {
      await page.goto(`/submit/${session.submit_token}?q=${questionnaire.id}`)
      await expect(page.getByPlaceholder('your@email.com')).toHaveValue('')
      await expect(page.getByPlaceholder('Please enter your name')).toHaveValue('')
    } finally {
      await cleanup({ clientId: client.id, sessionId: session.id, questionnaireId: questionnaire.id })
    }
  })
})
