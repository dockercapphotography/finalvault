-- 199_person_gallery.sql
-- The personal link (/photos/:token, sql/198) now opens the normal gallery page:
-- cover, theme, grid, favorites and comments, as the gallery is set up. The
-- person's own photos are the first tab, everyone else's the second.
--
--   get_person_photos    answers in the shape the gallery page reads, with the
--                        person's viewer (favorites, comments and activity are kept
--                        per email address, as on the gallery's own link)
--   person_photo_access  also lets the link load the gallery's cover, unless the
--                        cover is a photo that is hidden from this person
--   get_person_comments  conversations about the person's own photos. The one about
--                        the whole gallery is left out: answers in it are seen by
--                        everybody
--
-- The gallery's own link no longer gets comments about hidden photos either.
--
-- Run after: 198_photo_delivery.sql, BEFORE the app update.

begin;

-- The gallery's cover as this person may see it, or null.
create or replace function public.fv_person_cover(p_gallery uuid, p_person uuid) returns text
language sql stable security definer set search_path = public as $$
  select c.key
    from (select coalesce(g.cover_r2_key, (select i.preview_r2_key from gallery_images i where i.id = g.cover_image_id and i.gallery_id = g.id and i.deleted_at is null)) as key
            from galleries g where g.id = p_gallery) c
   where c.key is not null
     and not exists (select 1 from gallery_images i where i.gallery_id = p_gallery and i.preview_r2_key = c.key and i.hidden_from_others
                        and not exists (select 1 from photo_person_images x where x.image_id = i.id and x.person_id = p_person))
$$;

create or replace function public.get_person_photos(p_token text, p_look boolean default false) returns json
language plpgsql security definer set search_path = public as $$
declare
  p photo_people;
  g galleries;
  d photo_deliveries;
  v_studio json;
  v_viewer json;
begin
  select * into p from photo_people where token = p_token;
  if p.id is null then return null; end if;
  select * into g from galleries where id = p.gallery_id;
  select json_build_object('studio', coalesce(nullif(business_name, ''), display_name, '')) into v_studio from photographers where id = p.photographer_id;
  if not coalesce(g.is_active, false) or g.expires_at <= now() then
    return json_build_object('closed', true, 'studio', v_studio ->> 'studio');
  end if;
  select * into d from photo_deliveries where gallery_id = g.id;
  if not p_look then
    if p.opened_at is null then update photo_people set opened_at = now() where id = p.id; end if;
    if p.email <> '' then
      select json_build_object('id', v.id, 'email', v.email) into v_viewer from get_or_create_gallery_viewer_by_token(g.share_token, p.email, nullif(p.name, '')) v;
    end if;
  end if;
  return json_build_object(
    'studio', v_studio ->> 'studio', 'viewer', v_viewer,
    'gallery', json_build_object(
      'id', g.id, 'title', g.title, 'event_name', g.event_name, 'event_date', g.event_date, 'is_active', true,
      'theme_color', g.theme_color, 'grid_size', g.grid_size, 'grid_spacing', g.grid_spacing, 'show_guide', g.show_guide,
      'cover_r2_key', fv_person_cover(g.id, p.id), 'cover_focus_x', g.cover_focus_x, 'cover_focus_y', g.cover_focus_y,
      'allow_favorites', g.allow_favorites, 'allow_comments', g.allow_comments,
      'allow_downloads', true, 'allow_hires_download', d.full_size, 'download_watermarked', not d.full_size or coalesce(g.download_watermarked, false)),
    'mine', coalesce((select json_agg(json_build_object('id', i.id, 'preview_r2_key', i.preview_r2_key, 'original_r2_key', i.original_r2_key, 'file_name', i.file_name, 'file_size', i.file_size,
                               'width', i.width, 'height', i.height, 'updated_at', i.updated_at, 'allow_downloads', i.allow_downloads and coalesce(s.allow_downloads, true)) order by i.sort_order nulls last, i.id)
                        from photo_person_images x join gallery_images i on i.id = x.image_id left join gallery_sets s on s.id = i.set_id
                       where x.person_id = p.id and i.deleted_at is null), '[]'::json),
    'others', coalesce((select json_agg(json_build_object('id', i.id, 'preview_r2_key', i.preview_r2_key, 'width', i.width, 'height', i.height, 'updated_at', i.updated_at, 'allow_downloads', false) order by i.sort_order nulls last, i.id)
                          from gallery_images i
                         where d.show_others and i.gallery_id = g.id and i.deleted_at is null and not i.hidden_from_others
                           and not exists (select 1 from photo_person_images x where x.image_id = i.id and x.person_id = p.id)), '[]'::json));
end $$;

create or replace function public.person_photo_access(p_token text, p_key text, p_download boolean default false, p_size text default 'web') returns uuid
language sql stable security definer set search_path = public as $$
  select p.photographer_id
    from photo_people p
    join photo_deliveries d on d.gallery_id = p.gallery_id
    join galleries g on g.id = p.gallery_id and g.is_active and (g.expires_at is null or g.expires_at > now())
   where p.token = p_token
     and (exists (select 1 from gallery_images i
                    left join photo_person_images x on x.image_id = i.id and x.person_id = p.id
                    left join gallery_sets s on s.id = i.set_id
                   where i.gallery_id = g.id and i.deleted_at is null
                     and case when p_download
                           then i.original_r2_key = p_key and x.person_id is not null and i.allow_downloads and coalesce(s.allow_downloads, true) and (p_size <> 'hires' or d.full_size)
                           else i.preview_r2_key = p_key and (x.person_id is not null or (d.show_others and not i.hidden_from_others)) end)
          or (not p_download and p_key = fv_person_cover(g.id, p.id)))
   limit 1
$$;

create or replace function public.get_person_comments(p_token text) returns json
language plpgsql stable security definer set search_path = public as $$
declare p photo_people;
begin
  select q.* into p from photo_people q join galleries g on g.id = q.gallery_id
   where q.token = p_token and g.is_active and (g.expires_at is null or g.expires_at > now());
  if p.id is null then return '[]'::json; end if;
  return (
    select coalesce(json_agg(x.j order by x.created_at), '[]'::json)
      from (
        select c.created_at,
               json_build_object(
                 'id', c.id, 'body', c.body, 'created_at', c.created_at, 'image_id', c.image_id, 'viewer_id', c.viewer_id, 'photographer_id', c.photographer_id,
                 'gallery_viewers', case when c.viewer_id is not null then json_build_object('display_name', v.display_name, 'email', v.email) end,
                 'photographers', case when c.photographer_id is not null then json_build_object('display_name', coalesce(nullif(ph.display_name, ''), nullif(ph.business_name, '')), 'avatar_key', ph.avatar_r2_key) end) as j
          from gallery_comments c
          join photo_person_images m on m.image_id = c.image_id and m.person_id = p.id
          join gallery_images i on i.id = c.image_id and i.deleted_at is null
          left join gallery_viewers v on v.id = c.viewer_id
          left join photographers ph on ph.id = c.photographer_id
         where c.gallery_id = p.gallery_id and c.deleted_at is null
           and (c.photographer_id is not null or lower(btrim(v.email)) = p.email)
         order by c.created_at desc
         limit 1000
      ) x
  );
end $$;

-- As live, without the comments about hidden photos.
CREATE OR REPLACE FUNCTION public.get_gallery_comment_threads(p_gallery_id uuid, p_viewer_id uuid DEFAULT NULL::uuid)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  return (
    select coalesce(json_agg(x.j order by x.created_at), '[]'::json)
      from (
        select c.created_at,
               json_build_object(
                 'id', c.id, 'body', c.body, 'created_at', c.created_at, 'image_id', c.image_id,
                 'viewer_id', c.viewer_id, 'photographer_id', c.photographer_id,
                 'gallery_viewers', case when c.viewer_id is null then null
                                         else json_build_object('display_name', v.display_name, 'email', v.email) end,
                 'photographers', case when c.photographer_id is null then null
                                       else json_build_object('display_name', coalesce(nullif(p.display_name, ''), nullif(p.business_name, '')), 'avatar_key', p.avatar_r2_key) end
               ) as j
          from gallery_comments c
          join galleries g on g.id = c.gallery_id
          left join gallery_viewers v on v.id = c.viewer_id
          left join photographers p on p.id = c.photographer_id
         where c.gallery_id = p_gallery_id
           and g.is_active = true
           and (g.expires_at is null or g.expires_at > now())
           and c.deleted_at is null
           and (c.image_id is null or exists (select 1 from gallery_images i where i.id = c.image_id and i.deleted_at is null and not i.hidden_from_others))
           and (c.photographer_id is not null
                or (p_viewer_id is not null and c.viewer_id = p_viewer_id
                    and viewer_open_gallery_id(p_viewer_id) = p_gallery_id))
         order by c.created_at desc
         limit 1000
      ) x
  );
end $function$;

revoke all on function public.fv_person_cover(uuid, uuid), public.get_person_comments(text) from public, anon, authenticated;
grant execute on function public.get_person_comments(text) to anon, authenticated, service_role;

commit;

-- ── Rollback ─────────────────────────────────────────────────────────────
-- Put back get_person_photos and person_photo_access (198) and
-- get_gallery_comment_threads (182), then:
-- drop function public.get_person_comments(text), public.fv_person_cover(uuid, uuid);
