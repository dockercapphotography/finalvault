-- 183_studio_sender_name.sql
-- v1.7.3: the name shown on your replies is the one you filled in, in this order:
--   Display name, then Studio name, then "Your photographer".
-- It used to be the studio name first. This applies to the client portal's
-- messages and conversation list, and to the studio's replies in the client's
-- gallery comments (which show nothing here when neither is filled in; the app
-- then says "Your photographer").
-- Exactly the live functions with only the name order changed:
--   fv_conversation_messages (sql/157), portal_get_conversations (sql/171),
--   get_gallery_comment_threads (sql/182).
-- Safe to run more than once. Run after: 182_gallery_comment_avatars.sql
--
-- Rollback: re-run those three definitions from their own files.

create or replace function public.fv_conversation_messages(p_conversation_id uuid, p_as_client boolean)
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x.j order by x.created_at), '[]'::json) from (
    select m.created_at, json_build_object(
      'id', m.id,
      'body', m.body,
      'created_at', m.created_at,
      'from_photographer', m.from_photographer,
      'mine', (m.from_photographer <> p_as_client),
      'author', case when m.from_photographer
                     then coalesce(nullif(p.display_name, ''), nullif(p.business_name, ''), 'Your photographer')
                     else coalesce(cl.first_name, c.visitor_name, 'Client') end,
      'author_id', case when m.from_photographer then p.id else coalesce(cl.id, c.id) end,
      'avatar_key', case when m.from_photographer then p.avatar_r2_key else cl.avatar_r2_key end
    ) as j
    from messages m
    join conversations c on c.id = m.conversation_id
    join photographers p on p.id = c.photographer_id
    left join clients cl on cl.id = c.client_id
   where m.conversation_id = p_conversation_id and m.deleted_at is null
   order by m.created_at desc
   limit 200) x
$$;

create or replace function public.portal_get_conversations(p_token text, p_password text default null)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare
  chk record;
begin
  select * into chk from fv_portal_check(p_token, p_password);
  if chk.status <> 'ok' then
    return json_build_object('ok', false, 'error', chk.status, 'retry_after_seconds', chk.retry_after_seconds);
  end if;

  return json_build_object('ok', true,
    'conversations', (
      select coalesce(json_agg(json_build_object(
        'session_id', s.id,
        'session_name', s.name,
        'session_date', s.session_date,
        'conversation_id', c.id,
        'closed', c.closed_at is not null,
        'last_message_at', c.last_message_at,
        'last_message_preview', c.last_message_preview,
        'last_message_from_photographer', (
          select m.from_photographer from messages m
           where m.conversation_id = c.id and m.deleted_at is null
           order by m.created_at desc limit 1),
        'last_message_author', (
          select coalesce(nullif(p.display_name, ''), nullif(p.business_name, ''), 'Your photographer')
            from photographers p where p.id = s.photographer_id),
        'unread', coalesce(c.last_photographer_message_at > coalesce(c.client_read_at, '-infinity'::timestamptz), false),
        'unread_count', coalesce((
          select count(*)::integer from messages m
           where m.conversation_id = c.id and m.from_photographer and m.deleted_at is null
             and m.created_at > coalesce(c.client_read_at, '-infinity'::timestamptz)), 0)
      ) order by coalesce(c.last_message_at, s.created_at) desc), '[]'::json)
        from sessions s
        left join conversations c on c.session_id = s.id and c.client_id = chk.client_id and c.source = 'portal'
       where s.client_id = chk.client_id and s.chat_enabled));
end $$;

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
                                       else json_build_object('display_name', coalesce(nullif(p.display_name, ''), nullif(p.business_name, '')), 'avatar_key', p.avatar_r2_key) end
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

grant execute on function public.get_gallery_comment_threads(uuid, uuid) to anon, authenticated, service_role;
