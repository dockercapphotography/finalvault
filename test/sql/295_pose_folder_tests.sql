-- Behaviour tests for 126 (Pose Library folders). Fresh copy, as postgres.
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

-- A and B are photographers. A has poses 1-3, B has pose 9.
insert into photographers (id, is_admin) values
  ('aaaaaaaa-0000-0000-0000-000000000001', false),
  ('bbbbbbbb-0000-0000-0000-000000000001', false);
insert into pose_library_images (id, photographer_id, r2_key) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/1.webp'),
  ('a0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/2.webp'),
  ('a0000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/3.webp'),
  ('b0000000-0000-0000-0000-000000000009', 'bbbbbbbb-0000-0000-0000-000000000001', 'photographers/bbbbbbbb-0000-0000-0000-000000000001/poses/library/9.webp');

\echo '── creating folders'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into pose_folders (id, photographer_id, name) values
  ('f0000000-0000-0000-0000-00000000000e', 'aaaaaaaa-0000-0000-0000-000000000001', 'Engagement'),
  ('f0000000-0000-0000-0000-00000000000d', 'aaaaaaaa-0000-0000-0000-000000000001', 'Wedding');
select t_eq('owner sees own folders', (select count(*) from pose_folders), 2::bigint);
select t_fail($$insert into pose_folders (photographer_id, name) values ('aaaaaaaa-0000-0000-0000-000000000001', '  engagement ')$$, 'pose_folders_owner_name_key');
select t_fail($$insert into pose_folders (photographer_id, name) values ('aaaaaaaa-0000-0000-0000-000000000001', '   ')$$, 'check');
select t_fail($$insert into pose_folders (photographer_id, name) values ('bbbbbbbb-0000-0000-0000-000000000001', 'Sneaky')$$, 'row-level security');
reset role;

set role authenticated;
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
insert into pose_folders (id, photographer_id, name) values
  ('f0000000-0000-0000-0000-0000000000b1', 'bbbbbbbb-0000-0000-0000-000000000001', 'Engagement');
select t_eq('the same name is fine for another photographer', (select count(*) from pose_folders), 1::bigint);
select t_eq('B cannot see A''s folders', (select count(*) from pose_folders where photographer_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 0::bigint);
reset role;

\echo '── one pose in several folders'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('bulk add returns how many were added',
  add_poses_to_folder('f0000000-0000-0000-0000-00000000000e', array['a0000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000002']::uuid[]), 2);
select t_eq('adding again skips poses already there',
  add_poses_to_folder('f0000000-0000-0000-0000-00000000000e', array['a0000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000003']::uuid[]), 1);
select t_eq('the same pose can also go in Wedding',
  add_poses_to_folder('f0000000-0000-0000-0000-00000000000d', array['a0000000-0000-0000-0000-000000000001']::uuid[]), 1);
select t_eq('pose 1 is in two folders', (select count(*) from pose_folder_items where image_id = 'a0000000-0000-0000-0000-000000000001'), 2::bigint);
select t_eq('another photographer''s pose is ignored by bulk add',
  add_poses_to_folder('f0000000-0000-0000-0000-00000000000e', array['b0000000-0000-0000-0000-000000000009']::uuid[]), 0);
select t_fail($$insert into pose_folder_items (folder_id, image_id, photographer_id) values ('f0000000-0000-0000-0000-00000000000e', 'b0000000-0000-0000-0000-000000000009', 'aaaaaaaa-0000-0000-0000-000000000001')$$, 'foreign key');
select t_eq('A cannot add to B''s folder',
  add_poses_to_folder('f0000000-0000-0000-0000-0000000000b1', array['a0000000-0000-0000-0000-000000000001']::uuid[]), 0);
reset role;

set role authenticated;
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
select t_fail($$insert into pose_folder_items (folder_id, image_id, photographer_id) values ('f0000000-0000-0000-0000-00000000000e', 'b0000000-0000-0000-0000-000000000009', 'bbbbbbbb-0000-0000-0000-000000000001')$$, 'foreign key');
select t_eq('B sees none of A''s memberships', (select count(*) from pose_folder_items), 0::bigint);
select t_eq('B cannot remove from A''s folder',
  remove_poses_from_folder('f0000000-0000-0000-0000-00000000000e', array['a0000000-0000-0000-0000-000000000001']::uuid[]), 0);
reset role;

\echo '── removing, deleting a folder, deleting a pose'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('bulk remove returns how many were removed',
  remove_poses_from_folder('f0000000-0000-0000-0000-00000000000e', array['a0000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000003']::uuid[]), 2);
select t_eq('pose 1 still in Engagement', (select count(*) from pose_folder_items where folder_id = 'f0000000-0000-0000-0000-00000000000e'), 1::bigint);
delete from pose_folders where id = 'f0000000-0000-0000-0000-00000000000e';
select t_eq('deleting a folder keeps every pose', (select count(*) from pose_library_images), 3::bigint);
select t_eq('pose 1 is still in Wedding', (select count(*) from pose_folder_items where image_id = 'a0000000-0000-0000-0000-000000000001'), 1::bigint);
update pose_folders set name = 'Weddings' where id = 'f0000000-0000-0000-0000-00000000000d';
select t_eq('rename works', (select name from pose_folders where id = 'f0000000-0000-0000-0000-00000000000d'), 'Weddings');
reset role;
-- pose deletes happen through the worker (service role)
set role service_role;
delete from pose_library_images where id = 'a0000000-0000-0000-0000-000000000001';
select t_eq('deleting a pose removes its memberships', (select count(*) from pose_folder_items), 0::bigint);
select t_eq('the folder stays', (select count(*) from pose_folders where id = 'f0000000-0000-0000-0000-00000000000d'), 1::bigint);
reset role;

\echo '── a photographer who leaves takes their folders with them'
delete from photographers where id = 'bbbbbbbb-0000-0000-0000-000000000001';
select t_eq('B''s folders are gone', (select count(*) from pose_folders where photographer_id = 'bbbbbbbb-0000-0000-0000-000000000001'), 0::bigint);

\echo '── anon has no access'
set role anon;
select t_fail($$select count(*) from pose_folders$$, 'permission denied');
select t_fail($$select count(*) from pose_folder_items$$, 'permission denied');
select t_fail($$select add_poses_to_folder('f0000000-0000-0000-0000-00000000000d', array[]::uuid[])$$, 'permission denied');
reset role;

\echo 'ALL 295 TESTS PASSED'
