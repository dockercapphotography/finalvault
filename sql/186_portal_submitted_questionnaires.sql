-- v1.7.3: the client portal shows questionnaires the client has already
-- submitted ("Submitted") and lets them read their own answers ("View answers").
--
-- Two portal functions, same token + password credential as the portal
-- messages functions (fv_portal_check). They are read-only and add no data.
--
--   portal_get_submitted_questionnaires(token, password)
--       the client's submitted questionnaires, newest first, one per session
--       and questionnaire (the latest submission).
--   portal_get_questionnaire_answers(token, password, submission_id)
--       the questions and answers of one of the client's own submissions.
--       The IP address and browser details that are stored with a submission
--       are never returned.
--
-- A submission belongs to the client the same way the outstanding list
-- decides it: it is on one of the client's sessions and its email matches the
-- client's email (lowercased, trimmed). session_submissions.client_id is not
-- reliable, so it is not used.
--
-- Safe to run twice. To undo:
--   drop function public.portal_get_submitted_questionnaires(text, text);
--   drop function public.portal_get_questionnaire_answers(text, text, uuid);

create or replace function public.portal_get_submitted_questionnaires(p_token text, p_password text default null)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare
  chk record;
  v_email text;
begin
  select * into chk from fv_portal_check(p_token, p_password);
  if chk.status <> 'ok' then
    return json_build_object('ok', false, 'error', chk.status, 'retry_after_seconds', chk.retry_after_seconds);
  end if;

  select lower(trim(email)) into v_email from clients where id = chk.client_id;
  if v_email is null or v_email = '' then
    return json_build_object('ok', true, 'submitted', '[]'::json);
  end if;

  return json_build_object('ok', true, 'submitted', coalesce((
    select json_agg(json_build_object(
      'submission_id', x.id,
      'session_id', x.session_id,
      'session_name', x.session_name,
      'questionnaire_id', x.questionnaire_id,
      'questionnaire_name', coalesce(x.questionnaire_name, 'Questionnaire'),
      'submitted_at', x.submitted_at
    ) order by x.submitted_at desc nulls last)
    from (
      select distinct on (ss.session_id, ss.questionnaire_id)
             ss.id, ss.session_id, ss.questionnaire_id, ss.submitted_at,
             s.name as session_name, qt.name as questionnaire_name
        from session_submissions ss
        join sessions s on s.id = ss.session_id and s.client_id = chk.client_id
        left join questionnaire_templates qt on qt.id = ss.questionnaire_id
       where lower(trim(ss.email)) = v_email
       order by ss.session_id, ss.questionnaire_id, ss.submitted_at desc nulls last
    ) x
  ), '[]'::json));
end $$;

create or replace function public.portal_get_questionnaire_answers(p_token text, p_password text, p_submission_id uuid)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare
  chk record;
  v_email text;
  r record;
begin
  select * into chk from fv_portal_check(p_token, p_password);
  if chk.status <> 'ok' then
    return json_build_object('ok', false, 'error', chk.status, 'retry_after_seconds', chk.retry_after_seconds);
  end if;

  select lower(trim(email)) into v_email from clients where id = chk.client_id;
  select ss.id, ss.questions, ss.answers, ss.submitted_at, s.name as session_name, qt.name as questionnaire_name
    into r
    from session_submissions ss
    join sessions s on s.id = ss.session_id and s.client_id = chk.client_id
    left join questionnaire_templates qt on qt.id = ss.questionnaire_id
   where ss.id = p_submission_id
     and v_email is not null and v_email <> ''
     and lower(trim(ss.email)) = v_email;
  if r.id is null then
    return json_build_object('ok', false, 'error', 'not_found');
  end if;

  return json_build_object('ok', true, 'submission', json_build_object(
    'id', r.id,
    'session_name', r.session_name,
    'questionnaire_name', coalesce(r.questionnaire_name, 'Questionnaire'),
    'submitted_at', r.submitted_at,
    'questions', coalesce(r.questions, '[]'::jsonb),
    'answers', coalesce(r.answers, '{}'::jsonb)
  ));
end $$;

revoke all on function public.portal_get_submitted_questionnaires(text, text) from public;
revoke all on function public.portal_get_questionnaire_answers(text, text, uuid) from public;
grant execute on function public.portal_get_submitted_questionnaires(text, text) to anon, authenticated, service_role;
grant execute on function public.portal_get_questionnaire_answers(text, text, uuid) to anon, authenticated, service_role;
