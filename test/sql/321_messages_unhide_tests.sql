-- Behaviour tests for 159 (see hidden messages, unhide). Fresh copy, as postgres.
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

insert into photographers (id) values ('aaaaaaaa-0000-0000-0000-000000000001'), ('bbbbbbbb-0000-0000-0000-000000000001');
insert into clients (id, photographer_id, first_name, last_name, email, portal_token) values
  ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Emma', 'Hale', 'emma@example.com', 'tok-c1');
insert into sessions (id, photographer_id, client_id, name, session_date, chat_enabled) values
  ('51000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Hale wedding', '2026-06-14', true);

-- Three messages: client "one", studio "two", client "three".
select portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'one', gen_random_uuid()) \gset
select id as conv1 from conversations \gset
select fv_add_message(:'conv1', true, 'two', gen_random_uuid()) \gset
select portal_send_message('tok-c1', null, '51000000-0000-0000-0000-000000000001', 'three', gen_random_uuid()) \gset
select id as m_one from messages where body = 'one' \gset
select id as m_two from messages where body = 'two' \gset
select id as m_three from messages where body = 'three' \gset
-- Spread the times so the order is certain.
update messages set created_at = now() - interval '3 minutes' where body = 'one';
update messages set created_at = now() - interval '2 minutes' where body = 'two';
update messages set created_at = now() - interval '1 minute' where body = 'three';

\echo '── the photographer hides, then sees everything'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select photographer_hide_message(:'m_three');
select t_eq('the normal thread leaves the hidden one out', json_array_length(photographer_get_messages(:'conv1')), 2);
select t_eq('the full thread has all three', json_array_length(photographer_get_all_messages(:'conv1')), 3);
select t_eq('the hidden one is marked hidden',
  (select (e->>'hidden')::boolean from json_array_elements(photographer_get_all_messages(:'conv1')) e where e->>'body' = 'three'), true);
select t_eq('the others are not marked hidden',
  (select count(*) from json_array_elements(photographer_get_all_messages(:'conv1')) e where (e->>'hidden')::boolean), 1::bigint);
select t_eq('oldest first', photographer_get_all_messages(:'conv1')->0->>'body', 'one');
select t_eq('the studio''s own message is "mine", the client''s is not',
  (select array_agg((e->>'mine')::boolean order by e->>'created_at') from json_array_elements(photographer_get_all_messages(:'conv1')) e), array[false, true, false]);
select t_eq('the inbox preview fell back to the last visible message', (select last_message_preview from conversations where id = :'conv1'), 'two');

\echo '── unhide puts it back'
select photographer_unhide_message(:'m_three');
select t_eq('unhidden: the normal thread has it again', json_array_length(photographer_get_messages(:'conv1')), 3);
select t_eq('nothing is marked hidden now',
  (select count(*) from json_array_elements(photographer_get_all_messages(:'conv1')) e where (e->>'hidden')::boolean), 0::bigint);
select t_eq('the inbox preview is the last message again', (select last_message_preview from conversations where id = :'conv1'), 'three');
select t_eq('and its sender is the client''s', (select last_message_from_photographer from conversations where id = :'conv1'), false);
select photographer_unhide_message(:'m_three');
select t_eq('unhiding a visible message is harmless: still three', json_array_length(photographer_get_messages(:'conv1')), 3);
-- hide the middle one: the preview stays on the newest
select photographer_hide_message(:'m_two');
select t_eq('hiding a middle message keeps the preview', (select last_message_preview from conversations where id = :'conv1'), 'three');
select photographer_unhide_message(:'m_two');
reset role;

\echo '── the client sees it come back'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select photographer_hide_message(:'m_two');
reset role;
select t_eq('hidden: the client cannot see it', (select count(*) from json_array_elements(portal_get_messages('tok-c1', null, '51000000-0000-0000-0000-000000000001')->'messages') e where e->>'body' = 'two'), 0::bigint);
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select photographer_unhide_message(:'m_two');
reset role;
select t_eq('unhidden: the client sees it again', (select count(*) from json_array_elements(portal_get_messages('tok-c1', null, '51000000-0000-0000-0000-000000000001')->'messages') e where e->>'body' = 'two'), 1::bigint);

\echo '── only the owner'
set role authenticated;
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
select t_eq('B cannot read the full thread', t_fail('select photographer_get_all_messages(''' || :'conv1' || ''')', 'not found'), 'ok');
select t_eq('B cannot unhide A''s message', t_fail(format('select photographer_unhide_message(%L)', :'m_two'), 'not found'), 'ok');
reset role;
set role anon;
select t_eq('signed out: cannot read the full thread', t_fail('select photographer_get_all_messages(''' || :'conv1' || ''')', 'permission denied'), 'ok');
select t_eq('signed out: cannot unhide', t_fail(format('select photographer_unhide_message(%L)', :'m_two'), 'permission denied'), 'ok');
reset role;

select 'ALL 321 TESTS PASSED' as result;
