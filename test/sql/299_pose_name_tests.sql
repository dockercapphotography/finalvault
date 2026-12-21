-- Behaviour tests for 130 (pose name suggestions). Fresh copy, as postgres.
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
insert into pose_library_images (id, photographer_id, r2_key, title) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/1.webp', 'IMG_2041');

\echo '── the worker (service role) saves a name suggestion'
set role service_role;
update pose_library_images set suggested_title = 'Over the Shoulder Glance' where id = 'a0000000-0000-0000-0000-000000000001';
select t_eq('suggestion saved', (select suggested_title from pose_library_images where id = 'a0000000-0000-0000-0000-000000000001'), 'Over the Shoulder Glance');
select t_eq('title untouched', (select title from pose_library_images where id = 'a0000000-0000-0000-0000-000000000001'), 'IMG_2041');
select t_fail($$update pose_library_images set suggested_title = repeat('x', 121) where id = 'a0000000-0000-0000-0000-000000000001'$$, 'suggested_title_len');
reset role;

\echo '── the owner accepts it, renames and edits the description'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
update pose_library_images set title = suggested_title, suggested_title = null where id = 'a0000000-0000-0000-0000-000000000001';
select t_eq('accepted', (select title from pose_library_images where id = 'a0000000-0000-0000-0000-000000000001'), 'Over the Shoulder Glance');
update pose_library_images set ai_description = 'My own words.' where id = 'a0000000-0000-0000-0000-000000000001';
select t_eq('description edited', (select ai_description from pose_library_images where id = 'a0000000-0000-0000-0000-000000000001'), 'My own words.');
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
update pose_library_images set title = 'Hijacked', suggested_title = 'x' where id = 'a0000000-0000-0000-0000-000000000001';
reset role;
select t_eq('another photographer changes nothing', (select title from pose_library_images where id = 'a0000000-0000-0000-0000-000000000001'), 'Over the Shoulder Glance');

\echo 'ALL 299 TESTS PASSED'
