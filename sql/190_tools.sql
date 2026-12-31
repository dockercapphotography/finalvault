-- 190_tools.sql
-- Tools section: collages (and later price sheets and ads) are saved to the
-- account instead of the browser they were made in.
--
--   1. tool_projects -- one row per saved project or saved layout.
--        tool         which tool made it ('collage'; others later)
--        kind         'project', or 'layout' (a saved layout with no photos)
--        content      what the tool needs to open it again. For a collage:
--                     { state, photos, ... }. Gallery photos are stored as
--                     ids only; photos uploaded straight into a collage carry
--                     the name of their file in R2
--                     (photographers/<id>/tools/original/<photo id>.<ext>).
--        thumb        small JPEG as a data: address, for the Tools page
--        uses_locked  it holds photos from a locked gallery. Such a project
--                     is saved without a thumb, so nothing from a locked
--                     gallery shows on the Tools page.
--        revision     goes up by 1 with every save. The app saves "where
--                     revision = the one I opened", so a second device can't
--                     silently overwrite newer work.
--   2. The phone's bottom bar may hold the new Tools page (key 'tools').
--
-- Photographers read and write only their own rows, directly (RLS). Nothing
-- is readable signed out. Deleting an account removes the rows (cascade) and
-- its files (everything under photographers/<id>/).
--
-- Storage check: not changed. It only ever looks at gallery files and folder
-- covers, so it never lists the files above.
--
-- Run after: 189_trigger_function_not_callable.sql, BEFORE the app update.

begin;

create table public.tool_projects (
  id uuid primary key default gen_random_uuid(),
  photographer_id uuid not null default auth.uid() references public.photographers(id) on delete cascade,
  tool text not null,
  kind text not null default 'project',
  name text not null,
  content jsonb not null default '{}'::jsonb,
  thumb text,
  uses_locked boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tool_projects_tool_check check (tool ~ '^[a-z][a-z_]{1,29}$'),
  constraint tool_projects_kind_check check (kind in ('project', 'layout')),
  constraint tool_projects_name_check check (char_length(name) between 1 and 60),
  constraint tool_projects_content_check check (jsonb_typeof(content) = 'object' and octet_length(content::text) <= 500000),
  constraint tool_projects_thumb_check check (thumb is null or (thumb like 'data:image/jpeg;base64,%' and char_length(thumb) <= 150000)),
  constraint tool_projects_locked_check check (not (uses_locked and thumb is not null))
);

create index tool_projects_list on public.tool_projects (photographer_id, tool, kind, updated_at desc);

-- One saved layout per name.
create unique index tool_projects_layout_name on public.tool_projects (photographer_id, tool, name) where kind = 'layout';

create function public.fv_tool_project_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.created_at := old.created_at;
  return new;
end $$;
revoke all on function public.fv_tool_project_touch() from public, anon, authenticated;

create trigger tool_projects_touch before update on public.tool_projects
  for each row execute function public.fv_tool_project_touch();

alter table public.tool_projects enable row level security;

create policy "Photographers manage own tool projects" on public.tool_projects
  for all to authenticated
  using ((select auth.uid()) = photographer_id)
  with check ((select auth.uid()) = photographer_id);

revoke all on public.tool_projects from public, anon;
grant select, insert, update, delete on public.tool_projects to authenticated;
grant all on public.tool_projects to service_role;

-- 2. Same rule as before (158) with one more page.
alter table public.photographers
  drop constraint if exists photographers_mobile_nav_items_check;

alter table public.photographers
  add constraint photographers_mobile_nav_items_check check (
    mobile_nav_items is null
    or (
      cardinality(mobile_nav_items) between 1 and 4
      and mobile_nav_items <@ array['galleries', 'clients', 'sessions', 'messages', 'poses', 'financials', 'tools', 'bookmarked', 'account']::text[]
      and array_position(mobile_nav_items, null) is null
    )
  );

commit;

-- ── Rollback ─────────────────────────────────────────────────────────────
-- This deletes every saved collage.
--   drop table public.tool_projects;
--   drop function public.fv_tool_project_touch();
--   update public.photographers set mobile_nav_items = array_remove(mobile_nav_items, 'tools')
--    where 'tools' = any(mobile_nav_items);
--   update public.photographers set mobile_nav_items = null where mobile_nav_items = '{}';
-- then re-run the constraint from 158_mobile_nav_messages.sql.
