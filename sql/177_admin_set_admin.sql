-- 177_admin_set_admin.sql
-- v1.7.3: fix the Admin page "Admin / Not admin" switch for other photographers.
--
-- Why it did nothing: the page updated photographers.is_admin directly, but the
-- only UPDATE rule on photographers is "own profile", so for anyone else the
-- database changed zero rows and returned no error. The page ignored the
-- response and still said "updated".
--
-- Fix: an admin-only function, in the same style as admin_set_photographer_tier.
-- It refuses non-admins, refuses a change to your own flag (so nobody can lock
-- themselves out by accident), and refuses an unknown account. The trigger from
-- 125 still guards direct edits; this function runs as the table owner, which
-- that trigger allows.
--
-- Run after: 176_reply_email_delay.sql. Safe to run twice.

begin;

create or replace function public.admin_set_photographer_admin(p_photographer_id uuid, p_admin boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_admin() then
    raise exception 'Only admins can change admin access';
  end if;
  if p_photographer_id is null or p_admin is null then
    raise exception 'Photographer and setting are required';
  end if;
  if p_photographer_id = auth.uid() then
    raise exception 'You cannot change your own admin access';
  end if;
  update photographers set is_admin = p_admin where id = p_photographer_id;
  if not found then
    raise exception 'Photographer not found';
  end if;
end $$;

revoke all on function public.admin_set_photographer_admin(uuid, boolean) from public, anon;
grant execute on function public.admin_set_photographer_admin(uuid, boolean) to authenticated, service_role;

commit;

-- Check after running (should return one row, security_definer = true):
-- select proname, prosecdef as security_definer
--   from pg_proc where proname = 'admin_set_photographer_admin';

-- Rollback:
-- drop function if exists public.admin_set_photographer_admin(uuid, boolean);
