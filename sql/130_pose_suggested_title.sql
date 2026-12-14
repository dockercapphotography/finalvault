-- 130_pose_suggested_title.sql
-- v1.7.0 step 4 follow-up: AI name suggestions for poses.
-- Run after 129_pose_tag_list.sql, and BEFORE deploying the r2-worker
-- version that writes suggested_title.
--
-- The worker now also asks for a short name for the pose. Like tags, it's
-- only a suggestion: it lands in suggested_title and becomes the pose's
-- title when the photographer accepts it. Existing owner-only policies and
-- table grants cover the new column.
--
-- Rollback:
--   alter table public.pose_library_images drop column if exists suggested_title;

alter table public.pose_library_images
  add column if not exists suggested_title text;

alter table public.pose_library_images
  drop constraint if exists pose_library_images_suggested_title_len;
alter table public.pose_library_images
  add constraint pose_library_images_suggested_title_len
  check (suggested_title is null or length(suggested_title) <= 120);
