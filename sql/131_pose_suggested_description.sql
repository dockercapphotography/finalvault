-- 131_pose_suggested_description.sql
-- v1.7.0: the AI's description becomes a suggestion too.
-- Run after 130_pose_suggested_title.sql, and BEFORE deploying the
-- r2-worker version that writes suggested_description.
--
-- Until now the worker wrote the AI's description straight into
-- ai_description (the pose's description) when it was empty. Now it saves
-- it in suggested_description, and it becomes the description only when
-- the photographer accepts it, like suggested tags and names. Descriptions
-- already filled in stay as they are. Existing owner-only policies and
-- table grants cover the new column.
--
-- Rollback:
--   alter table public.pose_library_images drop column if exists suggested_description;

alter table public.pose_library_images
  add column if not exists suggested_description text;

alter table public.pose_library_images
  drop constraint if exists pose_library_images_suggested_description_len;
alter table public.pose_library_images
  add constraint pose_library_images_suggested_description_len
  check (suggested_description is null or length(suggested_description) <= 500);
