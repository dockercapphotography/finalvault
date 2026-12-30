-- 163: shot list comments in the Messages inbox (v1.7.2).
--
-- Shot list comments stay in their own tables. The inbox shows them through
-- an adapter: one row per shot list that has comments, with the latest
-- comment, who it is with, and how many client comments you have not read.
--
--   1. session_shot_lists.photographer_comments_read_at: the read marker.
--      Existing lists count as read (done once, when the column is added).
--   2. photographer_shot_list_threads(): the inbox rows for the signed-in
--      studio (hidden comments left out).
--   3. photographer_shot_list_unread_count(): the unread total for the badge.
--   4. photographer_mark_shot_list_read(list): clears one list.
--   5. A content-free Realtime ping (sql/161) when a comment is added, hidden
--      or unhidden, so an open inbox updates without waiting.
--
-- Nothing here changes how shot list comments are written or read on the
-- session page or the client page.
-- Safe to run more than once. Run after: 162_messages_notifications.sql

begin;

-- 1. read marker
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'session_shot_lists'
                    and column_name = 'photographer_comments_read_at') then
    alter table public.session_shot_lists add column photographer_comments_read_at timestamptz;
    update public.session_shot_lists set photographer_comments_read_at = now();
  end if;
end $$;

-- 2. inbox rows
create or replace function public.photographer_shot_list_threads()
returns table (
  shot_list_id uuid,
  session_id uuid,
  session_name text,
  session_date text,
  first_name text,
  last_name text,
  avatar_r2_key text,
  commenter_name text,
  last_comment_at timestamptz,
  last_comment_preview text,
  last_comment_from_photographer boolean,
  last_client_comment_at timestamptz,
  read_at timestamptz,
  unread integer
)
language sql stable security definer set search_path = public as $$
  select l.id, l.session_id, s.name, s.session_date::text,
         cl.first_name, cl.last_name, cl.avatar_r2_key,
         lcc.commenter,
         lc.created_at, left(lc.body, 140), (lc.photographer_id is not null),
         lcc.created_at,
         l.photographer_comments_read_at,
         coalesce(u.n, 0)::integer
    from session_shot_lists l
    join sessions s on s.id = l.session_id
    left join clients cl on cl.id = s.client_id
    join lateral (
      select c.created_at, c.body, c.photographer_id
        from shot_list_comments c
       where c.shot_list_id = l.id and c.deleted_at is null
       order by c.created_at desc limit 1) lc on true
    left join lateral (
      select c.created_at, v.display_name as commenter
        from shot_list_comments c
        left join shot_list_viewers v on v.id = c.viewer_id
       where c.shot_list_id = l.id and c.viewer_id is not null and c.deleted_at is null
       order by c.created_at desc limit 1) lcc on true
    left join lateral (
      select count(*) as n
        from shot_list_comments c
       where c.shot_list_id = l.id and c.viewer_id is not null and c.deleted_at is null
         and c.created_at > coalesce(l.photographer_comments_read_at, '-infinity'::timestamptz)) u on true
   where l.photographer_id = auth.uid()
   order by lc.created_at desc
$$;

-- 3. unread total
create or replace function public.photographer_shot_list_unread_count()
returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::integer
    from shot_list_comments c
    join session_shot_lists l on l.id = c.shot_list_id
   where l.photographer_id = auth.uid()
     and c.viewer_id is not null and c.deleted_at is null
     and c.created_at > coalesce(l.photographer_comments_read_at, '-infinity'::timestamptz)
$$;

-- 4. mark one list read
create or replace function public.photographer_mark_shot_list_read(p_shot_list_id uuid)
returns void
language sql security definer set search_path = public as $$
  update session_shot_lists set photographer_comments_read_at = now()
   where id = p_shot_list_id and photographer_id = auth.uid()
$$;

revoke all on function public.photographer_shot_list_threads() from public, anon;
revoke all on function public.photographer_shot_list_unread_count() from public, anon;
revoke all on function public.photographer_mark_shot_list_read(uuid) from public, anon;
grant execute on function public.photographer_shot_list_threads() to authenticated, service_role;
grant execute on function public.photographer_shot_list_unread_count() to authenticated, service_role;
grant execute on function public.photographer_mark_shot_list_read(uuid) to authenticated, service_role;

-- 5. live ping (never blocks a comment)
create or replace function public.fv_shot_list_comment_ping_trg()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_photographer uuid;
begin
  begin
    select photographer_id into v_photographer from session_shot_lists where id = new.shot_list_id;
    if v_photographer is not null then
      perform fv_realtime_ping('photographer:' || v_photographer::text);
    end if;
  exception when others then
    null;
  end;
  return null;
end $$;

revoke all on function public.fv_shot_list_comment_ping_trg() from public, anon, authenticated;

drop trigger if exists fv_shot_list_comments_ping on public.shot_list_comments;
create trigger fv_shot_list_comments_ping
  after insert or update of deleted_at on public.shot_list_comments
  for each row execute function public.fv_shot_list_comment_ping_trg();

commit;

-- -- Rollback ------------------------------------------------------------
--   drop trigger if exists fv_shot_list_comments_ping on public.shot_list_comments;
--   drop function if exists public.fv_shot_list_comment_ping_trg();
--   drop function if exists public.photographer_mark_shot_list_read(uuid);
--   drop function if exists public.photographer_shot_list_unread_count();
--   drop function if exists public.photographer_shot_list_threads();
--   alter table public.session_shot_lists drop column if exists photographer_comments_read_at;
