-- 137: follow-up to 135, from its Dec 15 verify run.
--
-- 1. 135 removed TRUNCATE / TRIGGER / REFERENCES from signed-in users on
--    tables only; five views still had them (gallery_activity_feed,
--    invoice_schedule_status, invoice_template_items_resolved,
--    invoice_totals, session_invoice_status).
-- 2. Several migrations meant signed-in users to have fewer rights than the
--    live default gave them, but only revoked from public and anon, so the
--    default's INSERT / UPDATE / DELETE for authenticated stayed:
--      024 photographer_domains          select only
--      032/108/112 the five views above  select only
--      118 invoice_email_log             select only
--      122 ai_usage_log                  select only
--      123 shot_list_viewers, shot_list_favorites   select, delete
--      123 shot_list_comments            select, insert, update
--    Row security already blocked these writes (and the views use
--    security_invoker and can't be written through), so nothing was open;
--    this makes the grants match what each migration says.
--
-- Safe to run more than once. Run the whole file in the Supabase SQL editor.

begin;

do $$
declare
  r record;
begin
  -- 1. Views and materialized views: no TRUNCATE / TRIGGER / REFERENCES.
  for r in
    select c.oid::regclass as rel
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('v', 'm')
  loop
    execute format('revoke truncate, trigger, references on %s from authenticated', r.rel);
  end loop;

  -- 2. Read-only objects.
  for r in
    select x.name from unnest(array[
      'photographer_domains', 'gallery_activity_feed', 'invoice_schedule_status',
      'invoice_template_items_resolved', 'invoice_totals', 'session_invoice_status',
      'invoice_email_log', 'ai_usage_log']) as x(name)
    where to_regclass('public.' || x.name) is not null
  loop
    execute format('revoke insert, update, delete on public.%I from authenticated', r.name);
  end loop;

  -- Shot list visitors' rows are written through the visitor functions.
  for r in
    select x.name from unnest(array['shot_list_viewers', 'shot_list_favorites']) as x(name)
    where to_regclass('public.' || x.name) is not null
  loop
    execute format('revoke insert, update on public.%I from authenticated', r.name);
  end loop;
  if to_regclass('public.shot_list_comments') is not null then
    -- Comments are hidden (deleted_at), never deleted, by the photographer.
    execute 'revoke delete on public.shot_list_comments from authenticated';
  end if;
end $$;

commit;

-- ── Verify (paste the JSON back) ─────────────────────────────────────────
-- select json_build_object(
--   'authenticated_truncate_left', (select count(*) from information_schema.role_table_grants
--       where table_schema = 'public' and grantee = 'authenticated' and privilege_type in ('TRUNCATE', 'TRIGGER', 'REFERENCES')),
--   'read_only_writes_left', (select json_agg(table_name || ':' || privilege_type order by table_name, privilege_type)
--       from information_schema.role_table_grants
--       where table_schema = 'public' and grantee = 'authenticated'
--         and ((table_name in ('photographer_domains', 'gallery_activity_feed', 'invoice_schedule_status',
--                              'invoice_template_items_resolved', 'invoice_totals', 'session_invoice_status',
--                              'invoice_email_log', 'ai_usage_log')
--               and privilege_type in ('INSERT', 'UPDATE', 'DELETE'))
--           or (table_name in ('shot_list_viewers', 'shot_list_favorites') and privilege_type in ('INSERT', 'UPDATE'))
--           or (table_name = 'shot_list_comments' and privilege_type = 'DELETE'))),
--   'supabase_admin_functions_outside_extensions', (select count(*)
--       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--       where n.nspname = 'public' and pg_get_userbyid(p.proowner) = 'supabase_admin'
--         and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass
--                          and d.objid = p.oid and d.deptype = 'e')),
--   'extensions_in_public', (select json_agg(e.extname order by e.extname)
--       from pg_extension e where e.extnamespace = 'public'::regnamespace)
-- ) as result;

-- ── Rollback ─────────────────────────────────────────────────────────────
-- Not needed: these grants were never used by the app (it writes those rows
-- through functions or the service role).
