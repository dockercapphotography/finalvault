-- 178_locked_galleries.sql
-- v1.7.3: lock a gallery behind the account PIN (the same 6-digit PIN, unlock
-- timer and Forgot PIN email the Pose Library uses, sql/151).
--
-- Why: if someone got into a photographer's account, a locked gallery (say a
-- boudoir one) should stay shut until the PIN is entered. The Share link and
-- its codes live on the gallery row, so hiding only the photos would not be
-- enough: the whole gallery is hidden.
--
-- How it works
--   * galleries.is_locked. Only set_gallery_locked() can change it (the same
--     trigger the Pose Library uses stops direct edits).
--   * While the request carries no valid unlock (the x-pose-unlock header),
--     restrictive policies hide a locked gallery and everything that hangs off
--     it for the signed-in photographer: photos, sets, favorites, selections,
--     comments, viewers, activity, linked clients, tags, session links, zip
--     jobs. Deleting a locked gallery also needs the unlock.
--   * list_locked_galleries() gives the app a bare stub (title, client, date,
--     folder) so a locked card can still be shown.
--   * Clients are not affected: their links go through security definer
--     functions and the worker's share-token checks, behind the gallery's own
--     password and PIN, exactly as before.
--   * The image worker asks gallery_lock_access() before it serves, downloads,
--     zips or deletes a photographer's gallery file.
--   * Removing the PIN (remove_pose_pin) also unlocks every locked gallery.
--
-- Run after: 177_admin_set_admin.sql. Safe to run twice.

begin;

alter table public.galleries add column if not exists is_locked boolean not null default false;

drop trigger if exists keep_lock_flag on public.galleries;
create trigger keep_lock_flag before insert or update on public.galleries
  for each row execute function public.fv_keep_lock_flag();

-- The signed-in photographer's locked galleries, but only while no valid
-- unlock is present (empty once unlocked). Used by every policy below, and
-- written to run once per query.
create or replace function public.fv_hidden_gallery_ids()
returns uuid[] language sql stable security definer set search_path = public, extensions as $$
  select case
    when auth.uid() is null or public.pose_unlocked() then '{}'::uuid[]
    else coalesce((select array_agg(id) from public.galleries
                    where photographer_id = auth.uid() and is_locked), '{}'::uuid[])
  end
$$;
revoke execute on function public.fv_hidden_gallery_ids() from public, anon;
grant execute on function public.fv_hidden_gallery_ids() to authenticated;

-- ── the hiding itself ──────────────────────────────────────────────────────
drop policy if exists "Locked galleries need an unlock" on public.galleries;
create policy "Locked galleries need an unlock" on public.galleries
  as restrictive for all to authenticated
  using (not coalesce(id = any ((select public.fv_hidden_gallery_ids())::uuid[]), false))
  with check (not coalesce(id = any ((select public.fv_hidden_gallery_ids())::uuid[]), false));

do $$
declare t text;
begin
  foreach t in array array[
    'gallery_images', 'gallery_activity_log', 'gallery_clients', 'gallery_comments',
    'gallery_favorites', 'gallery_selections', 'gallery_sets', 'gallery_tag_assignments',
    'gallery_viewers', 'session_galleries', 'zip_jobs']
  loop
    if to_regclass('public.' || t) is not null
       and exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = t and column_name = 'gallery_id') then
      execute format('drop policy if exists "Locked galleries need an unlock" on public.%I', t);
      execute format($f$create policy "Locked galleries need an unlock" on public.%I
        as restrictive for all to authenticated
        using (not coalesce(gallery_id = any ((select public.fv_hidden_gallery_ids())::uuid[]), false))
        with check (not coalesce(gallery_id = any ((select public.fv_hidden_gallery_ids())::uuid[]), false))$f$, t);
    end if;
  end loop;
end $$;

-- ── app functions (signed-in photographer) ─────────────────────────────────
-- Lock or unlock a gallery. Locking needs a PIN to exist; taking the lock off
-- needs a live unlock.
create or replace function public.set_gallery_locked(p_gallery_id uuid, p_locked boolean)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_uid uuid := auth.uid(); g public.galleries;
begin
  if v_uid is null then raise exception 'Not signed in'; end if;
  if p_locked is null then raise exception 'Locked or not is required'; end if;
  select * into g from public.galleries where id = p_gallery_id and photographer_id = v_uid;
  if not found then raise exception 'Gallery not found'; end if;
  if g.is_locked = p_locked then return; end if;
  if p_locked then
    if not exists (select 1 from pose_pins where photographer_id = v_uid) then raise exception 'Set a PIN first'; end if;
  else
    if not public.pose_unlocked() then raise exception 'Unlock first'; end if;
  end if;
  perform set_config('fv.lock_sync', '1', true);
  update public.galleries set is_locked = p_locked where id = p_gallery_id;
  perform set_config('fv.lock_sync', '0', true);
end $$;

-- A bare stub for each locked gallery, so the app can show a locked card
-- while the real rows are hidden. Nothing here shows the photos, link or codes.
create or replace function public.list_locked_galleries()
returns table (id uuid, title text, client_name text, event_date date, folder_id uuid,
               created_at timestamptz, updated_at timestamptz)
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  return query
    select g.id, g.title, g.client_name, g.event_date, g.folder_id, g.created_at, g.updated_at
      from public.galleries g
     where g.photographer_id = auth.uid() and g.is_locked
     order by g.created_at desc;
end $$;

revoke execute on function public.set_gallery_locked(uuid, boolean), public.list_locked_galleries() from public, anon;
grant execute on function public.set_gallery_locked(uuid, boolean), public.list_locked_galleries() to authenticated;

-- ── worker function (service key only) ─────────────────────────────────────
-- What the worker may do with stored files and galleries of one photographer:
--   'open'     none of them is in a locked gallery: serve as usual
--   'unlocked' one is, and the request carries a valid unlock: serve, no caching
--   'denied'   one is, and there is no valid unlock
-- Files are matched by the gallery id in their path
-- (photographers/<id>/galleries/<gallery id>/...) or as a gallery's cover file.
create or replace function public.gallery_lock_access(
  p_photographer uuid, p_gallery_ids uuid[], p_keys text[], p_token text)
returns text language sql stable security definer set search_path = public, extensions as $$
  select case
    when not exists (
      select 1 from public.galleries g
       where g.photographer_id = p_photographer and g.is_locked
         and (g.id = any (coalesce(p_gallery_ids, '{}'::uuid[]))
              or (g.cover_r2_key is not null and g.cover_r2_key = any (coalesce(p_keys, '{}'::text[])))
              or g.id::text in (
                   select (regexp_match(k, '^photographers/[^/]+/galleries/([^/]+)/'))[1]
                     from unnest(coalesce(p_keys, '{}'::text[])) k)))
      then 'open'
    when public.fv_unlock_ok(p_photographer, p_token) then 'unlocked'
    else 'denied' end
$$;
revoke execute on function public.gallery_lock_access(uuid, uuid[], text[], text) from public, anon, authenticated;
grant execute on function public.gallery_lock_access(uuid, uuid[], text[], text) to service_role;

-- ── the PIN functions, taught about galleries ──────────────────────────────
-- Same as 153, plus: removing the PIN unlocks every locked gallery for good
-- (otherwise they could never be opened again).
create or replace function public.remove_pose_pin(p_pin text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare v_uid uuid := auth.uid(); v_chk json; v_n int; v_g int;
begin
  if v_uid is null then raise exception 'Not signed in'; end if;
  v_chk := fv_check_pin(v_uid, p_pin);
  if not (v_chk ->> 'ok')::boolean then return v_chk; end if;
  perform set_config('fv.lock_sync', '1', true);
  update pose_folders set is_locked = false where photographer_id = v_uid and is_locked;
  get diagnostics v_n = row_count;
  update pose_library_images set is_locked = false where photographer_id = v_uid and is_locked;
  update public.galleries set is_locked = false where photographer_id = v_uid and is_locked;
  get diagnostics v_g = row_count;
  perform set_config('fv.lock_sync', '0', true);
  delete from pose_unlocks where photographer_id = v_uid;
  delete from pose_pin_resets where photographer_id = v_uid;
  delete from pose_pins where photographer_id = v_uid;
  return json_build_object('ok', true, 'unlocked_folders', v_n, 'unlocked_galleries', v_g);
end $$;

create or replace function public.pose_pin_status()
returns json language plpgsql stable security definer set search_path = public, extensions as $$
declare r pose_pins; v_until timestamptz; v_hdr text := (nullif(current_setting('request.headers', true), '')::jsonb) ->> 'x-pose-unlock';
begin
  select * into r from pose_pins where photographer_id = auth.uid();
  select least(u.expires_at, u.hard_expires_at) into v_until from pose_unlocks u
   where u.photographer_id = auth.uid() and coalesce(v_hdr, '') <> ''
     and u.token_hash = encode(digest(v_hdr, 'sha256'), 'hex')
     and u.expires_at > now() and u.hard_expires_at > now();
  return json_build_object(
    'has_pin', r.photographer_id is not null,
    'unlocked', v_until is not null,
    'unlocked_until', v_until,
    'wait_seconds', case when r.wait_until > now() then ceil(extract(epoch from (r.wait_until - now())))::int else 0 end,
    'locked_folders', (select count(*) from pose_folders where photographer_id = auth.uid() and is_locked),
    'locked_galleries', (select count(*) from public.galleries where photographer_id = auth.uid() and is_locked),
    'pin_email', r.pin_email);
end $$;

commit;

-- Check after running (expect: column present, 12 policies named below on a
-- live database, functions present):
-- select (select count(*) from information_schema.columns where table_name = 'galleries' and column_name = 'is_locked') as column_present,
--        (select count(*) from pg_policies where policyname = 'Locked galleries need an unlock') as policies,
--        (select count(*) from pg_proc where proname in ('set_gallery_locked','list_locked_galleries','gallery_lock_access','fv_hidden_gallery_ids')) as functions;

-- Rollback (unlocks everything first, so nothing is left hidden):
-- begin;
-- drop policy if exists "Locked galleries need an unlock" on public.galleries;
-- (the same line for each of: gallery_images, gallery_activity_log, gallery_clients, gallery_comments,
--  gallery_favorites, gallery_selections, gallery_sets, gallery_tag_assignments, gallery_viewers,
--  session_galleries, zip_jobs)
-- drop function if exists public.set_gallery_locked(uuid, boolean), public.list_locked_galleries(),
--   public.gallery_lock_access(uuid, uuid[], text[], text), public.fv_hidden_gallery_ids();
-- drop trigger if exists keep_lock_flag on public.galleries;
-- alter table public.galleries drop column if exists is_locked;
-- (then re-run 153 to restore the older remove_pose_pin and pose_pin_status)
-- commit;
