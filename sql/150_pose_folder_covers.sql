-- 150_pose_folder_covers.sql
-- v1.7.1 item 4: a cover for each Pose Library folder.
--
-- A folder's card shows its cover. The cover is one of the folder's own
-- poses (cover_pose_id) or a photo uploaded for the folder (cover_r2_key),
-- never both, with a focus point (0 to 1 across and down) saying which part
-- of the picture stays in view when the card crops it. With neither, the
-- card shows the folder's newest poses as a 2x2 collage.
--
--   * cover_pose_id: same-owner foreign key; deleting the pose clears only
--     the cover (ON DELETE SET NULL (column), PostgreSQL 15 and later), the
--     folder stays and falls back to the collage.
--   * cover_r2_key: photographers/{id}/folders/pose-{folder}/cover-*.webp,
--     removed by the app when the cover is replaced or the folder deleted.
--
-- Existing RLS (own rows only) and the table grants already cover the new
-- columns. No data changes.
--
-- Run after: 149_tag_tidy.sql

begin;

alter table public.pose_folders
  add column cover_pose_id uuid,
  add column cover_r2_key  text,
  add column cover_focus_x numeric not null default 0.5,
  add column cover_focus_y numeric not null default 0.5;

alter table public.pose_folders
  add constraint pose_folders_cover_pose_fkey
    foreign key (cover_pose_id, photographer_id)
    references public.pose_library_images (id, photographer_id)
    on delete set null (cover_pose_id),
  add constraint pose_folders_one_cover
    check (cover_pose_id is null or cover_r2_key is null),
  add constraint pose_folders_cover_focus
    check (cover_focus_x between 0 and 1 and cover_focus_y between 0 and 1);

commit;
