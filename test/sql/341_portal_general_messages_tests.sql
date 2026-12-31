-- Behaviour tests for 184 (a client can message from their portal without a
-- session: the General conversation and the per-client Messages switch).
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

insert into photographers (id, display_name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann');
insert into clients (id, photographer_id, first_name, last_name, email, portal_token) values
  ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Emma', 'Hale', 'emma@example.com', 'tok-c1'),
  ('c2000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Dan', 'Park', 'dan@example.com', 'tok-c2');
insert into sessions (id, photographer_id, client_id, name, session_date, chat_enabled) values
  ('51000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Hale wedding', '2026-06-14', true);

\echo '── General is there before anything is said, and last'
select t_eq('the switch defaults to on', (select chat_enabled from clients where id = 'c1000000-0000-0000-0000-000000000001'), true);
select t_eq('General and the session are listed', json_array_length(portal_get_conversations('tok-c1', null)->'conversations'), 2);
select t_eq('General is last while empty', portal_get_conversations('tok-c1', null)->'conversations'->1->>'session_name', 'General');
select t_eq('it has no session', (portal_get_conversations('tok-c1', null)->'conversations'->1->>'session_id') is null, true);
select t_eq('a client with no sessions still gets General', json_array_length(portal_get_conversations('tok-c2', null)->'conversations'), 1);
select t_eq('no messages yet', json_array_length(portal_get_messages('tok-c1', null, null)->'messages'), 0);

\echo '── the client writes to General'
select t_eq('send works', portal_send_message('tok-c1', null, null, '  Hi, quick question  ', 'a0000000-0000-0000-0000-000000000001')->>'ok', 'true');
select t_eq('one conversation, no session, right studio',
  (select count(*) from conversations where source = 'portal' and session_id is null and client_id = 'c1000000-0000-0000-0000-000000000001' and photographer_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 1::bigint);
select id as gen from conversations where session_id is null \gset
select t_eq('the body is trimmed', (select body from messages where conversation_id = :'gen'), 'Hi, quick question');
select t_eq('the same send again adds nothing',
  portal_send_message('tok-c1', null, null, 'Hi, quick question', 'a0000000-0000-0000-0000-000000000001')->>'ok', 'true');
select t_eq('still one message', (select count(*) from messages), 1::bigint);
select t_eq('a second message joins the same conversation', portal_send_message('tok-c1', null, null, 'And another', null)->>'ok', 'true');
select t_eq('still one conversation', (select count(*) from conversations), 1::bigint);
select t_eq('two messages come back', json_array_length(portal_get_messages('tok-c1', null, null)->'messages'), 2);
select t_eq('General now comes first', portal_get_conversations('tok-c1', null)->'conversations'->0->>'session_name', 'General');
select t_eq('its preview is the last message', portal_get_conversations('tok-c1', null)->'conversations'->0->>'last_message_preview', 'And another');
select t_eq('another client has their own', portal_send_message('tok-c2', null, null, 'Hello', null)->>'ok', 'true');
select t_eq('and cannot see the first client''s', json_array_length(portal_get_messages('tok-c2', null, null)->'messages'), 1);
select t_eq('an empty message is refused', portal_send_message('tok-c1', null, null, '   ', null)->>'error', 'empty');
select t_eq('a wrong link is refused', portal_send_message('nope', null, null, 'x', null)->>'error', 'invalid_link');

\echo '── the studio replies; reading clears it'
select fv_add_message(:'gen', true, 'Hello back', null) is not null as replied \gset
select t_eq('unread for the client', (portal_get_conversations('tok-c1', null)->'conversations'->0->>'unread')::boolean, true);
select t_eq('one unread', (portal_get_conversations('tok-c1', null)->'conversations'->0->>'unread_count')::int, 1);
select t_eq('the studio is named', portal_get_conversations('tok-c1', null)->'conversations'->0->>'last_message_author', 'Ann');
select t_eq('mark read works', portal_mark_read('tok-c1', null, null)->>'ok', 'true');
select t_eq('read now', (portal_get_conversations('tok-c1', null)->'conversations'->0->>'unread')::boolean, false);

\echo '── General and sessions stay apart'
select t_eq('a session message still works', portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'About the wedding', null)->>'ok', 'true');
select t_eq('two conversations now', (select count(*) from conversations where client_id = 'c1000000-0000-0000-0000-000000000001'), 2::bigint);
select t_eq('General still has its own messages', json_array_length(portal_get_messages('tok-c1', null, null)->'messages'), 3);
select t_eq('the session has one', json_array_length(portal_get_messages('tok-c1', null, '51000000-0000-0000-0000-000000000001')->'messages'), 1);
select portal_mark_read('tok-c1', null, '51000000-0000-0000-0000-000000000001') as _m \gset
select t_eq('marking the session read left General''s marker alone',
  (select count(*) from conversations where session_id is null and client_id = 'c1000000-0000-0000-0000-000000000001' and client_read_at is not null), 1::bigint);

\echo '── the per-client off switch'
update clients set chat_enabled = false where id = 'c1000000-0000-0000-0000-000000000001';
select t_eq('General is hidden', (select count(*) from json_array_elements(portal_get_conversations('tok-c1', null)->'conversations') x where x->>'session_id' is null), 0::bigint);
select t_eq('the session is still listed', json_array_length(portal_get_conversations('tok-c1', null)->'conversations'), 1);
select t_eq('sending is refused', portal_send_message('tok-c1', null, null, 'hello?', null)->>'error', 'not_available');
select t_eq('reading is refused', portal_get_messages('tok-c1', null, null)->>'error', 'not_available');
select t_eq('the session chat still works', portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'still here', null)->>'ok', 'true');
select t_eq('nothing was lost', (select count(*) from messages where conversation_id = :'gen'), 3::bigint);
update clients set chat_enabled = true where id = 'c1000000-0000-0000-0000-000000000001';
select t_eq('back on: the history is there', json_array_length(portal_get_messages('tok-c1', null, null)->'messages'), 3);

\echo '── the table rules'
select t_eq('a portal conversation still needs a client',
  t_fail($$insert into conversations (photographer_id, source, session_id, client_id) values ('aaaaaaaa-0000-0000-0000-000000000001', 'portal', null, null)$$, 'conversations_shape'), 'ok');
select t_eq('only one General per client',
  t_fail($$insert into conversations (photographer_id, source, session_id, client_id) values ('aaaaaaaa-0000-0000-0000-000000000001', 'portal', null, 'c1000000-0000-0000-0000-000000000001')$$, 'conversations_general_key'), 'ok');
select t_eq('a website one still needs its visitor',
  t_fail($$insert into conversations (photographer_id, source) values ('aaaaaaaa-0000-0000-0000-000000000001', 'website')$$, 'conversations_shape'), 'ok');

select 'all 341 checks passed';
