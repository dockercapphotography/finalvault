-- 171_portal_conversations_sender.sql
-- v1.7.2: the portal's conversation list says who wrote the last message.
-- Run after 160. Exactly 160's portal_get_conversations plus two fields:
--   last_message_from_photographer  true / false / null (null = no messages yet)
--   last_message_author             the studio's name, for showing "Studio: text"
-- Nothing else changes.
--
-- Rollback: run sql/160_messages_unread_counts.sql again.

begin;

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
          select coalesce(nullif(p.business_name, ''), nullif(p.display_name, ''), 'Photographer')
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

commit;
