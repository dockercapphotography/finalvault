-- Behaviour tests for 151 (locked Pose Library folders). Fresh copy, as postgres.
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
-- the unlock token the "app" holds, kept between role switches
create table t_state (k text primary key, v text);
grant all on t_state to authenticated, anon, service_role;

insert into photographers (id, display_name) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Ann'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'Bob');
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'ann@old.example'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'bob@example.com');
insert into pose_library_images (id, photographer_id, r2_key) values
  ('a1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/solo.webp'),
  ('a1000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/both.webp'),
  ('a1000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/secret.webp'),
  ('a1000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/secret2.webp'),
  ('b1000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'photographers/bbbbbbbb-0000-0000-0000-000000000001/poses/library/b.webp');
insert into pose_folders (id, photographer_id, name) values
  ('f0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'Boudoir'),
  ('f0000000-0000-0000-0000-00000000000b', 'aaaaaaaa-0000-0000-0000-000000000001', 'Everyday'),
  ('f0000000-0000-0000-0000-00000000000c', 'bbbbbbbb-0000-0000-0000-000000000001', 'Bob folder');
insert into pose_folder_items (folder_id, image_id, photographer_id) values
  ('f0000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001'),
  ('f0000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001'),
  ('f0000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000001'),
  ('f0000000-0000-0000-0000-00000000000b', 'a1000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001');
insert into sessions (id, photographer_id, name, type) values
  ('51000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Emma & Jake', 'Engagement');
insert into session_shot_lists (id, session_id, share_token, is_active) values
  ('5a000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000001', 'tok-open', true);
insert into shot_list_items (id, shot_list_id, source, library_image_id) values
  ('17000000-0000-0000-0000-00000000000a', '5a000000-0000-0000-0000-000000000001', 'library', 'a1000000-0000-0000-0000-000000000003');

set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';

\echo '── before any PIN'
select t_eq('no pin yet', (pose_pin_status() ->> 'has_pin')::boolean, false);
select t_fail($$select set_pose_folder_locked('f0000000-0000-0000-0000-00000000000a', true)$$, 'Set a PIN first');
select t_eq('before locking Ann sees all four of her poses', (select count(*) from pose_library_images), 4::bigint);

\echo '── setting the PIN'
select t_eq('too short refused', set_pose_pin('1234') ->> 'error', 'bad_format');
select t_eq('letters refused', set_pose_pin('12345a') ->> 'error', 'bad_format');
insert into t_state select 'tok', set_pose_pin('135790') ->> 'token';
select t_eq('set gives a token', length((select v from t_state where k = 'tok')) > 20, true);
select t_eq('pin now exists', (pose_pin_status() ->> 'has_pin')::boolean, true);
select t_fail($$select * from pose_pins$$, 'permission denied');
select t_fail($$select * from pose_unlocks$$, 'permission denied');

\echo '── locking a folder hides what is only in it'
select set_pose_folder_locked('f0000000-0000-0000-0000-00000000000a', true);
select t_eq('folder flagged', (select is_locked from pose_folders where id = 'f0000000-0000-0000-0000-00000000000a'), true);
reset role;
select t_eq('secret is flagged', (select is_locked from pose_library_images where id = 'a1000000-0000-0000-0000-000000000003'), true);
select t_eq('pose in locked and open folder is not flagged', (select is_locked from pose_library_images where id = 'a1000000-0000-0000-0000-000000000002'), false);
select t_eq('pose in no folder is not flagged', (select is_locked from pose_library_images where id = 'a1000000-0000-0000-0000-000000000001'), false);
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('request.headers', '{}', false);
select t_eq('without the unlock Ann sees 2 poses', (select count(*) from pose_library_images), 2::bigint);
select t_eq('locked folder items are hidden', (select count(*) from pose_folder_items where folder_id = 'f0000000-0000-0000-0000-00000000000a'), 0::bigint);
select t_eq('open folder items still show', (select count(*) from pose_folder_items where folder_id = 'f0000000-0000-0000-0000-00000000000b'), 1::bigint);
select t_eq('the locked folder itself still lists', (select count(*) from pose_folders), 2::bigint);
select t_eq('status says locked', (pose_pin_status() ->> 'unlocked')::boolean, false);
select t_eq('direct fetch by id finds nothing', (select count(*) from pose_library_images where id = 'a1000000-0000-0000-0000-000000000003'), 0::bigint);
update pose_library_images set title = 'x' where id = 'a1000000-0000-0000-0000-000000000003';
select t_eq('cannot edit a hidden pose', (select count(*) from pose_library_images where title = 'x'), 0::bigint);
select t_fail($$insert into pose_folder_items (folder_id, image_id, photographer_id) values ('f0000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001')$$, 'row-level security');
delete from pose_folders where id = 'f0000000-0000-0000-0000-00000000000a';
select t_eq('cannot delete a locked folder without the unlock', (select count(*) from pose_folders where id = 'f0000000-0000-0000-0000-00000000000a'), 1::bigint);
select t_fail($$select set_pose_folder_locked('f0000000-0000-0000-0000-00000000000a', false)$$, 'Unlock first');

\echo '── the flag cannot be set by hand'
update pose_library_images set is_locked = true where id = 'a1000000-0000-0000-0000-000000000001';
select t_eq('hand-set flag ignored', (select is_locked from pose_library_images where id = 'a1000000-0000-0000-0000-000000000001'), false);
update pose_folders set is_locked = true where id = 'f0000000-0000-0000-0000-00000000000b';
select t_eq('hand-set folder flag ignored', (select is_locked from pose_folders where id = 'f0000000-0000-0000-0000-00000000000b'), false);

\echo '── another photographer''s token does nothing for Ann'
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
insert into t_state select 'bobtok', set_pose_pin('246802') ->> 'token';
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('request.headers', json_build_object('x-pose-unlock', (select v from t_state where k = 'bobtok'))::text, false);
select t_eq('Bob''s token is no use', (select count(*) from pose_library_images), 2::bigint);

\echo '── wrong PIN tries'
select t_eq('first wrong', unlock_poses('000000') ->> 'error', 'wrong_pin');
select t_eq('second wrong', unlock_poses('000002') ->> 'error', 'wrong_pin');
select t_eq('third wrong starts the wait', unlock_poses('000003') ->> 'error', 'wait');
select t_eq('the right PIN is refused during the wait', unlock_poses('135790') ->> 'error', 'wait');
select t_eq('the wait is about five minutes', (unlock_poses('135790') ->> 'wait_seconds')::int between 290 and 300, true);
reset role;
update pose_pins set wait_until = now() - interval '1 second' where photographer_id = 'aaaaaaaa-0000-0000-0000-000000000001';
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('after the wait a new try is allowed', unlock_poses('000009') ->> 'error', 'wrong_pin');

\echo '── unlocking'
insert into t_state select 'tok2', unlock_poses('135790') ->> 'token';
select set_config('request.headers', json_build_object('x-pose-unlock', (select v from t_state where k = 'tok2'))::text, false);
select t_eq('unlocked shows all four', (select count(*) from pose_library_images), 4::bigint);
select t_eq('unlocked shows the folder items', (select count(*) from pose_folder_items), 4::bigint);
select t_eq('status says unlocked', (pose_pin_status() ->> 'unlocked')::boolean, true);
select t_eq('extend works', (extend_pose_unlock() ->> 'ok')::boolean, true);

\echo '── adding and moving while unlocked'
select add_poses_to_folder('f0000000-0000-0000-0000-00000000000a', array['a1000000-0000-0000-0000-000000000001'::uuid]);
reset role;
select t_eq('solo pose is now locked (also in no open folder)', (select is_locked from pose_library_images where id = 'a1000000-0000-0000-0000-000000000001'), true);
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select remove_poses_from_folder('f0000000-0000-0000-0000-00000000000b', array['a1000000-0000-0000-0000-000000000002'::uuid]);
reset role;
select t_eq('pose left only in the locked folder is now locked', (select is_locked from pose_library_images where id = 'a1000000-0000-0000-0000-000000000002'), true);
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select remove_poses_from_folder('f0000000-0000-0000-0000-00000000000a', array['a1000000-0000-0000-0000-000000000002'::uuid, 'a1000000-0000-0000-0000-000000000001'::uuid]);
reset role;
select t_eq('pose taken out of every folder is open again', (select is_locked from pose_library_images where id = 'a1000000-0000-0000-0000-000000000002'), false);
select t_eq('so is the other', (select is_locked from pose_library_images where id = 'a1000000-0000-0000-0000-000000000001'), false);

\echo '── the worker check'
select t_eq('secret needs an unlock', pose_key_access('aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/secret.webp', null), 'denied');
select t_eq('a wrong token is denied', pose_key_access('aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/secret.webp', 'nope'), 'denied');
select t_eq('the real token is allowed', pose_key_access('aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/secret.webp', (select v from t_state where k = 'tok2')), 'unlocked');
select t_eq('Bob''s token on Ann''s file is denied', pose_key_access('aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/secret.webp', (select v from t_state where k = 'bobtok')), 'denied');
select t_eq('an open pose is open', pose_key_access('aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/solo.webp', null), 'open');
update pose_folders set cover_r2_key = 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/covers/c.webp', cover_pose_id = null where id = 'f0000000-0000-0000-0000-00000000000a';
select t_eq('a locked folder''s own cover is guarded', pose_key_access('aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/covers/c.webp', null), 'denied');
update pose_unlocks set expires_at = now() - interval '1 second' where token_hash = encode(extensions.digest((select v from t_state where k = 'tok2'), 'sha256'), 'hex');
select t_eq('an expired token is denied', pose_key_access('aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/secret.webp', (select v from t_state where k = 'tok2')), 'denied');
select t_fail($$set role authenticated; select pose_key_access('aaaaaaaa-0000-0000-0000-000000000001', 'x', null)$$, 'permission denied');
reset role;

\echo '── clients on a shot list still see a locked pose'
select t_eq('shot list shows the locked pose to a client', (select json_array_length((get_shot_list_by_token('tok-open', null, (select access_code from session_shot_lists where share_token = 'tok-open')) ->> 'items')::json)), 1);
insert into shot_list_viewers (id, shot_list_id, session_id) select '77000000-0000-0000-0000-000000000001', id, 'sess-317' from session_shot_lists where share_token = 'tok-open';
select t_eq('and its file is allowed through the list', shot_list_key_visible('tok-open', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/secret.webp', '77000000-0000-0000-0000-000000000001'), true);

\echo '── lock now, and take a folder''s lock off'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into t_state select 'tok3', unlock_poses('135790') ->> 'token';
select set_config('request.headers', json_build_object('x-pose-unlock', (select v from t_state where k = 'tok3'))::text, false);
select t_eq('unlocked again', (select count(*) from pose_library_images), 4::bigint);
select lock_poses();
select t_eq('lock now hides again', (select count(*) from pose_library_images), 2::bigint);
insert into t_state select 'tok4', unlock_poses('135790') ->> 'token';
select set_config('request.headers', json_build_object('x-pose-unlock', (select v from t_state where k = 'tok4'))::text, false);
select set_pose_folder_locked('f0000000-0000-0000-0000-00000000000a', false);
reset role;
select t_eq('unlocking the folder frees its poses', (select count(*) from pose_library_images where is_locked), 0::bigint);
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_pose_folder_locked('f0000000-0000-0000-0000-00000000000a', true);
reset role;
select t_eq('locking it again hides them', (select count(*) from pose_library_images where is_locked), 2::bigint);

\echo '── changing the PIN'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('changing needs the old PIN', set_pose_pin('111111', '999999') ->> 'error', 'wrong_pin');
select t_eq('with the old PIN it works', (set_pose_pin('111111', '135790') ->> 'ok')::boolean, true);
select t_eq('old PIN no longer unlocks', unlock_poses('135790') ->> 'error', 'wrong_pin');
select t_eq('new PIN unlocks', (unlock_poses('111111') ->> 'ok')::boolean, true);
reset role;
select t_eq('changing the PIN ends earlier unlocks', fv_unlock_ok('aaaaaaaa-0000-0000-0000-000000000001', (select v from t_state where k = 'tok4')), false);

\echo '── forgot the PIN'
update auth.users set email = 'ann@new.example' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('the reset goes to the address recorded at set time', create_pose_pin_reset('aaaaaaaa-0000-0000-0000-000000000001') ->> 'email', 'ann@old.example');
create temp table t_reset as select create_pose_pin_reset('aaaaaaaa-0000-0000-0000-000000000001') ->> 'token' as tok;
select create_pose_pin_reset('aaaaaaaa-0000-0000-0000-000000000001');
select t_eq('at most three a hour', create_pose_pin_reset('aaaaaaaa-0000-0000-0000-000000000001') ->> 'error', 'too_many');
grant select on t_reset to authenticated;
set role authenticated;
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
select t_eq('another account sees the link as bad', check_pose_pin_reset((select tok from t_reset)), false);
select t_eq('another account cannot use the link', complete_pose_pin_reset((select tok from t_reset), '222222') ->> 'error', 'bad_link');
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('the owner sees the link as good', check_pose_pin_reset((select tok from t_reset)), true);
select t_eq('a made-up link is bad', check_pose_pin_reset('nope'), false);
select t_eq('a wrong link is refused', complete_pose_pin_reset('nope', '222222') ->> 'error', 'bad_link');
select t_eq('a bad new PIN is refused', complete_pose_pin_reset((select tok from t_reset), '12') ->> 'error', 'bad_format');
select t_eq('the link sets a new PIN', (complete_pose_pin_reset((select tok from t_reset), '222222') ->> 'ok')::boolean, true);
select t_eq('a used link is bad', check_pose_pin_reset((select tok from t_reset)), false);
select t_eq('the link works once', complete_pose_pin_reset((select tok from t_reset), '333333') ->> 'error', 'bad_link');
select t_eq('new PIN unlocks after a reset', (unlock_poses('222222') ->> 'ok')::boolean, true);
reset role;
select t_eq('recorded address stays the first one', (select pin_email from pose_pins where photographer_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'ann@old.example');
\echo '── remove the PIN'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('the status says where reset links go', pose_pin_status() ->> 'pin_email', 'ann@old.example');
select t_eq('removing needs the right PIN', remove_pose_pin('000000') ->> 'error', 'wrong_pin');
select t_eq('a bad format is refused', remove_pose_pin('12') ->> 'error', 'bad_format');
select t_eq('the PIN is still there', (pose_pin_status() ->> 'has_pin')::boolean, true);
reset role;
select set_config('fv.lock_sync', '1', true);
update pose_folders set is_locked = true where photographer_id = 'aaaaaaaa-0000-0000-0000-000000000001' and name = (select name from pose_folders where photographer_id = 'aaaaaaaa-0000-0000-0000-000000000001' order by name limit 1);
select set_config('fv.lock_sync', '0', true);
select fv_recompute_pose_locks('aaaaaaaa-0000-0000-0000-000000000001');
create temp table t_before as select (select count(*) from pose_folders where photographer_id = 'aaaaaaaa-0000-0000-0000-000000000001' and is_locked) as folders, (select count(*) from pose_library_images where photographer_id = 'aaaaaaaa-0000-0000-0000-000000000001' and is_locked) as poses;
select t_eq('there is something locked to free', (select folders >= 1 and poses >= 1 from t_before), true);
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('the right PIN removes it', (remove_pose_pin('222222') ->> 'ok')::boolean, true);
reset role;
select t_eq('no locked folders are left', (select count(*) from pose_folders where photographer_id = 'aaaaaaaa-0000-0000-0000-000000000001' and is_locked), 0::bigint);
select t_eq('no locked poses are left', (select count(*) from pose_library_images where photographer_id = 'aaaaaaaa-0000-0000-0000-000000000001' and is_locked), 0::bigint);
select t_eq('the PIN and its unlocks are gone', (select count(*) from pose_pins where photographer_id = 'aaaaaaaa-0000-0000-0000-000000000001') + (select count(*) from pose_unlocks where photographer_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 0::bigint);
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('back to no PIN', (pose_pin_status() ->> 'has_pin')::boolean, false);
select t_eq('a new PIN can be set again', (set_pose_pin('444444') ->> 'ok')::boolean, true);
reset role;
\echo 'all ok'
