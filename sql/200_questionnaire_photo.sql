-- 200_questionnaire_photo.sql
--
-- The questionnaire page (/submit) looks like the booth's other customer pages
-- and gets the order page's photo at the top when it has no cover of its own.
--
-- Only get_submit_form_data changes: the same as in 196, plus 'photo'. Safe to
-- run again. Undo: run get_submit_form_data from 196.

begin;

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
    -- The order page's photo, for a questionnaire without a cover of its own.
    'photo', (
      SELECT jsonb_build_object('cover_key', o.cover_key, 'cover_x', o.cover_x, 'cover_y', o.cover_y, 'cover_zoom', o.cover_zoom)
      FROM order_pages o
      WHERE o.photographer_id = v_session.photographer_id AND o.cover_key IS NOT NULL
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

commit;
