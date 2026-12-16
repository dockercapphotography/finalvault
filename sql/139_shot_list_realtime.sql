-- 139_shot_list_realtime.sql
-- v1.7.0: live updates on the Session page's Shot List card (Dec 15).
--
-- Adds shot_list_comments, shot_list_favorites and shot_list_items to the
-- supabase_realtime publication, so the card hears about clients' comments,
-- favorites and photos without a refresh. Realtime applies each table's row
-- security, so a photographer only receives their own lists' rows; clients
-- (signed out) have no access to these tables and keep using
-- get_shot_list_by_token every few seconds instead.
--
-- Safe to run more than once. Run after: 138_shot_list_access_code.sql.

do $$
declare
  t text;
begin
  foreach t in array array['shot_list_comments', 'shot_list_favorites', 'shot_list_items'] loop
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- Rollback:
-- alter publication supabase_realtime drop table public.shot_list_comments, public.shot_list_favorites, public.shot_list_items;
