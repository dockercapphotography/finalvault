-- 198_photo_delivery.sql
-- Booth screen, step 4: the edited photos go to the people in them. Photos in a
-- gallery are matched to the people who filled out a session's form, and each
-- person gets a link of their own by email.
--
--   photo_deliveries     a gallery that is sent this way: which session and day,
--                        and the message
--   photo_people         who gets photos; each has a secret link (/photos/:token)
--   photo_person_images  which photos are theirs; a photo can have several people
--
--   gallery_images.taken, camera        from the photo's EXIF; taken is '' when it has
--                                       none and null when nobody looked yet
--   gallery_images.hidden_from_others   only its own people can see it. In such a
--                                       gallery that is every photo with someone under
--                                       18, and every photo without a person, unless
--                                       the photographer shows it to everyone
--                                       (for_everyone)
--   gallery_images.people_by_hand       chosen by the photographer: matching leaves it
--
-- A personal link never contains the gallery's own link. What a link may open is
-- decided here (person_photo_access); the image server asks for every file.
-- Hidden photos are also left out of the gallery's own link, downloads, the
-- website and review pages.
--
-- Run after: 197_booth_picks.sql, BEFORE the app, the worker and the email function.

begin;

alter table public.gallery_images
  add column taken text,
  add column camera text,
  add column hidden_from_others boolean not null default false,
  add column for_everyone boolean not null default false,
  add column people_by_hand boolean not null default false;

create table public.photo_deliveries (
  gallery_id uuid primary key references public.galleries(id) on delete cascade,
  photographer_id uuid not null references public.photographers(id) on delete cascade,
  session_id uuid references public.sessions(id) on delete set null,
  from_at timestamptz,                               -- the day, as the photographer's computer sees it; null: every day
  to_at timestamptz,
  subject text,
  message text,
  full_size boolean not null default true,           -- downloads: the original, or the web size
  show_others boolean not null default true,         -- may they look at everyone else's photos
  created_at timestamptz not null default now(),
  constraint photo_deliveries_text_check check (char_length(coalesce(subject, '')) <= 200 and char_length(coalesce(message, '')) <= 5000)
);
create index photo_deliveries_photographer on public.photo_deliveries (photographer_id);
create index photo_deliveries_session on public.photo_deliveries (session_id);

create table public.photo_people (
  id uuid primary key default gen_random_uuid(),
  gallery_id uuid not null references public.photo_deliveries(gallery_id) on delete cascade,
  photographer_id uuid not null references public.photographers(id) on delete cascade,
  submission_id uuid references public.session_submissions(id) on delete set null,
  name text not null default '',
  email text not null default '',
  minor boolean not null default false,
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  sending_at timestamptz,
  sent_at timestamptz,
  send_error text,
  opened_at timestamptz,
  created_at timestamptz not null default now(),
  constraint photo_people_once unique (gallery_id, submission_id)
);
create index photo_people_photographer on public.photo_people (photographer_id);
create index photo_people_submission on public.photo_people (submission_id);

create table public.photo_person_images (
  person_id uuid not null references public.photo_people(id) on delete cascade,
  image_id uuid not null references public.gallery_images(id) on delete cascade,
  primary key (person_id, image_id)
);
create index photo_person_images_image on public.photo_person_images (image_id);

-- ── Who can do what ──────────────────────────────────────────────────────
alter table public.photo_deliveries enable row level security;
alter table public.photo_people enable row level security;
alter table public.photo_person_images enable row level security;

create policy "Photographers read own deliveries" on public.photo_deliveries
  for select to authenticated using ((select auth.uid()) = photographer_id);
create policy "Photographers write own message" on public.photo_deliveries
  for update to authenticated using ((select auth.uid()) = photographer_id) with check ((select auth.uid()) = photographer_id);
create policy "Photographers read own photo people" on public.photo_people
  for select to authenticated using ((select auth.uid()) = photographer_id);
create policy "Photographers read own photo matches" on public.photo_person_images
  for select to authenticated
  using (exists (select 1 from public.photo_people p where p.id = person_id and p.photographer_id = (select auth.uid())));
-- As for the gallery itself (178): nothing while it is locked.
create policy "Locked galleries need an unlock" on public.photo_deliveries as restrictive for all to authenticated
  using (not coalesce(gallery_id = any ((select public.fv_hidden_gallery_ids())::uuid[]), false))
  with check (not coalesce(gallery_id = any ((select public.fv_hidden_gallery_ids())::uuid[]), false));
create policy "Locked galleries need an unlock" on public.photo_people as restrictive for all to authenticated
  using (not coalesce(gallery_id = any ((select public.fv_hidden_gallery_ids())::uuid[]), false))
  with check (not coalesce(gallery_id = any ((select public.fv_hidden_gallery_ids())::uuid[]), false));

revoke all on public.photo_deliveries, public.photo_people, public.photo_person_images from public, anon, authenticated;
grant select on public.photo_deliveries, public.photo_people, public.photo_person_images to authenticated;
grant update (subject, message, full_size, show_others) on public.photo_deliveries to authenticated;
grant all on public.photo_deliveries, public.photo_people, public.photo_person_images to service_role;

-- ── Which photos others can see ──────────────────────────────────────────

create function public.fv_refresh_hidden(p_images uuid[]) returns void
language sql security definer set search_path = public as $$
  update gallery_images i set hidden_from_others = v.hide
    from (select g.id, d.gallery_id is not null and (coalesce(bool_or(p.minor), false) or (count(p.id) = 0 and not g.for_everyone)) as hide
            from gallery_images g
            left join photo_deliveries d on d.gallery_id = g.gallery_id
            left join photo_person_images x on x.image_id = g.id
            left join photo_people p on p.id = x.person_id
           where g.id = any (p_images)
           group by g.id, d.gallery_id) v
   where i.id = v.id and i.hidden_from_others is distinct from v.hide
$$;

-- A photo added later is hidden too, until it has a person.
create function public.fv_gallery_image_hide_new() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from photo_deliveries where gallery_id = new.gallery_id) then new.hidden_from_others := true; end if;
  return new;
end $$;
create trigger gallery_images_hide_new before insert on public.gallery_images
  for each row execute function public.fv_gallery_image_hide_new();

-- ── Photographer ─────────────────────────────────────────────────────────

create function public.fv_own_delivery(p_gallery uuid) returns public.photo_deliveries
language plpgsql stable security definer set search_path = public as $$
declare d photo_deliveries;
begin
  select * into d from photo_deliveries where gallery_id = p_gallery and photographer_id = auth.uid()
    and not coalesce(gallery_id = any (fv_hidden_gallery_ids()), false);
  if d.gallery_id is null then raise exception 'not_found'; end if;
  return d;
end $$;

-- Brings the list of people up to date and matches photos that have nobody yet,
-- by the second they were taken and the camera. More than one possible person:
-- left for the photographer.
create function public.sync_photo_delivery(p_gallery uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d photo_deliveries := fv_own_delivery(p_gallery);
begin
  perform 1 from photo_deliveries where gallery_id = p_gallery for update; -- two tabs at once

  insert into photo_people (gallery_id, photographer_id, submission_id, name, email, minor)
  select p_gallery, d.photographer_id, s.id, btrim(coalesce(s.credit_handle, '')), lower(btrim(s.email)), coalesce(s.under_18, false)
    from session_submissions s
   where s.session_id = d.session_id
     and (((d.from_at is null or s.submitted_at >= d.from_at) and (d.to_at is null or s.submitted_at < d.to_at))
          or exists (select 1 from booth_picks b where b.submission_id = s.id and b.created_at >= d.from_at and b.created_at < d.to_at))
  on conflict (gallery_id, submission_id) do update set minor = excluded.minor;

  -- Their form was deleted before anything was sent.
  delete from photo_people where gallery_id = p_gallery and submission_id is null and sent_at is null and sending_at is null;

  create temp table fv_match on commit drop as
  with picked as (
    select b.submission_id, x.value ->> 'taken' as taken, nullif(x.value ->> 'camera', '') as camera
      from booth_picks b, jsonb_array_elements(b.photos) x
     where b.session_id = d.session_id and b.submission_id is not null and x.value ->> 'taken' <> ''
  ), near as (
    select i.id, p.submission_id, bool_or(i.taken = p.taken) as same
      from gallery_images i
      join picked p on left(p.taken, 19) = left(i.taken, 19) and (p.camera is null or nullif(i.camera, '') is null or p.camera = i.camera)
     where i.gallery_id = p_gallery and i.deleted_at is null and i.taken <> '' and not i.people_by_hand
       and not exists (select 1 from photo_person_images o where o.image_id = i.id)
     group by i.id, p.submission_id
  ), best as (
    select id, submission_id, count(*) over (partition by id) as n
      from near n where same or not exists (select 1 from near e where e.id = n.id and e.same)
  )
  select id, submission_id from best where n = 1;

  -- Picked on another day than the one chosen: they belong here after all.
  insert into photo_people (gallery_id, photographer_id, submission_id, name, email, minor)
  select distinct p_gallery, d.photographer_id, s.id, btrim(coalesce(s.credit_handle, '')), lower(btrim(s.email)), coalesce(s.under_18, false)
    from fv_match m join session_submissions s on s.id = m.submission_id
  on conflict (gallery_id, submission_id) do nothing;

  insert into photo_person_images (person_id, image_id)
  select p.id, m.id from fv_match m join photo_people p on p.gallery_id = p_gallery and p.submission_id = m.submission_id
  on conflict do nothing;
  drop table fv_match;

  perform fv_refresh_hidden(array(select id from gallery_images where gallery_id = p_gallery));
end $$;

-- Starts it, or changes the session or day as long as nothing was sent.
create function public.start_photo_delivery(p_gallery uuid, p_session uuid, p_from timestamptz default null, p_to timestamptz default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  d photo_deliveries;
begin
  if not exists (select 1 from galleries where id = p_gallery and photographer_id = v_me and not coalesce(id = any (fv_hidden_gallery_ids()), false))
     or not exists (select 1 from sessions where id = p_session and photographer_id = v_me) then
    raise exception 'not_found';
  end if;
  if (p_from is null) <> (p_to is null) or p_to <= p_from then raise exception 'bad_day'; end if;
  select * into d from photo_deliveries where gallery_id = p_gallery for update;
  if d.gallery_id is not null and (d.session_id, d.from_at, d.to_at) is distinct from (p_session, p_from, p_to) then
    if exists (select 1 from photo_people where gallery_id = p_gallery and (sent_at is not null or sending_at is not null)) then raise exception 'sent'; end if;
    delete from photo_people where gallery_id = p_gallery;
    update gallery_images set people_by_hand = false where gallery_id = p_gallery and people_by_hand and not for_everyone;
  end if;
  insert into photo_deliveries (gallery_id, photographer_id, session_id, from_at, to_at) values (p_gallery, v_me, p_session, p_from, p_to)
  on conflict (gallery_id) do update set session_id = excluded.session_id, from_at = excluded.from_at, to_at = excluded.to_at;
  insert into session_galleries (session_id, gallery_id, sort_order)
  select p_session, p_gallery, (select coalesce(max(sort_order), -1) + 1 from session_galleries where session_id = p_session)
  on conflict (session_id, gallery_id) do nothing;
  perform sync_photo_delivery(p_gallery);
end $$;

-- Back to a normal gallery, where everyone with its link sees every photo.
create function public.stop_photo_delivery(p_gallery uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform fv_own_delivery(p_gallery);
  if exists (select 1 from photo_people where gallery_id = p_gallery and (sent_at is not null or sending_at is not null)) then raise exception 'sent'; end if;
  delete from photo_deliveries where gallery_id = p_gallery;
  update gallery_images set hidden_from_others = false, for_everyone = false, people_by_hand = false
   where gallery_id = p_gallery and (hidden_from_others or for_everyone or people_by_hand);
end $$;

-- Who these photos belong to, replacing what was there. No people: theirs to
-- nobody, and hidden unless p_everyone.
create function public.set_photo_people(p_gallery uuid, p_images uuid[], p_people uuid[], p_everyone boolean default false) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform fv_own_delivery(p_gallery);
  if exists (select 1 from unnest(p_images) i(id) where not exists (select 1 from gallery_images g where g.id = i.id and g.gallery_id = p_gallery))
     or exists (select 1 from unnest(p_people) p(id) where not exists (select 1 from photo_people q where q.id = p.id and q.gallery_id = p_gallery)) then
    raise exception 'not_found';
  end if;
  delete from photo_person_images where image_id = any (p_images);
  insert into photo_person_images (person_id, image_id) select distinct p, i from unnest(p_people) p, unnest(p_images) i;
  update gallery_images set people_by_hand = true, for_everyone = coalesce(p_everyone, false) where id = any (p_images);
  perform fv_refresh_hidden(p_images);
end $$;

-- ── Customer ─────────────────────────────────────────────────────────────

-- What a personal link shows. Only previews for other people's photos, and no
-- names. p_look: the photographer is checking it, so it doesn't count as opened.
create function public.get_person_photos(p_token text, p_look boolean default false) returns json
language plpgsql security definer set search_path = public as $$
declare
  p photo_people;
  g galleries;
  v_studio json;
  d photo_deliveries;
begin
  select * into p from photo_people where token = p_token;
  if p.id is null then return null; end if;
  select * into g from galleries where id = p.gallery_id;
  select json_build_object('studio', coalesce(nullif(business_name, ''), display_name, ''), 'logo_key', logo_r2_key) into v_studio
    from photographers where id = p.photographer_id;
  if not coalesce(g.is_active, false) or g.expires_at <= now() then
    return json_build_object('closed', true, 'studio', v_studio ->> 'studio', 'logo_key', v_studio ->> 'logo_key');
  end if;
  select * into d from photo_deliveries where gallery_id = g.id;
  if not p_look and p.opened_at is null then update photo_people set opened_at = now() where id = p.id; end if;
  return json_build_object(
    'studio', v_studio ->> 'studio', 'logo_key', v_studio ->> 'logo_key', 'title', g.title, 'date', g.event_date, 'full_size', d.full_size,
    'mine', coalesce((select json_agg(json_build_object('id', i.id, 'preview', i.preview_r2_key, 'w', i.width, 'h', i.height, 'v', i.updated_at, 'name', i.file_name,
                               'file', case when i.allow_downloads and coalesce(s.allow_downloads, true) then i.original_r2_key end) order by i.sort_order nulls last, i.id)
                        from photo_person_images x join gallery_images i on i.id = x.image_id left join gallery_sets s on s.id = i.set_id
                       where x.person_id = p.id and i.deleted_at is null), '[]'::json),
    'others', coalesce((select json_agg(json_build_object('id', i.id, 'preview', i.preview_r2_key, 'w', i.width, 'h', i.height, 'v', i.updated_at) order by i.sort_order nulls last, i.id)
                          from gallery_images i
                         where d.show_others and i.gallery_id = g.id and i.deleted_at is null and not i.hidden_from_others
                           and not exists (select 1 from photo_person_images x where x.image_id = i.id and x.person_id = p.id)), '[]'::json));
end $$;

-- ── Image server ─────────────────────────────────────────────────────────

-- May this link open this file? The photographer's id, or null. Downloads are
-- their own photos only; size 'hires' only when full size is on.
create function public.person_photo_access(p_token text, p_key text, p_download boolean default false, p_size text default 'web') returns uuid
language sql stable security definer set search_path = public as $$
  select p.photographer_id
    from photo_people p
    join photo_deliveries d on d.gallery_id = p.gallery_id
    join galleries g on g.id = p.gallery_id and g.is_active and (g.expires_at is null or g.expires_at > now())
    join gallery_images i on i.gallery_id = g.id and i.deleted_at is null
    left join photo_person_images x on x.image_id = i.id and x.person_id = p.id
    left join gallery_sets s on s.id = i.set_id
   where p.token = p_token
     and case when p_download
           then i.original_r2_key = p_key and x.person_id is not null and i.allow_downloads and coalesce(s.allow_downloads, true) and (p_size <> 'hires' or d.full_size)
           else i.preview_r2_key = p_key and (x.person_id is not null or (d.show_others and not i.hidden_from_others)) end
   limit 1
$$;

-- For the gallery's own link and the website: which of these files are hidden.
-- any: false when nothing in the gallery can be, so the server may remember that.
create function public.hidden_photo_keys(p_gallery uuid, p_keys text[]) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'any', exists (select 1 from photo_deliveries where gallery_id = p_gallery),
    'keys', coalesce((select json_agg(k.key) from unnest(p_keys) k(key)
                       where exists (select 1 from gallery_images i where i.gallery_id = p_gallery and i.hidden_from_others
                                        and k.key in (i.preview_r2_key, i.original_r2_key, i.web_r2_key))), '[]'::json))
$$;

-- ── Emails ───────────────────────────────────────────────────────────────

-- The next people to write to, and marks them, so two windows never send the
-- same one. p_people: only these. p_again: also who already got theirs.
create function public.claim_photo_emails(p_photographer uuid, p_gallery uuid, p_limit integer, p_people uuid[] default null, p_again boolean default false)
returns table (id uuid, name text, email text, token text, previews text[])
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  return query
  with due as (
    select p.id from photo_people p
      join galleries g on g.id = p.gallery_id and g.is_active and (g.expires_at is null or g.expires_at > now())
     where p.gallery_id = p_gallery and p.photographer_id = p_photographer and p.email <> ''
       and (p_people is null or p.id = any (p_people)) and (p_again or p.sent_at is null)
       and (p.sending_at is null or p.sending_at < now() - interval '3 minutes')
       and exists (select 1 from photo_person_images x join gallery_images i on i.id = x.image_id where x.person_id = p.id and i.deleted_at is null)
     order by p.created_at, p.id limit greatest(0, least(p_limit, 50)) for update of p skip locked
  ), taken as (
    update photo_people q set sending_at = now(), send_error = null from due where q.id = due.id returning q.id, q.name, q.email, q.token
  )
  select t.id, t.name, t.email, t.token,
         array(select i.preview_r2_key from photo_person_images x join gallery_images i on i.id = x.image_id where x.person_id = t.id and i.deleted_at is null order by i.sort_order nulls last, i.id)
    from taken t;
end $$;

-- ── Hidden photos stay out of everything else ────────────────────────────
-- The live versions, each with one more condition. Two of them use tables that
-- only exist live, hence the switch.
set local check_function_bodies = off;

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
      where i.gallery_id = v_gallery.id and i.deleted_at is null and not i.hidden_from_others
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

CREATE OR REPLACE FUNCTION public.fv_download_blocked_keys(p_gallery_id uuid, p_keys text[])
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(array_agg(i.original_r2_key), '{}'::text[])
  from gallery_images i
  left join gallery_sets s on s.id = i.set_id
  where i.gallery_id = p_gallery_id
    and i.original_r2_key = any(p_keys)
    and (not i.allow_downloads or not coalesce(s.allow_downloads, true) or i.hidden_from_others);
$function$;

CREATE OR REPLACE FUNCTION public.get_microsite_gallery_keys(p_gallery_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  return (
    select coalesce(json_agg(i.preview_r2_key order by i.sort_order asc nulls last, i.id), '[]'::json)
      from gallery_images i
     where i.gallery_id = p_gallery_id
       and i.deleted_at is null
       and not i.hidden_from_others
       and not exists (select 1 from galleries g where g.id = p_gallery_id and g.is_locked)
       and exists (
         select 1 from microsites m
          where m.enabled = true
            and m.gallery_source_type = 'gallery'
            and m.gallery_source_gallery_id::text = p_gallery_id::text)
  );
end $function$;

CREATE OR REPLACE FUNCTION public.get_review_form_data(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_request testimonial_requests%ROWTYPE;
  v_session sessions%ROWTYPE;
  v_client clients%ROWTYPE;
  v_submission testimonial_submissions%ROWTYPE;
  v_gallery galleries%ROWTYPE;
  v_branding jsonb;
  v_images jsonb := '[]'::jsonb;
  v_default_name text;
  v_suggested_image_id uuid;
BEGIN
  IF p_token IS NULL OR trim(p_token) = '' THEN
    RETURN jsonb_build_object('type', 'not_found');
  END IF;

  SELECT * INTO v_request FROM testimonial_requests WHERE token = p_token;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('type', 'not_found');
  END IF;

  IF NOT photographer_has_premium_access(v_request.photographer_id) THEN
    RETURN jsonb_build_object('type', 'not_found');
  END IF;

  SELECT * INTO v_session FROM sessions WHERE id = v_request.session_id;
  SELECT * INTO v_client FROM clients WHERE id = v_request.client_id;

  SELECT CASE WHEN m.id IS NOT NULL THEN
    jsonb_build_object(
      'has_microsite', true,
      'studio_name', COALESCE(m.studio_name, p.business_name, p.display_name),
      'logo_r2_key', COALESCE(m.logo_r2_key, p.logo_r2_key),
      'logo_dark_r2_key', m.logo_dark_r2_key,
      'theme', m.theme,
      'accent_color', m.accent_color,
      'font_pairing', m.font_pairing,
      'custom_display_font', m.custom_display_font,
      'custom_body_font', m.custom_body_font,
      'radius', m.radius
    )
  ELSE
    jsonb_build_object(
      'has_microsite', false,
      'studio_name', COALESCE(p.business_name, p.display_name),
      'logo_r2_key', p.logo_r2_key
    )
  END INTO v_branding
  FROM photographers p
  LEFT JOIN microsites m ON m.photographer_id = p.id AND m.enabled = true
  WHERE p.id = v_request.photographer_id;

  -- Cover: the first of the session's galleries (session_galleries
  -- order) that has one.
  SELECT g.* INTO v_gallery
  FROM review_session_galleries(v_session.id) rg
  JOIN galleries g ON g.id = rg.gallery_id
  ORDER BY (g.cover_r2_key IS NULL), rg.ord
  LIMIT 1;

  SELECT * INTO v_submission FROM testimonial_submissions WHERE request_id = v_request.id;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'type', 'submitted',
      'quote', v_submission.quote,
      'name', v_submission.name,
      'submitted_at', v_submission.submitted_at,
      'client_first_name', v_client.first_name,
      'session_type', v_session.type,
      'cover_r2_key', v_gallery.cover_r2_key,
      'cover_focus_x', v_gallery.cover_focus_x,
      'cover_focus_y', v_gallery.cover_focus_y,
      -- Only while the image is still live in an active gallery -- the
      -- worker's review_token mode would 403 it otherwise.
      'photo_r2_key', CASE WHEN EXISTS (
          SELECT 1 FROM gallery_images gi
          JOIN review_session_galleries(v_session.id) rg ON rg.gallery_id = gi.gallery_id
          WHERE gi.deleted_at IS NULL
            AND gi.preview_r2_key = v_submission.photo_r2_key
        ) THEN v_submission.photo_r2_key END,
      'branding', v_branding
    );
  END IF;

  -- Photos from every linked gallery, in gallery order, then each
  -- gallery's own image order.
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', gi.id, 'preview_r2_key', gi.preview_r2_key)
                            ORDER BY rg.ord, gi.sort_order NULLS LAST, gi.uploaded_at), '[]'::jsonb)
    INTO v_images
  FROM review_session_galleries(v_session.id) rg
  JOIN gallery_images gi ON gi.gallery_id = rg.gallery_id
  WHERE gi.deleted_at IS NULL
    AND NOT gi.hidden_from_others
    AND gi.preview_r2_key IS NOT NULL;

  v_default_name := COALESCE(
    v_request.display_name,
    NULLIF(trim(COALESCE(v_client.first_name, '') ||
      CASE WHEN COALESCE(v_client.last_name, '') <> '' THEN ' ' || left(v_client.last_name, 1) || '.' ELSE '' END), '')
  );

  -- The photographer's suggested photo, if it's still a live image in
  -- one of the session's galleries -- the page pre-selects it.
  IF v_request.suggested_photo_key IS NOT NULL THEN
    SELECT gi.id INTO v_suggested_image_id
    FROM gallery_images gi
    JOIN review_session_galleries(v_session.id) rg ON rg.gallery_id = gi.gallery_id
    WHERE gi.deleted_at IS NULL AND NOT gi.hidden_from_others AND gi.preview_r2_key = v_request.suggested_photo_key
    LIMIT 1;
  END IF;

  RETURN jsonb_build_object(
    'type', 'found',
    'suggested_image_id', v_suggested_image_id,
    'session_name', v_session.name,
    'session_type', v_session.type,
    'client_first_name', v_client.first_name,
    'default_name', v_default_name,
    'cover_r2_key', v_gallery.cover_r2_key,
    'cover_focus_x', v_gallery.cover_focus_x,
    'cover_focus_y', v_gallery.cover_focus_y,
    'images', v_images,
    'branding', v_branding
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.review_image_access(p_token text, p_key text)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT r.photographer_id
  FROM testimonial_requests r
  WHERE r.token = p_token
    AND photographer_has_premium_access(r.photographer_id)
    AND EXISTS (
      SELECT 1
      FROM review_session_galleries(r.session_id) rg
      JOIN galleries g ON g.id = rg.gallery_id
      WHERE (g.cover_r2_key = p_key
             AND NOT EXISTS (SELECT 1 FROM gallery_images h WHERE h.gallery_id = g.id AND h.preview_r2_key = p_key AND h.hidden_from_others))
         OR EXISTS (
           SELECT 1 FROM gallery_images gi
           WHERE gi.gallery_id = g.id
             AND gi.deleted_at IS NULL
             AND NOT gi.hidden_from_others
             AND gi.preview_r2_key = p_key
         )
    )
  LIMIT 1;
$function$;

revoke all on function public.fv_refresh_hidden(uuid[]), public.fv_gallery_image_hide_new(), public.fv_own_delivery(uuid), public.sync_photo_delivery(uuid),
  public.start_photo_delivery(uuid, uuid, timestamptz, timestamptz), public.stop_photo_delivery(uuid), public.set_photo_people(uuid, uuid[], uuid[], boolean),
  public.get_person_photos(text, boolean), public.person_photo_access(text, text, boolean, text), public.hidden_photo_keys(uuid, text[]),
  public.claim_photo_emails(uuid, uuid, integer, uuid[], boolean) from public, anon, authenticated;
grant execute on function public.sync_photo_delivery(uuid), public.start_photo_delivery(uuid, uuid, timestamptz, timestamptz), public.stop_photo_delivery(uuid),
  public.set_photo_people(uuid, uuid[], uuid[], boolean) to authenticated, service_role;
grant execute on function public.get_person_photos(text, boolean) to anon, authenticated, service_role;
grant execute on function public.person_photo_access(text, text, boolean, text), public.hidden_photo_keys(uuid, text[]),
  public.claim_photo_emails(uuid, uuid, integer, uuid[], boolean) to service_role;

commit;

-- ── Rollback ─────────────────────────────────────────────────────────────
-- Put back get_client_gallery_content and fv_download_blocked_keys (145),
-- get_microsite_gallery_keys (179), get_review_form_data and review_image_access
-- (without the hidden_from_others lines), then:
-- drop trigger gallery_images_hide_new on public.gallery_images;
-- drop function public.claim_photo_emails(uuid, uuid, integer, uuid[], boolean), public.hidden_photo_keys(uuid, text[]), public.person_photo_access(text, text, boolean, text),
--   public.get_person_photos(text, boolean), public.set_photo_people(uuid, uuid[], uuid[], boolean), public.stop_photo_delivery(uuid),
--   public.start_photo_delivery(uuid, uuid, timestamptz, timestamptz), public.sync_photo_delivery(uuid), public.fv_own_delivery(uuid), public.fv_gallery_image_hide_new(), public.fv_refresh_hidden(uuid[]);
-- drop table public.photo_person_images, public.photo_people, public.photo_deliveries;
-- alter table public.gallery_images drop column taken, drop column camera, drop column hidden_from_others, drop column for_everyone, drop column people_by_hand;
