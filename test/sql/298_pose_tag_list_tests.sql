-- Behaviour tests for 129 (Tag list: new tags join the list, deleting
-- groups). Fresh copy, as postgres.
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

-- A has a tag list (seeded). B has none yet.
insert into photographers (id, is_admin) values
  ('aaaaaaaa-0000-0000-0000-000000000001', false),
  ('bbbbbbbb-0000-0000-0000-000000000001', false);

set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select seed_pose_tag_vocabulary();
reset role;

\echo '── new tags on a pose join the list'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into pose_library_images (id, photographer_id, r2_key, tags) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/1.webp', '{solo,"hero pose",cape}');
select t_eq('an Other group was made', (select count(*) from pose_tag_groups where name = 'Other'), 1::bigint);
select t_eq('Other goes at the end', (select sort_order from pose_tag_groups where name = 'Other'), 12);
select t_eq('both new tags are in Other',
  (select string_agg(v.tag, ',' order by v.sort_order) from pose_tag_vocabulary v join pose_tag_groups g on g.id = v.group_id where g.name = 'Other'), 'cape,hero pose');
select t_eq('a tag already on the list stays where it is',
  (select g.name from pose_tag_vocabulary v join pose_tag_groups g on g.id = v.group_id where v.tag = 'solo'), 'people');
update pose_library_images set tags = '{solo,"hero pose",cape,"power stance"}' where id = 'a0000000-0000-0000-0000-000000000001';
select t_eq('a tag added later joins the same Other group', (select count(*) from pose_tag_groups where name = 'Other'), 1::bigint);
select t_eq('and goes after the others',
  (select string_agg(v.tag, ',' order by v.sort_order) from pose_tag_vocabulary v join pose_tag_groups g on g.id = v.group_id where g.name = 'Other'), 'cape,hero pose,power stance');
update pose_library_images set notes = 'just a note' where id = 'a0000000-0000-0000-0000-000000000001';
select t_eq('changes that don''t touch tags add nothing', (select count(*) from pose_tag_vocabulary), 122::bigint);
update pose_tag_groups set name = 'other ' where name = 'Other';
update pose_library_images set tags = tags || '{flying}'::text[] where id = 'a0000000-0000-0000-0000-000000000001';
select t_eq('Other is found whatever its capitalisation', (select count(*) from pose_tag_groups where lower(btrim(name)) = 'other'), 1::bigint);
select t_eq('flying went into it', (select g.name from pose_tag_vocabulary v join pose_tag_groups g on g.id = v.group_id where v.tag = 'flying'), 'other ');
reset role;

\echo '── nothing for a photographer whose list isn''t set up'
set role authenticated;
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
insert into pose_library_images (id, photographer_id, r2_key, tags) values
  ('b0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'photographers/bbbbbbbb-0000-0000-0000-000000000001/poses/library/1.webp', '{"brand new"}');
select t_eq('no groups were made for B', (select count(*) from pose_tag_groups), 0::bigint);
select t_eq('so B still gets the starter list', seed_pose_tag_vocabulary(), 119);
update pose_library_images set tags = '{"brand new",solo}' where id = 'b0000000-0000-0000-0000-000000000001';
select t_eq('after that, B''s new tag joins B''s list', (select count(*) from pose_tag_vocabulary where tag = 'brand new'), 1::bigint);
select t_eq('A''s list is untouched by B', (select count(*) from pose_tag_vocabulary where photographer_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 0::bigint);
reset role;

\echo '── renames and deletes still work'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select rename_pose_tag('cape', 'hero pose');
select t_eq('rename onto an existing tag merges', (select tags from pose_library_images where id = 'a0000000-0000-0000-0000-000000000001'), '{flying,"hero pose","power stance",solo}'::text[]);
select t_eq('only one hero pose on the list', (select count(*) from pose_tag_vocabulary where tag in ('cape', 'hero pose')), 1::bigint);
select rename_pose_tag('flying', 'soaring');
select t_eq('a plain rename keeps the tag''s group', (select g.name from pose_tag_vocabulary v join pose_tag_groups g on g.id = v.group_id where v.tag = 'soaring'), 'other ');
reset role;

\echo '── deleting a group, moving its tags'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('moves the 3 tags',
  delete_pose_tag_group((select id from pose_tag_groups where name = 'other '), (select id from pose_tag_groups where name = 'style')), 3);
select t_eq('the group is gone', (select count(*) from pose_tag_groups where lower(btrim(name)) = 'other'), 0::bigint);
select t_eq('its tags are now in style, after style''s own',
  (select string_agg(v.tag, ',' order by v.sort_order) from pose_tag_vocabulary v join pose_tag_groups g on g.id = v.group_id where g.name = 'style' and v.tag in ('hero pose', 'power stance', 'soaring')), 'hero pose,power stance,soaring');
select t_eq('they sort after style''s existing tags',
  (select min(v.sort_order) > (select max(v2.sort_order) from pose_tag_vocabulary v2 join pose_tag_groups g2 on g2.id = v2.group_id where g2.name = 'style' and v2.tag not in ('hero pose', 'power stance', 'soaring'))
     from pose_tag_vocabulary v where v.tag = 'hero pose'), true);
select t_eq('poses keep their tags', (select tags from pose_library_images where id = 'a0000000-0000-0000-0000-000000000001'), '{"hero pose","power stance",soaring,solo}'::text[]);
reset role;

\echo '── deleting a group and its tags'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
update pose_library_images set suggested_tags = '{couple,standing}' where id = 'a0000000-0000-0000-0000-000000000001';
select t_eq('people had 11 tags', delete_pose_tag_group((select id from pose_tag_groups where name = 'people')), 11);
select t_eq('solo is off the pose', (select tags from pose_library_images where id = 'a0000000-0000-0000-0000-000000000001'), '{"hero pose","power stance",soaring}'::text[]);
select t_eq('and off its suggestions', (select suggested_tags from pose_library_images where id = 'a0000000-0000-0000-0000-000000000001'), '{standing}'::text[]);
select t_eq('the group''s tags are off the list', (select count(*) from pose_tag_vocabulary where tag in ('solo', 'couple')), 0::bigint);
select t_eq('removing them didn''t put them back via Other', (select count(*) from pose_tag_groups where lower(btrim(name)) = 'other'), 0::bigint);
reset role;

\echo '── what delete_pose_tag_group refuses'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_fail($$select delete_pose_tag_group((select id from pose_tag_groups where name = 'body'), (select id from pose_tag_groups where name = 'body'))$$, 'different group');
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
select t_fail($$select delete_pose_tag_group('00000000-0000-0000-0000-000000000000')$$, 'not found');
reset role;
-- B can't delete or move into A's groups
create temp table ids as
  select (select id from pose_tag_groups where photographer_id = 'aaaaaaaa-0000-0000-0000-000000000001' and name = 'body') as a_body,
         (select id from pose_tag_groups where photographer_id = 'bbbbbbbb-0000-0000-0000-000000000001' and name = 'body') as b_body;
grant select on ids to authenticated;
set role authenticated;
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
select t_fail($$select delete_pose_tag_group((select a_body from ids))$$, 'not found');
select t_fail($$select delete_pose_tag_group((select b_body from ids), (select a_body from ids))$$, 'not found');
reset role;
select t_eq('A''s body group survived', (select count(*) from pose_tag_groups where id = (select a_body from ids)), 1::bigint);
select t_eq('B''s body group survived the failed move', (select count(*) from pose_tag_groups where id = (select b_body from ids)), 1::bigint);
-- the last group can't go
delete from pose_tag_groups where photographer_id = 'aaaaaaaa-0000-0000-0000-000000000001' and name <> 'body';
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_fail($$select delete_pose_tag_group((select a_body from ids))$$, 'at least one group');
reset role;

\echo '── who can call what'
set role authenticated;
select t_fail($$select pose_other_tag_group('aaaaaaaa-0000-0000-0000-000000000001')$$, 'permission denied');
reset role;
set role anon;
select t_fail($$select delete_pose_tag_group('00000000-0000-0000-0000-000000000000')$$, 'permission denied');
reset role;

\echo 'ALL 298 TESTS PASSED'
