-- 188: remove sign-ups that never confirmed their email (v1.7.3).
--
-- Anyone can start a sign-up with any address. The account is created
-- straight away (handle_new_user, sql/012, adds a profile and templates),
-- and if the address is never confirmed it just sits there. This job
-- removes those leftovers once a week-old.
--
-- It only touches an account that: has never confirmed, has never signed
-- in, was not invited, is older than 7 days, and owns nothing (no
-- galleries, clients or signup pages). signup_pages points at auth.users
-- with NO ACTION, so an account with one could not be deleted anyway.
-- Everything else that points at auth.users cascades (checked live
-- 2026-12-30). Each account is deleted on its own, so one that cannot be
-- removed is skipped with a warning and the rest still go.

begin;

create or replace function public.purge_unconfirmed_signups(p_days integer default 7)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_count integer := 0;
begin
  for r in
    select u.id
    from auth.users u
    where u.email_confirmed_at is null
      and u.confirmed_at is null
      and u.last_sign_in_at is null
      and u.invited_at is null
      and u.created_at < now() - make_interval(days => p_days)
      and not exists (select 1 from public.signup_pages s where s.photographer_id = u.id)
      and not exists (select 1 from public.galleries g where g.photographer_id = u.id)
      and not exists (select 1 from public.clients c where c.photographer_id = u.id)
    order by u.created_at
    limit 500
  loop
    begin
      delete from auth.users where id = r.id;
      v_count := v_count + 1;
    exception when others then
      raise warning 'purge_unconfirmed_signups: skipped %: %', r.id, sqlerrm;
    end;
  end loop;
  return v_count;
end $$;

-- Only the schedule runs this, never a signed-in user or the public API.
revoke all on function public.purge_unconfirmed_signups(integer) from public, anon, authenticated;
grant execute on function public.purge_unconfirmed_signups(integer) to service_role;

commit;

-- Daily at 04:30 UTC (live only; skipped where pg_cron isn't installed).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'purge-unconfirmed-signups') then
      perform cron.unschedule('purge-unconfirmed-signups');
    end if;
    perform cron.schedule('purge-unconfirmed-signups', '30 4 * * *', 'select public.purge_unconfirmed_signups();');
  end if;
end $$;

-- Rollback:
-- select cron.unschedule('purge-unconfirmed-signups');
-- drop function if exists public.purge_unconfirmed_signups(integer);
