-- 196_questionnaire_under_18.sql
-- Questionnaires: an optional built-in question, "Is anyone in these photos
-- under 18?". If yes, the form asks for a parent or guardian's name, email
-- and agreement instead.
--
--   questionnaire_templates.ask_under_18  the switch, off by default
--   session_submissions.under_18          the answer; null when not asked
--
-- Both functions are the live versions of Dec 31, 2026 with only this added.
-- Their grants stay as they are. Safe to run twice.
--
-- Run after: 195_sign_style.sql, before the app update.

begin;

alter table public.questionnaire_templates add column if not exists ask_under_18 boolean not null default false;
alter table public.session_submissions add column if not exists under_18 boolean;

CREATE OR REPLACE FUNCTION public.get_submit_form_data(p_token text, p_questionnaire_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_session sessions%ROWTYPE;
  v_result jsonb;
BEGIN
  SELECT * INTO v_session FROM sessions WHERE submit_token = p_token;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('type', 'not_found');
  END IF;

  SELECT jsonb_build_object(
    'type', 'found',
    'id', v_session.id,
    'name', v_session.name,
    'description', v_session.description,
    'mode', v_session.mode,
    'session_type', v_session.type,
    'submit_token', v_session.submit_token,
    'questionnaire_templates', (
      CASE WHEN p_questionnaire_id IS NULL THEN NULL ELSE (
        SELECT jsonb_build_object(
          'id', qt.id,
          'name', qt.name,
          'header_text', qt.header_text,
          'require_agreement', qt.require_agreement,
          'agreement_label', qt.agreement_label,
          'confirmation_message', qt.confirmation_message,
          'collect_email', qt.collect_email,
          'collect_name', qt.collect_name,
          'ask_under_18', qt.ask_under_18,
          'redirect_url', qt.redirect_url,
          'redirect_label', qt.redirect_label,
          'redirect_auto', qt.redirect_auto,
          'redirect_delay_seconds', qt.redirect_delay_seconds,
          'cover_image_r2_key', qt.cover_image_r2_key,
          'cover_focus_x', qt.cover_focus_x,
          'cover_focus_y', qt.cover_focus_y,
          'questionnaire_questions', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
              'id', qq.id,
              'type', qq.type,
              'label', qq.label,
              'options', qq.options,
              'required', qq.required,
              'sort_order', qq.sort_order
            ) ORDER BY qq.sort_order ASC)
            FROM questionnaire_questions qq
            WHERE qq.template_id = qt.id
          ), '[]'::jsonb)
        )
        FROM questionnaire_templates qt
        WHERE qt.id = p_questionnaire_id
      ) END
    ),
    'branding', (
      SELECT CASE WHEN m.id IS NOT NULL THEN
        jsonb_build_object(
          'has_microsite', true,
          'studio_name', COALESCE(m.studio_name, p.business_name, p.display_name),
          'logo_r2_key', COALESCE(m.logo_r2_key, p.logo_r2_key),
          'logo_dark_r2_key', m.logo_dark_r2_key,
          'theme', m.theme,
          'accent_color', m.accent_color,
          'font_pairing', m.font_pairing,
          'custom_display_font', m.custom_display_font,
          'custom_body_font', m.custom_body_font,
          'radius', m.radius
        )
      ELSE
        jsonb_build_object(
          'has_microsite', false,
          'studio_name', COALESCE(p.business_name, p.display_name),
          'logo_r2_key', p.logo_r2_key
        )
      END
      FROM photographers p
      LEFT JOIN microsites m ON m.photographer_id = p.id AND m.enabled = true
      WHERE p.id = v_session.photographer_id
    )
  ) INTO v_result;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.submit_session_form(p_token text, p_submission jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_session_id uuid;
  v_photographer_id uuid;
  v_questionnaire_id uuid := nullif(p_submission ->> 'questionnaire_id', '')::uuid;
  v_agreed boolean := coalesce((p_submission ->> 'agreed_to_terms')::boolean, false);
  v_asked boolean;
  v_id uuid;
begin
  if p_token is null or length(p_token) > 200 then
    raise exception 'This form link is not valid.';
  end if;
  if pg_column_size(p_submission) > 262144 then
    raise exception 'This submission is too large.';
  end if;

  select id, photographer_id into v_session_id, v_photographer_id from sessions where submit_token = p_token;
  if v_session_id is null then
    raise exception 'This form link is not valid.';
  end if;

  if v_questionnaire_id is not null then
    select ask_under_18 into v_asked from questionnaire_templates where id = v_questionnaire_id and photographer_id = v_photographer_id;
    if not found then
      raise exception 'This form link is not valid.';
    end if;
  end if;

  insert into session_submissions (session_id, email, credit_handle, questions, answers,
                                   agreed_to_terms, agreed_at, submitted_at, questionnaire_id, under_18)
  select v_session_id, left(btrim(r.email), 254), left(nullif(btrim(r.credit_handle), ''), 200),
         r.questions, r.answers, v_agreed, case when v_agreed then now() end, now(), v_questionnaire_id,
         case when v_asked then (p_submission ->> 'under_18')::boolean end
  from jsonb_populate_record(null::session_submissions, jsonb_build_object(
         'email', p_submission -> 'email',
         'credit_handle', p_submission -> 'credit_handle',
         'questions', p_submission -> 'questions',
         'answers', p_submission -> 'answers')) r
  returning id into v_id;
  return v_id;
end $function$;

commit;

-- ── Rollback ─────────────────────────────────────────────────────────────
-- Run 083's get_submit_form_data and 135's submit_session_form again, then:
--   alter table public.questionnaire_templates drop column ask_under_18;
--   alter table public.session_submissions drop column under_18;
