-- 180_gallery_comment_threads.sql
-- v1.7.3: the client gallery Comments tab, and gallery comments in the Messages inbox.
--
-- Gallery comments stay in gallery_comments, exactly as shot list comments stay
-- in their own tables (sql/163). Nothing is moved or copied. This adds:
--
--   1. galleries.photographer_comments_read_at: the read marker for a gallery.
--      Existing galleries count as read (done once, when the column is added).
--   2. get_gallery_comment_threads(gallery, viewer): every comment the client
--      may see across the whole gallery in one call (their own plus the
--      photographer's, same rules as get_gallery_comments). image_id null is
--      the whole-gallery conversation, otherwise it is that photo's.
--   3. photographer_gallery_threads(): inbox rows, one per gallery that has
--      comments, with the latest comment, who it is with and how many client
--      comments you have not read. Locked galleries are left out until unlocked.
--   4. photographer_gallery_unread_count(): the unread total for the badge.
--   5. photographer_mark_gallery_read(gallery): clears one gallery.
--   6. A content-free Realtime ping (sql/161) when a comment is added, hidden
--      or unhidden, so an open inbox updates without waiting.
--
-- The functions are plpgsql so they do not depend on column layout at creation.
-- Safe to run more than once. Run after: 179_locked_galleries_followup.sql

begin;

-- 1. read marker
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'galleries'
                    and column_name = 'photographer_comments_read_at') then
    alter table public.galleries add column photographer_comments_read_at timestamptz;
    update public.galleries set photographer_comments_read_at = now();
  end if;
end $$;

-- 2. everything a client may see, all photos at once (newest 1000, oldest first)
create or replace function public.get_gallery_comment_threads(p_gallery_id uuid, p_viewer_id uuid default null)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  return (
    select coalesce(json_agg(x.j order by x.created_at), '[]'::json)
      from (
        select c.created_at,
               json_build_object(
                 'id', c.id, 'body', c.body, 'created_at', c.created_at, 'image_id', c.image_id,
                 'viewer_id', c.viewer_id, 'photographer_id', c.photographer_id,
                 'gallery_viewers', case when c.viewer_id is null then null
                                         else json_build_object('display_name', v.display_name, 'email', v.email) end,
                 'photographers', case when c.photographer_id is null then null
                                       else json_build_object('display_name', p.display_name) end
               ) as j
          from gallery_comments c
          join galleries g on g.id = c.gallery_id
          left join gallery_viewers v on v.id = c.viewer_id
          left join photographers p on p.id = c.photographer_id
         where c.gallery_id = p_gallery_id
           and g.is_active = true
           and (g.expires_at is null or g.expires_at > now())
           and c.deleted_at is null
           and (c.photographer_id is not null
                or (p_viewer_id is not null and c.viewer_id = p_viewer_id
                    and viewer_open_gallery_id(p_viewer_id) = p_gallery_id))
         order by c.created_at desc
         limit 1000
      ) x
  );
end $$;

-- 3. inbox rows
create or replace function public.photographer_gallery_threads()
returns table (
  gallery_id uuid,
  title text,
  client_name text,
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
language plpgsql stable security definer set search_path = public as $$
begin
  return query
  select g.id, g.title::text, g.client_name::text,
         cl.first_name::text, cl.last_name::text, cl.avatar_r2_key::text,
         lcc.commenter::text,
         lc.created_at, left(lc.body, 140), (lc.photographer_id is not null),
         lcc.created_at,
         g.photographer_comments_read_at,
         coalesce(u.n, 0)::integer
    from galleries g
    join lateral (
      select c.created_at, c.body, c.photographer_id
        from gallery_comments c
       where c.gallery_id = g.id and c.deleted_at is null
       order by c.created_at desc limit 1) lc on true
    left join lateral (
      select c.created_at, v.display_name as commenter
        from gallery_comments c
        left join gallery_viewers v on v.id = c.viewer_id
       where c.gallery_id = g.id and c.viewer_id is not null and c.deleted_at is null
       order by c.created_at desc limit 1) lcc on true
    left join lateral (
      select count(*) as n
        from gallery_comments c
       where c.gallery_id = g.id and c.viewer_id is not null and c.deleted_at is null
         and c.created_at > coalesce(g.photographer_comments_read_at, '-infinity'::timestamptz)) u on true
    left join lateral (
      select k.first_name, k.last_name, k.avatar_r2_key
        from gallery_clients gc join clients k on k.id = gc.client_id
       where gc.gallery_id = g.id
       order by k.created_at limit 1) cl on true
   where g.photographer_id = auth.uid()
     and not coalesce(g.id = any ((select public.fv_hidden_gallery_ids())::uuid[]), false)
   order by lc.created_at desc;
end $$;

-- 4. unread total
create or replace function public.photographer_gallery_unread_count()
returns integer
language plpgsql stable security definer set search_path = public as $$
begin
  return (
    select count(*)::integer
      from gallery_comments c
      join galleries g on g.id = c.gallery_id
     where g.photographer_id = auth.uid()
       and c.viewer_id is not null and c.deleted_at is null
       and c.created_at > coalesce(g.photographer_comments_read_at, '-infinity'::timestamptz)
       and not coalesce(g.id = any ((select public.fv_hidden_gallery_ids())::uuid[]), false)
  );
end $$;

-- 5. mark one gallery read
create or replace function public.photographer_mark_gallery_read(p_gallery_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  update galleries set photographer_comments_read_at = now()
   where id = p_gallery_id and photographer_id = auth.uid();
end $$;

revoke all on function public.get_gallery_comment_threads(uuid, uuid) from public;
revoke all on function public.photographer_gallery_threads() from public, anon;
revoke all on function public.photographer_gallery_unread_count() from public, anon;
revoke all on function public.photographer_mark_gallery_read(uuid) from public, anon;
grant execute on function public.get_gallery_comment_threads(uuid, uuid) to anon, authenticated, service_role;
grant execute on function public.photographer_gallery_threads() to authenticated, service_role;
grant execute on function public.photographer_gallery_unread_count() to authenticated, service_role;
grant execute on function public.photographer_mark_gallery_read(uuid) to authenticated, service_role;

-- 6. live ping (never blocks a comment)
create or replace function public.fv_gallery_comment_ping_trg()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_photographer uuid;
begin
  begin
    select photographer_id into v_photographer from galleries where id = new.gallery_id;
    if v_photographer is not null then
      perform fv_realtime_ping('photographer:' || v_photographer::text);
    end if;
  exception when others then
    null;
  end;
  return null;
end $$;

revoke all on function public.fv_gallery_comment_ping_trg() from public, anon, authenticated;

do $$
begin
  if to_regclass('public.gallery_comments') is not null then
    drop trigger if exists fv_gallery_comments_ping on public.gallery_comments;
    create trigger fv_gallery_comments_ping
      after insert or update of deleted_at on public.gallery_comments
      for each row execute function public.fv_gallery_comment_ping_trg();
  end if;
end $$;

commit;

-- -- Rollback ------------------------------------------------------------
--   drop trigger if exists fv_gallery_comments_ping on public.gallery_comments;
--   drop function if exists public.fv_gallery_comment_ping_trg();
--   drop function if exists public.photographer_mark_gallery_read(uuid);
--   drop function if exists public.photographer_gallery_unread_count();
--   drop function if exists public.photographer_gallery_threads();
--   drop function if exists public.get_gallery_comment_threads(uuid, uuid);
--   alter table public.galleries drop column if exists photographer_comments_read_at;
