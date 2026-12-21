-- 138_shot_list_access_code.sql
-- v1.7.0: an optional access code on a shot list, and no client photos.
--
-- Decided Dec 15 with Nick: anyone with the link could type the client's
-- email and show up as the client, with their photo. So:
--
-- 1. session_shot_lists gains access_code (kept readable, like a gallery's
--    plain_password, so the photographer can copy it from the card) and
--    require_access_code (off by default; existing lists are unchanged).
-- 2. When a list needs a code, get_shot_list_by_token only returns the
--    title and branding (enough for the code screen) unless the caller is
--    already on the list (a viewer id from joining) or passes the right
--    code. The code is compared trimmed and ignoring case.
--    get_or_create_shot_list_viewer_by_token needs the code too (a wrong one
--    returns no viewer, so the counted failure stands). Once
--    someone has joined, their viewer id is enough, so favorites, comments
--    and the r2-worker's upload path are unchanged, and changing the code
--    does not remove people who already joined.
-- 3. Wrong codes are limited like gallery passwords (135): 20 per list per
--    15 minutes, then "Too many attempts".
-- 4. shot_list_key_visible: on a list that needs a code, images are only
--    served to someone on the list (viewer id). The session client's photo
--    (134) is no longer served.
-- 5. Client photos are gone: viewers and their comments no longer carry a
--    client's avatar_key. The photographer's own photo stays.
--
-- get_shot_list_by_token and get_or_create_shot_list_viewer_by_token gain a
-- p_code argument, so the old versions are dropped first. Callers that pass
-- named arguments (the app and the r2-worker) keep working.
--
-- Run after: 137_security_followup.sql. Function bodies checked against
-- live on Dec 15 (same as the repo's 124 and 134).

begin;

-- ── 1. Columns ──────────────────────────────────────────────────────────
alter table public.session_shot_lists
  add column if not exists access_code text,
  add column if not exists require_access_code boolean not null default false;

alter table public.session_shot_lists drop constraint if exists session_shot_lists_access_code_check;
alter table public.session_shot_lists add constraint session_shot_lists_access_code_check
  check (access_code is null or char_length(btrim(access_code)) between 4 and 40);
alter table public.session_shot_lists drop constraint if exists session_shot_lists_require_code_check;
alter table public.session_shot_lists add constraint session_shot_lists_require_code_check
  check (not require_access_code or access_code is not null);

-- ── 3. Wrong-code limit ─────────────────────────────────────────────────
create table if not exists public.shot_list_access_failures (
  shot_list_id uuid not null references public.session_shot_lists(id) on delete cascade,
  created_at   timestamptz not null default now()
);
create index if not exists shot_list_access_failures_list_idx
  on public.shot_list_access_failures (shot_list_id, created_at);
alter table public.shot_list_access_failures enable row level security;
revoke all on public.shot_list_access_failures from public, anon, authenticated;
grant select, insert, delete on public.shot_list_access_failures to service_role;

create or replace function public.fv_shot_list_code_ok(p_list session_shot_lists, p_code text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from shot_list_access_failures
       where shot_list_id = p_list.id and created_at > now() - interval '15 minutes') >= 20 then
    raise exception 'Too many attempts. Please wait a few minutes and try again.';
  end if;
  if upper(btrim(coalesce(p_code, ''))) = upper(btrim(p_list.access_code)) then
    return true;
  end if;
  if nullif(btrim(coalesce(p_code, '')), '') is not null then
    insert into shot_list_access_failures (shot_list_id) values (p_list.id);
    delete from shot_list_access_failures
     where shot_list_id = p_list.id and created_at < now() - interval '1 day';
  end if;
  return false;
end $$;
revoke all on function public.fv_shot_list_code_ok(session_shot_lists, text) from public, anon, authenticated;
grant execute on function public.fv_shot_list_code_ok(session_shot_lists, text) to service_role;

-- ── 2. Joining ──────────────────────────────────────────────────────────
drop function if exists public.get_or_create_shot_list_viewer_by_token(text, text, text);
create function public.get_or_create_shot_list_viewer_by_token(
  p_token text, p_email text default null, p_display_name text default null, p_code text default null)
returns shot_list_viewers language plpgsql security definer set search_path = public as $$
declare
  l session_shot_lists;
  v_viewer shot_list_viewers;
  v_email text := nullif(lower(btrim(p_email)), '');
  v_name text := nullif(btrim(p_display_name), '');
begin
  select * into l from session_shot_lists where share_token = p_token and is_active;
  if l.id is null then
    raise exception 'Shot list not available';
  end if;
  -- A wrong code returns no viewer rather than an error, so the counted
  -- failure isn't rolled back with it.
  if l.require_access_code and not fv_shot_list_code_ok(l, p_code) then
    return null;
  end if;
  if length(v_name) > 80 or length(v_email) > 254 then
    raise exception 'Name or email too long';
  end if;

  if v_email is not null then
    select * into v_viewer from shot_list_viewers
     where shot_list_id = l.id and lower(btrim(email)) = v_email
     order by last_seen_at desc nulls last limit 1;
    if v_viewer.id is not null then
      update shot_list_viewers
         set last_seen_at = now(), display_name = coalesce(v_name, display_name)
       where id = v_viewer.id
      returning * into v_viewer;
      return v_viewer;
    end if;
  end if;

  insert into shot_list_viewers (shot_list_id, session_id, email, display_name)
  values (l.id, replace(gen_random_uuid()::text, '-', ''), v_email, v_name)
  returning * into v_viewer;
  return v_viewer;
end $$;
revoke all on function public.get_or_create_shot_list_viewer_by_token(text, text, text, text) from public;
grant execute on function public.get_or_create_shot_list_viewer_by_token(text, text, text, text) to anon, authenticated, service_role;

-- ── 2 + 5. The page's data ──────────────────────────────────────────────
-- Not STABLE any more: a wrong code is recorded.
drop function if exists public.get_shot_list_by_token(text, uuid);
create function public.get_shot_list_by_token(p_token text, p_viewer_id uuid default null, p_code text default null)
returns json language plpgsql security definer set search_path = public as $$
declare
  l session_shot_lists;
  v_viewer uuid;
  v_branding json;
  v_photographer_avatar text;
  v_session json;
begin
  select * into l from session_shot_lists where share_token = p_token and is_active;
  if l.id is null then
    return null;
  end if;
  select id into v_viewer from shot_list_viewers where id = p_viewer_id and shot_list_id = l.id;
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

  select json_build_object('name', s.name, 'session_date', s.session_date, 'type', s.type)
    into v_session from sessions s where s.id = l.session_id;

  -- Needs a code and the caller isn't on the list: only what the code
  -- screen shows. A wrong code is counted (fv_shot_list_code_ok).
  if l.require_access_code and v_viewer is null then
    begin
      if not fv_shot_list_code_ok(l, p_code) then
        return json_build_object(
          'code_required', true,
          'code_wrong', nullif(btrim(coalesce(p_code, '')), '') is not null,
          'branding', v_branding,
          'photographer', json_build_object('name', v_branding ->> 'studio_name', 'avatar_key', v_photographer_avatar),
          'session', v_session);
      end if;
    exception when raise_exception then
      if sqlerrm not like 'Too many attempts%' then raise; end if;
      return json_build_object(
        'code_required', true,
        'too_many_attempts', true,
        'branding', v_branding,
        'photographer', json_build_object('name', v_branding ->> 'studio_name', 'avatar_key', v_photographer_avatar),
        'session', v_session);
    end;
  end if;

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
    'requires_code', l.require_access_code,
    'branding', v_branding,
    'photographer', json_build_object('name', v_branding ->> 'studio_name', 'avatar_key', v_photographer_avatar),
    'session', v_session,
    'viewer', (select json_build_object('id', v.id, 'display_name', v.display_name,
                 'avatar_key', null,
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
                   'avatar_key', case when c.photographer_id is not null then v_photographer_avatar end,
                   'mine', c.viewer_id is not distinct from v_viewer and v_viewer is not null
                 ) order by c.created_at), '[]'::json)
                   from shot_list_comments c
                   left join shot_list_viewers cv on cv.id = c.viewer_id
                  where c.shot_list_id = l.id and c.deleted_at is null)
  );
end $$;
revoke all on function public.get_shot_list_by_token(text, uuid, text) from public;
grant execute on function public.get_shot_list_by_token(text, uuid, text) to anon, authenticated, service_role;

-- ── 4. /preview check for the r2-worker (service role) ──────────────────
-- Approved items (client uploads or the library images used on the list)
-- and the viewer's own pending uploads. On a list that needs a code, only
-- for someone on the list. No client photos any more.
create or replace function public.shot_list_key_visible(p_token text, p_key text, p_viewer_id uuid default null)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
      from session_shot_lists l
      join shot_list_items i on i.shot_list_id = l.id
      left join pose_library_images p on p.id = i.library_image_id
     where l.share_token = p_token and l.is_active
       and coalesce(i.r2_key, p.r2_key) = p_key
       and (not l.require_access_code
            or exists (select 1 from shot_list_viewers v where v.id = p_viewer_id and v.shot_list_id = l.id))
       and (i.status = 'approved'
            or (i.status = 'pending' and p_viewer_id is not null and i.uploaded_by_viewer_id = p_viewer_id))
  )
$$;
revoke all on function public.shot_list_key_visible(text, text, uuid) from public, anon, authenticated;
grant execute on function public.shot_list_key_visible(text, text, uuid) to service_role;

commit;

-- ── Verify (paste the JSON back) ─────────────────────────────────────────
-- select json_build_object(
--   'columns', (select json_agg(column_name order by column_name) from information_schema.columns
--               where table_schema = 'public' and table_name = 'session_shot_lists'
--                 and column_name in ('access_code', 'require_access_code')),
--   'lists_needing_code', (select count(*) from session_shot_lists where require_access_code),
--   'get_list', (select json_agg(p.oid::regprocedure::text) from pg_proc p
--                where p.proname = 'get_shot_list_by_token' and p.pronamespace = 'public'::regnamespace),
--   'join', (select json_agg(p.oid::regprocedure::text) from pg_proc p
--            where p.proname = 'get_or_create_shot_list_viewer_by_token' and p.pronamespace = 'public'::regnamespace),
--   'anon_can_read_list', has_function_privilege('anon', 'public.get_shot_list_by_token(text, uuid, text)', 'execute'),
--   'anon_can_join', has_function_privilege('anon', 'public.get_or_create_shot_list_viewer_by_token(text, text, text, text)', 'execute'),
--   'anon_cannot_check_code', not has_function_privilege('anon', 'public.fv_shot_list_code_ok(session_shot_lists, text)', 'execute'),
--   'no_client_photos', position('avatar_r2_key = p_key' in (select prosrc from pg_proc where proname = 'shot_list_key_visible' and pronamespace = 'public'::regnamespace)) = 0,
--   'failures_closed', not has_table_privilege('anon', 'public.shot_list_access_failures', 'select')
--                      and not has_table_privilege('authenticated', 'public.shot_list_access_failures', 'select')
-- ) as result;
-- Expect: both columns, lists_needing_code 0, one get_list with (text,uuid,text),
-- one join with four text-ish arguments, and every other value true.

-- ── Rollback ─────────────────────────────────────────────────────────────
-- drop function public.get_shot_list_by_token(text, uuid, text);
-- drop function public.get_or_create_shot_list_viewer_by_token(text, text, text, text);
-- then re-run 124 (joining) and 134 (list and preview check), and:
-- drop function public.fv_shot_list_code_ok(session_shot_lists, text);
-- drop table public.shot_list_access_failures;
-- alter table public.session_shot_lists drop column require_access_code, drop column access_code;
