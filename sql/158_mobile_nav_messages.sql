-- 158_mobile_nav_messages.sql
-- v1.7.2 Messages: allow the Messages page on the customizable mobile bar.
--
-- photographers.mobile_nav_items (113, 127) only accepts known page keys.
-- Messages adds a new page, key 'messages'. Without this, picking it in
-- More -> Customize would fail to save. Same rule otherwise: 1-4 known
-- keys, no nulls, or null for the default bar.
--
-- Run after: 157_messages_core.sql

begin;

alter table public.photographers
  drop constraint if exists photographers_mobile_nav_items_check;

alter table public.photographers
  add constraint photographers_mobile_nav_items_check check (
    mobile_nav_items is null
    or (
      cardinality(mobile_nav_items) between 1 and 4
      and mobile_nav_items <@ array['galleries', 'clients', 'sessions', 'messages', 'poses', 'financials', 'bookmarked', 'account']::text[]
      and array_position(mobile_nav_items, null) is null
    )
  );

commit;

-- ── Rollback ─────────────────────────────────────────────────────────────
-- First move anyone who picked it off it:
--   update public.photographers set mobile_nav_items = array_remove(mobile_nav_items, 'messages')
--    where 'messages' = any(mobile_nav_items);
--   update public.photographers set mobile_nav_items = null where mobile_nav_items = '{}';
-- then re-run the constraint from 127_mobile_nav_poses.sql.
