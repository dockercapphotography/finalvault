-- Behaviour tests for 140 (shot list email templates and send log). Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_fail(p_sql text, p_expect text) returns text language plpgsql as $$
begin
  begin execute p_sql;
  exception when others then
    if sqlerrm ilike '%' || p_expect || '%' then return 'ok'; end if;
    raise exception 'FAIL: % -> wrong error: %', p_sql, sqlerrm;
  end;
  raise exception 'FAIL: expected error "%" but succeeded: %', p_expect, p_sql;
end $$;
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;
grant execute on function t_fail(text, text), t_eq(text, anyelement, anyelement) to authenticated, anon, service_role;

insert into photographers (id, display_name, business_name) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann', 'Ann Studio'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'Bob', 'Bob Studio');
insert into sessions (id, photographer_id, name, type) values
  ('51000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Emma & Jake', 'Engagement');
insert into session_shot_lists (id, session_id, share_token) values
  ('5a000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000001', 'tok-mail');

\echo '── templates'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into shot_list_email_templates (id, photographer_id, name, subject, body) values
  ('7a000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Couples', 'Pick your poses', 'Hi {{client_first_name}}'),
  ('7a000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'Cosplay', 'Your shot list', '');
select t_fail($$insert into shot_list_email_templates (photographer_id, name, subject) values ('bbbbbbbb-0000-0000-0000-000000000001', 'x', 'y')$$, 'row-level security');
select t_fail($$insert into shot_list_email_templates (photographer_id, name, subject) values ('aaaaaaaa-0000-0000-0000-000000000001', '  ', 'y')$$, 'name_check');
select t_fail($$insert into shot_list_email_templates (photographer_id, name, subject) values ('aaaaaaaa-0000-0000-0000-000000000001', 'x', '')$$, 'subject_check');

\echo '── default'
select set_default_shot_list_email_template('7a000000-0000-0000-0000-000000000001');
select t_eq('first default set', (select id::text from shot_list_email_templates where is_default), '7a000000-0000-0000-0000-000000000001');
select set_default_shot_list_email_template('7a000000-0000-0000-0000-000000000002');
select t_eq('switching leaves one default', (select count(*) from shot_list_email_templates where is_default), 1::bigint);
select t_eq('the new one is the default', (select id::text from shot_list_email_templates where is_default), '7a000000-0000-0000-0000-000000000002');
select set_default_shot_list_email_template(null);
select t_eq('null clears it', (select count(*) from shot_list_email_templates where is_default), 0::bigint);
select t_fail($$insert into shot_list_email_templates (photographer_id, name, subject, is_default) values ('aaaaaaaa-0000-0000-0000-000000000001', 'a', 'b', true), ('aaaaaaaa-0000-0000-0000-000000000001', 'c', 'd', true)$$, 'one_default');

\echo '── another photographer'
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
select t_eq('cannot see Ann''s templates', (select count(*) from shot_list_email_templates), 0::bigint);
select t_fail($$select set_default_shot_list_email_template('7a000000-0000-0000-0000-000000000001')$$, 'Template not found');
update shot_list_email_templates set name = 'mine' where id = '7a000000-0000-0000-0000-000000000001';
reset role;
select t_eq('Bob could not rename it', (select name from shot_list_email_templates where id = '7a000000-0000-0000-0000-000000000001'), 'Couples');

\echo '── signed out'
set role anon;
select t_fail($$select * from shot_list_email_templates$$, 'permission denied');
select t_fail($$select * from shot_list_email_log$$, 'permission denied');
select t_fail($$select set_default_shot_list_email_template(null)$$, 'permission denied');
reset role;

\echo '── send log'
set role service_role;
insert into shot_list_email_log (shot_list_id, photographer_id, sent_to, subject, resend_id) values
  ('5a000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'emma@example.com', 'Pick your poses', 're_1');
reset role;
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('the photographer reads their log', (select sent_to from shot_list_email_log), 'emma@example.com');
select t_fail($$insert into shot_list_email_log (shot_list_id, photographer_id, sent_to, subject) values ('5a000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'x@example.com', 's')$$, 'permission denied');
select t_fail($$delete from shot_list_email_log$$, 'permission denied');
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
select t_eq('others see none of it', (select count(*) from shot_list_email_log), 0::bigint);
reset role;

\echo '── deleting the list removes its log'
delete from session_shot_lists where id = '5a000000-0000-0000-0000-000000000001';
select t_eq('log gone with the list', (select count(*) from shot_list_email_log), 0::bigint);
