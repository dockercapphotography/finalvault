-- Behaviour tests for 150 (Pose Library folder covers). Fresh copy, as postgres.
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

insert into photographers (id, is_admin) values
  ('aaaaaaaa-0000-0000-0000-000000000001', false),
  ('bbbbbbbb-0000-0000-0000-000000000001', false);
insert into pose_library_images (id, photographer_id, r2_key) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/1.webp'),
  ('b0000000-0000-0000-0000-000000000009', 'bbbbbbbb-0000-0000-0000-000000000001', 'photographers/bbbbbbbb-0000-0000-0000-000000000001/poses/library/9.webp');

set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into pose_folders (id, photographer_id, name) values
  ('f0000000-0000-0000-0000-00000000000e', 'aaaaaaaa-0000-0000-0000-000000000001', 'Engagement');

\echo '── a new folder has no cover and a centred focus'
select t_eq('no cover pose', (select cover_pose_id from pose_folders), null::uuid);
select t_eq('no uploaded cover', (select cover_r2_key from pose_folders), null::text);
select t_eq('focus x starts centred', (select cover_focus_x from pose_folders), 0.5::numeric);
select t_eq('focus y starts centred', (select cover_focus_y from pose_folders), 0.5::numeric);

\echo '── the owner can set a pose as the cover, with a focus point'
update pose_folders set cover_pose_id = 'a0000000-0000-0000-0000-000000000001', cover_focus_x = 0.25, cover_focus_y = 0.75;
select t_eq('cover pose saved', (select cover_pose_id from pose_folders), 'a0000000-0000-0000-0000-000000000001'::uuid);
select t_eq('focus saved', (select cover_focus_x || '/' || cover_focus_y from pose_folders), '0.25/0.75');

\echo '── one cover at a time, focus within the picture, own poses only'
select t_fail($$update pose_folders set cover_r2_key = 'photographers/x/folders/pose-1/cover-1.webp'$$, 'pose_folders_one_cover');
select t_fail($$update pose_folders set cover_focus_x = 1.5$$, 'pose_folders_cover_focus');
select t_fail($$update pose_folders set cover_focus_y = -0.1$$, 'pose_folders_cover_focus');
select t_fail($$update pose_folders set cover_pose_id = 'b0000000-0000-0000-0000-000000000009'$$, 'pose_folders_cover_pose_fkey');

\echo '── switching to an uploaded cover'
update pose_folders set cover_pose_id = null, cover_r2_key = 'photographers/aaaaaaaa-0000-0000-0000-000000000001/folders/pose-f/cover-1.webp';
select t_eq('uploaded cover saved', (select cover_r2_key is not null from pose_folders), true);
reset role;

\echo '── another photographer cannot touch it'
set role authenticated;
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
update pose_folders set cover_r2_key = null, cover_focus_x = 0.9;
reset role;
select t_eq('B changed nothing', (select cover_focus_x from pose_folders), 0.25::numeric);

\echo '── deleting the cover pose clears the cover but keeps the folder and its owner'
update pose_folders set cover_r2_key = null, cover_pose_id = 'a0000000-0000-0000-0000-000000000001';
delete from pose_library_images where id = 'a0000000-0000-0000-0000-000000000001';
select t_eq('folder still there', (select count(*) from pose_folders), 1::bigint);
select t_eq('cover cleared', (select cover_pose_id from pose_folders), null::uuid);
select t_eq('owner kept', (select photographer_id from pose_folders), 'aaaaaaaa-0000-0000-0000-000000000001'::uuid);
