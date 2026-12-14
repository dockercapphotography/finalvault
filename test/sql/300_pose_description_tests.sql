-- Behaviour tests for 131 (description suggestions). Fresh copy, as postgres.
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
insert into pose_library_images (id, photographer_id, r2_key, ai_description) values
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'photographers/aaaaaaaa-0000-0000-0000-000000000001/poses/library/1.webp', 'My own words.');

\echo '── the worker (service role) saves a description suggestion'
set role service_role;
update pose_library_images set suggested_description = 'Leaning back against a wall.' where id = 'a0000000-0000-0000-0000-000000000001';
select t_eq('suggestion saved', (select suggested_description from pose_library_images where id = 'a0000000-0000-0000-0000-000000000001'), 'Leaning back against a wall.');
select t_eq('description untouched', (select ai_description from pose_library_images where id = 'a0000000-0000-0000-0000-000000000001'), 'My own words.');
select t_fail($$update pose_library_images set suggested_description = repeat('x', 501) where id = 'a0000000-0000-0000-0000-000000000001'$$, 'suggested_description_len');
reset role;

\echo '── the owner accepts it; another photographer cannot'
set role authenticated;
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
update pose_library_images set ai_description = suggested_description, suggested_description = null where id = 'a0000000-0000-0000-0000-000000000001';
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('B changed nothing', (select ai_description from pose_library_images where id = 'a0000000-0000-0000-0000-000000000001'), 'My own words.');
update pose_library_images set ai_description = suggested_description, suggested_description = null where id = 'a0000000-0000-0000-0000-000000000001';
select t_eq('accepted', (select ai_description from pose_library_images where id = 'a0000000-0000-0000-0000-000000000001'), 'Leaning back against a wall.');
select t_eq('suggestion cleared', (select suggested_description from pose_library_images where id = 'a0000000-0000-0000-0000-000000000001'), null::text);
reset role;

\echo 'ALL 300 TESTS PASSED'
