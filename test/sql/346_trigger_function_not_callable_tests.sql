-- Behaviour tests for 189 (the gallery activity push trigger function is not callable).
-- Fresh copy with every migration applied, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;

select t_eq('signed-out visitors cannot call it',
  has_function_privilege('anon', 'public.notify_gallery_activity_push()', 'execute'), false);
select t_eq('signed-in users cannot call it',
  has_function_privilege('authenticated', 'public.notify_gallery_activity_push()', 'execute'), false);

-- Running 189 again changes nothing.
\i sql/189_trigger_function_not_callable.sql
select t_eq('189 can run twice',
  has_function_privilege('authenticated', 'public.notify_gallery_activity_push()', 'execute'), false);
