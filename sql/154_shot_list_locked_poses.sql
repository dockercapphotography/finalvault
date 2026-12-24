-- v1.7.1 item 6, shot lists: what a locked pose means for a list that uses it.
--
-- Clients still see locked poses on a shot list (behind the list's access
-- code), so a list that holds a locked pose must have an access code:
--   * adding a locked pose turns the code on (and makes one if there is none);
--   * locking a folder does the same for every list that uses its poses;
--   * the code can't be turned off or blanked while the list holds a locked pose.
-- Adding a locked pose to a list needs the PIN unlock, like seeing it does.
-- Run after 151. The client portal hides these codes in 155.

-- Does this list hold a locked pose? (worker and Edge Functions only)
create or replace function public.fv_list_has_locked_poses(p_list uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from shot_list_items i
      join pose_library_images p on p.id = i.library_image_id
     where i.shot_list_id = p_list and p.is_locked)
$$;

-- Same letters as the app's "New code" button (no 0, 1, I, L, O).
create or replace function public.fv_make_list_code()
returns text language plpgsql volatile security definer set search_path = public, extensions as $$
declare v_letters constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; v_bytes bytea := gen_random_bytes(6); v_out text := ''; i int;
begin
  for i in 0..5 loop v_out := v_out || substr(v_letters, (get_byte(v_bytes, i) % length(v_letters)) + 1, 1); end loop;
  return v_out;
end $$;

-- Turn the code on for one list, keeping a code that is already there.
create or replace function public.fv_require_list_code(p_list uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  update session_shot_lists
     set require_access_code = true,
         access_code = case when nullif(btrim(access_code), '') is null or char_length(btrim(access_code)) < 4
                            then public.fv_make_list_code() else access_code end
   where id = p_list
     and (not require_access_code or nullif(btrim(access_code), '') is null or char_length(btrim(access_code)) < 4);
end $$;

-- A locked pose goes onto a list: the list needs its code.
create or replace function public.fv_item_locked_pose_check()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.source = 'library' and exists (select 1 from pose_library_images p where p.id = new.library_image_id and p.is_locked) then
    perform public.fv_require_list_code(new.shot_list_id);
  end if;
  return new;
end $$;
drop trigger if exists fv_item_locked_pose_check on public.shot_list_items;
create trigger fv_item_locked_pose_check after insert or update of library_image_id
  on public.shot_list_items for each row execute function public.fv_item_locked_pose_check();

-- Adding a locked pose needs the unlock. Someone signed in without it (say, a
-- leaked password) can't put a pose they can't see onto a list.
create or replace function public.shot_list_item_check()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare
  v_owner uuid;
  v_locked boolean;
begin
  select photographer_id into v_owner from session_shot_lists where id = new.shot_list_id;
  if new.source = 'library' then
    select p.is_locked into v_locked from pose_library_images p where p.id = new.library_image_id and p.photographer_id = v_owner;
    if not found then
      raise exception 'Pose not in this photographer''s library';
    end if;
    if v_locked and auth.uid() is not null and not public.pose_unlocked() then
      raise exception 'Unlock first';
    end if;
  end if;
  if new.source = 'client'
     and new.r2_key not like 'photographers/' || v_owner::text || '/poses/lists/' || new.shot_list_id::text || '/%' then
    raise exception 'Upload key outside this shot list';
  end if;
  return new;
end $$;

-- Locking a folder makes every list that uses its poses need a code.
create or replace function public.fv_recompute_pose_locks(p_photographer uuid, p_image_ids uuid[] default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_list uuid;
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
  for v_list in
    select distinct it.shot_list_id
      from shot_list_items it
      join pose_library_images p on p.id = it.library_image_id
     where p.photographer_id = p_photographer and p.is_locked
       and (p_image_ids is null or p.id = any (p_image_ids))
  loop
    perform public.fv_require_list_code(v_list);
  end loop;
end $$;

-- The code can't be turned off or blanked while the list holds a locked pose.
create or replace function public.fv_list_code_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (not new.require_access_code or nullif(btrim(new.access_code), '') is null)
     and public.fv_list_has_locked_poses(new.id) then
    raise exception 'This list uses locked poses, so it needs an access code';
  end if;
  return new;
end $$;
drop trigger if exists fv_list_code_guard on public.session_shot_lists;
create trigger fv_list_code_guard before update of require_access_code, access_code
  on public.session_shot_lists for each row execute function public.fv_list_code_guard();

revoke execute on function public.fv_list_has_locked_poses(uuid), public.fv_make_list_code(), public.fv_require_list_code(uuid),
  public.fv_item_locked_pose_check(), public.fv_list_code_guard() from public, anon, authenticated;
grant execute on function public.fv_list_has_locked_poses(uuid) to service_role;
