-- 182_gallery_comment_avatars.sql
-- v1.7.3: two fixes for the gallery comments.
--   1. The studio's photo shows beside its replies in the client's gallery:
--      get_gallery_comment_threads also returns the photographer's avatar key
--      (the one the shot list page uses).
--   2. Comments on a photo that has since been deleted are left out of the
--      client's Comments tab, your inbox row (last comment, unread) and the
--      unread badge. The comments are kept; they just stop showing.
-- Same functions as sql/180 with those two changes; the rest is unchanged.
-- Safe to run more than once. Run after: 181_gallery_comment_push_batches.sql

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
                                       else json_build_object('display_name', p.display_name, 'avatar_key', p.avatar_r2_key) end
               ) as j
          from gallery_comments c
          join galleries g on g.id = c.gallery_id
          left join gallery_viewers v on v.id = c.viewer_id
          left join photographers p on p.id = c.photographer_id
         where c.gallery_id = p_gallery_id
           and g.is_active = true
           and (g.expires_at is null or g.expires_at > now())
           and c.deleted_at is null
           and (c.image_id is null or exists (select 1 from gallery_images i where i.id = c.image_id and i.deleted_at is null))
           and (c.photographer_id is not null
                or (p_viewer_id is not null and c.viewer_id = p_viewer_id
                    and viewer_open_gallery_id(p_viewer_id) = p_gallery_id))
         order by c.created_at desc
         limit 1000
      ) x
  );
end $$;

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
         and (c.image_id is null or exists (select 1 from gallery_images i where i.id = c.image_id and i.deleted_at is null))
       order by c.created_at desc limit 1) lc on true
    left join lateral (
      select c.created_at, v.display_name as commenter
        from gallery_comments c
        left join gallery_viewers v on v.id = c.viewer_id
       where c.gallery_id = g.id and c.viewer_id is not null and c.deleted_at is null
         and (c.image_id is null or exists (select 1 from gallery_images i where i.id = c.image_id and i.deleted_at is null))
       order by c.created_at desc limit 1) lcc on true
    left join lateral (
      select count(*) as n
        from gallery_comments c
       where c.gallery_id = g.id and c.viewer_id is not null and c.deleted_at is null
         and c.created_at > coalesce(g.photographer_comments_read_at, '-infinity'::timestamptz)
         and (c.image_id is null or exists (select 1 from gallery_images i where i.id = c.image_id and i.deleted_at is null))) u on true
    left join lateral (
      select k.first_name, k.last_name, k.avatar_r2_key
        from gallery_clients gc join clients k on k.id = gc.client_id
       where gc.gallery_id = g.id
       order by k.created_at limit 1) cl on true
   where g.photographer_id = auth.uid()
     and not coalesce(g.id = any ((select public.fv_hidden_gallery_ids())::uuid[]), false)
   order by lc.created_at desc;
end $$;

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
       and (c.image_id is null or exists (select 1 from gallery_images i where i.id = c.image_id and i.deleted_at is null))
       and c.created_at > coalesce(g.photographer_comments_read_at, '-infinity'::timestamptz)
       and not coalesce(g.id = any ((select public.fv_hidden_gallery_ids())::uuid[]), false)
  );
end $$;

grant execute on function public.get_gallery_comment_threads(uuid, uuid) to anon, authenticated, service_role;
revoke all on function public.get_gallery_comment_threads(uuid, uuid) from public;
revoke all on function public.photographer_gallery_threads() from public, anon;
revoke all on function public.photographer_gallery_unread_count() from public, anon;

-- Rollback: re-run the function definitions from sql/180.
