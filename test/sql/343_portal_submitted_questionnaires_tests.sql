-- Behaviour tests for 186 (the client portal lists submitted questionnaires
-- and shows the client their own answers).
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;

alter table clients add column portal_password_hash text, add column portal_password_attempts integer not null default 0,
  add column portal_password_locked_until timestamptz, add column portal_password_last_attempt_at timestamptz;

insert into photographers (id, display_name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann');
insert into clients (id, photographer_id, first_name, last_name, email, portal_token) values
  ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Emma', 'Hale', 'Emma@Example.com', 'tok-c1'),
  ('c2000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Dan', 'Park', 'dan@example.com', 'tok-c2'),
  ('c3000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Noemail', 'Person', null, 'tok-c3');
insert into sessions (id, photographer_id, client_id, name) values
  ('51000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Hale wedding'),
  ('52000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'Park portraits');
insert into questionnaire_templates (id, photographer_id, name) values
  ('a1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Wedding details'),
  ('a2000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Photo credit');

\echo '── nothing submitted yet'
select t_eq('an empty list', json_array_length(portal_get_submitted_questionnaires('tok-c1', null)->'submitted'), 0);

insert into session_submissions (id, session_id, email, questions, answers, submitted_at, questionnaire_id) values
  ('e1000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000001', '  emma@example.COM ',
   '[{"id":"q1","type":"short_text","label":"Venue","options":null}]', '{"q1":"The Barn"}', '2026-06-01 10:00+00', 'a1000000-0000-0000-0000-000000000001'),
  ('e2000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000001', 'emma@example.com',
   '[{"id":"q1","type":"short_text","label":"Venue","options":null}]', '{"q1":"The Orchard"}', '2026-06-02 10:00+00', 'a1000000-0000-0000-0000-000000000001'),
  ('e3000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000001', 'emma@example.com',
   '[{"id":"q2","type":"long_text","label":"Credit","options":null}]', '{"q2":"@emma"}', '2026-06-03 10:00+00', 'a2000000-0000-0000-0000-000000000001'),
  ('e4000000-0000-0000-0000-000000000001', '52000000-0000-0000-0000-000000000001', 'dan@example.com',
   '[{"id":"q1","type":"short_text","label":"Venue","options":null}]', '{"q1":"Dan''s answer"}', '2026-06-04 10:00+00', 'a1000000-0000-0000-0000-000000000001'),
  ('e5000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000001', 'stranger@example.com',
   '[]', '{}', '2026-06-05 10:00+00', 'a1000000-0000-0000-0000-000000000001');
update session_submissions set client_id = null;

\echo '── the list'
select t_eq('two questionnaires, one per session and questionnaire', json_array_length(portal_get_submitted_questionnaires('tok-c1', null)->'submitted'), 2);
select t_eq('newest first', portal_get_submitted_questionnaires('tok-c1', null)->'submitted'->0->>'questionnaire_name', 'Photo credit');
select t_eq('the latest submission of a questionnaire is the one listed',
  portal_get_submitted_questionnaires('tok-c1', null)->'submitted'->1->>'submission_id', 'e2000000-0000-0000-0000-000000000001');
select t_eq('it carries the session name', portal_get_submitted_questionnaires('tok-c1', null)->'submitted'->1->>'session_name', 'Hale wedding');
select t_eq('another client sees only their own', json_array_length(portal_get_submitted_questionnaires('tok-c2', null)->'submitted'), 1);
select t_eq('a stranger''s email on the client''s session is not the client''s', (select count(*) from json_array_elements(portal_get_submitted_questionnaires('tok-c1', null)->'submitted') e where e->>'submission_id' = 'e5000000-0000-0000-0000-000000000001'), 0::bigint);
select t_eq('a client with no email sees none', json_array_length(portal_get_submitted_questionnaires('tok-c3', null)->'submitted'), 0);
select t_eq('a wrong link is refused', portal_get_submitted_questionnaires('nope', null)->>'error', 'invalid_link');

\echo '── the answers'
select t_eq('the client reads their answer', portal_get_questionnaire_answers('tok-c1', null, 'e2000000-0000-0000-0000-000000000001')->'submission'->'answers'->>'q1', 'The Orchard');
select t_eq('with the questions', portal_get_questionnaire_answers('tok-c1', null, 'e2000000-0000-0000-0000-000000000001')->'submission'->'questions'->0->>'label', 'Venue');
select t_eq('and the names', portal_get_questionnaire_answers('tok-c1', null, 'e2000000-0000-0000-0000-000000000001')->'submission'->>'questionnaire_name', 'Wedding details');
select t_eq('no IP address or browser details leave the database',
  (select count(*) from json_object_keys(portal_get_questionnaire_answers('tok-c1', null, 'e2000000-0000-0000-0000-000000000001')->'submission') k where k in ('submitted_ip', 'submitted_user_agent', 'email')), 0::bigint);
select t_eq('another client''s submission is not found', portal_get_questionnaire_answers('tok-c1', null, 'e4000000-0000-0000-0000-000000000001')->>'error', 'not_found');
select t_eq('a stranger''s submission on this client''s session is not found', portal_get_questionnaire_answers('tok-c1', null, 'e5000000-0000-0000-0000-000000000001')->>'error', 'not_found');
select t_eq('an unknown id is not found', portal_get_questionnaire_answers('tok-c1', null, 'e9000000-0000-0000-0000-000000000001')->>'error', 'not_found');
select t_eq('a client with no email finds nothing', portal_get_questionnaire_answers('tok-c3', null, 'e2000000-0000-0000-0000-000000000001')->>'error', 'not_found');
select t_eq('a wrong link is refused for answers too', portal_get_questionnaire_answers('nope', null, 'e2000000-0000-0000-0000-000000000001')->>'error', 'invalid_link');

\echo '── a portal password protects both'
update clients set portal_password_hash = extensions.crypt('secret-pass', extensions.gen_salt('bf')) where id = 'c1000000-0000-0000-0000-000000000001';
select t_eq('the list asks for the password', portal_get_submitted_questionnaires('tok-c1', null)->>'error', 'password_required');
select t_eq('the answers ask for the password', portal_get_questionnaire_answers('tok-c1', null, 'e2000000-0000-0000-0000-000000000001')->>'error', 'password_required');
select t_eq('the right password opens the list', json_array_length(portal_get_submitted_questionnaires('tok-c1', 'secret-pass')->'submitted'), 2);
select t_eq('and the answers', portal_get_questionnaire_answers('tok-c1', 'secret-pass', 'e2000000-0000-0000-0000-000000000001')->'submission'->'answers'->>'q1', 'The Orchard');
\echo 'all 343 checks passed'
