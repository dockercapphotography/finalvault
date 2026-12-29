-- 160: unread counts by message, not by conversation.
-- The Messages badge now says how many client messages you have not read
-- (hidden ones left out). photographer_unread_counts gives the same number per
-- conversation for the inbox rows. The portal list gains unread_count too.

begin;

create or replace function public.photographer_unread_count()
returns integer language sql stable security invoker set search_path = public as $$
  select count(*)::integer
    from messages m
    join conversations c on c.id = m.conversation_id
   where c.photographer_id = auth.uid()
     and not m.from_photographer and m.deleted_at is null
     and m.created_at > coalesce(c.photographer_read_at, '-infinity'::timestamptz)
$$;

create or replace function public.photographer_unread_counts()
returns table (conversation_id uuid, unread integer) language sql stable security invoker set search_path = public as $$
  select m.conversation_id, count(*)::integer
    from messages m
    join conversations c on c.id = m.conversation_id
   where c.photographer_id = auth.uid()
     and not m.from_photographer and m.deleted_at is null
     and m.created_at > coalesce(c.photographer_read_at, '-infinity'::timestamptz)
   group by m.conversation_id
$$;

revoke all on function public.photographer_unread_counts() from public, anon;
grant execute on function public.photographer_unread_counts() to authenticated, service_role;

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

commit;

-- -- Rollback ------------------------------------------------------------
--   drop function if exists public.photographer_unread_counts();
--   (re-run 157's photographer_unread_count and portal_get_conversations to restore the old versions)
