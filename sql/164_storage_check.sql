-- 164_storage_check.sql
-- v1.7.2: Storage check (Account > Maintenance, admins). Run after 163_messages_shot_list_threads.sql.
--
-- The worker lists the storage bucket and asks this function about a batch of
-- gallery and folder-cover file names at a time. For each name it says whether
-- anything in the database still points at it, whether its gallery is gone,
-- whether it belongs to a photo that was deleted, and whether it is the
-- original of a photo that is still there. It only reads. Same rules as the
-- local cleanup script (list_r2_leftovers.mjs): every column that holds file
-- names is read, text inside JSON counts, and files of deleted photos are not
-- "in use".
--
-- Only the worker's service key can run it. It is plpgsql so a column that is
-- renamed later stops the check with an error instead of blocking a migration.
--
-- Rollback:
--   drop function if exists public.fv_storage_check(text[]);
--   drop function if exists public.fv_storage_original_count();

create or replace function public.fv_storage_check(p_keys text[])
returns table (
  key text,
  used boolean,
  gallery_deleted boolean,
  deleted_photo boolean,
  current_original boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  return query
  with k as (
    select distinct u.name as key from unnest(p_keys) as u(name)
  ),
  cols as (
    select to_jsonb(avatar_r2_key)::text as t from clients where avatar_r2_key is not null
    union all select to_jsonb(pdf_r2_key)::text from contracts where pdf_r2_key is not null
    union all select to_jsonb(cover_r2_key)::text from galleries where cover_r2_key is not null
    union all select to_jsonb(cover_r2_key)::text from gallery_folders where cover_r2_key is not null
    union all select to_jsonb(original_r2_key)::text from gallery_images where deleted_at is null and original_r2_key is not null
    union all select to_jsonb(preview_r2_key)::text from gallery_images where deleted_at is null and preview_r2_key is not null
    union all select to_jsonb(web_r2_key)::text from gallery_images where deleted_at is null and web_r2_key is not null
    union all select to_jsonb(about_photo_key)::text from microsites where about_photo_key is not null
    union all select to_jsonb(favicon_r2_key)::text from microsites where favicon_r2_key is not null
    union all select to_jsonb(gallery_image_focus)::text from microsites where gallery_image_focus is not null
    union all select to_jsonb(gallery_source_image_keys)::text from microsites where gallery_source_image_keys is not null
    union all select to_jsonb(hero_cycle_image_focus)::text from microsites where hero_cycle_image_focus is not null
    union all select to_jsonb(hero_cycle_image_keys)::text from microsites where hero_cycle_image_keys is not null
    union all select to_jsonb(hero_image_key)::text from microsites where hero_image_key is not null
    union all select to_jsonb(hero_mosaic_image_focus)::text from microsites where hero_mosaic_image_focus is not null
    union all select to_jsonb(hero_mosaic_image_keys)::text from microsites where hero_mosaic_image_keys is not null
    union all select to_jsonb(logo_dark_r2_key)::text from microsites where logo_dark_r2_key is not null
    union all select to_jsonb(testimonials)::text from microsites where testimonials is not null
    union all select to_jsonb(avatar_r2_key)::text from photographers where avatar_r2_key is not null
    union all select to_jsonb(invoice_logo_r2_key)::text from photographers where invoice_logo_r2_key is not null
    union all select to_jsonb(logo_r2_key)::text from photographers where logo_r2_key is not null
    union all select to_jsonb(r2_key)::text from pose_library_images where r2_key is not null
    union all select to_jsonb(cover_image_r2_key)::text from questionnaire_templates where cover_image_r2_key is not null
    union all select to_jsonb(r2_key)::text from shot_list_items where r2_key is not null
    union all select to_jsonb(cover_image_r2_key)::text from signup_pages where cover_image_r2_key is not null
    union all select to_jsonb(suggested_photo_key)::text from testimonial_requests where suggested_photo_key is not null
    union all select to_jsonb(photo_r2_key)::text from testimonial_submissions where photo_r2_key is not null
    union all select to_jsonb(r2_key)::text from watermarks where r2_key is not null
  ),
  refs as (
    select distinct m[1] as key
      from cols c
     cross join lateral regexp_matches(replace(c.t, '%2F', '/'), 'photographers/[^"''\\?&[:space:])<>]+', 'g') as m
     where m[1] = any(p_keys)
  ),
  gone as (
    select original_r2_key as key from gallery_images where deleted_at is not null and original_r2_key = any(p_keys)
    union select preview_r2_key from gallery_images where deleted_at is not null and preview_r2_key = any(p_keys)
    union select web_r2_key from gallery_images where deleted_at is not null and web_r2_key = any(p_keys)
  ),
  originals as (
    select original_r2_key as key from gallery_images where deleted_at is null and original_r2_key = any(p_keys)
  )
  select k.key,
         exists (select 1 from refs r where r.key = k.key),
         (substring(k.key from '^photographers/[^/]+/galleries/([^/]+)/(?:original|preview|web)/[^/]+$') is not null
           and not exists (
             select 1 from galleries g
              where g.id::text = substring(k.key from '^photographers/[^/]+/galleries/([^/]+)/(?:original|preview|web)/[^/]+$'))),
         exists (select 1 from gone d where d.key = k.key),
         exists (select 1 from originals o where o.key = k.key)
    from k;
end;
$$;

-- How many photos that are still there have an original file name. The check
-- stops if far fewer of them are found in storage (wrong bucket for this database).
create or replace function public.fv_storage_original_count()
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select count(*) from gallery_images where deleted_at is null and original_r2_key is not null;
$$;

revoke all on function public.fv_storage_check(text[]) from public, anon, authenticated;
revoke all on function public.fv_storage_original_count() from public, anon, authenticated;
grant execute on function public.fv_storage_check(text[]) to service_role;
grant execute on function public.fv_storage_original_count() to service_role;
