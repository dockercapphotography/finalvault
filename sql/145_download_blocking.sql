-- 145: block downloads for a set or for single photos (v1.7.0).
--
-- With downloads on, every photo in a gallery could be downloaded. Now a
-- set (gallery_sets.allow_downloads) or a single photo
-- (gallery_images.allow_downloads) can be kept view-only: e.g. watermarked
-- previews for the client to pick from, next to finals they can download.
-- A photo can be downloaded only if both its set and the photo allow it.
--
-- get_client_gallery_content (the client gallery's photo list) now says,
-- for each photo and set, whether it can be downloaded, so the page hides
-- the buttons. The image server enforces it: fv_download_blocked_keys
-- tells it which of the requested files are blocked, for single
-- downloads, instant ZIPs and background ZIP jobs alike.
--
-- Gallery templates gain no_download_sets: names of the template's
-- default sets that start with downloads off.
--
-- get_client_gallery_content's live definition was checked on Dec 20
-- (md5 8ddc7fa7cd2df003467ebb823e8e6759); this stops if it has changed.

-- All or nothing: if any step fails, nothing is changed.
begin;

do $$
begin
  if (select md5(pg_get_functiondef('public.get_client_gallery_content(text, text)'::regprocedure)))
     is distinct from '8ddc7fa7cd2df003467ebb823e8e6759' then
    raise exception '145 stopped, nothing changed: get_client_gallery_content differs from the version checked on Dec 20';
  end if;
end $$;

-- 1. The switches. On by default, so nothing changes until you turn one off.
alter table public.gallery_sets add column if not exists allow_downloads boolean not null default true;
alter table public.gallery_images add column if not exists allow_downloads boolean not null default true;
alter table public.gallery_templates add column if not exists no_download_sets text[] not null default '{}';

-- 2. The client gallery's photo list, unchanged apart from allow_downloads
--    on each photo (its own switch and its set's) and on each set.
CREATE OR REPLACE FUNCTION public.get_client_gallery_content(p_token text, p_password text DEFAULT NULL::text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_gallery galleries;
begin
  select * into v_gallery
  from galleries
  where share_token = p_token
    and is_active = true
    and (expires_at is null or expires_at > now())
  limit 1;

  if v_gallery.id is null then
    return null;
  end if;

  if v_gallery.require_password then
    if v_gallery.plain_password is null or p_password is null then
      return json_build_object('password_required', true);
    end if;
    if not fv_gallery_guesses_left(v_gallery.id, 'password') then
      return json_build_object('password_required', true, 'too_many_attempts', true);
    end if;
    if p_password <> v_gallery.plain_password then
      perform fv_gallery_guess_failed(v_gallery.id, 'password');
      return json_build_object('password_required', true);
    end if;
  end if;

  return json_build_object(
    'images', coalesce((
      select json_agg(json_build_object(
               'id', i.id, 'preview_r2_key', i.preview_r2_key, 'original_r2_key', i.original_r2_key,
               'web_r2_key', i.web_r2_key, 'file_name', i.file_name, 'file_size', i.file_size,
               'width', i.width, 'height', i.height, 'sort_order', i.sort_order, 'set_id', i.set_id,
               'watermark_id', i.watermark_id, 'updated_at', i.updated_at,
               'allow_downloads', i.allow_downloads and coalesce(s.allow_downloads, true),
               'watermarks', case when w.id is null then null else json_build_object(
                 'r2_key', w.r2_key, 'opacity', w.opacity, 'position', w.position, 'scale', w.scale) end
             ) order by i.sort_order asc nulls last, i.id)
      from gallery_images i
      left join watermarks w on w.id = i.watermark_id
      left join gallery_sets s on s.id = i.set_id
      where i.gallery_id = v_gallery.id and i.deleted_at is null
    ), '[]'::json),
    'sets', coalesce((
      select json_agg(json_build_object('id', s.id, 'name', s.name, 'sort_order', s.sort_order,
                                        'allow_downloads', s.allow_downloads)
                      order by s.sort_order asc, s.id)
      from gallery_sets s
      where s.gallery_id = v_gallery.id
    ), '[]'::json)
  );
end $function$;

-- 3. For the image server: which of these files (original keys) in this
--    gallery may not be downloaded. Only the server's own key can call it.
create or replace function public.fv_download_blocked_keys(p_gallery_id uuid, p_keys text[])
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(i.original_r2_key), '{}'::text[])
  from gallery_images i
  left join gallery_sets s on s.id = i.set_id
  where i.gallery_id = p_gallery_id
    and i.original_r2_key = any(p_keys)
    and (not i.allow_downloads or not coalesce(s.allow_downloads, true));
$$;

revoke all on function public.fv_download_blocked_keys(uuid, text[]) from public, anon, authenticated;
grant execute on function public.fv_download_blocked_keys(uuid, text[]) to service_role;

commit;
