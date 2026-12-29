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

\echo '-- preferences and columns'
select t_eq('bell messages default on', (select column_default from information_schema.columns
  where table_name = 'bell_notification_preferences' and column_name = 'messages'), 'true');
select t_eq('push messages default on', (select column_default from information_schema.columns
  where table_name = 'push_notification_preferences' and column_name = 'messages'), 'true');

\echo '-- bell: one entry per conversation, updated in place'
select portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'Hi, quick question', gen_random_uuid()) \gset
select id as conv1 from conversations where client_id = 'c1000000-0000-0000-0000-000000000001' \gset
select t_eq('first message: one bell entry', t_bell(), 1::bigint);
select t_eq('title names the client', (select title from notifications where type = 'message'), 'Emma Hale sent a message');
select t_eq('body names the session', (select body from notifications where type = 'message'), 'Messages · Hale wedding');
select t_eq('links to the conversation', (select url from notifications where type = 'message'), '/messages/' || :'conv1');
select t_eq('unread', (select read_at is null from notifications where type = 'message'), true);

update notifications set created_at = created_at - interval '1 hour', read_at = now() where type = 'message';
select portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'Also, what time?', gen_random_uuid()) \gset
select t_eq('second message: still one entry', t_bell(), 1::bigint);
select t_eq('title counts messages', (select title from notifications where type = 'message'), 'Emma Hale sent 2 messages');
select t_eq('unread again', (select read_at is null from notifications where type = 'message'), true);
select t_eq('moved to the top', (select created_at > now() - interval '1 minute' from notifications where type = 'message'), true);

\echo '-- reading clears it; the next message starts counting again from one'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select photographer_mark_read(:'conv1');
reset role;
select t_eq('read marks the bell entry read', (select read_at is not null from notifications where type = 'message'), true);
select pg_sleep(0.01);
select portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'Thanks!', gen_random_uuid()) \gset
select t_eq('new message after reading: same entry', t_bell(), 1::bigint);
select t_eq('counts from one again', (select title from notifications where type = 'message'), 'Emma Hale sent a message');
select t_eq('unread', (select read_at is null from notifications where type = 'message'), true);

\echo '-- replying clears it'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select photographer_send_message(:'conv1', 'You are welcome', gen_random_uuid()) is not null as sent;
reset role;
select t_eq('reply marks the bell entry read', (select read_at is not null from notifications where type = 'message'), true);

\echo '-- another conversation gets its own entry'
select portal_send_message('tok-c2', null, '52000000-0000-0000-0000-000000000002', 'Hello from Jake', gen_random_uuid()) \gset
select t_eq('two entries now', t_bell(), 2::bigint);
select t_eq('Jake has his own', (select count(*) from notifications where type = 'message' and title = 'Jake Stone sent a message'), 1::bigint);

\echo '-- a hidden message is not counted'
select id as hide_me from messages where body = 'Hello from Jake' \gset
update messages set deleted_at = now() where id = :'hide_me';
select portal_send_message('tok-c2', null, '52000000-0000-0000-0000-000000000002', 'Anyone there?', gen_random_uuid()) \gset
select t_eq('only the visible one counts', (select title from notifications where type = 'message' and url like '%' || (select id::text from conversations where client_id = 'c2000000-0000-0000-0000-000000000002')),
  'Jake Stone sent a message');

\echo '-- a failing notification never blocks a message'
alter table notifications add constraint t_break check (type <> 'message') not valid;
select t_eq('message still saved', portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'Still goes through', gen_random_uuid())->>'ok', 'true');
alter table notifications drop constraint t_break;

\echo '-- push: one per quiet burst'
-- Clean slate for the push checks: everything so far counts as pushed except Jake's.
update messages set pushed_at = now() where not from_photographer;
update messages set pushed_at = null where body = 'Anyone there?';
select t_eq('nothing before a minute of quiet', flush_message_batches(), 0);
select t_age('2 minutes');
select t_eq('one burst closes', flush_message_batches(), 1);
select t_eq('one push', t_push_calls(), 1::bigint);
select t_eq('push mode', (select t_push_last() ->> 'mode'), 'message');
select t_eq('push goes to the studio', (select t_push_last() ->> 'photographerId'), 'aaaaaaaa-0000-0000-0000-000000000001');
select t_eq('push title names client and session', (select t_push_last() ->> 'title'), 'Jake Stone · Stone portraits');
select t_eq('push body is the message', (select t_push_last() ->> 'body'), 'Anyone there?');
select t_eq('push url', (select t_push_last() ->> 'url'), '/messages/' || (select id::text from conversations where client_id = 'c2000000-0000-0000-0000-000000000002'));
select t_eq('flushing again sends nothing', flush_message_batches(), 0);
select t_eq('and no second push', t_push_calls(), 1::bigint);

\echo '-- push: several messages in one'
select portal_send_message('tok-c2', null, '52000000-0000-0000-0000-000000000002', 'one', gen_random_uuid()) \gset
select portal_send_message('tok-c2', null, '52000000-0000-0000-0000-000000000002', 'two', gen_random_uuid()) \gset
select portal_send_message('tok-c2', null, '52000000-0000-0000-0000-000000000002', 'three', gen_random_uuid()) \gset
select t_age('2 minutes');
select flush_message_batches();
select t_eq('one push for the burst', t_push_calls(), 2::bigint);
select t_eq('says how many, shows the last', (select t_push_last() ->> 'body'), '3 new messages · three');

\echo '-- push: skipped when push is off or the studio already read it'
insert into push_notification_preferences (photographer_id, messages) values ('aaaaaaaa-0000-0000-0000-000000000001', false);
select portal_send_message('tok-c2', null, '52000000-0000-0000-0000-000000000002', 'muted', gen_random_uuid()) \gset
select t_age('2 minutes');
select t_eq('burst still closes', flush_message_batches(), 1);
select t_eq('but no push when off', t_push_calls(), 2::bigint);
update push_notification_preferences set messages = true;
select portal_send_message('tok-c2', null, '52000000-0000-0000-0000-000000000002', 'seen live', gen_random_uuid()) \gset
select t_age('2 minutes');
update conversations set photographer_read_at = now() where client_id = 'c2000000-0000-0000-0000-000000000002';
select t_eq('already read: closes', flush_message_batches(), 1);
select t_eq('but no push', t_push_calls(), 2::bigint);

\echo '-- reply email: after 10 quiet minutes, one per conversation'
-- Start clean: earlier replies are done, the client last looked a day ago.
update messages set reply_emailed_at = now() where from_photographer;
update conversations set client_read_at = now() - interval '1 day';
select id as conv2 from conversations where client_id = 'c2000000-0000-0000-0000-000000000002' \gset
select fv_add_message(:'conv2', true, 'Hi Jake, welcome', gen_random_uuid()) is not null as a;
select fv_add_message(:'conv2', true, 'Studio is on Main St', gen_random_uuid()) is not null as b;
select t_eq('nothing before 10 quiet minutes', flush_message_replies(), 0);
select t_age('9 minutes');
select t_eq('still nothing at 9', flush_message_replies(), 0);
select t_age('2 minutes');
select t_eq('one conversation closes', flush_message_replies(), 1);
select t_eq('one email request', t_mail_calls(), 1::bigint);
select t_eq('for that conversation', (select t_mail_last() ->> 'conversationId'), :'conv2');
select t_eq('with both replies', (select jsonb_array_length(t_mail_last() -> 'messageIds')), 2);
select t_eq('replies marked done', (select count(*) from messages where from_photographer and reply_emailed_at is null), 0::bigint);
select t_eq('flushing again sends nothing', flush_message_replies(), 0);

\echo '-- reply email: left out when hidden, read, or switched off'
select fv_add_message(:'conv2', true, 'oops wrong person', gen_random_uuid()) as hid \gset
update messages set deleted_at = now() where id = :'hid';
select t_age('11 minutes');
select t_eq('a hidden reply closes its group', flush_message_replies(), 1);
select t_eq('but sends nothing', t_mail_calls(), 1::bigint);

select fv_add_message(:'conv2', true, 'See you Saturday', gen_random_uuid()) is not null as c;
select t_age('11 minutes');
update conversations set client_read_at = now() where id = :'conv2';
select t_eq('a read reply closes', flush_message_replies(), 1);
select t_eq('and sends nothing', t_mail_calls(), 1::bigint);

update conversations set client_read_at = now() - interval '1 day' where id = :'conv2';
update conversations set client_emails_off = true where id = :'conv2';
select fv_add_message(:'conv2', true, 'Switched off', gen_random_uuid()) is not null as d;
select t_age('11 minutes');
select t_eq('emails off closes', flush_message_replies(), 1);
select t_eq('and sends nothing', t_mail_calls(), 1::bigint);
update conversations set client_emails_off = false where id = :'conv2';

select fv_add_message(:'conv2', true, 'Back on', gen_random_uuid()) is not null as e;
select t_age('11 minutes');
select flush_message_replies();
select t_eq('emails back on: sent', t_mail_calls(), 2::bigint);

\echo '-- unsubscribing (visitors, no sign-in)'
set role anon;
select t_eq('a wrong token does nothing', stop_message_reply_emails('not-a-real-token-at-all') ->> 'ok', 'false');
select t_eq('too short is refused', stop_message_reply_emails('abc') ->> 'ok', 'false');
reset role;
select set_config('t.tok', (select unsubscribe_token from conversations where id = :'conv2'), false);
set role anon;
select t_eq('Jake unsubscribes', stop_message_reply_emails(current_setting('t.tok')) ->> 'session_name', 'Stone portraits');
reset role;
select t_eq('only that conversation is off', (select string_agg(id::text, ',') from conversations where client_emails_off), :'conv2');
select fv_add_message(:'conv2', true, 'After unsubscribing', gen_random_uuid()) is not null as f;
select t_age('11 minutes');
select flush_message_replies();
select t_eq('no more email after that', t_mail_calls(), 2::bigint);
select t_eq('every conversation has its own token', (select count(distinct unsubscribe_token) from conversations), 2::bigint);

\echo '-- who can call what'
set role anon;
select t_fail($$select flush_message_replies()$$, 'permission denied');
select t_fail($$select flush_message_batches()$$, 'permission denied');
select t_fail($$select fv_note_message(gen_random_uuid())$$, 'permission denied');
select t_fail($$select * from conversations$$, 'permission denied');
reset role;
set role authenticated;
select t_fail($$select flush_message_replies()$$, 'permission denied');
select t_fail($$select flush_message_batches()$$, 'permission denied');
reset role;
