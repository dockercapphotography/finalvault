-- Behaviour tests for 157 (Messages core: conversations, messages, portal and
-- photographer functions). Fresh copy, as postgres.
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

-- The stub's clients table has no portal password columns; add them as live has them.
alter table clients add column portal_password_hash text, add column portal_password_attempts integer not null default 0,
  add column portal_password_locked_until timestamptz, add column portal_password_last_attempt_at timestamptz;

-- A owns clients c1 (no password) and c2 (password "secret"); B owns cB.
-- s1: c1, chat on.  s2: c2.  s3: c1, chat OFF.  s4: no client.  sB: B's.
insert into photographers (id) values ('aaaaaaaa-0000-0000-0000-000000000001'), ('bbbbbbbb-0000-0000-0000-000000000001');
insert into clients (id, photographer_id, first_name, last_name, email, portal_token) values
  ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Emma', 'Hale', 'emma@example.com', 'tok-c1'),
  ('c2000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Dan', 'Park', 'dan@example.com', 'tok-c2'),
  ('cb000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'Bea', 'Other', 'bea@example.com', 'tok-cb');
update clients set portal_password_hash = extensions.crypt('secret', extensions.gen_salt('bf'))
 where id = 'c2000000-0000-0000-0000-000000000001';
insert into sessions (id, photographer_id, client_id, name, session_date, chat_enabled) values
  ('51000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Hale wedding', '2026-06-14', true),
  ('52000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'Park engagement', '2026-07-01', true),
  ('53000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Hale headshots', '2026-08-01', false),
  ('54000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', null, 'Walk-up', '2026-08-02', true),
  ('5b000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'cb000000-0000-0000-0000-000000000001', 'Other shoot', '2026-09-01', true);

\echo '── chat is on by default; the client sees only sessions with chat on'
select t_eq('sessions.chat_enabled defaults to true',
  (select column_default from information_schema.columns where table_name = 'sessions' and column_name = 'chat_enabled'), 'true');
select t_eq('the client lists General and one session (chat-off one is left out)',
  json_array_length(portal_get_conversations('tok-c1', null)->'conversations'), 2);
select t_eq('no conversation yet', (portal_get_conversations('tok-c1', null)->'conversations'->0->>'conversation_id') is null, true);

\echo '── the client sends'
select t_eq('first send works', portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', '  Hello there  ', 'a0000000-0000-0000-0000-000000000001')->>'ok', 'true');
select t_eq('a conversation was made, for the right photographer',
  (select count(*) from conversations where source = 'portal' and photographer_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 1::bigint);
select id as conv1 from conversations where client_id = 'c1000000-0000-0000-0000-000000000001' \gset
select id as msg1 from messages limit 1 \gset
select t_eq('the body is trimmed', (select body from messages limit 1), 'Hello there');
select t_eq('the inbox row follows', (select last_message_preview from conversations), 'Hello there');
select t_eq('sent by the client, last_message_from_photographer is false', (select last_message_from_photographer from conversations), false);
select t_eq('the same client_msg_id again adds nothing',
  portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'Hello there', 'a0000000-0000-0000-0000-000000000001')->>'ok', 'true');
select t_eq('still one message', (select count(*) from messages), 1::bigint);
select t_eq('an empty message', portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', '   ', null)->>'error', 'empty');
select t_eq('a message over 2000 characters', portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', repeat('x', 2001), null)->>'error', 'too_long');
select t_eq('exactly 2000 is fine', portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', repeat('x', 2000), null)->>'ok', 'true');
delete from messages where body = repeat('x', 2000);
select t_eq('another client''s session', portal_send_message('tok-c1', null, '52000000-0000-0000-0000-000000000001', 'hi', null)->>'error', 'not_available');
select t_eq('a session with chat off', portal_send_message('tok-c1', null, '53000000-0000-0000-0000-000000000001', 'hi', null)->>'error', 'not_available');
select t_eq('a session that is not theirs at all', portal_send_message('tok-c1', null, '5b000000-0000-0000-0000-000000000001', 'hi', null)->>'error', 'not_available');
select t_eq('a bad link', portal_send_message('nope', null, '51000000-0000-0000-0000-000000000001', 'hi', null)->>'error', 'invalid_link');

\echo '── what the client sees'
select t_eq('one message back', json_array_length(portal_get_messages('tok-c1', null, '51000000-0000-0000-0000-000000000001')->'messages'), 1);
select t_eq('it is theirs (mine)', (portal_get_messages('tok-c1', null, '51000000-0000-0000-0000-000000000001')->'messages'->0->>'mine')::boolean, true);
select t_eq('named by their first name', portal_get_messages('tok-c1', null, '51000000-0000-0000-0000-000000000001')->'messages'->0->>'author', 'Emma');
select t_eq('a session with no conversation reads as empty, not an error',
  json_array_length(portal_get_messages('tok-c2', 'secret', '52000000-0000-0000-0000-000000000001')->'messages'), 0);
select t_eq('reading another client''s session is refused', portal_get_messages('tok-c1', null, '52000000-0000-0000-0000-000000000001')->>'error', 'not_available');

\echo '── the portal password and its lockout (attempts must be counted)'
select t_eq('no password given', portal_get_messages('tok-c2', null, '52000000-0000-0000-0000-000000000001')->>'error', 'password_required');
select t_eq('wrong password', portal_send_message('tok-c2', 'wrong', '52000000-0000-0000-0000-000000000001', 'hi', null)->>'error', 'invalid_password');
select t_eq('the wrong guess was counted (not rolled back)', (select portal_password_attempts from clients where portal_token = 'tok-c2'), 1);
\o /dev/null
select portal_send_message('tok-c2', 'wrong', '52000000-0000-0000-0000-000000000001', 'hi', null) from generate_series(1, 4);
\o
select t_eq('the sixth wrong guess locks', portal_send_message('tok-c2', 'wrong', '52000000-0000-0000-0000-000000000001', 'hi', null)->>'error', 'locked');
select t_eq('locked: the right password is refused too', portal_send_message('tok-c2', 'secret', '52000000-0000-0000-0000-000000000001', 'hi', null)->>'error', 'locked');
select t_eq('and says how long', (portal_get_conversations('tok-c2', 'secret')->>'retry_after_seconds')::numeric > 0, true);
select t_eq('nothing was sent while locked', (select count(*) from messages m join conversations c on c.id = m.conversation_id where c.client_id = 'c2000000-0000-0000-0000-000000000001'), 0::bigint);
update clients set portal_password_locked_until = null where portal_token = 'tok-c2';
select t_eq('after the lock, the right password works', portal_send_message('tok-c2', 'secret', '52000000-0000-0000-0000-000000000001', 'Hi from Dan', null)->>'ok', 'true');
select t_eq('and the counter resets', (select portal_password_attempts from clients where portal_token = 'tok-c2'), 0);

\echo '── at most 10 messages a minute'
\o /dev/null
select portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'm' || g, gen_random_uuid()) from generate_series(1, 9) g;
\o
select t_eq('ten in a minute is the limit', portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'too many', gen_random_uuid())->>'error', 'rate_limited');
select t_eq('repeating one already sent is still fine', portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'Hello there', 'a0000000-0000-0000-0000-000000000001')->>'ok', 'true');
update messages set created_at = now() - interval '5 minutes' where conversation_id = (select id from conversations where client_id = 'c1000000-0000-0000-0000-000000000001');
select t_eq('a minute later it is open again', portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'later', gen_random_uuid())->>'ok', 'true');

\echo '── the photographer'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('A sees their conversations', (select count(*) from conversations), 2::bigint);
select t_eq('A sees their messages', (select count(*) from messages) >= 2, true);
select t_eq('A has unread: counted by message (11 + 1, since 160)', photographer_unread_count(), 12);
select photographer_mark_read((select id from conversations where client_id = 'c1000000-0000-0000-0000-000000000001'));
select t_eq('marking one read leaves the other', photographer_unread_count(), 1);
select t_eq('A reads a thread as the studio: client messages are not "mine"',
  (photographer_get_messages((select id from conversations where client_id = 'c1000000-0000-0000-0000-000000000001'))->0->>'mine')::boolean, false);
select photographer_send_message((select id from conversations where client_id = 'c1000000-0000-0000-0000-000000000001'), '  Sounds good!  ', 'b0000000-0000-0000-0000-000000000001');
select t_eq('A''s reply is mine to A', (photographer_get_messages((select id from conversations where client_id = 'c1000000-0000-0000-0000-000000000001')) -> -1 ->> 'mine')::boolean, true);
\o /dev/null
select photographer_send_message(:'conv1', 'Sounds good!', 'b0000000-0000-0000-0000-000000000001');
\o
select t_eq('the same reply sent twice is one message',
  (select count(*) from messages where client_msg_id = 'b0000000-0000-0000-0000-000000000001'), 1::bigint);
select t_eq('empty reply refused', t_fail($$select photographer_send_message((select id from conversations where client_id = 'c1000000-0000-0000-0000-000000000001'), '  ', null)$$, 'empty'), 'ok');
select t_eq('start with a session that has no client', t_fail($$select photographer_start_conversation('54000000-0000-0000-0000-000000000001')$$, 'no client'), 'ok');
select t_eq('start where chat is off', t_fail($$select photographer_start_conversation('53000000-0000-0000-0000-000000000001')$$, 'Chat is off'), 'ok');
select t_eq('start with someone else''s session', t_fail($$select photographer_start_conversation('5b000000-0000-0000-0000-000000000001')$$, 'not found'), 'ok');
select t_eq('start finds the existing conversation',
  photographer_start_conversation('51000000-0000-0000-0000-000000000001'), (select id from conversations where client_id = 'c1000000-0000-0000-0000-000000000001'));

set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
select t_eq('B sees none of A''s conversations', (select count(*) from conversations), 0::bigint);
select t_eq('B sees none of A''s messages', (select count(*) from messages), 0::bigint);
select t_eq('B cannot read A''s thread', t_fail('select photographer_get_messages(''' || :'conv1' || ''')', 'not found'), 'ok');
select t_eq('B cannot reply into A''s conversation', t_fail('select photographer_send_message(''' || :'conv1' || ''', ''hi'', null)', 'not found'), 'ok');
select t_eq('B cannot close it', t_fail('select photographer_set_closed(''' || :'conv1' || ''', true)', 'not found'), 'ok');
select t_eq('B cannot hide A''s message', t_fail(format('select photographer_hide_message(%L)', :'msg1'), 'not found'), 'ok');
reset role;

\echo '── the client sees the reply, and reading clears it'
select t_eq('the client has an unread reply', (portal_get_conversations('tok-c1', null)->'conversations'->0->>'unread')::boolean, true);
select t_eq('the reply is the studio''s, not "mine"',
  (portal_get_messages('tok-c1', null, '51000000-0000-0000-0000-000000000001')->'messages' -> -1 ->> 'mine')::boolean, false);
select portal_mark_read('tok-c1', null, '51000000-0000-0000-0000-000000000001');
select t_eq('reading clears it', (portal_get_conversations('tok-c1', null)->'conversations'->0->>'unread')::boolean, false);

\echo '── hide and close'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select photographer_hide_message((select id from messages where body = 'Sounds good!'));
select t_eq('a hidden message is gone for the client', (select count(*) from json_array_elements(portal_get_messages('tok-c1', null, '51000000-0000-0000-0000-000000000001')->'messages') e where e->>'body' = 'Sounds good!'), 0::bigint);
select t_eq('and the inbox preview falls back', (select last_message_preview from conversations where client_id = 'c1000000-0000-0000-0000-000000000001'), 'later');
select t_eq('hidden, not deleted', (select count(*) from messages where body = 'Sounds good!' and deleted_at is not null), 1::bigint);
select photographer_set_closed((select id from conversations where client_id = 'c1000000-0000-0000-0000-000000000001'), true);
select t_eq('A cannot reply to a closed conversation', t_fail('select photographer_send_message(''' || :'conv1' || ''', ''hi'', null)', 'closed'), 'ok');
reset role;
select t_eq('the client cannot write to a closed one', portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'hello?', gen_random_uuid())->>'error', 'closed');
select t_eq('the client can still read it', json_array_length(portal_get_messages('tok-c1', null, '51000000-0000-0000-0000-000000000001')->'messages') > 0, true);
select t_eq('closed shows on their list', (portal_get_conversations('tok-c1', null)->'conversations'->0->>'closed')::boolean, true);
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select photographer_set_closed((select id from conversations where client_id = 'c1000000-0000-0000-0000-000000000001'), false);
reset role;
select t_eq('reopened: the client can write again', portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'thanks', gen_random_uuid())->>'ok', 'true');

\echo '── starting a conversation as the photographer'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('start makes the conversation for a session with a client', photographer_start_conversation('52000000-0000-0000-0000-000000000001') is not null, true);
select t_eq('it is the portal one, for that client', (select client_id from conversations where session_id = '52000000-0000-0000-0000-000000000001'), 'c2000000-0000-0000-0000-000000000001'::uuid);
reset role;

\echo '── nobody else gets in'
set role anon;
select t_eq('signed-out visitors cannot read conversations', t_fail('select * from conversations', 'permission denied'), 'ok');
select t_eq('or messages', t_fail('select * from messages', 'permission denied'), 'ok');
select t_eq('or write to them', t_fail($$insert into messages (conversation_id, from_photographer, body) values (gen_random_uuid(), false, 'x')$$, 'permission denied'), 'ok');
select t_eq('or call a photographer function', t_fail($$select photographer_unread_count()$$, 'permission denied'), 'ok');
select t_eq('or the password check itself', t_fail($$select * from fv_portal_check('tok-c1', null)$$, 'permission denied'), 'ok');
select t_eq('or add a message directly', t_fail($$select fv_add_message(gen_random_uuid(), false, 'x', null)$$, 'permission denied'), 'ok');
select t_eq('but the portal functions are open to them', portal_get_conversations('tok-c1', null)->>'ok', 'true');
reset role;
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('signed-in users cannot write the tables directly', t_fail($$insert into messages (conversation_id, from_photographer, body) values (gen_random_uuid(), true, 'x')$$, 'permission denied'), 'ok');
select t_eq('or update them', t_fail($$update conversations set closed_at = now()$$, 'permission denied'), 'ok');
reset role;

\echo '── the table rules'
select t_eq('a blank body is refused by the table', t_fail($$insert into messages (conversation_id, from_photographer, body) values ((select id from conversations limit 1), false, '   ')$$, 'check'), 'ok');
select t_eq('a portal conversation needs a client and a session', t_fail($$insert into conversations (photographer_id, source) values ('aaaaaaaa-0000-0000-0000-000000000001', 'portal')$$, 'conversations_shape'), 'ok');
select t_eq('only one portal conversation per session and client', t_fail($$insert into conversations (photographer_id, source, session_id, client_id) values ('aaaaaaaa-0000-0000-0000-000000000001', 'portal', '51000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001')$$, 'duplicate'), 'ok');
select t_eq('the session must belong to the photographer', t_fail($$insert into conversations (photographer_id, source, session_id, client_id) values ('bbbbbbbb-0000-0000-0000-000000000001', 'portal', '54000000-0000-0000-0000-000000000001', 'cb000000-0000-0000-0000-000000000001')$$, 'foreign key'), 'ok');
select t_eq('a website conversation needs a visitor key and email', t_fail($$insert into conversations (photographer_id, source) values ('aaaaaaaa-0000-0000-0000-000000000001', 'website')$$, 'conversations_shape'), 'ok');
insert into conversations (photographer_id, source, visitor_key, visitor_email, visitor_name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'website', 'vk-1', 'priya@example.com', 'Priya');
select t_eq('a website conversation is accepted', (select count(*) from conversations where source = 'website'), 1::bigint);
delete from sessions where id = '52000000-0000-0000-0000-000000000001';
select t_eq('deleting a session removes its conversation', (select count(*) from conversations where session_id = '52000000-0000-0000-0000-000000000001'), 0::bigint);
select t_eq('and its messages', (select count(*) from messages m where not exists (select 1 from conversations c where c.id = m.conversation_id)), 0::bigint);

\echo 'ALL 320 TESTS PASSED'
