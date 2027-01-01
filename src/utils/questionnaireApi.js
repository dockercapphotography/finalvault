import { supabase } from '../supabaseClient.js'

// ── Templates ─────────────────────────────────────────────────────────────────

export async function getQuestionnaireTemplates() {
  const { data: { user } } = await supabase.auth.getUser()
  const { data, error } = await supabase
    .from('questionnaire_templates')
    .select('*')
    .eq('photographer_id', user.id)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data || []
}

export async function getQuestionnaireTemplate(id) {
  const { data, error } = await supabase
    .from('questionnaire_templates')
    .select('*, questionnaire_questions(*)')
    .eq('id', id)
    .single()
  if (error) throw error
  // Sort questions by sort_order
  if (data?.questionnaire_questions) {
    data.questionnaire_questions.sort((a, b) => a.sort_order - b.sort_order)
  }
  return data
}

export async function createQuestionnaireTemplate({ name, headerText, requireAgreement, agreementLabel, confirmationMessage, collectEmail, collectName, askUnder18, redirectUrl, redirectLabel, redirectAuto, redirectDelaySeconds, coverImageR2Key, coverFocusX, coverFocusY }) {
  const { data: { user } } = await supabase.auth.getUser()
  const { data, error } = await supabase
    .from('questionnaire_templates')
    .insert({
      photographer_id: user.id,
      name,
      header_text: headerText || null,
      require_agreement: requireAgreement || false,
      agreement_label: agreementLabel || 'I have read and agree to the terms above.',
      confirmation_message: confirmationMessage || null,
      collect_email: collectEmail || false,
      collect_name: collectName || false,
      ask_under_18: askUnder18 || false,
      redirect_url: redirectUrl || null,
      redirect_label: redirectLabel || null,
      redirect_auto: redirectAuto || false,
      redirect_delay_seconds: redirectDelaySeconds || 5,
      cover_image_r2_key: coverImageR2Key || null,
      cover_focus_x: coverFocusX != null ? coverFocusX : 0.5,
      cover_focus_y: coverFocusY != null ? coverFocusY : 0.5,
      updated_at: new Date().toISOString(),
    })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function updateQuestionnaireTemplate(id, { name, headerText, requireAgreement, agreementLabel, confirmationMessage, collectEmail, collectName, askUnder18, redirectUrl, redirectLabel, redirectAuto, redirectDelaySeconds, coverImageR2Key, coverFocusX, coverFocusY }) {
  const { data, error } = await supabase
    .from('questionnaire_templates')
    .update({
      name,
      header_text: headerText || null,
      require_agreement: requireAgreement || false,
      agreement_label: agreementLabel || 'I have read and agree to the terms above.',
      confirmation_message: confirmationMessage || null,
      collect_email: collectEmail || false,
      collect_name: collectName || false,
      ask_under_18: askUnder18 || false,
      redirect_url: redirectUrl || null,
      redirect_label: redirectLabel || null,
      redirect_auto: redirectAuto || false,
      redirect_delay_seconds: redirectDelaySeconds || 5,
      cover_image_r2_key: coverImageR2Key || null,
      cover_focus_x: coverFocusX != null ? coverFocusX : 0.5,
      cover_focus_y: coverFocusY != null ? coverFocusY : 0.5,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return data
}

export async function deleteQuestionnaireTemplate(id) {
  const { error } = await supabase
    .from('questionnaire_templates')
    .delete()
    .eq('id', id)
  if (error) throw error
}

// Copies everything, also settings added later: the row as it is, without
// what belongs to the original alone.
export async function duplicateQuestionnaireTemplate(template) {
  const { id: _id, name, created_at: _c, updated_at: _u, questionnaire_questions: questions, ...rest } = await getQuestionnaireTemplate(template.id)
  const { data: copy, error } = await supabase
    .from('questionnaire_templates')
    .insert({ ...rest, name: `${name} (copy)` })
    .select()
    .single()
  if (error) throw error

  if (questions?.length) {
    const { error: qErr } = await supabase
      .from('questionnaire_questions')
      .insert(questions.map(({ id: _q, created_at: _qc, ...q }) => ({ ...q, template_id: copy.id })))
    if (qErr) {
      // Rather no copy than one without its questions.
      await deleteQuestionnaireTemplate(copy.id).catch(() => {})
      throw qErr
    }
  }
  return copy
}

// ── Questions ─────────────────────────────────────────────────────────────────

export async function createQuestion(templateId, { type, label, options, required, sortOrder }) {
  const { data, error } = await supabase
    .from('questionnaire_questions')
    .insert({
      template_id: templateId,
      type,
      label,
      options: options || null,
      required: required || false,
      sort_order: sortOrder ?? 0,
    })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function updateQuestion(id, { type, label, options, required }) {
  const { data, error } = await supabase
    .from('questionnaire_questions')
    .update({ type, label, options: options || null, required: required || false })
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return data
}

export async function deleteQuestion(id) {
  const { error } = await supabase
    .from('questionnaire_questions')
    .delete()
    .eq('id', id)
  if (error) throw error
}

export async function reorderQuestions(questions) {
  // questions: array of { id, sort_order }
  const updates = questions.map(q =>
    supabase
      .from('questionnaire_questions')
      .update({ sort_order: q.sort_order })
      .eq('id', q.id)
  )
  await Promise.all(updates)
}
