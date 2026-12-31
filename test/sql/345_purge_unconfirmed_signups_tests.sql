-- Behaviour tests for 188 (remove sign-ups that never confirmed).
-- Fresh copy with every migration applied, as postgres.
\set ON_ERROR_STOP 1
\pset footer off
create or replace function t_eq(p_label text, p_got anyelement, p_want anyelement) returns text language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  return 'ok  ' || p_label;
end $$;

-- The stub's auth.users is bare; add the columns Supabase has.
alter table auth.users
  add column email_confirmed_at timestamptz,
  add column confirmed_at timestamptz,
  add column last_sign_in_at timestamptz,
  add column invited_at timestamptz,
  add column created_at timestamptz not null default now();
-- signup_pages is older than the test schema; same link as live (no cascade).
create table if not exists public.signup_pages (
  id uuid primary key default gen_random_uuid(),
  photographer_id uuid not null references auth.users(id)
);

-- 1 old stranger (goes) and six that must stay.
insert into auth.users (id, email, created_at, email_confirmed_at, confirmed_at, last_sign_in_at, invited_at) values
  ('b0000000-0000-0000-0000-000000000001', 'stranger@x.test', now() - interval '8 days', null, null, null, null),
  ('b0000000-0000-0000-0000-000000000002', 'recent@x.test',   now() - interval '2 days', null, null, null, null),
  ('b0000000-0000-0000-0000-000000000003', 'confirmed@x.test', now() - interval '30 days', now() - interval '30 days', now() - interval '30 days', now() - interval '1 day', null),
  ('b0000000-0000-0000-0000-000000000004', 'page@x.test',     now() - interval '30 days', null, null, null, null),
  ('b0000000-0000-0000-0000-000000000005', 'gallery@x.test',  now() - interval '30 days', null, null, null, null),
  ('b0000000-0000-0000-0000-000000000006', 'signedin@x.test', now() - interval '30 days', null, null, now() - interval '20 days', null),
  ('b0000000-0000-0000-0000-000000000007', 'invited@x.test',  now() - interval '30 days', null, null, null, now() - interval '29 days');
insert into photographers (id, display_name)
  select id, 'P' from auth.users where id in ('b0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000005');
insert into public.signup_pages (photographer_id) values ('b0000000-0000-0000-0000-000000000004');
insert into galleries (photographer_id, title) values ('b0000000-0000-0000-0000-000000000005', 'G');

select t_eq('the job reports one account removed', public.purge_unconfirmed_signups(), 1);
select t_eq('the old never-confirmed account is gone',
  (select count(*)::int from auth.users where id = 'b0000000-0000-0000-0000-000000000001'), 0);
select t_eq('the other six accounts are untouched', (select count(*)::int from auth.users), 6);
select t_eq('a second run removes nothing', public.purge_unconfirmed_signups(), 0);

-- The cutoff is a parameter: with 1 day, the 2-day-old stranger goes too.
select t_eq('a shorter cutoff catches the newer one', public.purge_unconfirmed_signups(1), 1);

select t_eq('the public API cannot call it',
  has_function_privilege('anon', 'public.purge_unconfirmed_signups(integer)', 'execute')
    or has_function_privilege('authenticated', 'public.purge_unconfirmed_signups(integer)', 'execute'), false);

-- Running 188 again changes nothing.
\i sql/188_purge_unconfirmed_signups.sql
select t_eq('188 can run twice', (select count(*)::int from auth.users), 5);
