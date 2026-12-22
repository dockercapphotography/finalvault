-- Behaviour tests for 149 (tag tidy-up: dismissals, merge/delete clean pending new-tag ideas).
-- Fresh copy, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;
grant execute on function t_eq(text, anyelement, anyelement) to authenticated, anon, service_role;

insert into photographers (id, is_admin) values ('aaaaaaaa-0000-0000-0000-000000000001', false), ('cccccccc-0000-0000-0000-000000000001', false);

\echo '── dismissals are private to their owner'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into pose_tag_dismissals (photographer_id, signature) values ('aaaaaaaa-0000-0000-0000-000000000001', 'bridal|bridal portrait');
select t_eq('A can read their own dismissal', (select count(*) from pose_tag_dismissals), 1::bigint);
reset role;
set role authenticated;
set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000001';
select t_eq('C sees none of A''s', (select count(*) from pose_tag_dismissals), 0::bigint);
do $$ begin
  begin
    insert into pose_tag_dismissals (photographer_id, signature) values ('aaaaaaaa-0000-0000-0000-000000000001', 'x|y');
    raise exception 'FAIL: C wrote a row for A';
  exception when insufficient_privilege then null; when others then
    if sqlstate <> '42501' then raise; end if;
  end;
end $$;
delete from pose_tag_dismissals;
reset role;
select t_eq('C could not delete A''s', (select count(*) from pose_tag_dismissals), 1::bigint);
reset role;

\echo '── set up: A has poses with tags and pending ideas'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select seed_pose_tag_vocabulary();
insert into pose_library_images (id, photographer_id, r2_key, tags, suggested_new_tags, suggested_new_tag_groups) values
 ('a1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/1.webp', '{bridal}', '{bridal portrait,veil}', '{"bridal portrait":"Other","veil":"Other"}'),
 ('a1000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/2.webp', '{}', '{bridal portrait,bridal}', '{"bridal portrait":"Other"}'),
 ('a1000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/3.webp', '{bridal portrait}', '{}', '{}');
reset role;
set role authenticated;
set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000001';
select seed_pose_tag_vocabulary();
insert into pose_library_images (id, photographer_id, r2_key, tags, suggested_new_tags, suggested_new_tag_groups)
 values ('c1000000-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000001', 'photographers/cccccccc-0000-0000-0000-000000000001/poses/library/1.webp', '{}', '{bridal portrait}', '{"bridal portrait":"Other"}');
reset role;

\echo '── merging also cleans pending new-tag ideas'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select rename_pose_tag('bridal portrait', 'bridal');
select t_eq('applied tags merged', (select tags from pose_library_images where id = 'a1000000-0000-0000-0000-000000000003'), '{bridal}'::text[]);
select t_eq('pending idea renamed', (select suggested_new_tags from pose_library_images where id = 'a1000000-0000-0000-0000-000000000001'), '{bridal,veil}'::text[]);
select t_eq('pending idea that became a duplicate is listed once', (select suggested_new_tags from pose_library_images where id = 'a1000000-0000-0000-0000-000000000002'), '{bridal}'::text[]);
select t_eq('group hint moved to the new name', (select suggested_new_tag_groups from pose_library_images where id = 'a1000000-0000-0000-0000-000000000001'), '{"bridal":"Other","veil":"Other"}'::jsonb);
select t_eq('the old name is gone from the hints', (select suggested_new_tag_groups ? 'bridal portrait' from pose_library_images where id = 'a1000000-0000-0000-0000-000000000002'), false);
reset role;
select t_eq('another photographer''s ideas are untouched', (select suggested_new_tags from pose_library_images where id = 'c1000000-0000-0000-0000-000000000001'), '{"bridal portrait"}'::text[]);

\echo '── deleting a tag cleans pending ideas too'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select delete_pose_tag('veil');
select t_eq('idea removed', (select suggested_new_tags from pose_library_images where id = 'a1000000-0000-0000-0000-000000000001'), '{bridal}'::text[]);
select t_eq('its group hint removed', (select suggested_new_tag_groups from pose_library_images where id = 'a1000000-0000-0000-0000-000000000001'), '{"bridal":"Other"}'::jsonb);
select delete_pose_tag('bridal');
select t_eq('applied tag removed from poses', (select tags from pose_library_images where id = 'a1000000-0000-0000-0000-000000000001'), '{}'::text[]);
select t_eq('and from ideas', (select suggested_new_tags from pose_library_images where id = 'a1000000-0000-0000-0000-000000000002'), '{}'::text[]);
reset role;

\echo '── a list stored where a map should be does not break either function'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
update pose_library_images set suggested_new_tags = '{cape}', suggested_new_tag_groups = '["x"]' where id = 'a1000000-0000-0000-0000-000000000003';
select rename_pose_tag('cape', 'cloak');
select t_eq('rename still works', (select suggested_new_tags from pose_library_images where id = 'a1000000-0000-0000-0000-000000000003'), '{cloak}'::text[]);
select delete_pose_tag('cloak');
select t_eq('delete still works', (select suggested_new_tags from pose_library_images where id = 'a1000000-0000-0000-0000-000000000003'), '{}'::text[]);
reset role;
