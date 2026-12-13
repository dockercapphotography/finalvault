-- 126_pose_folders.sql
-- v1.7.0 step 3a: folders for the Pose Library.
--
-- Decided with Nick (Dec 13):
--   * A pose can be in several folders (Engagement AND Wedding), like a
--     playlist. So folders don't live on the pose; there's a membership table.
--   * Flat: no folders inside folders.
--   * Private: clients never see folders, only poses and their tags on a
--     shot list. Nothing public reads these tables, so no viewer functions.
--   * Deleting a folder never deletes poses, only the memberships.
--
--   1. pose_folders       -- name (unique per photographer, ignoring case and
--                            outer spaces), sort_order for later reordering.
--   2. pose_folder_items  -- (folder, pose) pairs. Both foreign keys include
--                            photographer_id, so a folder can only ever hold
--                            its own photographer's poses.
--   3. add_poses_to_folder / remove_poses_from_folder -- bulk actions for the
--      selection bar. SECURITY INVOKER: they run as the caller, so RLS still
--      decides what they can touch. Each returns how many rows changed.
--
-- Separate from gallery_folders (galleries, nested, with covers); nothing
-- here touches it.
--
-- Run after: 125_shot_list_viewer_rpcs.sql

begin;

-- ── 1. Folders ───────────────────────────────────────────────────────────
create table public.pose_folders (
  id              uuid primary key default gen_random_uuid(),
  photographer_id uuid not null references public.photographers(id) on delete cascade,
  name            text not null check (length(btrim(name)) between 1 and 80),
  sort_order      integer not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (id, photographer_id)
);
create unique index pose_folders_owner_name_key
  on public.pose_folders (photographer_id, lower(btrim(name)));

create trigger set_updated_at before update on public.pose_folders
  for each row execute function public.set_updated_at();

-- ── 2. Membership ────────────────────────────────────────────────────────
create table public.pose_folder_items (
  folder_id       uuid not null,
  image_id        uuid not null,
  photographer_id uuid not null,
  added_at        timestamptz not null default now(),
  primary key (folder_id, image_id),
  foreign key (folder_id, photographer_id)
    references public.pose_folders (id, photographer_id) on delete cascade,
  foreign key (image_id, photographer_id)
    references public.pose_library_images (id, photographer_id) on delete cascade
);
-- "which folders is this pose in" and "poses not in any folder"
create index pose_folder_items_image_idx on public.pose_folder_items (image_id);

revoke all on public.pose_folders, public.pose_folder_items from public, anon;
grant select, insert, update, delete on public.pose_folders, public.pose_folder_items
  to authenticated, service_role;

alter table public.pose_folders      enable row level security;
alter table public.pose_folder_items enable row level security;

create policy "Photographers manage own pose folders" on public.pose_folders
  for all to authenticated using (photographer_id = auth.uid()) with check (photographer_id = auth.uid());
create policy "Photographers manage own pose folder items" on public.pose_folder_items
  for all to authenticated using (photographer_id = auth.uid()) with check (photographer_id = auth.uid());

-- ── 3. Bulk add / remove ─────────────────────────────────────────────────
-- Poses already in the folder are skipped; poses or folders the caller can't
-- see are ignored. Returns the number actually added.
create or replace function public.add_poses_to_folder(p_folder_id uuid, p_image_ids uuid[])
returns integer language sql security invoker set search_path = public as $$
  with added as (
    insert into pose_folder_items (folder_id, image_id, photographer_id)
    select f.id, i.id, f.photographer_id
      from pose_folders f
      join pose_library_images i
        on i.photographer_id = f.photographer_id and i.id = any (p_image_ids)
     where f.id = p_folder_id
    on conflict (folder_id, image_id) do nothing
    returning 1
  )
  select count(*)::integer from added
$$;

create or replace function public.remove_poses_from_folder(p_folder_id uuid, p_image_ids uuid[])
returns integer language sql security invoker set search_path = public as $$
  with removed as (
    delete from pose_folder_items
     where folder_id = p_folder_id and image_id = any (p_image_ids)
    returning 1
  )
  select count(*)::integer from removed
$$;

revoke all on function public.add_poses_to_folder(uuid, uuid[]) from public, anon;
grant execute on function public.add_poses_to_folder(uuid, uuid[]) to authenticated;
revoke all on function public.remove_poses_from_folder(uuid, uuid[]) from public, anon;
grant execute on function public.remove_poses_from_folder(uuid, uuid[]) to authenticated;

commit;

-- ── Rollback ─────────────────────────────────────────────────────────────
-- begin;
-- drop function if exists public.remove_poses_from_folder(uuid, uuid[]);
-- drop function if exists public.add_poses_to_folder(uuid, uuid[]);
-- drop table if exists public.pose_folder_items;
-- drop table if exists public.pose_folders;
-- commit;
