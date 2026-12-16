-- 140_shot_list_emails.sql
-- v1.7.0 step 8: emailing the shot list to clients (Dec 16).
--
--   1. shot_list_email_templates   the photographer's own templates (Account →
--                                  Templates), one of them the default; same
--                                  shape and rules as review_request_templates
--   2. set_default_shot_list_email_template(id)   switch the default (NULL clears)
--   3. shot_list_email_log         one row per address emailed, written only by
--                                  the send-shot-list-email Edge Function (service
--                                  role); the photographer can read their own
--
-- The email itself is sent by the Edge Function, which checks the list is the
-- signed-in photographer's and its link is on, then adds an "Open the shot
-- list" button and, when the list needs one, the access code.
--
-- Safe to run more than once. Run after: 139_shot_list_realtime.sql.

-- ── 1. templates ──────────────────────────────────────────────────────
create table if not exists shot_list_email_templates (
  id uuid primary key default gen_random_uuid(),
  photographer_id uuid not null references photographers(id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  subject text not null check (length(btrim(subject)) > 0),
  body text not null default '',
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists shot_list_email_templates_photographer_idx
  on shot_list_email_templates (photographer_id);
create unique index if not exists shot_list_email_templates_one_default
  on shot_list_email_templates (photographer_id) where is_default;

alter table shot_list_email_templates enable row level security;
drop policy if exists "Photographers manage own shot list email templates" on shot_list_email_templates;
create policy "Photographers manage own shot list email templates"
  on shot_list_email_templates for all to authenticated
  using (photographer_id = auth.uid())
  with check (photographer_id = auth.uid());

revoke all on shot_list_email_templates from anon, authenticated;
grant select, insert, update, delete on shot_list_email_templates to authenticated;
grant all on shot_list_email_templates to service_role;

-- ── 2. set the default ────────────────────────────────────────────────
-- Clears the old default first, so the partial unique index never sees two.
create or replace function public.set_default_shot_list_email_template(p_template_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = 'insufficient_privilege';
  end if;

  if p_template_id is not null and not exists (
    select 1 from shot_list_email_templates where id = p_template_id and photographer_id = auth.uid()
  ) then
    raise exception 'Template not found';
  end if;

  update shot_list_email_templates
     set is_default = false
   where photographer_id = auth.uid()
     and is_default
     and id is distinct from p_template_id;

  if p_template_id is not null then
    update shot_list_email_templates
       set is_default = true
     where id = p_template_id;
  end if;
end $$;

revoke all on function public.set_default_shot_list_email_template(uuid) from public, anon;
grant execute on function public.set_default_shot_list_email_template(uuid) to authenticated;

-- ── 3. send log ───────────────────────────────────────────────────────
create table if not exists shot_list_email_log (
  id uuid primary key default gen_random_uuid(),
  shot_list_id uuid not null references session_shot_lists(id) on delete cascade,
  photographer_id uuid not null references photographers(id) on delete cascade,
  sent_to text not null,
  subject text not null,
  resend_id text,
  sent_at timestamptz not null default now()
);

create index if not exists shot_list_email_log_list_idx
  on shot_list_email_log (shot_list_id, sent_at desc);

alter table shot_list_email_log enable row level security;
drop policy if exists "Photographers read own shot list email log" on shot_list_email_log;
create policy "Photographers read own shot list email log"
  on shot_list_email_log for select to authenticated
  using (photographer_id = auth.uid());

revoke all on shot_list_email_log from anon, authenticated;
grant select on shot_list_email_log to authenticated;
grant all on shot_list_email_log to service_role;

-- Verify (run separately):
-- select json_build_object(
--   'tables', (select json_agg(c.relname order by c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
--              where n.nspname = 'public' and c.relname in ('shot_list_email_templates', 'shot_list_email_log') and c.relrowsecurity),
--   'grants', (select json_agg(table_name || ' ' || grantee || ' ' || privilege_type order by 1) from information_schema.role_table_grants
--              where table_schema = 'public' and table_name in ('shot_list_email_templates', 'shot_list_email_log') and grantee in ('anon', 'authenticated')),
--   'function', (select json_build_object('security_definer', prosecdef, 'anon', has_function_privilege('anon', oid, 'execute'), 'authenticated', has_function_privilege('authenticated', oid, 'execute'))
--                from pg_proc where proname = 'set_default_shot_list_email_template')
-- ) as result;

-- Rollback:
-- drop function if exists public.set_default_shot_list_email_template(uuid);
-- drop table if exists shot_list_email_log;
-- drop table if exists shot_list_email_templates;
