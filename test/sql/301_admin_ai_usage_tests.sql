-- Behaviour tests for 132 (admin AI usage). Fresh copy, as postgres.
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

-- A is an admin, B is not.
insert into photographers (id, display_name, is_admin) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Admin Ann', true),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'Basic Bob', false);
insert into ai_usage_log (photographer_id, feature, model, tokens_in, tokens_out, neurons, ok, created_at) values
  ('bbbbbbbb-0000-0000-0000-000000000001', 'ai_tag_suggestions', 'm', 1000, 100, 15, true,  '2026-12-10 10:00+00'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'ai_tag_suggestions', 'm', 1000, 100, 15, true,  '2026-12-10 23:30+00'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'ai_tag_suggestions', 'm', 1000, null, null, false, '2026-12-11 01:00+00'),
  -- no neuron count: estimated from tokens (1,000,000 in = 9,091 neurons)
  ('aaaaaaaa-0000-0000-0000-000000000001', 'ai_tag_suggestions', 'm', 1000000, 0, null, true, '2026-12-11 12:00+00'),
  -- outside the range asked for
  ('aaaaaaaa-0000-0000-0000-000000000001', 'ai_tag_suggestions', 'm', 1000, 100, 99, true, '2026-11-01 12:00+00');

\echo '── an admin sees totals, days and photographers'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
create temp table r as select admin_ai_usage('2026-12-01 00:00+00', '2026-12-31 00:00+00') as j;
select t_eq('calls in range', (select (j -> 'totals' ->> 'calls')::int from r), 4);
select t_eq('failed', (select (j -> 'totals' ->> 'failed')::int from r), 1);
select t_eq('estimated calls', (select (j -> 'totals' ->> 'estimated_calls')::int from r), 2);
select t_eq('neurons: 15 + 15 + 9.091 (failed call, from tokens) + 9091', (select round((j -> 'totals' ->> 'neurons')::numeric, 3) from r), 9130.091);
select t_eq('tokens in', (select (j -> 'totals' ->> 'tokens_in')::bigint from r), 1003000::bigint);
select t_eq('two UTC days, newest first', (select string_agg(d ->> 'day', ',') from r, json_array_elements(j -> 'by_day') d), '2026-12-11,2026-12-10');
select t_eq('Dec 10 has both late calls (UTC)', (select (d ->> 'calls')::int from r, json_array_elements(j -> 'by_day') d where d ->> 'day' = '2026-12-10'), 2);
select t_eq('heaviest user first', (select j -> 'by_photographer' -> 0 ->> 'display_name' from r), 'Admin Ann');
select t_eq('Bob''s calls', (select (p ->> 'calls')::int from r, json_array_elements(j -> 'by_photographer') p where p ->> 'display_name' = 'Basic Bob'), 3);
select t_eq('empty range', (select admin_ai_usage('2025-01-01', '2025-01-02') -> 'totals' ->> 'calls'), '0');
select t_eq('empty range has empty lists', (select json_array_length(admin_ai_usage('2025-01-01', '2025-01-02') -> 'by_day')), 0);
reset role;

\echo '── nobody else can'
set role authenticated;
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
select t_fail($$select admin_ai_usage('2026-12-01', '2026-12-31')$$, 'Admins only');
reset role;
set role anon;
select t_fail($$select admin_ai_usage('2026-12-01', '2026-12-31')$$, 'permission denied');
reset role;

\echo 'ALL 301 TESTS PASSED'
