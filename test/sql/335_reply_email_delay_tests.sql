-- Behaviour tests for 162 (Messages notifications). Fresh copy, as postgres.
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

alter table clients add column portal_password_hash text, add column portal_password_attempts integer not null default 0,
  add column portal_password_locked_until timestamptz, add column portal_password_last_attempt_at timestamptz;

insert into photographers (id, display_name, business_name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann', 'Ann Studio');
insert into clients (id, photographer_id, first_name, last_name, email, portal_token) values
  ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Emma', 'Hale', 'emma@example.com', 'tok-c1'),
  ('c2000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'Jake', 'Stone', 'jake@example.com', 'tok-c2');
insert into sessions (id, photographer_id, client_id, name, session_date, chat_enabled) values
  ('51000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Hale wedding', '2026-06-14', true),
  ('52000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000002', 'Stone portraits', '2026-07-01', true);
insert into vault.decrypted_secrets values ('activity_push_secret', 'shh');

create or replace function t_bell() returns bigint language sql as $$ select count(*) from notifications where type = 'message' $$;
create or replace function t_push_calls() returns bigint language sql as $$ select count(*) from net.calls where url like '%send-activity-push' $$;
create or replace function t_push_last() returns jsonb language sql as $$ select body from net.calls where url like '%send-activity-push' order by id desc limit 1 $$;
create or replace function t_mail_calls() returns bigint language sql as $$ select count(*) from net.calls where url like '%send-message-replies' $$;
create or replace function t_mail_last() returns jsonb language sql as $$ select body from net.calls where url like '%send-message-replies' order by id desc limit 1 $$;
-- Moves every message that has not been pushed / emailed back in time.
create or replace function t_age(p interval) returns void language sql as $$
  update messages set created_at = created_at - p where (not from_photographer and pushed_at is null) or (from_photographer and reply_emailed_at is null) $$;


\echo '-- the setting'
select t_eq('default is 10', (select column_default from information_schema.columns
  where table_name = 'email_notification_preferences' and column_name = 'reply_email_delay_minutes'), '10');
select t_fail($$insert into email_notification_preferences (photographer_id, reply_email_delay_minutes) values ('aaaaaaaa-0000-0000-0000-000000000001', 0)$$, 'reply_email_delay_minutes_range');
select t_fail($$insert into email_notification_preferences (photographer_id, reply_email_delay_minutes) values ('aaaaaaaa-0000-0000-0000-000000000001', 121)$$, 'reply_email_delay_minutes_range');

\echo '-- no row: still 10 minutes'
select portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'Hi', gen_random_uuid()) \gset
select id as conv1 from conversations where client_id = 'c1000000-0000-0000-0000-000000000001' \gset
update conversations set client_read_at = now() - interval '1 day';
select fv_add_message(:'conv1', true, 'Hello Emma', gen_random_uuid()) is not null as a;
select t_age('9 minutes');
select t_eq('nothing at 9', flush_message_replies(), 0);
select t_age('2 minutes');
select t_eq('sent after 10', flush_message_replies(), 1);
select t_eq('one email', t_mail_calls(), 1::bigint);

\echo '-- shorter wait'
insert into email_notification_preferences (photographer_id, reply_email_delay_minutes) values ('aaaaaaaa-0000-0000-0000-000000000001', 3);
select fv_add_message(:'conv1', true, 'Another', gen_random_uuid()) is not null as b;
select t_age('2 minutes');
select t_eq('nothing at 2 with a 3 minute wait', flush_message_replies(), 0);
select t_age('2 minutes');
select t_eq('sent at 4', flush_message_replies(), 1);
select t_eq('second email', t_mail_calls(), 2::bigint);

\echo '-- longer wait'
update email_notification_preferences set reply_email_delay_minutes = 30 where photographer_id = 'aaaaaaaa-0000-0000-0000-000000000001';
select fv_add_message(:'conv1', true, 'Third', gen_random_uuid()) is not null as c;
select t_age('11 minutes');
select t_eq('nothing at 11 with a 30 minute wait', flush_message_replies(), 0);
select t_age('20 minutes');
select t_eq('sent at 31', flush_message_replies(), 1);
select t_eq('third email', t_mail_calls(), 3::bigint);

\echo '-- one photographer''s setting does not move another''s'
insert into photographers (id, display_name, business_name) values ('bbbbbbbb-0000-0000-0000-000000000002', 'Bea', 'Bea Studio');
insert into clients (id, photographer_id, first_name, last_name, email, portal_token) values
  ('c3000000-0000-0000-0000-000000000003', 'bbbbbbbb-0000-0000-0000-000000000002', 'Lena', 'Ford', 'lena@example.com', 'tok-c3');
insert into sessions (id, photographer_id, client_id, name, session_date, chat_enabled) values
  ('53000000-0000-0000-0000-000000000003', 'bbbbbbbb-0000-0000-0000-000000000002', 'c3000000-0000-0000-0000-000000000003', 'Ford family', '2026-08-01', true);
select portal_send_message('tok-c3', null, '53000000-0000-0000-0000-000000000003', 'Hi Bea', gen_random_uuid()) \gset
select id as conv3 from conversations where client_id = 'c3000000-0000-0000-0000-000000000003' \gset
update conversations set client_read_at = now() - interval '1 day' where id = :'conv3';
select fv_add_message(:'conv3', true, 'Hi Lena', gen_random_uuid()) is not null as d;
select t_age('11 minutes');
select t_eq('Bea has no setting: 10 minutes applies', flush_message_replies(), 1);
select t_eq('her email went', t_mail_calls(), 4::bigint);
