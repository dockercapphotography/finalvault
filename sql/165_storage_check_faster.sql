-- 165_storage_check_faster.sql
-- v1.7.2: makes the Storage check fast. Run after 164_storage_check.sql.
--
-- 164 gave the right answers but was far too slow on real data: it scanned
-- every table again for each file name it was asked about. This version does
-- one pass per table for the whole batch. Photo file names (the big table) are
-- matched exactly; the small tables that can hold names inside lists or JSON
-- are still searched as text, so the rules and the answers are the same.
-- Still read-only, still service role only.
--
-- Rollback: run 164_storage_check.sql again (it recreates the old version).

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
