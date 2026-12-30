-- 179_locked_galleries_followup.sql
-- v1.7.3: three gaps found when checking which database functions could still
-- reach a locked gallery (after 178).
--
--  1. delete_folder_tree deleted every gallery in a folder, locked or not,
--     without the PIN. It now needs an unlock when any gallery in the tree
--     is locked (same message as the Pose Library: "Unlock first").
--  2. A gallery that feeds your public website (a microsite set to use that
--     gallery as its photo source) is public by choice, so it can't also be
--     locked. set_gallery_locked now says so instead of locking it.
--  3. get_microsite_gallery_keys, which hands a website the photo list of its
--     source gallery, now returns nothing for a locked gallery.
--
-- Run after: 178_locked_galleries.sql. Safe to run twice.

begin;

-- 1. Same as 135, plus the unlock check.
create or replace function public.delete_folder_tree(root_folder_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  folder_ids uuid[];
  gallery_count int;
  folder_count int;
begin
  if auth.uid() is null or not exists (
    select 1 from gallery_folders where id = root_folder_id and photographer_id = auth.uid()
  ) then
    raise exception 'Folder not found' using errcode = 'insufficient_privilege';
  end if;

  select array(
    select id from gallery_folders
    where path <@ (select path from gallery_folders where id = root_folder_id)
      and photographer_id = auth.uid()
  ) into folder_ids;

  if exists (select 1 from galleries
              where folder_id = any(folder_ids) and photographer_id = auth.uid() and is_locked)
     and not public.pose_unlocked() then
    raise exception 'Unlock first' using errcode = 'insufficient_privilege';
  end if;

  select count(*) into gallery_count
  from galleries
  where folder_id = any(folder_ids) and photographer_id = auth.uid();

  folder_count := array_length(folder_ids, 1) - 1;

  delete from galleries where folder_id = any(folder_ids) and photographer_id = auth.uid();

  delete from gallery_folders
  where path <@ (select path from gallery_folders where id = root_folder_id)
    and photographer_id = auth.uid();

  return jsonb_build_object(
    'deleted_galleries', gallery_count,
    'deleted_folders', folder_count + 1
  );
end $$;

-- 2. Same as 178, plus the website check.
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
    if exists (select 1 from microsites m
                where m.photographer_id = v_uid and m.enabled = true
                  and m.gallery_source_type = 'gallery'
                  and m.gallery_source_gallery_id::text = p_gallery_id::text) then
      raise exception 'This gallery feeds your public website. Choose another photo source for the website first.';
    end if;
  else
    if not public.pose_unlocked() then raise exception 'Unlock first'; end if;
  end if;
  perform set_config('fv.lock_sync', '1', true);
  update public.galleries set is_locked = p_locked where id = p_gallery_id;
  perform set_config('fv.lock_sync', '0', true);
end $$;

-- 3. Same as 103, plus: nothing for a locked gallery. (plpgsql so it also
-- compiles where the website columns do not exist yet, as in the test copy.)
create or replace function public.get_microsite_gallery_keys(p_gallery_id uuid)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  return (
    select coalesce(json_agg(i.preview_r2_key order by i.sort_order asc nulls last, i.id), '[]'::json)
      from gallery_images i
     where i.gallery_id = p_gallery_id
       and i.deleted_at is null
       and not exists (select 1 from galleries g where g.id = p_gallery_id and g.is_locked)
       and exists (
         select 1 from microsites m
          where m.enabled = true
            and m.gallery_source_type = 'gallery'
            and m.gallery_source_gallery_id::text = p_gallery_id::text)
  );
end $$;

commit;

-- Rollback: re-run 135 (delete_folder_tree), 178 (set_gallery_locked) and 103
-- (get_microsite_gallery_keys) to put the earlier versions back.
