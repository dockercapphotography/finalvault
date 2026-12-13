-- 125_protect_admin_flag.sql
-- Security fix (found Nov 15, 2026 while building v1.7.0).
--
-- ALREADY LIVE: applied to Supabase on Nov 15, 2026 (then named
-- 122_protect_admin_flag.sql) and verified. Added to the repo on Dec 13 as
-- 125 because it was never committed. Re-running it is harmless (drops and
-- recreates the same trigger; the revoke is idempotent). It doesn't depend
-- on 122-124, so its number only sets the order for the local test runner.
--
-- photographers.is_admin decides who is an admin (is_admin() reads it). The
-- update policy "Photographers can update own profile" only checks that the
-- row is your own, and authenticated has UPDATE on every column, so any
-- signed-in photographer could run
--   supabase.from('photographers').update({ is_admin: true }).eq('id', myId)
-- and become an admin: read every photographer's profile, manage every
-- account's storage/tier and custom domain, and (from 122_pose_library) turn on feature
-- flags. The insert policy has the same gap for a brand-new row.
--
-- Fix: a trigger that refuses any change to is_admin unless it comes from
-- the service role, the database owner (SQL Editor), or someone who is
-- already an admin. A trigger rather than column grants, so future columns
-- added to photographers keep working without extra GRANTs.
--
-- Also removes INSERT/UPDATE/DELETE on photographers from anon. The row
-- policies already block anon (auth.uid() is null), so nothing that works
-- today stops working; it just closes the door twice. anon keeps the column
-- SELECT grants from 098.
--
-- Run after: 124_shot_list_viewer_rpcs.sql
-- After running: check the admin list with the query at the bottom.

begin;

create or replace function public.protect_photographer_admin_flag()
returns trigger language plpgsql set search_path = public as $$
-- SECURITY INVOKER on purpose: current_user must be the real caller.
declare
  v_privileged boolean :=
       current_user in ('postgres', 'supabase_admin', 'service_role')
    or coalesce(auth.role(), '') = 'service_role';
begin
  if tg_op = 'INSERT' then
    if coalesce(new.is_admin, false) and not v_privileged then
      raise exception 'Only an admin can grant admin access' using errcode = 'insufficient_privilege';
    end if;
  elsif new.is_admin is distinct from old.is_admin then
    if not (v_privileged or is_admin()) then
      raise exception 'Only an admin can grant admin access' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists protect_photographer_admin_flag on public.photographers;
create trigger protect_photographer_admin_flag
  before insert or update of is_admin on public.photographers
  for each row execute function public.protect_photographer_admin_flag();

revoke insert, update, delete on table public.photographers from anon;

commit;

-- ── Check after running ──────────────────────────────────────────────────
-- Everyone who is an admin right now. Should be only you; if anyone else is
-- listed and shouldn't be, set them back with (SQL Editor is allowed):
--   update public.photographers set is_admin = false where id = '<their id>';
--
-- select p.id, p.display_name, p.business_name, u.email, p.updated_at
--   from public.photographers p left join auth.users u on u.id = p.id
--  where p.is_admin;

-- ── Rollback ─────────────────────────────────────────────────────────────
-- begin;
-- drop trigger if exists protect_photographer_admin_flag on public.photographers;
-- drop function if exists public.protect_photographer_admin_flag();
-- grant insert, update, delete on table public.photographers to anon;
-- commit;
