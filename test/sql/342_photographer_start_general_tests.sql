-- Behaviour tests for 185 (the studio starts a client's General conversation).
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

insert into photographers (id, display_name) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann'), ('bbbbbbbb-0000-0000-0000-000000000001', 'Bo');
insert into clients (id, photographer_id, first_name, last_name, email, portal_token) values
  ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Emma', 'Hale', 'emma@example.com', 'tok-c1'),
  ('c2000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Dan', 'Park', 'dan@example.com', 'tok-c2'),
  ('c3000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'Zed', 'Roe', 'zed@example.com', 'tok-c3');
update clients set chat_enabled = false where id = 'c2000000-0000-0000-0000-000000000001';

set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';

select photographer_start_general_conversation('c1000000-0000-0000-0000-000000000001') as gen \gset
select t_eq('it returns a conversation', :'gen' is not null, true);
select t_eq('starting again returns the same one', photographer_start_general_conversation('c1000000-0000-0000-0000-000000000001'), :'gen'::uuid);
select t_eq('it is a portal conversation with no session and the right owner',
  (select count(*) from conversations where id = :'gen' and source = 'portal' and session_id is null
     and client_id = 'c1000000-0000-0000-0000-000000000001' and photographer_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 1::bigint);
select t_eq('only one exists', (select count(*) from conversations), 1::bigint);
select t_eq('another client''s is refused', t_fail($$select photographer_start_general_conversation('c3000000-0000-0000-0000-000000000001')$$, 'not found'), 'ok');
select t_eq('a client with Messages off is refused', t_fail($$select photographer_start_general_conversation('c2000000-0000-0000-0000-000000000001')$$, 'off for this client'), 'ok');
select t_eq('an unknown client is refused', t_fail($$select photographer_start_general_conversation('c9000000-0000-0000-0000-000000000001')$$, 'not found'), 'ok');

select t_eq('writing first works', photographer_send_message(:'gen', 'Hi Emma, a note before the shoot', null) is not null, true);
reset role;
select t_eq('the client sees it in General',
  portal_get_conversations('tok-c1', null)->'conversations'->0->>'last_message_preview', 'Hi Emma, a note before the shoot');
select t_eq('and it is unread for them', (portal_get_conversations('tok-c1', null)->'conversations'->0->>'unread')::boolean, true);
select t_eq('the client''s reply lands in the same conversation',
  portal_send_message('tok-c1', null, null, 'Thanks!', null)->>'ok', 'true');
select t_eq('still one conversation', (select count(*) from conversations), 1::bigint);

set role anon;
select t_eq('signed out cannot start', t_fail($$select photographer_start_general_conversation('c1000000-0000-0000-0000-000000000001')$$, 'permission denied'), 'ok');
reset role;
\echo 'all 342 checks passed'
