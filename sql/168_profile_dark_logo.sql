-- 168_profile_dark_logo.sql
-- v1.7.2: the dark logo moves to the Profile page.
-- Run after 167_admin_accounts.sql.
--
-- Before: only the website had a dark-colored logo for light backgrounds
-- (microsites.logo_dark_r2_key). Now the photographer keeps it on the Profile
-- next to the main logo (photographers.logo_dark_r2_key), so the Client
-- Portal and other pages can show a light or dark logo to match the theme.
--
--   1. New column photographers.logo_dark_r2_key.
--   2. Existing website dark logos are copied onto the Profile.
--   3. Anyone (the portal, signed out) may read the new column, like the
--      main logo.
--   4. The website keeps reading its own column, so every public page and
--      function keeps working: triggers keep microsites.logo_dark_r2_key
--      equal to the Profile value (also for a website created later, and
--      against an old browser tab that still saves the old field).
--   5. The Storage check counts the new column as a used file.
--
-- Rollback: drop the two triggers and functions, then
--   alter table public.photographers drop column logo_dark_r2_key;
-- and run 166_storage_check_pose_covers.sql again.

alter table public.photographers add column if not exists logo_dark_r2_key text;

-- 2. Copy what the websites already hold (only where the Profile has none).
update public.photographers p
   set logo_dark_r2_key = m.logo_dark_r2_key
  from public.microsites m
 where m.photographer_id = p.id
   and m.logo_dark_r2_key is not null
   and p.logo_dark_r2_key is null;

-- 3. Same public read as logo_r2_key (sql/098, sql/135).
grant select (logo_dark_r2_key) on public.photographers to anon;

-- 4. Keep the website's copy equal to the Profile value.
create or replace function public.sync_dark_logo_to_microsite()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.microsites
     set logo_dark_r2_key = new.logo_dark_r2_key
   where photographer_id = new.id
     and logo_dark_r2_key is distinct from new.logo_dark_r2_key;
  return new;
end;
$$;

revoke all on function public.sync_dark_logo_to_microsite() from public, anon, authenticated;

drop trigger if exists photographers_sync_dark_logo on public.photographers;
create trigger photographers_sync_dark_logo
  after insert or update of logo_dark_r2_key on public.photographers
  for each row execute function public.sync_dark_logo_to_microsite();

create or replace function public.microsite_take_profile_dark_logo()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.logo_dark_r2_key := (select p.logo_dark_r2_key from public.photographers p where p.id = new.photographer_id);
  return new;
end;
$$;

revoke all on function public.microsite_take_profile_dark_logo() from public, anon, authenticated;

drop trigger if exists microsites_take_profile_dark_logo on public.microsites;
create trigger microsites_take_profile_dark_logo
  before insert or update on public.microsites
  for each row execute function public.microsite_take_profile_dark_logo();

-- 5. Storage check: also read the new column.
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
  with k as materialized (
    select distinct u.name as key from unnest(p_keys) as u(name)
  ),
  cols as materialized (
    select to_jsonb(avatar_r2_key)::text as t from clients where avatar_r2_key is not null
    union all select to_jsonb(pdf_r2_key)::text from contracts where pdf_r2_key is not null
    union all select to_jsonb(cover_r2_key)::text from galleries where cover_r2_key is not null
    union all select to_jsonb(cover_r2_key)::text from gallery_folders where cover_r2_key is not null
    union all select to_jsonb(cover_r2_key)::text from pose_folders where cover_r2_key is not null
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
    union all select to_jsonb(logo_dark_r2_key)::text from photographers where logo_dark_r2_key is not null
    union all select to_jsonb(r2_key)::text from pose_library_images where r2_key is not null
    union all select to_jsonb(cover_image_r2_key)::text from questionnaire_templates where cover_image_r2_key is not null
    union all select to_jsonb(r2_key)::text from shot_list_items where r2_key is not null
    union all select to_jsonb(cover_image_r2_key)::text from signup_pages where cover_image_r2_key is not null
    union all select to_jsonb(suggested_photo_key)::text from testimonial_requests where suggested_photo_key is not null
    union all select to_jsonb(photo_r2_key)::text from testimonial_submissions where photo_r2_key is not null
    union all select to_jsonb(r2_key)::text from watermarks where r2_key is not null
  ),
  refs as materialized (
    select distinct k.key
      from cols c
     cross join lateral regexp_matches(replace(c.t, '%2F', '/'), 'photographers/[^"''\\?&[:space:])<>]+', 'g') as m
      join k on k.key = m[1]
  ),
  gi as materialized (
    select v.key,
           (g.deleted_at is not null) as deleted,
           v.is_original
      from gallery_images g
     cross join lateral (values (g.original_r2_key, true), (g.preview_r2_key, false), (g.web_r2_key, false)) as v(key, is_original)
      join k on k.key = v.key
  ),
  gis as materialized (
    select gi.key,
           bool_or(not gi.deleted) as live,
           bool_or(gi.deleted) as gone,
           bool_or(gi.is_original and not gi.deleted) as orig
      from gi
     group by gi.key
  )
  select k.key,
         (r.key is not null or coalesce(s.live, false)),
         (x.gid is not null and gl.id is null),
         coalesce(s.gone, false),
         coalesce(s.orig, false)
    from k
   cross join lateral (
           select substring(k.key from '^photographers/[^/]+/galleries/([^/]+)/(?:original|preview|web)/[^/]+$') as gid
         ) x
    left join galleries gl on gl.id::text = x.gid
    left join refs r on r.key = k.key
    left join gis s on s.key = k.key;
end;
$$;

revoke all on function public.fv_storage_check(text[]) from public, anon, authenticated;
grant execute on function public.fv_storage_check(text[]) to service_role;
