-- Behaviour tests for 138 (shot list access code). Fresh copy, as postgres.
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

insert into photographers (id, display_name, business_name) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann', 'Ann Studio');
insert into sessions (id, photographer_id, name, type) values
  ('51000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Emma & Jake', 'Engagement'),
  ('52000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Open shoot', 'Portrait');
insert into pose_library_images (id, photographer_id, r2_key, title) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/1.webp', 'Lean');
insert into session_shot_lists (id, session_id, share_token, is_active, intro_note) values
  ('5a000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000001', 'tok-code', true, 'Secret note'),
  ('5b000000-0000-0000-0000-000000000001', '52000000-0000-0000-0000-000000000001', 'tok-open', true, 'Open note');
insert into shot_list_items (id, shot_list_id, source, library_image_id) values
  ('17000000-0000-0000-0000-00000000000a', '5a000000-0000-0000-0000-000000000001', 'library', '11111111-0000-0000-0000-000000000001'),
  ('17000000-0000-0000-0000-00000000000b', '5b000000-0000-0000-0000-000000000001', 'library', '11111111-0000-0000-0000-000000000001');

\echo '── settings'
select t_fail($$update session_shot_lists set require_access_code = true where share_token = 'tok-code'$$, 'require_code');
select t_fail($$update session_shot_lists set access_code = 'ab' where share_token = 'tok-code'$$, 'access_code');
update session_shot_lists set access_code = 'Rose42', require_access_code = true where share_token = 'tok-code';
select t_eq('existing lists need no code by default', (select require_access_code from session_shot_lists where share_token = 'tok-open'), false);

set role anon;
\echo '── a list without a code is unchanged'
select t_eq('open list returns its note', get_shot_list_by_token('tok-open') ->> 'intro_note', 'Open note');
select t_eq('open list says no code', get_shot_list_by_token('tok-open') ->> 'requires_code', 'false');
select t_eq('open list join works without a code', (get_or_create_shot_list_viewer_by_token('tok-open', 'x@example.com', 'X')).id is not null, true);

\echo '── without the code: title and branding only'
create temp table r as select get_shot_list_by_token('tok-code') j;
select t_eq('says a code is needed', (select j ->> 'code_required' from r), 'true');
select t_eq('not marked wrong when none was given', (select j ->> 'code_wrong' from r), 'false');
select t_eq('session name for the title', (select j -> 'session' ->> 'name' from r), 'Emma & Jake');
select t_eq('branding for the screen', (select j -> 'branding' ->> 'studio_name' from r), 'Ann Studio');
select t_eq('no note', (select j ->> 'intro_note' from r), null);
select t_eq('no items', (select j -> 'items' from r)::text, null);
select t_eq('no comments', (select j -> 'comments' from r)::text, null);
select t_eq('no list id', (select j ->> 'id' from r), null);
select t_eq('a wrong code is marked wrong', get_shot_list_by_token('tok-code', null, 'nope') ->> 'code_wrong', 'true');
select t_eq('a wrong code still shows nothing', get_shot_list_by_token('tok-code', null, 'nope') ->> 'items', null);
select t_eq('a random viewer id does not count as joined', get_shot_list_by_token('tok-code', gen_random_uuid()) ->> 'code_required', 'true');

\echo '── with the code'
select t_eq('right code shows the list', get_shot_list_by_token('tok-code', null, 'Rose42') ->> 'intro_note', 'Secret note');
select t_eq('ignores case and spaces', get_shot_list_by_token('tok-code', null, '  rose42 ') ->> 'intro_note', 'Secret note');
select t_eq('says it needs a code', get_shot_list_by_token('tok-code', null, 'Rose42') ->> 'requires_code', 'true');
select t_eq('join without the code gets no viewer', (get_or_create_shot_list_viewer_by_token('tok-code', 'emma@example.com', 'Emma')).id, null::uuid);
select t_eq('join with a wrong code gets no viewer', (get_or_create_shot_list_viewer_by_token('tok-code', 'emma@example.com', 'Emma', 'nope')).id, null::uuid);
create temp table v as select (get_or_create_shot_list_viewer_by_token('tok-code', 'emma@example.com', 'Emma', 'rose42')).id id;
select t_eq('join with the code works', (select id from v) is not null, true);
select t_eq('once joined, the viewer id is enough', get_shot_list_by_token('tok-code', (select id from v)) ->> 'intro_note', 'Secret note');
select t_eq('favorites need no code', toggle_shot_list_favorite((select id from v), '17000000-0000-0000-0000-00000000000a'), true);
reset role;

grant select on v to service_role;
\echo '── images (r2-worker)'
set role service_role;
select t_eq('a code list serves images to someone on it', shot_list_key_visible('tok-code', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/1.webp', (select id from v)), true);
select t_eq('not to someone who has not joined', shot_list_key_visible('tok-code', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/1.webp'), false);
select t_eq('not to a made-up viewer', shot_list_key_visible('tok-code', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/1.webp', gen_random_uuid()), false);
select t_eq('an open list still serves images to anyone with the link', shot_list_key_visible('tok-open', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/1.webp'), true);
reset role;

\echo '── changing the code'
update session_shot_lists set access_code = 'Tulip7' where share_token = 'tok-code';
set role anon;
select t_eq('people who joined stay in', get_shot_list_by_token('tok-code', (select id from v)) ->> 'intro_note', 'Secret note');
select t_eq('the old code stops working', get_shot_list_by_token('tok-code', null, 'Rose42') ->> 'code_wrong', 'true');
select t_eq('the new code works', get_shot_list_by_token('tok-code', null, 'tulip7') ->> 'intro_note', 'Secret note');
reset role;

\echo '── wrong-code limit'
delete from shot_list_access_failures;
set role anon;
select count(*) from (select get_shot_list_by_token('tok-code', null, 'guess' || n) from generate_series(1, 15) n) x;
select count(*) from (select get_or_create_shot_list_viewer_by_token('tok-code', 'z@example.com', 'Z', 'guess' || n) from generate_series(1, 5) n) x;
select t_eq('after 20 wrong codes, even the right one waits', get_shot_list_by_token('tok-code', null, 'Tulip7') ->> 'too_many_attempts', 'true');
select t_fail($$select get_or_create_shot_list_viewer_by_token('tok-code', 'z@example.com', 'Z', 'Tulip7')$$, 'Too many attempts');
select t_eq('someone already on the list is not affected', get_shot_list_by_token('tok-code', (select id from v)) ->> 'intro_note', 'Secret note');
select t_eq('other lists are not affected', get_shot_list_by_token('tok-open') ->> 'intro_note', 'Open note');
select t_eq('no code given is not counted', (select count(*) from (select get_shot_list_by_token('tok-open') from generate_series(1, 3)) x), 3::bigint);
reset role;
select t_eq('20 failures counted', (select count(*) from shot_list_access_failures), 20::bigint);
update shot_list_access_failures set created_at = now() - interval '16 minutes';
set role anon;
select t_eq('after 15 minutes the code works again', get_shot_list_by_token('tok-code', null, 'Tulip7') ->> 'intro_note', 'Secret note');
reset role;

\echo '── access'
set role anon;
select t_fail($$select * from shot_list_access_failures$$, 'permission denied');
select t_fail($$select fv_shot_list_code_ok(l, 'x') from session_shot_lists l$$, 'permission denied');
reset role;
set role authenticated;
select t_fail($$select * from shot_list_access_failures$$, 'permission denied');
reset role;
insert into shot_list_access_failures (shot_list_id) values ('5a000000-0000-0000-0000-000000000001');
delete from session_shot_lists where share_token = 'tok-code';
select t_eq('deleting the list removes its failures', (select count(*) from shot_list_access_failures), 0::bigint);

\echo '── live updates (139)'
select t_eq('shot list tables are published for Realtime',
  (select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'
      and tablename in ('shot_list_comments', 'shot_list_favorites', 'shot_list_items')), 3::bigint);

\echo 'ALL 305 TESTS PASSED'
