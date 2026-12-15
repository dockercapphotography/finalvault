-- 134_shot_list_avatars.sql
-- v1.7.0 step 6d: profile photos in shot list conversations.
--
-- get_shot_list_by_token (from 133, otherwise unchanged) now also returns
--   'photographer'          -- { name, avatar_key }: the photographer's profile photo
--   viewer 'avatar_key'     -- the visitor's photo, see below
--   comment 'author_id'     -- the visitor who wrote it (null for the photographer),
--                              so the page can group a person's messages
--   comment 'avatar_key'    -- the photographer's photo on their replies, or the
--                              writer's photo when they are this session's client
--
-- A visitor gets a client photo only when their email matches the email of
-- the client linked to THIS session (sessions.client_id; checked live Dec 14:
-- one client per session, emails compared lower-cased and trimmed like 124
-- does for visitors). A visitor typing some other client's email gets
-- nothing, so no unrelated client's photo can show up on a shot list.
--
-- shot_list_key_visible (from 124, otherwise unchanged) also allows that
-- one client photo, and only while someone on the list has that client's
-- email, so the r2-worker can serve it at /preview/<key>?shot_list=<token>.
-- The photographer's photo is already public through the worker's /avatar/.
--
-- Run after: 133_shot_list_branding.sql

begin;

create or replace function public.get_shot_list_by_token(p_token text, p_viewer_id uuid default null)
returns json language plpgsql stable security definer set search_path = public as $$
declare
  l session_shot_lists;
  v_viewer uuid;
  v_branding json;
  v_client_email text;   -- the session's client, normalised like viewer emails (124)
  v_client_avatar text;
  v_photographer_avatar text;
begin
  select * into l from session_shot_lists where share_token = p_token and is_active;
  if l.id is null then
    return null;
  end if;
  select id into v_viewer from shot_list_viewers where id = p_viewer_id and shot_list_id = l.id;

  -- Profile photos (134). The photographer's own photo, and the photo of
  -- the client linked to THIS session -- used only for a visitor whose
  -- email matches that client's. Never any other client's photo.
  select nullif(lower(btrim(c.email)), ''), c.avatar_r2_key
    into v_client_email, v_client_avatar
    from sessions s join clients c on c.id = s.client_id and c.photographer_id = l.photographer_id
   where s.id = l.session_id;
  if v_client_email is null then v_client_avatar := null; end if;
  select avatar_r2_key into v_photographer_avatar from photographers where id = l.photographer_id;

  -- The photographer's branding, built exactly like the review page's
  -- (get_review_form_data, sql/091): the enabled microsite's look when
  -- there is one, otherwise the studio name and account logo.
  select case when m.id is not null then
    json_build_object(
      'has_microsite', true,
      'studio_name', coalesce(m.studio_name, p.business_name, p.display_name),
      'logo_r2_key', coalesce(m.logo_r2_key, p.logo_r2_key),
      'logo_dark_r2_key', m.logo_dark_r2_key,
      'theme', m.theme,
      'accent_color', m.accent_color,
      'font_pairing', m.font_pairing,
      'custom_display_font', m.custom_display_font,
      'custom_body_font', m.custom_body_font,
      'radius', m.radius)
  else
    json_build_object(
      'has_microsite', false,
      'studio_name', coalesce(p.business_name, p.display_name),
      'logo_r2_key', p.logo_r2_key)
  end into v_branding
  from photographers p
  left join microsites m on m.photographer_id = p.id and m.enabled = true
  where p.id = l.photographer_id;

  return json_build_object(
    'id', l.id,
    'photographer_id', l.photographer_id,
    'intro_note', l.intro_note,
    'allow_favorites', l.allow_favorites,
    'allow_comments', l.allow_comments,
    'allow_uploads', l.allow_uploads,
    'require_upload_approval', l.require_upload_approval,
    'max_uploads_per_viewer', l.max_uploads_per_viewer,
    'is_locked', l.is_locked,
    'branding', v_branding,
    'photographer', json_build_object('name', v_branding ->> 'studio_name', 'avatar_key', v_photographer_avatar),
    'session', (select json_build_object('name', s.name, 'session_date', s.session_date, 'type', s.type)
                  from sessions s where s.id = l.session_id),
    'viewer', (select json_build_object('id', v.id, 'display_name', v.display_name,
                 'avatar_key', case when lower(btrim(v.email)) = v_client_email then v_client_avatar end,
                 'uploads_used', (select count(*) from shot_list_items i
                                   where i.uploaded_by_viewer_id = v.id and i.status <> 'rejected'))
                 from shot_list_viewers v where v.id = v_viewer),
    'sections', (select coalesce(json_agg(json_build_object('id', sc.id, 'title', sc.title)
                   order by sc.sort_order, sc.created_at), '[]'::json)
                   from shot_list_sections sc where sc.shot_list_id = l.id),
    'items', (select coalesce(json_agg(json_build_object(
                'id', i.id,
                'section_id', i.section_id,
                'source', i.source,
                'image_key', coalesce(i.r2_key, p.r2_key),
                'width', coalesce(i.width, p.width),
                'height', coalesce(i.height, p.height),
                'title', p.title,
                'tags', coalesce(p.tags, '{}'),
                'note', i.note,
                'status', i.status,
                'mine', i.uploaded_by_viewer_id is not distinct from v_viewer and v_viewer is not null,
                'uploaded_by', uv.display_name,
                'favorited_by', (select coalesce(json_agg(fv.display_name order by f.created_at), '[]'::json)
                                   from shot_list_favorites f join shot_list_viewers fv on fv.id = f.viewer_id
                                  where f.item_id = i.id),
                'favorited_by_me', exists (select 1 from shot_list_favorites f
                                             where f.item_id = i.id and f.viewer_id = v_viewer)
              ) order by i.sort_order, i.created_at), '[]'::json)
                from shot_list_items i
                left join pose_library_images p on p.id = i.library_image_id
                left join shot_list_viewers uv on uv.id = i.uploaded_by_viewer_id
               where i.shot_list_id = l.id
                 and (i.status = 'approved'
                      or (i.status = 'pending' and v_viewer is not null and i.uploaded_by_viewer_id = v_viewer))),
    'comments', (select coalesce(json_agg(json_build_object(
                   'id', c.id, 'item_id', c.item_id, 'body', c.body, 'created_at', c.created_at,
                   'author', coalesce(cv.display_name, 'Photographer'),
                   'author_id', c.viewer_id,
                   'from_photographer', c.photographer_id is not null,
                   'avatar_key', case when c.photographer_id is not null then v_photographer_avatar
                                      when lower(btrim(cv.email)) = v_client_email then v_client_avatar end,
                   'mine', c.viewer_id is not distinct from v_viewer and v_viewer is not null
                 ) order by c.created_at), '[]'::json)
                   from shot_list_comments c
                   left join shot_list_viewers cv on cv.id = c.viewer_id
                  where c.shot_list_id = l.id and c.deleted_at is null)
  );
end $$;

revoke all on function public.get_shot_list_by_token(text, uuid) from public;
grant execute on function public.get_shot_list_by_token(text, uuid) to anon, authenticated, service_role;

-- /preview check for the r2-worker (service role): may this visitor see this
-- key through this shot list? Approved items (client uploads or the library
-- images used on the list), the viewer's own pending uploads, and (134) the
-- profile photo of this session's client once someone with that client's
-- email is on the list.
create or replace function public.shot_list_key_visible(p_token text, p_key text, p_viewer_id uuid default null)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
      from session_shot_lists l
      join shot_list_items i on i.shot_list_id = l.id
      left join pose_library_images p on p.id = i.library_image_id
     where l.share_token = p_token and l.is_active
       and coalesce(i.r2_key, p.r2_key) = p_key
       and (i.status = 'approved'
            or (i.status = 'pending' and p_viewer_id is not null and i.uploaded_by_viewer_id = p_viewer_id))
  ) or exists (
    select 1
      from session_shot_lists l
      join sessions s on s.id = l.session_id
      join clients c on c.id = s.client_id and c.photographer_id = l.photographer_id
     where l.share_token = p_token and l.is_active
       and c.avatar_r2_key = p_key
       and nullif(lower(btrim(c.email)), '') is not null
       and exists (select 1 from shot_list_viewers v
                    where v.shot_list_id = l.id and lower(btrim(v.email)) = lower(btrim(c.email)))
  )
$$;

revoke all on function public.shot_list_key_visible(text, text, uuid) from public, anon, authenticated;
grant execute on function public.shot_list_key_visible(text, text, uuid) to service_role;

commit;

-- ── Verify (paste the JSON back) ─────────────────────────────────────────
-- select json_build_object(
--   'list_has_avatars', position('v_client_avatar' in g.prosrc) > 0,
--   'list_has_author_id', position('''author_id''' in g.prosrc) > 0,
--   'list_still_has_branding', position('v_branding' in g.prosrc) > 0,
--   'key_check_has_client_photo', position('avatar_r2_key = p_key' in k.prosrc) > 0,
--   'anon_can_read_list', has_function_privilege('anon', g.oid, 'execute'),
--   'anon_cannot_check_keys', not has_function_privilege('anon', k.oid, 'execute'),
--   'all_ok', position('v_client_avatar' in g.prosrc) > 0 and position('avatar_r2_key = p_key' in k.prosrc) > 0
--             and has_function_privilege('anon', g.oid, 'execute') and not has_function_privilege('anon', k.oid, 'execute'))
-- from pg_proc g, pg_proc k
-- where g.proname = 'get_shot_list_by_token' and g.pronamespace = 'public'::regnamespace
--   and k.proname = 'shot_list_key_visible' and k.pronamespace = 'public'::regnamespace;

-- ── Rollback: re-run 133, then the shot_list_key_visible part of 124 ─────
