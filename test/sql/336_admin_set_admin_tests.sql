-- Behaviour tests for 177 (admin_set_photographer_admin). Fresh copy, as postgres.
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
  ('aaaaaaaa-0000-0000-0000-000000000001', false),  -- ordinary photographer
  ('bbbbbbbb-0000-0000-0000-000000000001', false),  -- target
  ('cccccccc-0000-0000-0000-000000000001', true);   -- admin

\echo '── an admin can grant and remove admin access for someone else'
set role authenticated;
set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000001';
select admin_set_photographer_admin('bbbbbbbb-0000-0000-0000-000000000001', true);
reset role;
select t_eq('granted', (select is_admin from photographers where id = 'bbbbbbbb-0000-0000-0000-000000000001'), true);
set role authenticated;
set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000001';
select admin_set_photographer_admin('bbbbbbbb-0000-0000-0000-000000000001', false);
reset role;
select t_eq('removed', (select is_admin from photographers where id = 'bbbbbbbb-0000-0000-0000-000000000001'), false);

\echo '── guards'
set role authenticated;
set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000001';
select t_fail($$select admin_set_photographer_admin('cccccccc-0000-0000-0000-000000000001', false)$$, 'your own');
select t_fail($$select admin_set_photographer_admin('99999999-0000-0000-0000-000000000001', true)$$, 'not found');
select t_fail($$select admin_set_photographer_admin(null, true)$$, 'required');
select t_fail($$select admin_set_photographer_admin('bbbbbbbb-0000-0000-0000-000000000001', null)$$, 'required');
reset role;
select t_eq('admin still an admin', (select is_admin from photographers where id = 'cccccccc-0000-0000-0000-000000000001'), true);

\echo '── a non-admin cannot, and nobody can without signing in'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_fail($$select admin_set_photographer_admin('bbbbbbbb-0000-0000-0000-000000000001', true)$$, 'Only admins');
select t_fail($$select admin_set_photographer_admin('aaaaaaaa-0000-0000-0000-000000000001', true)$$, 'Only admins');
reset role;
select t_eq('nothing changed', (select count(*)::int from photographers where is_admin), 1);
set role anon;
select t_fail($$select admin_set_photographer_admin('bbbbbbbb-0000-0000-0000-000000000001', true)$$, 'permission denied');
reset role;
