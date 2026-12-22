-- Behaviour tests for 148 (the AI's new tags go into a suggested group).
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
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select seed_pose_tag_vocabulary();
reset role;
set role authenticated;
set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000001';
select seed_pose_tag_vocabulary();
reset role;

\echo '── set up: A gets an Occasion group and a pick-one group'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into pose_tag_groups (photographer_id, name, sort_order) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Occasion', 20);
insert into pose_tag_groups (photographer_id, name, single_choice, sort_order) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Pick one', true, 21);
insert into pose_library_images (id, photographer_id, r2_key) values ('a1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/1.webp');
select t_eq('new poses start with no group suggestions',
  (select suggested_new_tag_groups from pose_library_images where id = 'a1000000-0000-0000-0000-000000000001'), '{}'::jsonb);
reset role;

\echo '── accepting a new tag puts it in the suggested group'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
update pose_library_images set suggested_new_tags = '{bridal,veil,sash}',
  suggested_new_tag_groups = '{"bridal":"Occasion","veil":" occasion ","sash":"Pick one"}'
  where id = 'a1000000-0000-0000-0000-000000000001';
update pose_library_images set tags = '{bridal,veil}', suggested_new_tags = '{sash}',
  suggested_new_tag_groups = '{"sash":"Pick one"}'
  where id = 'a1000000-0000-0000-0000-000000000001';
select t_eq('bridal joined Occasion', (select g.name from pose_tag_vocabulary v join pose_tag_groups g on g.id = v.group_id where v.tag = 'bridal'), 'Occasion');
select t_eq('capitals and spaces in the group name do not matter', (select g.name from pose_tag_vocabulary v join pose_tag_groups g on g.id = v.group_id where v.tag = 'veil'), 'Occasion');
select t_eq('they go in order', (select string_agg(v.tag, ',' order by v.sort_order) from pose_tag_vocabulary v join pose_tag_groups g on g.id = v.group_id where g.name = 'Occasion'), 'bridal,veil');
select t_eq('no Other group was made when none was needed', (select count(*) from pose_tag_groups where photographer_id = 'aaaaaaaa-0000-0000-0000-000000000001' and lower(name) = 'other'), 0::bigint);

\echo '── pick-one groups, unknown groups and no suggestion all mean Other'
update pose_library_images set tags = '{bridal,veil,sash}', suggested_new_tags = '{}', suggested_new_tag_groups = '{}'
  where id = 'a1000000-0000-0000-0000-000000000001';
select t_eq('a pick-one group is never used', (select g.name from pose_tag_vocabulary v join pose_tag_groups g on g.id = v.group_id where v.tag = 'sash'), 'Other');
update pose_library_images set suggested_new_tags = '{garter,tiara}', suggested_new_tag_groups = '{"garter":"No Such Group"}'
  where id = 'a1000000-0000-0000-0000-000000000001';
update pose_library_images set tags = tags || '{garter,tiara}', suggested_new_tags = '{}', suggested_new_tag_groups = '{}'
  where id = 'a1000000-0000-0000-0000-000000000001';
select t_eq('an unknown group and a missing suggestion both go to Other, in order',
  (select string_agg(v.tag, ',' order by v.sort_order) from pose_tag_vocabulary v join pose_tag_groups g on g.id = v.group_id where g.name = 'Other'), 'sash,garter,tiara');
select t_eq('still one Other group', (select count(*) from pose_tag_groups where photographer_id = 'aaaaaaaa-0000-0000-0000-000000000001' and lower(name) = 'other'), 1::bigint);

\echo '── tags already on the list stay put; odd suggestions are ignored'
update pose_library_images set suggested_new_tag_groups = '{"solo":"Occasion","cape":"Occasion"}' where id = 'a1000000-0000-0000-0000-000000000001';
update pose_library_images set tags = tags || '{solo,cape}', suggested_new_tag_groups = '{}' where id = 'a1000000-0000-0000-0000-000000000001';
select t_eq('solo stays in people', (select g.name from pose_tag_vocabulary v join pose_tag_groups g on g.id = v.group_id where v.tag = 'solo'), 'people');
select t_eq('cape follows its suggestion', (select g.name from pose_tag_vocabulary v join pose_tag_groups g on g.id = v.group_id where v.tag = 'cape'), 'Occasion');
update pose_library_images set suggested_new_tag_groups = '["Occasion"]' where id = 'a1000000-0000-0000-0000-000000000001';
update pose_library_images set tags = tags || '{cloak}' where id = 'a1000000-0000-0000-0000-000000000001';
select t_eq('a suggestion that is a list instead of a map is ignored', (select g.name from pose_tag_vocabulary v join pose_tag_groups g on g.id = v.group_id where v.tag = 'cloak'), 'Other');
update pose_library_images set suggested_new_tag_groups = '{"mask": 5}' where id = 'a1000000-0000-0000-0000-000000000001';
update pose_library_images set tags = tags || '{mask}' where id = 'a1000000-0000-0000-0000-000000000001';
select t_eq('a group that is not text is ignored', (select g.name from pose_tag_vocabulary v join pose_tag_groups g on g.id = v.group_id where v.tag = 'mask'), 'Other');
insert into pose_library_images (id, photographer_id, r2_key, tags, suggested_new_tag_groups)
  values ('a1000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/2.webp', '{crown}', '{"crown":"Occasion"}');
select t_eq('a pose added with tags has no earlier suggestion to read, so Other', (select g.name from pose_tag_vocabulary v join pose_tag_groups g on g.id = v.group_id where v.tag = 'crown'), 'Other');
reset role;

\echo '── another photographer''s groups are never used'
set role authenticated;
set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000001';
insert into pose_library_images (id, photographer_id, r2_key) values ('c1000000-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000001', 'photographers/cccccccc-0000-0000-0000-000000000001/poses/library/1.webp');
update pose_library_images set suggested_new_tag_groups = '{"ruffle":"people","bridal":"Occasion"}' where id = 'c1000000-0000-0000-0000-000000000001';
update pose_library_images set tags = '{ruffle}', suggested_new_tag_groups = '{}' where id = 'c1000000-0000-0000-0000-000000000001';
select t_eq('C''s tag went into C''s own people group', (select g.name from pose_tag_vocabulary v join pose_tag_groups g on g.id = v.group_id where v.tag = 'ruffle' and v.photographer_id = 'cccccccc-0000-0000-0000-000000000001'), 'people');
select t_eq('and made no Other group', (select count(*) from pose_tag_groups where photographer_id = 'cccccccc-0000-0000-0000-000000000001' and lower(name) = 'other'), 0::bigint);
update pose_library_images set suggested_new_tag_groups = '{"bridal":"Occasion"}' where id = 'c1000000-0000-0000-0000-000000000001';
update pose_library_images set tags = tags || '{bridal}', suggested_new_tag_groups = '{}' where id = 'c1000000-0000-0000-0000-000000000001';
select t_eq('C has no Occasion group, so bridal went to C''s Other',
  (select g.name from pose_tag_vocabulary v join pose_tag_groups g on g.id = v.group_id where v.tag = 'bridal' and v.photographer_id = 'cccccccc-0000-0000-0000-000000000001'), 'Other');
reset role;
select t_eq('A''s bridal is still in A''s Occasion',
  (select g.name from pose_tag_vocabulary v join pose_tag_groups g on g.id = v.group_id where v.tag = 'bridal' and v.photographer_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'Occasion');
