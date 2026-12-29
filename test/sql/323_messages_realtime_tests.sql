-- Behaviour tests for 161 (Realtime pings). Fresh copy, as postgres.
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

insert into photographers (id) values ('aaaaaaaa-0000-0000-0000-000000000001');
insert into clients (id, photographer_id, first_name, last_name, email, portal_token) values
  ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Emma', 'Hale', 'emma@example.com', 'tok-c1');
insert into sessions (id, photographer_id, client_id, name, session_date, chat_enabled) values
  ('51000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Hale wedding', '2026-06-14', true);

\echo '-- Realtime is not there at all: messages still work'
select t_eq('a message goes through without Realtime',
  portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'first', gen_random_uuid())->>'ok', 'true');

\echo '-- a stand-in for Supabase''s realtime.send that records what it was asked to send'
create schema realtime;
create table realtime.ping_log (id serial primary key, topic text, event text, payload text, is_private boolean);
create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language sql as $$
  insert into realtime.ping_log (topic, event, payload, is_private) values (topic, event, payload::text, private);
$$;
grant usage on schema realtime to public;
grant execute on function realtime.send(jsonb, text, text, boolean) to public;

select id as conv1 from conversations \gset
select id as m_first from messages where body = 'first' \gset

\echo '-- a client message pings the studio and the client''s portal'
truncate realtime.ping_log;
select portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'second', gen_random_uuid()) \gset
select t_eq('two pings', (select count(*) from realtime.ping_log), 2::bigint);
select t_eq('studio topic', (select count(*) from realtime.ping_log where topic = 'photographer:aaaaaaaa-0000-0000-0000-000000000001'), 1::bigint);
select t_eq('portal topic', (select count(*) from realtime.ping_log where topic = 'portal:tok-c1'), 1::bigint);
select t_eq('event is ping, no content, not private',
  (select count(*) from realtime.ping_log where event = 'ping' and payload = '{}' and is_private = false), 2::bigint);

\echo '-- a studio message pings both too'
truncate realtime.ping_log;
select fv_add_message(:'conv1', true, 'hello back', gen_random_uuid()) \gset
select t_eq('studio message: two pings', (select count(*) from realtime.ping_log), 2::bigint);

\echo '-- hide and unhide ping'
truncate realtime.ping_log;
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select photographer_hide_message(:'m_first');
reset role;
select t_eq('hide: two pings', (select count(*) from realtime.ping_log), 2::bigint);
truncate realtime.ping_log;
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select photographer_unhide_message(:'m_first');
reset role;
select t_eq('unhide: two pings', (select count(*) from realtime.ping_log), 2::bigint);

\echo '-- lock and unlock ping; reading does not'
truncate realtime.ping_log;
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select photographer_set_closed(:'conv1', true);
reset role;
select t_eq('lock: two pings', (select count(*) from realtime.ping_log), 2::bigint);
truncate realtime.ping_log;
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select photographer_set_closed(:'conv1', true);
select photographer_mark_read(:'conv1');
reset role;
select t_eq('locking an already locked chat and reading ping nothing', (select count(*) from realtime.ping_log), 0::bigint);
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select photographer_set_closed(:'conv1', false);
reset role;
select t_eq('unlock: two pings', (select count(*) from realtime.ping_log), 2::bigint);

\echo '-- the ping functions are not callable from outside'
set role anon;
do $$ begin
  begin perform fv_realtime_ping('x'); raise exception 'FAIL: anon could ping';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set role authenticated;
do $$ begin
  begin perform fv_ping_conversation(gen_random_uuid()); raise exception 'FAIL: authenticated could ping';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'ok  ping functions are internal';

\echo '-- a failing realtime.send never blocks a message'
create or replace function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language plpgsql as $$
begin raise exception 'realtime is down'; end $$;
select t_eq('a message still goes through when sending fails',
  fv_add_message(:'conv1', true, 'still here', gen_random_uuid())::text is not null, true);
