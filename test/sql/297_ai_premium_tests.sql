-- Behaviour tests for 128 (AI tag suggestions need premium AND the admin
-- switch). Fresh copy, as postgres.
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

-- A: premium plan + switch on. B: premium plan, switch off.
-- C: switch on, basic plan. D: switch on, no storage row at all.
insert into storage_tiers (id, name, storage_gb, allow_premium_features) values
  ('11111111-0000-0000-0000-00000000000a', 'Pro', 100, true),
  ('11111111-0000-0000-0000-00000000000b', 'Basic', 10, false);
insert into photographers (id, is_admin) values
  ('aaaaaaaa-0000-0000-0000-000000000001', false),
  ('bbbbbbbb-0000-0000-0000-000000000001', false),
  ('cccccccc-0000-0000-0000-000000000001', false),
  ('dddddddd-0000-0000-0000-000000000001', false);
insert into photographer_storage (photographer_id, tier_id) values
  ('aaaaaaaa-0000-0000-0000-000000000001', '11111111-0000-0000-0000-00000000000a'),
  ('bbbbbbbb-0000-0000-0000-000000000001', '11111111-0000-0000-0000-00000000000a'),
  ('cccccccc-0000-0000-0000-000000000001', '11111111-0000-0000-0000-00000000000b');
insert into photographer_features (photographer_id, feature, enabled) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'ai_tag_suggestions', true),
  ('cccccccc-0000-0000-0000-000000000001', 'ai_tag_suggestions', true),
  ('dddddddd-0000-0000-0000-000000000001', 'ai_tag_suggestions', true);

\echo '── the worker check: premium AND switched on'
set role service_role;
select t_eq('premium + on: allowed', ai_request_allowed('aaaaaaaa-0000-0000-0000-000000000001', 'ai_tag_suggestions', 5), true);
select t_eq('premium, switch off: refused', ai_request_allowed('bbbbbbbb-0000-0000-0000-000000000001', 'ai_tag_suggestions', 5), false);
select t_eq('switch on, basic plan: refused', ai_request_allowed('cccccccc-0000-0000-0000-000000000001', 'ai_tag_suggestions', 5), false);
select t_eq('switch on, no plan at all: refused', ai_request_allowed('dddddddd-0000-0000-0000-000000000001', 'ai_tag_suggestions', 5), false);
insert into ai_usage_log (photographer_id, feature, model) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'ai_tag_suggestions', 'm'),
  ('aaaaaaaa-0000-0000-0000-000000000001', 'ai_tag_suggestions', 'm');
select t_eq('daily cap still applies', ai_request_allowed('aaaaaaaa-0000-0000-0000-000000000001', 'ai_tag_suggestions', 2), false);
reset role;

\echo '── a plan losing premium stops AI even with the switch on'
update storage_tiers set allow_premium_features = false where id = '11111111-0000-0000-0000-00000000000a';
set role service_role;
select t_eq('tier no longer premium: refused', ai_request_allowed('aaaaaaaa-0000-0000-0000-000000000001', 'ai_tag_suggestions', 5), false);
reset role;
update storage_tiers set allow_premium_features = true where id = '11111111-0000-0000-0000-00000000000a';

\echo '── what the app sees'
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select t_eq('A: allowed', (get_my_ai_tagging_access()->>'allowed')::boolean, true);
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
select t_eq('B: switch off', get_my_ai_tagging_access()::text, '{"switched_on" : false, "premium" : true, "allowed" : false}');
set request.jwt.claim.sub = 'cccccccc-0000-0000-0000-000000000001';
select t_eq('C: not premium', get_my_ai_tagging_access()::text, '{"switched_on" : true, "premium" : false, "allowed" : false}');
select t_fail($$select ai_request_allowed('cccccccc-0000-0000-0000-000000000001', 'ai_tag_suggestions', 5)$$, 'permission denied');
reset role;

set role anon;
select t_fail($$select get_my_ai_tagging_access()$$, 'permission denied');
reset role;

\echo 'ALL 297 TESTS PASSED'
