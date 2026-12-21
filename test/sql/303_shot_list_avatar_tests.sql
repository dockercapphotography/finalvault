-- Behaviour tests for 134 (profile photos on the client shot list page), as changed by
-- 138: the photographer's photo stays; a client's photo is never shown, even
-- to a visitor whose email matches the session's client. Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;
grant execute on function t_eq(text, anyelement, anyelement) to authenticated, anon, service_role;

-- Ann has a profile photo. Her session's client is Emma (photo, email with
-- capitals and spaces). Zoe is another of Ann's clients with a photo, on no
-- session here. Bob's session has no client; his list is used to check that
-- nothing leaks across lists.
insert into photographers (id, display_name, business_name, avatar_r2_key) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann', 'Ann Studio', 'photographers/a/watermarks/avatar-1.jpg'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'Bob', null, null);
insert into clients (id, photographer_id, first_name, last_name, email, avatar_r2_key) values
  ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Emma', 'Stone', ' Emma@Example.com ', 'photographers/a/clients/emma.jpg'),
  ('c2000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Zoe', 'Lee', 'zoe@example.com', 'photographers/a/clients/zoe.jpg');
insert into sessions (id, photographer_id, client_id, name, type) values
  ('51000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Emma & Jake', 'Engagement'),
  ('52000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', null, 'Bob shoot', 'Portrait');
insert into session_shot_lists (session_id, share_token, is_active) values
  ('51000000-0000-0000-0000-000000000001', 'tok-a', true),
  ('52000000-0000-0000-0000-000000000001', 'tok-b', true);

set role anon;
\echo '── the photographer'
select t_eq('photographer photo', get_shot_list_by_token('tok-a') -> 'photographer' ->> 'avatar_key', 'photographers/a/watermarks/avatar-1.jpg');
select t_eq('photographer name', get_shot_list_by_token('tok-a') -> 'photographer' ->> 'name', 'Ann Studio');
select t_eq('no photo, no key', get_shot_list_by_token('tok-b') -> 'photographer' ->> 'avatar_key', null);
select t_eq('name falls back to display name', get_shot_list_by_token('tok-b') -> 'photographer' ->> 'name', 'Bob');
reset role;

-- Visitors: Emma (matches the session client, typed differently), Jake (no
-- match), Zoe (another of Ann's clients -- must NOT get her photo here).
set role anon;
create temp table v as
select 'emma' who, (get_or_create_shot_list_viewer_by_token('tok-a', 'emma@example.com', 'Emma')).id id
union all select 'jake', (get_or_create_shot_list_viewer_by_token('tok-a', 'jake@example.com', 'Jake')).id
union all select 'zoe', (get_or_create_shot_list_viewer_by_token('tok-a', 'zoe@example.com', 'Zoe')).id
union all select 'bobv', (get_or_create_shot_list_viewer_by_token('tok-b', 'emma@example.com', 'Emma again')).id;
select add_shot_list_comment((select id from v where who = 'emma'), null, 'Hi from Emma');
select add_shot_list_comment((select id from v where who = 'jake'), null, 'Hi from Jake');
select add_shot_list_comment((select id from v where who = 'zoe'), null, 'Hi from Zoe');
reset role;
insert into shot_list_comments (shot_list_id, photographer_id, body)
select id, 'aaaaaaaa-0000-0000-0000-000000000001', 'Hi from Ann' from session_shot_lists where share_token = 'tok-a';

set role anon;
\echo '── visitors'
select t_eq('a visitor matching the client gets no photo (138)', get_shot_list_by_token('tok-a', (select id from v where who = 'emma')) -> 'viewer' ->> 'avatar_key', null);
select t_eq('other visitor gets none', get_shot_list_by_token('tok-a', (select id from v where who = 'jake')) -> 'viewer' ->> 'avatar_key', null);
select t_eq('another client of the photographer gets none', get_shot_list_by_token('tok-a', (select id from v where who = 'zoe')) -> 'viewer' ->> 'avatar_key', null);
select t_eq('same email on a list whose session has another client gets none', get_shot_list_by_token('tok-b', (select id from v where who = 'bobv')) -> 'viewer' ->> 'avatar_key', null);

\echo '── comments'
create temp table c as select json_array_elements(get_shot_list_by_token('tok-a') -> 'comments') j;
select t_eq('Emma''s comment has no photo (138)', (select j ->> 'avatar_key' from c where j ->> 'body' = 'Hi from Emma'), null);
select t_eq('Emma''s comment has her id', (select (j ->> 'author_id')::uuid from c where j ->> 'body' = 'Hi from Emma'), (select id from v where who = 'emma'));
select t_eq('Jake''s comment has no photo', (select j ->> 'avatar_key' from c where j ->> 'body' = 'Hi from Jake'), null);
select t_eq('Zoe''s comment has no photo', (select j ->> 'avatar_key' from c where j ->> 'body' = 'Hi from Zoe'), null);
select t_eq('photographer reply has their photo', (select j ->> 'avatar_key' from c where j ->> 'body' = 'Hi from Ann'), 'photographers/a/watermarks/avatar-1.jpg');
select t_eq('photographer reply has no author id', (select j ->> 'author_id' from c where j ->> 'body' = 'Hi from Ann'), null);
select t_eq('still flagged as the photographer', (select j ->> 'from_photographer' from c where j ->> 'body' = 'Hi from Ann'), 'true');
select t_eq('branding still there', get_shot_list_by_token('tok-a') -> 'branding' ->> 'studio_name', 'Ann Studio');
reset role;

\echo '── preview check (service role)'
set role service_role;
select t_eq('the session client''s photo is not served (138)', shot_list_key_visible('tok-a', 'photographers/a/clients/emma.jpg'), false);
select t_eq('another client''s photo is not', shot_list_key_visible('tok-a', 'photographers/a/clients/zoe.jpg'), false);
select t_eq('not through another list', shot_list_key_visible('tok-b', 'photographers/a/clients/emma.jpg'), false);
reset role;
delete from shot_list_comments where viewer_id = (select id from v where who = 'emma');
delete from shot_list_viewers where id = (select id from v where who = 'emma');
set role service_role;
select t_eq('hidden once nobody with that email is on the list', shot_list_key_visible('tok-a', 'photographers/a/clients/emma.jpg'), false);
reset role;
update clients set email = null where id = 'c1000000-0000-0000-0000-000000000001';
set role anon;
select t_eq('a client with no email matches nobody', get_shot_list_by_token('tok-a', (select id from v where who = 'jake')) -> 'viewer' ->> 'avatar_key', null);
reset role;
update session_shot_lists set is_active = false where share_token = 'tok-a';
update clients set email = 'emma@example.com' where id = 'c1000000-0000-0000-0000-000000000001';
set role anon;
select get_or_create_shot_list_viewer_by_token('tok-b', 'x@example.com', 'X') is not null as noop;
reset role;
set role service_role;
select t_eq('inactive list shows no client photo', shot_list_key_visible('tok-a', 'photographers/a/clients/emma.jpg'), false);
reset role;

\echo 'ALL 303 TESTS PASSED'
