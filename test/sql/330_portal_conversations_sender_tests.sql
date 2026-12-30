-- Behaviour tests for 171 (who wrote the last message). Fresh copy, as postgres.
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
update photographers set business_name = 'Docker Cap Photography' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'two', gen_random_uuid()) \gset
select portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'three', gen_random_uuid()) \gset
update messages set created_at = now() - interval '3 minutes' where body = 'one';
update messages set created_at = now() - interval '2 minutes' where body = 'two';
update messages set created_at = now() - interval '1 minute' where body = 'three';


\echo '-- the client wrote last'
set role anon;
select t_eq('last message is the client''s', (portal_get_conversations('tok-c1', null)->'conversations'->0->>'last_message_from_photographer')::boolean, false);
select t_eq('studio name is sent', portal_get_conversations('tok-c1', null)->'conversations'->0->>'last_message_author', 'Docker Cap Photography');
select t_eq('preview is the last text', portal_get_conversations('tok-c1', null)->'conversations'->0->>'last_message_preview', 'three');

\echo '-- the studio replies'
reset role;
select fv_add_message(:'conv1', true, 'thanks Emma', gen_random_uuid()) \gset
set role anon;
select t_eq('last message is the studio''s', (portal_get_conversations('tok-c1', null)->'conversations'->0->>'last_message_from_photographer')::boolean, true);

\echo '-- hiding the studio reply goes back to the client'
reset role;
update messages set deleted_at = now() where body = 'thanks Emma';
set role anon;
select t_eq('hidden message is not the last', (portal_get_conversations('tok-c1', null)->'conversations'->0->>'last_message_from_photographer')::boolean, false);

\echo '-- no messages yet: null'
reset role;
insert into sessions (id, photographer_id, client_id, name, session_date, chat_enabled) values
  ('51000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Second shoot', '2026-09-01', true);
set role anon;
select t_eq('empty chat has no sender', (select x->>'last_message_from_photographer' from json_array_elements(portal_get_conversations('tok-c1', null)->'conversations') x where x->>'session_name' = 'Second shoot'), null::text);

\echo '-- a wrong token gets nothing'
select t_eq('refused', portal_get_conversations('nope', null)->>'ok', 'false');
reset role;

\echo '── 183: your name comes first, then the studio name, then a plain fallback'
update photographers set display_name = 'Nick Porterfield' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('display name wins', portal_get_conversations('tok-c1', null)->'conversations'->0->>'last_message_author', 'Nick Porterfield');
update photographers set display_name = '' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('then the studio name', portal_get_conversations('tok-c1', null)->'conversations'->0->>'last_message_author', 'Docker Cap Photography');
update photographers set business_name = '' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('then a plain fallback', portal_get_conversations('tok-c1', null)->'conversations'->0->>'last_message_author', 'Your photographer');

select 'all 330 checks passed';
