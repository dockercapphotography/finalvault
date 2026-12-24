-- v1.7.1 item 6: locked Pose Library folders (one 6-digit account PIN).
--
-- How it works
--   * The PIN is stored hashed (bcrypt) in pose_pins. Nobody but the
--     functions below can read it.
--   * Entering the PIN (unlock_poses) makes a random unlock token. Only a
--     hash of it is kept (pose_unlocks). The app sends the token with every
--     request in the x-pose-unlock header; the worker gets it in the same
--     header (or ?unlock= for <img> tags).
--   * A pose is "locked" when it is in at least one locked folder and in no
--     unlocked one. That is kept in pose_library_images.is_locked by
--     triggers, so the row-level security checks stay cheap.
--   * Restrictive policies hide locked poses (and the items of locked
--     folders) unless the request carries a valid unlock token. Deleting a
--     locked folder also needs the unlock.
--   * Clients are not affected: the shot list functions are security
--     definer and keep working behind the list's own access code.
--   * Unlock lasts 10 minutes and is extended by activity
--     (extend_pose_unlock), up to 8 hours in total. 3 wrong PINs make a
--     5-minute wait.
--   * Forgot the PIN: the worker emails a link to the address copied when
--     the PIN was set (pin_email), not whatever the account email is now.

-- ── columns ────────────────────────────────────────────────────────────────
alter table public.pose_folders        add column if not exists is_locked boolean not null default false;
alter table public.pose_library_images add column if not exists is_locked boolean not null default false;

-- ── tables nobody reads directly ───────────────────────────────────────────
create table if not exists public.pose_pins (
  photographer_id uuid primary key references public.photographers(id) on delete cascade,
  pin_hash        text not null,
  pin_email       text,
  failed_attempts integer not null default 0,
  wait_until      timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create table if not exists public.pose_unlocks (
  id              uuid primary key default gen_random_uuid(),
  photographer_id uuid not null references public.photographers(id) on delete cascade,
  token_hash      text not null unique,
  expires_at      timestamptz not null,
  hard_expires_at timestamptz not null,
  created_at      timestamptz not null default now()
);
create index if not exists pose_unlocks_photographer_idx on public.pose_unlocks (photographer_id);
create table if not exists public.pose_pin_resets (
  token_hash      text primary key,
  photographer_id uuid not null references public.photographers(id) on delete cascade,
  expires_at      timestamptz not null,
  created_at      timestamptz not null default now()
);
create index if not exists pose_pin_resets_photographer_idx on public.pose_pin_resets (photographer_id, created_at);

alter table public.pose_pins enable row level security;
alter table public.pose_unlocks enable row level security;
alter table public.pose_pin_resets enable row level security;
revoke all on public.pose_pins, public.pose_unlocks, public.pose_pin_resets from public, anon, authenticated;

-- ── unlock check ───────────────────────────────────────────────────────────
create or replace function public.fv_unlock_ok(p_photographer uuid, p_token text)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select coalesce(p_token, '') <> '' and exists (
    select 1 from pose_unlocks u
     where u.photographer_id = p_photographer
       and u.token_hash = encode(digest(p_token, 'sha256'), 'hex')
       and u.expires_at > now() and u.hard_expires_at > now())
$$;

-- True when this request carries a valid unlock token for the signed-in
-- photographer. PostgREST passes request headers in request.headers.
create or replace function public.pose_unlocked()
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select public.fv_unlock_ok(auth.uid(),
    (nullif(current_setting('request.headers', true), '')::jsonb) ->> 'x-pose-unlock')
$$;

-- ── lock flags: only the functions below may change them ───────────────────
create or replace function public.fv_keep_lock_flag()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('fv.lock_sync', true), '') <> '1' then
    if tg_op = 'INSERT' then new.is_locked := false; else new.is_locked := old.is_locked; end if;
  end if;
  return new;
end $$;
drop trigger if exists keep_lock_flag on public.pose_folders;
create trigger keep_lock_flag before insert or update on public.pose_folders
  for each row execute function public.fv_keep_lock_flag();
drop trigger if exists keep_lock_flag on public.pose_library_images;
create trigger keep_lock_flag before insert or update on public.pose_library_images
  for each row execute function public.fv_keep_lock_flag();

-- Work out which of a photographer's poses are locked (all of them when
-- p_image_ids is null).
create or replace function public.fv_recompute_pose_locks(p_photographer uuid, p_image_ids uuid[] default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('fv.lock_sync', '1', true);
  update pose_library_images i set is_locked = x.want
    from (
      select p.id,
             exists (select 1 from pose_folder_items fi join pose_folders f on f.id = fi.folder_id
                      where fi.image_id = p.id and f.is_locked)
             and not exists (select 1 from pose_folder_items fi join pose_folders f on f.id = fi.folder_id
                      where fi.image_id = p.id and not f.is_locked) as want
        from pose_library_images p
       where p.photographer_id = p_photographer
         and (p_image_ids is null or p.id = any (p_image_ids))
    ) x
   where i.id = x.id and i.is_locked is distinct from x.want;
  perform set_config('fv.lock_sync', '0', true);
end $$;

create or replace function public.fv_pose_items_changed()
returns trigger language plpgsql security definer set search_path = public as $$
declare g record;
begin
  for g in select photographer_id as pid, array_agg(image_id) as ids from changed group by photographer_id loop
    perform fv_recompute_pose_locks(g.pid, g.ids);
  end loop;
  return null;
end $$;
drop trigger if exists pose_items_locks_ins on public.pose_folder_items;
create trigger pose_items_locks_ins after insert on public.pose_folder_items
  referencing new table as changed for each statement execute function public.fv_pose_items_changed();
drop trigger if exists pose_items_locks_del on public.pose_folder_items;
create trigger pose_items_locks_del after delete on public.pose_folder_items
  referencing old table as changed for each statement execute function public.fv_pose_items_changed();

-- ── the hiding itself ──────────────────────────────────────────────────────
drop policy if exists "Locked poses need an unlock" on public.pose_library_images;
create policy "Locked poses need an unlock" on public.pose_library_images
  as restrictive for all to authenticated
  using (not is_locked or (select public.pose_unlocked()))
  with check (not is_locked or (select public.pose_unlocked()));

drop policy if exists "Locked folders need an unlock" on public.pose_folder_items;
create policy "Locked folders need an unlock" on public.pose_folder_items
  as restrictive for all to authenticated
  using (folder_id not in (select id from public.pose_folders where is_locked) or (select public.pose_unlocked()))
  with check (folder_id not in (select id from public.pose_folders where is_locked) or (select public.pose_unlocked()));

-- A locked folder can be seen (so it can be opened) but not deleted
-- without the unlock, since deleting it would free its poses.
drop policy if exists "Locked folders need an unlock to delete" on public.pose_folders;
create policy "Locked folders need an unlock to delete" on public.pose_folders
  as restrictive for delete to authenticated
  using (not is_locked or (select public.pose_unlocked()));

-- ── PIN checks ─────────────────────────────────────────────────────────────
-- Internal: checks a PIN and counts wrong tries. Returns json, never raises
-- (a raise would undo the count).
create or replace function public.fv_check_pin(p_photographer uuid, p_pin text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare r pose_pins;
begin
  select * into r from pose_pins where photographer_id = p_photographer for update;
  if not found then return json_build_object('ok', false, 'error', 'no_pin'); end if;
  if r.wait_until is not null and r.wait_until > now() then
    return json_build_object('ok', false, 'error', 'wait',
      'wait_seconds', ceil(extract(epoch from (r.wait_until - now())))::int);
  end if;
  if coalesce(p_pin, '') !~ '^[0-9]{6}$' then
    return json_build_object('ok', false, 'error', 'bad_format');
  end if;
  if crypt(p_pin, r.pin_hash) = r.pin_hash then
    update pose_pins set failed_attempts = 0, wait_until = null where photographer_id = p_photographer;
    return json_build_object('ok', true);
  end if;
  if r.failed_attempts + 1 >= 3 then
    update pose_pins set failed_attempts = 0, wait_until = now() + interval '5 minutes' where photographer_id = p_photographer;
    return json_build_object('ok', false, 'error', 'wait', 'wait_seconds', 300);
  end if;
  update pose_pins set failed_attempts = failed_attempts + 1 where photographer_id = p_photographer;
  return json_build_object('ok', false, 'error', 'wrong_pin', 'tries_left', 3 - (r.failed_attempts + 1));
end $$;

-- Internal: a new unlock token (the plain token is returned once).
create or replace function public.fv_issue_unlock(p_photographer uuid)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare v_token text := encode(gen_random_bytes(32), 'hex'); v_exp timestamptz := now() + interval '10 minutes';
begin
  delete from pose_unlocks where photographer_id = p_photographer and (expires_at < now() or hard_expires_at < now());
  insert into pose_unlocks (photographer_id, token_hash, expires_at, hard_expires_at)
    values (p_photographer, encode(digest(v_token, 'sha256'), 'hex'), v_exp, now() + interval '8 hours');
  return json_build_object('ok', true, 'token', v_token, 'expires_at', v_exp);
end $$;

-- ── app functions (signed-in photographer) ─────────────────────────────────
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
    'locked_folders', (select count(*) from pose_folders where photographer_id = auth.uid() and is_locked));
end $$;

-- Set the PIN, or change it (then p_old_pin is needed). Also unlocks.
create or replace function public.set_pose_pin(p_pin text, p_old_pin text default null)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare v_uid uuid := auth.uid(); v_chk json; v_email text; v_has boolean;
begin
  if v_uid is null then raise exception 'Not signed in'; end if;
  if coalesce(p_pin, '') !~ '^[0-9]{6}$' then
    return json_build_object('ok', false, 'error', 'bad_format');
  end if;
  select exists (select 1 from pose_pins where photographer_id = v_uid) into v_has;
  if v_has then
    v_chk := fv_check_pin(v_uid, p_old_pin);
    if not (v_chk ->> 'ok')::boolean then return v_chk; end if;
  end if;
  select email into v_email from auth.users where id = v_uid;
  insert into pose_pins (photographer_id, pin_hash, pin_email)
    values (v_uid, crypt(p_pin, gen_salt('bf', 8)), v_email)
  on conflict (photographer_id) do update
    set pin_hash = excluded.pin_hash, pin_email = excluded.pin_email,
        failed_attempts = 0, wait_until = null, updated_at = now();
  delete from pose_unlocks where photographer_id = v_uid;
  return fv_issue_unlock(v_uid);
end $$;

create or replace function public.unlock_poses(p_pin text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare v_uid uuid := auth.uid(); v_chk json;
begin
  if v_uid is null then raise exception 'Not signed in'; end if;
  v_chk := fv_check_pin(v_uid, p_pin);
  if not (v_chk ->> 'ok')::boolean then return v_chk; end if;
  return fv_issue_unlock(v_uid);
end $$;

-- Keep the current unlock going (the app calls this while you work).
create or replace function public.extend_pose_unlock()
returns json language plpgsql security definer set search_path = public, extensions as $$
declare v_hdr text := (nullif(current_setting('request.headers', true), '')::jsonb) ->> 'x-pose-unlock'; v_exp timestamptz;
begin
  update pose_unlocks u set expires_at = least(now() + interval '10 minutes', u.hard_expires_at)
   where u.photographer_id = auth.uid() and coalesce(v_hdr, '') <> ''
     and u.token_hash = encode(digest(v_hdr, 'sha256'), 'hex')
     and u.expires_at > now() and u.hard_expires_at > now()
  returning u.expires_at into v_exp;
  if v_exp is null then return json_build_object('ok', false); end if;
  return json_build_object('ok', true, 'expires_at', v_exp);
end $$;

-- Lock again right now.
create or replace function public.lock_poses()
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  delete from pose_unlocks where photographer_id = auth.uid();
end $$;

-- Lock or unlock a folder. Locking needs a PIN to exist; taking the lock
-- off needs the folder to be unlocked first.
create or replace function public.set_pose_folder_locked(p_folder_id uuid, p_locked boolean)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_uid uuid := auth.uid(); f pose_folders;
begin
  if v_uid is null then raise exception 'Not signed in'; end if;
  select * into f from pose_folders where id = p_folder_id and photographer_id = v_uid;
  if not found then raise exception 'Folder not found'; end if;
  if f.is_locked = p_locked then return; end if;
  if p_locked then
    if not exists (select 1 from pose_pins where photographer_id = v_uid) then raise exception 'Set a PIN first'; end if;
  else
    if not public.pose_unlocked() then raise exception 'Unlock first'; end if;
  end if;
  perform set_config('fv.lock_sync', '1', true);
  update pose_folders set is_locked = p_locked where id = p_folder_id;
  perform set_config('fv.lock_sync', '0', true);
  perform fv_recompute_pose_locks(v_uid,
    (select coalesce(array_agg(image_id), '{}') from pose_folder_items where folder_id = p_folder_id));
end $$;

-- Finish a PIN reset from the emailed link (signed in as the same person).
create or replace function public.complete_pose_pin_reset(p_token text, p_new_pin text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare v_uid uuid := auth.uid(); v_hash text := encode(digest(coalesce(p_token, ''), 'sha256'), 'hex');
begin
  if v_uid is null then raise exception 'Not signed in'; end if;
  if coalesce(p_new_pin, '') !~ '^[0-9]{6}$' then return json_build_object('ok', false, 'error', 'bad_format'); end if;
  if not exists (select 1 from pose_pin_resets where token_hash = v_hash and photographer_id = v_uid and expires_at > now()) then
    return json_build_object('ok', false, 'error', 'bad_link');
  end if;
  update pose_pins set pin_hash = crypt(p_new_pin, gen_salt('bf', 8)), failed_attempts = 0, wait_until = null, updated_at = now()
   where photographer_id = v_uid;  -- pin_email stays as first recorded
  delete from pose_pin_resets where photographer_id = v_uid;
  delete from pose_unlocks where photographer_id = v_uid;
  return fv_issue_unlock(v_uid);
end $$;

-- ── worker functions (service key only) ────────────────────────────────────
-- Start a PIN reset: returns the recorded address and a one-time link token.
-- At most 3 a hour. The worker emails it; the token is never stored plain.
create or replace function public.create_pose_pin_reset(p_photographer uuid)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare v_email text; v_token text := encode(gen_random_bytes(32), 'hex');
begin
  select pin_email into v_email from pose_pins where photographer_id = p_photographer;
  if not found then return json_build_object('ok', false, 'error', 'no_pin'); end if;
  if v_email is null then return json_build_object('ok', false, 'error', 'no_email'); end if;
  if (select count(*) from pose_pin_resets where photographer_id = p_photographer and created_at > now() - interval '1 hour') >= 3 then
    return json_build_object('ok', false, 'error', 'too_many');
  end if;
  insert into pose_pin_resets (token_hash, photographer_id, expires_at)
    values (encode(digest(v_token, 'sha256'), 'hex'), p_photographer, now() + interval '1 hour');
  return json_build_object('ok', true, 'email', v_email, 'token', v_token);
end $$;

-- What the worker may do with one stored file of the photographer's:
--   'open'     not a locked pose or locked folder cover: serve as usual
--   'unlocked' locked, and the request carries a valid unlock: serve, no caching
--   'denied'   locked and no valid unlock
create or replace function public.pose_key_access(p_photographer uuid, p_key text, p_token text)
returns text language sql stable security definer set search_path = public, extensions as $$
  select case
    when not (exists (select 1 from pose_library_images i where i.photographer_id = p_photographer and i.r2_key = p_key and i.is_locked)
           or exists (select 1 from pose_folders f where f.photographer_id = p_photographer and f.cover_r2_key = p_key and f.is_locked))
      then 'open'
    when public.fv_unlock_ok(p_photographer, p_token) then 'unlocked'
    else 'denied' end
$$;

-- ── who may call what ──────────────────────────────────────────────────────
revoke execute on function
  public.fv_unlock_ok(uuid, text), public.fv_recompute_pose_locks(uuid, uuid[]), public.fv_check_pin(uuid, text),
  public.fv_issue_unlock(uuid), public.fv_pose_items_changed(), public.fv_keep_lock_flag(),
  public.create_pose_pin_reset(uuid), public.pose_key_access(uuid, text, text)
  from public, anon, authenticated;
revoke execute on function
  public.pose_unlocked(), public.pose_pin_status(), public.set_pose_pin(text, text), public.unlock_poses(text),
  public.extend_pose_unlock(), public.lock_poses(), public.set_pose_folder_locked(uuid, boolean),
  public.complete_pose_pin_reset(text, text)
  from public, anon;
grant execute on function
  public.pose_unlocked(), public.pose_pin_status(), public.set_pose_pin(text, text), public.unlock_poses(text),
  public.extend_pose_unlock(), public.lock_poses(), public.set_pose_folder_locked(uuid, boolean),
  public.complete_pose_pin_reset(text, text)
  to authenticated;
grant execute on function public.create_pose_pin_reset(uuid), public.pose_key_access(uuid, text, text), public.fv_unlock_ok(uuid, text) to service_role;
