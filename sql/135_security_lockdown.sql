-- 135_security_lockdown.sql
-- Security sweep, Dec 14 2026 (security check JSON from the live database).
--
-- Fixes, most serious first:
--   1. delete_folder_tree() and get_folder_tree_counts() never checked who
--      owned the folder, and anyone (even signed out) could call them: one
--      call with a folder id deleted another photographer's folders and
--      every gallery in them. Both now require the caller to own the folder,
--      and signed-out visitors can't call them.
--   2. Gallery passwords and download PINs could be read or guessed:
--      get_gallery_password_hash / get_gallery_pin_hash (unused since 097)
--      handed out the stored hash for any gallery id, and the password / PIN
--      checks had no limit on wrong guesses. The hash functions are closed;
--      gallery_password_matches, gallery_download_pin_matches and
--      get_client_gallery_content now allow 20 wrong tries per gallery per
--      15 minutes (gallery_access_failures), then refuse until it passes.
--   3. Questionnaire submissions: the submit form inserted straight into
--      session_submissions under a "with check (true)" policy, so anyone
--      could add a submission to any session id with any field values.
--      New submit_session_form(token, submission) checks the form link's
--      token and only takes the form's own fields. The old policy and anon
--      INSERT are removed by 136 once this release's app is live (removing
--      them now would break the submit form on the current site).
--   4. Supabase's old default grants gave signed-out visitors (anon) every
--      privilege on ~50 tables, signed-in users TRUNCATE / TRIGGER /
--      REFERENCES on all of them, and EXECUTE on every new function. Row
--      level security blocked most row access, but none of it should exist.
--      All anon table, view and sequence privileges are removed except the
--      few columns the public pages read directly (galleries id/owner,
--      photographers' public profile columns) and the temporary submission
--      insert; TRUNCATE / TRIGGER / REFERENCES are removed from signed-in
--      users; and the defaults are changed so new tables and functions are
--      closed until granted on purpose.
--   5. Internal functions are no longer callable from outside: every
--      trigger function, flush_activity_batches, viewer_open_shot_list_id,
--      verify_gallery_password. Photographer-only functions (folders,
--      booking moves, session status, portal password, ...) are closed to
--      signed-out visitors; each already checks ownership (checked Dec 14).
--      get_gallery_photographer_email now only answers the gallery's owner
--      (its one use is the photographer previewing their own gallery).
--
-- Run after: 134_shot_list_avatars.sql. Then, AFTER the v1.7.0 app is live:
-- 136_close_session_submission_insert.sql.

begin;

-- ── 1. Folder functions: owner only ─────────────────────────────────────
-- Bodies as live on Dec 14, plus the ownership check.
create or replace function public.delete_folder_tree(root_folder_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  folder_ids uuid[];
  gallery_count int;
  folder_count int;
begin
  if auth.uid() is null or not exists (
    select 1 from gallery_folders where id = root_folder_id and photographer_id = auth.uid()
  ) then
    raise exception 'Folder not found' using errcode = 'insufficient_privilege';
  end if;

  select array(
    select id from gallery_folders
    where path <@ (select path from gallery_folders where id = root_folder_id)
      and photographer_id = auth.uid()
  ) into folder_ids;

  select count(*) into gallery_count
  from galleries
  where folder_id = any(folder_ids) and photographer_id = auth.uid();

  folder_count := array_length(folder_ids, 1) - 1;

  delete from galleries where folder_id = any(folder_ids) and photographer_id = auth.uid();

  delete from gallery_folders
  where path <@ (select path from gallery_folders where id = root_folder_id)
    and photographer_id = auth.uid();

  return jsonb_build_object(
    'deleted_galleries', gallery_count,
    'deleted_folders', folder_count + 1
  );
end $$;

create or replace function public.get_folder_tree_counts(root_folder_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  folder_ids uuid[];
  subfolder_count int;
  gallery_count int;
begin
  if auth.uid() is null or not exists (
    select 1 from gallery_folders where id = root_folder_id and photographer_id = auth.uid()
  ) then
    raise exception 'Folder not found' using errcode = 'insufficient_privilege';
  end if;

  select array(
    select id from gallery_folders
    where path <@ (select path from gallery_folders where id = root_folder_id)
      and id != root_folder_id
  ) into folder_ids;

  subfolder_count := coalesce(array_length(folder_ids, 1), 0);

  select count(*) into gallery_count
  from galleries
  where folder_id in (
    select id from gallery_folders
    where path <@ (select path from gallery_folders where id = root_folder_id)
  );

  return jsonb_build_object('subfolder_count', subfolder_count, 'gallery_count', gallery_count);
end $$;

-- ── 2. Gallery password / PIN guesses ───────────────────────────────────
-- One row per wrong guess, kept a day. Nobody reads it but these functions.
do $$
begin
  if to_regclass('public.galleries') is not null then
    execute $t$
      create table if not exists public.gallery_access_failures (
        gallery_id uuid not null references public.galleries(id) on delete cascade,
        kind text not null check (kind in ('password', 'pin')),
        created_at timestamptz not null default now()
      )$t$;
    execute 'create index if not exists gallery_access_failures_recent on public.gallery_access_failures (gallery_id, kind, created_at desc)';
    execute 'alter table public.gallery_access_failures enable row level security';
    execute 'revoke all on public.gallery_access_failures from public, anon, authenticated';
    execute 'grant select, insert, delete on public.gallery_access_failures to service_role';
  end if;
end $$;

-- 20 wrong guesses per gallery per 15 minutes.
create or replace function public.fv_gallery_guesses_left(p_gallery_id uuid, p_kind text)
returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  return (select count(*) from gallery_access_failures
           where gallery_id = p_gallery_id and kind = p_kind
             and created_at > now() - interval '15 minutes') < 20;
end $$;

create or replace function public.fv_gallery_guess_failed(p_gallery_id uuid, p_kind text)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into gallery_access_failures (gallery_id, kind) values (p_gallery_id, p_kind);
  delete from gallery_access_failures
   where gallery_id = p_gallery_id and created_at < now() - interval '1 day';
end $$;

revoke all on function public.fv_gallery_guesses_left(uuid, text) from public, anon, authenticated;
revoke all on function public.fv_gallery_guess_failed(uuid, text) from public, anon, authenticated;

-- Same answers as 097, plus the limit. Too many wrong guesses raises
-- "Too many attempts..." (the pages show it) instead of checking.
create or replace function public.gallery_password_matches(p_gallery_id uuid, p_password text)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare
  v_plain text;
begin
  select plain_password into v_plain from galleries
   where id = p_gallery_id and is_active = true and (expires_at is null or expires_at > now());
  if not found or v_plain is null then return false; end if;
  if not fv_gallery_guesses_left(p_gallery_id, 'password') then
    raise exception 'Too many attempts. Please wait a few minutes and try again.';
  end if;
  if v_plain = p_password then return true; end if;
  perform fv_gallery_guess_failed(p_gallery_id, 'password');
  return false;
end $$;

create or replace function public.gallery_download_pin_matches(p_gallery_id uuid, p_pin text)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare
  v_plain text;
begin
  select plain_download_pin into v_plain from galleries
   where id = p_gallery_id and is_active = true and (expires_at is null or expires_at > now());
  if not found or v_plain is null then return false; end if;
  if not fv_gallery_guesses_left(p_gallery_id, 'pin') then
    raise exception 'Too many attempts. Please wait a few minutes and try again.';
  end if;
  if v_plain = p_pin then return true; end if;
  perform fv_gallery_guess_failed(p_gallery_id, 'pin');
  return false;
end $$;

-- get_client_gallery_content (103) checks the password too, so it shares the
-- limit. Stop if the live function isn't 103's (whitespace ignored).
do $$
declare
  v_src text;
begin
  select prosrc into v_src from pg_proc
   where oid = to_regprocedure('public.get_client_gallery_content(text, text)');
  if v_src is not null and md5(regexp_replace(v_src, '\s+', '', 'g')) <> '02301932d2dbbbaa4abe63adf65ab675' then
    raise exception 'get_client_gallery_content is not the version from 103 -- stop and send its current code';
  end if;
end $$;

create or replace function public.get_client_gallery_content(p_token text, p_password text default null)
returns json language plpgsql volatile security definer set search_path = public as $$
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
               'watermarks', case when w.id is null then null else json_build_object(
                 'r2_key', w.r2_key, 'opacity', w.opacity, 'position', w.position, 'scale', w.scale) end
             ) order by i.sort_order asc nulls last, i.id)
      from gallery_images i
      left join watermarks w on w.id = i.watermark_id
      where i.gallery_id = v_gallery.id and i.deleted_at is null
    ), '[]'::json),
    'sets', coalesce((
      select json_agg(json_build_object('id', s.id, 'name', s.name, 'sort_order', s.sort_order)
                      order by s.sort_order asc, s.id)
      from gallery_sets s
      where s.gallery_id = v_gallery.id
    ), '[]'::json)
  );
end $$;

grant execute on function public.gallery_password_matches(uuid, text) to anon, authenticated, service_role;
grant execute on function public.gallery_download_pin_matches(uuid, text) to anon, authenticated, service_role;
grant execute on function public.get_client_gallery_content(text, text) to anon, authenticated, service_role;

-- Only the gallery's owner (preview mode) gets their account email.
create or replace function public.get_gallery_photographer_email(p_gallery_id uuid)
returns text language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then return null; end if;
  return (select au.email from galleries g join auth.users au on au.id = g.photographer_id
           where g.id = p_gallery_id and g.is_active = true and g.photographer_id = auth.uid());
end $$;

-- ── 3. Questionnaire submissions through the form's token ───────────────
-- Takes only the form's own fields; the session comes from the token, the
-- times from the server. A questionnaire must be one of this photographer's.
create or replace function public.submit_session_form(p_token text, p_submission jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_session_id uuid;
  v_photographer_id uuid;
  v_questionnaire_id uuid := nullif(p_submission ->> 'questionnaire_id', '')::uuid;
  v_agreed boolean := coalesce((p_submission ->> 'agreed_to_terms')::boolean, false);
  v_id uuid;
begin
  if p_token is null or length(p_token) > 200 then
    raise exception 'This form link is not valid.';
  end if;
  if pg_column_size(p_submission) > 262144 then
    raise exception 'This submission is too large.';
  end if;

  select id, photographer_id into v_session_id, v_photographer_id from sessions where submit_token = p_token;
  if v_session_id is null then
    raise exception 'This form link is not valid.';
  end if;

  if v_questionnaire_id is not null and not exists (
    select 1 from questionnaire_templates where id = v_questionnaire_id and photographer_id = v_photographer_id
  ) then
    raise exception 'This form link is not valid.';
  end if;

  insert into session_submissions (session_id, email, credit_handle, questions, answers,
                                   agreed_to_terms, agreed_at, submitted_at, questionnaire_id)
  select v_session_id, left(btrim(r.email), 254), left(nullif(btrim(r.credit_handle), ''), 200),
         r.questions, r.answers, v_agreed, case when v_agreed then now() end, now(), v_questionnaire_id
  from jsonb_populate_record(null::session_submissions, jsonb_build_object(
         'email', p_submission -> 'email',
         'credit_handle', p_submission -> 'credit_handle',
         'questions', p_submission -> 'questions',
         'answers', p_submission -> 'answers')) r
  returning id into v_id;
  return v_id;
end $$;

revoke all on function public.submit_session_form(text, jsonb) from public;
grant execute on function public.submit_session_form(text, jsonb) to anon, authenticated, service_role;

-- ── 4. Grants on tables, views and sequences ────────────────────────────
do $$
declare
  r record;
begin
  for r in
    select c.oid::regclass as rel, c.relkind
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
  loop
    execute format('revoke all on %s from anon', r.rel);
    if r.relkind in ('r', 'p', 'f') then
      execute format('revoke truncate, trigger, references on %s from authenticated', r.rel);
    end if;
  end loop;
  for r in
    select c.oid::regclass as rel
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'S'
  loop
    execute format('revoke all on sequence %s from anon', r.rel);
  end loop;
end $$;

-- What the public pages still read or write directly (Oct audit, sql/098):
-- the gallery's id and owner (used while photographer policies "to public"
-- are evaluated), the photographer's public profile, and -- until 136 runs
-- after this release -- the old submit form's insert.
do $$
begin
  if to_regclass('public.galleries') is not null then
    execute 'grant select (id, photographer_id) on public.galleries to anon';
  end if;
  execute 'grant select (id, display_name, business_name, logo_r2_key, avatar_r2_key) on public.photographers to anon';
  if to_regclass('public.session_submissions') is not null then
    execute 'grant insert on public.session_submissions to anon';
  end if;
end $$;

-- ── 5. Functions ────────────────────────────────────────────────────────
-- Trigger functions: fire as before, never callable directly.
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as fn
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prorettype = 'trigger'::regtype
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.fn);
  end loop;
end $$;

do $$
declare
  v_sig text;
begin
  -- Internal: the database, the worker and Edge Functions (service role) only.
  foreach v_sig in array array[
    'public.flush_activity_batches()',
    'public.viewer_open_shot_list_id(uuid)',
    'public.get_gallery_password_hash(uuid)',
    'public.get_gallery_pin_hash(uuid)',
    'public.verify_gallery_password(text, text)'
  ] loop
    if to_regprocedure(v_sig) is not null then
      execute format('revoke execute on function %s from public, anon, authenticated', v_sig);
      execute format('grant execute on function %s to service_role', v_sig);
    end if;
  end loop;

  -- Signed-in photographers only (each checks ownership itself).
  foreach v_sig in array array[
    'public.delete_folder_tree(uuid)',
    'public.get_folder_tree_counts(uuid)',
    'public.move_folder_tree(uuid, uuid)',
    'public.move_signup_slot_booking(uuid, uuid, boolean)',
    'public.update_signup_slot_time(uuid, timestamptz, timestamptz, boolean)',
    'public.update_session_status(uuid, text)',
    'public.get_signup_page_delete_impact(uuid)',
    'public.set_client_portal_password(uuid, text)',
    'public.get_gallery_photographer_email(uuid)',
    'public.hash_gallery_password(text)',
    'public.photographer_has_premium_access(uuid)'
  ] loop
    if to_regprocedure(v_sig) is not null then
      execute format('revoke execute on function %s from public, anon', v_sig);
      execute format('grant execute on function %s to authenticated, service_role', v_sig);
    end if;
  end loop;
end $$;

-- ── 6. Defaults for anything created from now on ────────────────────────
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public revoke execute on functions from anon;
-- Postgres gives every new function to PUBLIC (everyone, anon included)
-- unless the *global* default says otherwise; a per-schema default can only
-- add. Signed-in users and the service role keep their own per-schema
-- defaults, so new functions stay usable by the app until granted to anon.
alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres in schema public grant execute on functions to authenticated, service_role;
alter default privileges for role postgres in schema public revoke truncate, trigger, references on tables from authenticated;
-- Objects Supabase itself creates (owner supabase_admin), where allowed.
do $$
begin
  execute 'alter default privileges for role supabase_admin in schema public revoke all on tables from anon';
  execute 'alter default privileges for role supabase_admin in schema public revoke all on sequences from anon';
  execute 'alter default privileges for role supabase_admin in schema public revoke execute on functions from anon';
  execute 'alter default privileges for role supabase_admin revoke execute on functions from public';
exception when insufficient_privilege or undefined_object then
  raise notice 'supabase_admin defaults left as they are (%)', sqlerrm;
end $$;

commit;

-- ── Verify (paste the JSON back) ─────────────────────────────────────────
-- select json_build_object(
--   'anon_tables_left', (select json_agg(distinct table_name order by table_name) from information_schema.role_table_grants
--                         where table_schema = 'public' and grantee = 'anon'),
--   'anon_columns_left', (select json_agg(distinct table_name || '.' || column_name) from information_schema.column_privileges
--                          where table_schema = 'public' and grantee = 'anon'),
--   'authenticated_truncate_left', (select count(*) from information_schema.role_table_grants
--                                    where table_schema = 'public' and grantee = 'authenticated' and privilege_type in ('TRUNCATE', 'TRIGGER', 'REFERENCES')),
--   'anon_can_delete_folders', has_function_privilege('anon', 'public.delete_folder_tree(uuid)', 'execute'),
--   'delete_folder_checks_owner', position('photographer_id = auth.uid()' in (select prosrc from pg_proc where oid = 'public.delete_folder_tree(uuid)'::regprocedure)) > 0,
--   'anon_can_read_pin_hash', has_function_privilege('anon', 'public.get_gallery_pin_hash(uuid)', 'execute'),
--   'guess_limit_table', to_regclass('public.gallery_access_failures') is not null,
--   'submit_rpc', has_function_privilege('anon', 'public.submit_session_form(text, jsonb)', 'execute'),
--   'anon_trigger_functions', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--                               where n.nspname = 'public' and p.prorettype = 'trigger'::regtype and has_function_privilege('anon', p.oid, 'execute')),
--   'default_anon', (select json_agg(pg_get_userbyid(defaclrole) || ':' || defaclobjtype::text) from pg_default_acl d
--                     where d.defaclnamespace = 'public'::regnamespace and d.defaclacl::text like '%anon=%')
-- ) as result;

-- ── Rollback ─────────────────────────────────────────────────────────────
-- Grants can be put back with "grant ... to anon" per table; the function
-- bodies above are the Dec 14 live versions plus checks (re-run 097 / 103
-- for the old password functions). Don't roll back the folder fix.
