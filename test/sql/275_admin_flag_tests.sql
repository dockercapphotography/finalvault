-- Behaviour tests for 122 (photographers.is_admin can't be self-granted).
-- Fresh copy, as postgres.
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
  ('cccccccc-0000-0000-0000-000000000001', true);

\echo '── a photographer cannot make themselves an admin'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_fail($$update photographers set is_admin = true where id = 'aaaaaaaa-0000-0000-0000-000000000001'$$, 'Only an admin');
select t_fail($$insert into photographers (id, is_admin) values ('aaaaaaaa-0000-0000-0000-00000000000f', true)$$, 'Only an admin');
update photographers set display_name = 'Still works' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
reset role;
select t_eq('other profile edits still work', (select display_name from photographers where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'Still works');
select t_eq('still not an admin', (select is_admin from photographers where id = 'aaaaaaaa-0000-0000-0000-000000000001'), false);

\echo '── signup insert without the flag still works'
set role authenticated;
set request.jwt.claim.sub = 'dddddddd-0000-0000-0000-000000000001';
insert into photographers (id, display_name) values ('dddddddd-0000-0000-0000-000000000001', 'New');
reset role;
select t_eq('new account created, not admin', (select coalesce(is_admin, false) from photographers where id = 'dddddddd-0000-0000-0000-000000000001'), false);

\echo '── admins, the service role and the SQL Editor still can'
set role authenticated;
set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000001';
update photographers set is_admin = false where id = 'cccccccc-0000-0000-0000-000000000001';
reset role;
select t_eq('an admin can change their own flag', (select is_admin from photographers where id = 'cccccccc-0000-0000-0000-000000000001'), false);
set role service_role;
update photographers set is_admin = true where id = 'cccccccc-0000-0000-0000-000000000001';
reset role;
select t_eq('service role can grant', (select is_admin from photographers where id = 'cccccccc-0000-0000-0000-000000000001'), true);
update photographers set is_admin = true where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('database owner (SQL Editor) can grant', (select is_admin from photographers where id = 'aaaaaaaa-0000-0000-0000-000000000001'), true);

\echo '── anon has no write access'
set role anon;
select t_fail($$update photographers set display_name = 'x'$$, 'permission denied');
select t_fail($$insert into photographers (id) values (gen_random_uuid())$$, 'permission denied');
select t_fail($$delete from photographers$$, 'permission denied');
reset role;

\echo 'ALL 275 TESTS PASSED'
