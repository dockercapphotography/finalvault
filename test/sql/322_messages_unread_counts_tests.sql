-- Behaviour tests for 160 (unread counts by message). Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;
grant execute on function t_eq(text, anyelement, anyelement) to authenticated, anon, service_role;

alter table clients add column portal_password_hash text, add column portal_password_attempts integer not null default 0,
  add column portal_password_locked_until timestamptz, add column portal_password_last_attempt_at timestamptz;

insert into photographers (id) values ('aaaaaaaa-0000-0000-0000-000000000001'), ('bbbbbbbb-0000-0000-0000-000000000001');
insert into clients (id, photographer_id, first_name, last_name, email, portal_token) values
  ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Emma', 'Hale', 'emma@example.com', 'tok-c1');
insert into sessions (id, photographer_id, client_id, name, session_date, chat_enabled) values
  ('51000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Hale wedding', '2026-06-14', true);

select portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'one', gen_random_uuid()) \gset
select id as conv1 from conversations \gset
select portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'two', gen_random_uuid()) \gset
select portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'three', gen_random_uuid()) \gset
update messages set created_at = now() - interval '3 minutes' where body = 'one';
update messages set created_at = now() - interval '2 minutes' where body = 'two';
update messages set created_at = now() - interval '1 minute' where body = 'three';

\echo '-- photographer counts messages'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('three unread messages in total', photographer_unread_count(), 3);
select t_eq('three in that conversation', (select unread from photographer_unread_counts() where conversation_id = :'conv1'), 3);
select photographer_hide_message((select id from messages where body = 'three'));
select t_eq('a hidden message is not counted', photographer_unread_count(), 2);
select photographer_unhide_message((select id from messages where body = 'three'));
select t_eq('unhidden: counted again', photographer_unread_count(), 3);
select photographer_mark_read(:'conv1');
select t_eq('read: total is zero', photographer_unread_count(), 0);
select t_eq('read: no row per conversation', (select count(*) from photographer_unread_counts()), 0::bigint);

\echo '-- a new message after reading counts as one'
reset role;
select portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'four', gen_random_uuid()) \gset
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('one new message', photographer_unread_count(), 1);

\echo '-- another photographer sees nothing of it'
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
select t_eq('other photographer total', photographer_unread_count(), 0);
select t_eq('other photographer rows', (select count(*) from photographer_unread_counts()), 0::bigint);

\echo '-- signed out cannot call it'
reset role;
set role anon;
do $$ begin
  begin perform photographer_unread_counts(); raise exception 'FAIL: anon could call it';
  exception when insufficient_privilege then null; end;
end $$;
select 'ok  anon refused';

\echo '-- the client portal counts studio messages'
reset role;
select fv_add_message(:'conv1', true, 'hi back', gen_random_uuid()) \gset
select fv_add_message(:'conv1', true, 'and another', gen_random_uuid()) \gset
set role anon;
select t_eq('portal unread_count is 2', (portal_get_conversations('tok-c1', null)->'conversations'->0->>'unread_count')::int, 2);
select portal_mark_read('tok-c1', null, '51000000-0000-0000-0000-000000000001');
select t_eq('portal read: zero', (portal_get_conversations('tok-c1', null)->'conversations'->0->>'unread_count')::int, 0);
reset role;
