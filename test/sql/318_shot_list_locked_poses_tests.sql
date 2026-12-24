-- Behaviour tests for 154 (shot lists that hold locked poses). Fresh copy, as postgres.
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
create table t_state (k text primary key, v text);
grant all on t_state to authenticated, anon, service_role;

insert into photographers (id, display_name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann');
insert into auth.users (id, email) values ('aaaaaaaa-0000-0000-0000-000000000001', 'ann@example.com');
insert into pose_library_images (id, photographer_id, r2_key) values
  ('a1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/open.webp'),
  ('a1000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/secret.webp');
insert into pose_folders (id, photographer_id, name) values
  ('f0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'Boudoir');
insert into pose_folder_items (folder_id, image_id, photographer_id) values
  ('f0000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001');
insert into sessions (id, photographer_id, name, type) values
  ('51000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'One', 'Portrait'),
  ('51000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'Two', 'Portrait'),
  ('51000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 'Three', 'Portrait'),
  ('51000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000001', 'Four', 'Portrait');
-- L1 open poses only, no code. L2 already holds the secret pose (before it is locked), no code.
-- L3 open poses only. L4 has its own code and will get the secret pose.
insert into session_shot_lists (id, session_id, share_token, is_active, require_access_code, access_code) values
  ('5a000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000001', 'tok-1', true, false, null),
  ('5a000000-0000-0000-0000-000000000002', '51000000-0000-0000-0000-000000000002', 'tok-2', true, false, null),
  ('5a000000-0000-0000-0000-000000000003', '51000000-0000-0000-0000-000000000003', 'tok-3', true, false, null),
  ('5a000000-0000-0000-0000-000000000004', '51000000-0000-0000-0000-000000000004', 'tok-4', true, true, 'KEEP22');
insert into shot_list_items (shot_list_id, source, library_image_id) values
  ('5a000000-0000-0000-0000-000000000001', 'library', 'a1000000-0000-0000-0000-000000000001'),
  ('5a000000-0000-0000-0000-000000000002', 'library', 'a1000000-0000-0000-0000-000000000003'),
  ('5a000000-0000-0000-0000-000000000003', 'library', 'a1000000-0000-0000-0000-000000000001');

\echo '── before anything is locked'
select t_eq('no list holds a locked pose', fv_list_has_locked_poses('5a000000-0000-0000-0000-000000000002'), false);
select t_eq('a code is made in the app alphabet', fv_make_list_code() ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$', true);

set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('request.headers', '{}', false);
insert into t_state select 'tok', set_pose_pin('111111') ->> 'token';
select set_config('request.headers', json_build_object('x-pose-unlock', (select v from t_state where k = 'tok'))::text, false);

\echo '── locking the folder'
select set_pose_folder_locked('f0000000-0000-0000-0000-00000000000a', true);
reset role;
select t_eq('the list that holds it now needs a code', (select require_access_code from session_shot_lists where id = '5a000000-0000-0000-0000-000000000002'), true);
select t_eq('a code was made', char_length((select access_code from session_shot_lists where id = '5a000000-0000-0000-0000-000000000002')), 6);
select t_eq('a list without it is unchanged', (select require_access_code from session_shot_lists where id = '5a000000-0000-0000-0000-000000000001'), false);
select t_eq('the helper sees the locked pose', fv_list_has_locked_poses('5a000000-0000-0000-0000-000000000002'), true);
select t_eq('and not on an open list', fv_list_has_locked_poses('5a000000-0000-0000-0000-000000000003'), false);

\echo '── the code stays on while the list holds a locked pose'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_fail($$update session_shot_lists set require_access_code = false where id = '5a000000-0000-0000-0000-000000000002'$$, 'needs an access code');
select t_fail($$update session_shot_lists set access_code = null, require_access_code = false where id = '5a000000-0000-0000-0000-000000000002'$$, 'needs an access code');
update session_shot_lists set access_code = 'NEWCODE' where id = '5a000000-0000-0000-0000-000000000002';
select t_eq('the code can be changed', (select access_code from session_shot_lists where id = '5a000000-0000-0000-0000-000000000002'), 'NEWCODE');
update session_shot_lists set require_access_code = true, access_code = 'ABC234' where id = '5a000000-0000-0000-0000-000000000003';
update session_shot_lists set require_access_code = false where id = '5a000000-0000-0000-0000-000000000003';
select t_eq('an open list can still switch its code off', (select require_access_code from session_shot_lists where id = '5a000000-0000-0000-0000-000000000003'), false);

\echo '── adding a locked pose needs the unlock'
select set_config('request.headers', '{}', false);
select t_fail($$insert into shot_list_items (shot_list_id, source, library_image_id) values ('5a000000-0000-0000-0000-000000000001', 'library', 'a1000000-0000-0000-0000-000000000003')$$, 'Unlock first');
select set_config('request.headers', json_build_object('x-pose-unlock', (select v from t_state where k = 'tok'))::text, false);
insert into shot_list_items (shot_list_id, source, library_image_id) values ('5a000000-0000-0000-0000-000000000001', 'library', 'a1000000-0000-0000-0000-000000000003');
insert into shot_list_items (shot_list_id, source, library_image_id) values ('5a000000-0000-0000-0000-000000000004', 'library', 'a1000000-0000-0000-0000-000000000003');
reset role;
select t_eq('the list that got the locked pose needs a code', (select require_access_code from session_shot_lists where id = '5a000000-0000-0000-0000-000000000001'), true);
select t_eq('with a made code', char_length((select access_code from session_shot_lists where id = '5a000000-0000-0000-0000-000000000001')), 6);
select t_eq('a code the list already had is kept', (select access_code from session_shot_lists where id = '5a000000-0000-0000-0000-000000000004'), 'KEEP22');

\echo '── an open pose is not affected'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('request.headers', '{}', false);
insert into shot_list_items (shot_list_id, source, library_image_id) values ('5a000000-0000-0000-0000-000000000003', 'library', 'a1000000-0000-0000-0000-000000000001') on conflict do nothing;
select t_eq('open poses need no unlock', (select count(*) from shot_list_items where shot_list_id = '5a000000-0000-0000-0000-000000000003'), 1::bigint);

\echo '── taking the lock off'
select set_config('request.headers', json_build_object('x-pose-unlock', (select v from t_state where k = 'tok'))::text, false);
select set_pose_folder_locked('f0000000-0000-0000-0000-00000000000a', false);
select t_eq('no list holds a locked pose any more', (select count(*) from pose_library_images where is_locked), 0::bigint);
reset role;
select t_eq('the codes stay on', (select require_access_code from session_shot_lists where id = '5a000000-0000-0000-0000-000000000002'), true);
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
update session_shot_lists set require_access_code = false where id = '5a000000-0000-0000-0000-000000000002';
select t_eq('and can be switched off again', (select require_access_code from session_shot_lists where id = '5a000000-0000-0000-0000-000000000002'), false);
reset role;
\echo 'all ok'
