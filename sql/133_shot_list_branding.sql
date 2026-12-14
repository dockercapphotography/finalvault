-- 133_shot_list_branding.sql
-- v1.7.0 step 6a: the client shot list page (/poses/:token) is branded like
-- the other public pages, so get_shot_list_by_token now also returns
--   'branding'      -- same object as the review page (sql/091)
--   session 'type'  -- shown above the session name
-- Everything else is unchanged from 124 (checked live Dec 13: the function
-- was still 124's, md5 0b7cdc4416247e2f36864291e5429a06).
--
-- Run after: 124_shot_list_viewer_rpcs.sql

begin;

create or replace function public.get_shot_list_by_token(p_token text, p_viewer_id uuid default null)
returns json language plpgsql stable security definer set search_path = public as $$
declare
  l session_shot_lists;
  v_viewer uuid;
  v_branding json;
begin
  select * into l from session_shot_lists where share_token = p_token and is_active;
  if l.id is null then
    return null;
  end if;
  select id into v_viewer from shot_list_viewers where id = p_viewer_id and shot_list_id = l.id;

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
    'session', (select json_build_object('name', s.name, 'session_date', s.session_date, 'type', s.type)
                  from sessions s where s.id = l.session_id),
    'viewer', (select json_build_object('id', v.id, 'display_name', v.display_name,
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
                   'from_photographer', c.photographer_id is not null,
                   'mine', c.viewer_id is not distinct from v_viewer and v_viewer is not null
                 ) order by c.created_at), '[]'::json)
                   from shot_list_comments c
                   left join shot_list_viewers cv on cv.id = c.viewer_id
                  where c.shot_list_id = l.id and c.deleted_at is null)
  );
end $$;

revoke all on function public.get_shot_list_by_token(text, uuid) from public;
grant execute on function public.get_shot_list_by_token(text, uuid) to anon, authenticated, service_role;

commit;

-- ── Verify (paste the JSON back) ─────────────────────────────────────────
-- select json_build_object(
--   'has_branding', position('v_branding' in p.prosrc) > 0,
--   'has_session_type', position('''type'', s.type' in p.prosrc) > 0,
--   'anon_can_run', has_function_privilege('anon', p.oid, 'execute'),
--   'all_ok', position('v_branding' in p.prosrc) > 0 and has_function_privilege('anon', p.oid, 'execute'))
-- from pg_proc p join pg_namespace n on n.oid = p.pronamespace
-- where n.nspname = 'public' and p.proname = 'get_shot_list_by_token';

-- ── Rollback: re-run the get_shot_list_by_token part of 124 ──────────────
