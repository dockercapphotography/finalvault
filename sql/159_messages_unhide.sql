-- 159_messages_unhide.sql
-- v1.7.2 Messages: let the photographer see hidden messages and unhide them.
--
-- Hiding (157) sets messages.deleted_at, so a hidden message disappears from
-- both sides but is never deleted. This adds the way back:
--   photographer_get_all_messages(conversation_id)  every message, oldest first,
--       each with "hidden": true/false (newest 200). Own conversations only.
--   photographer_unhide_message(message_id)         puts a message back and fixes
--       the inbox preview (the same rule hide uses).
-- Nothing else changes. No data is touched.
--
-- Run after: 157_messages_core.sql

begin;

create or replace function public.photographer_get_all_messages(p_conversation_id uuid)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from conversations where id = p_conversation_id and photographer_id = auth.uid()) then
    raise exception 'Conversation not found';
  end if;
  return (
    select coalesce(json_agg(x.j order by x.created_at), '[]'::json) from (
      select m.created_at, json_build_object(
        'id', m.id,
        'body', m.body,
        'created_at', m.created_at,
        'from_photographer', m.from_photographer,
        'mine', m.from_photographer,
        'hidden', m.deleted_at is not null,
        'author', case when m.from_photographer
                       then coalesce(nullif(p.business_name, ''), nullif(p.display_name, ''), 'Photographer')
                       else coalesce(cl.first_name, c.visitor_name, 'Client') end,
        'author_id', case when m.from_photographer then p.id else coalesce(cl.id, c.id) end,
        'avatar_key', case when m.from_photographer then p.avatar_r2_key else cl.avatar_r2_key end
      ) as j
      from messages m
      join conversations c on c.id = m.conversation_id
      join photographers p on p.id = c.photographer_id
      left join clients cl on cl.id = c.client_id
     where m.conversation_id = p_conversation_id
     order by m.created_at desc
     limit 200) x);
end $$;

create or replace function public.photographer_unhide_message(p_message_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_conv_id uuid;
  v_last messages;
begin
  update messages m set deleted_at = null
    from conversations c
   where m.id = p_message_id and c.id = m.conversation_id and c.photographer_id = auth.uid()
  returning m.conversation_id into v_conv_id;
  if v_conv_id is null then raise exception 'Message not found'; end if;

  select * into v_last from messages where conversation_id = v_conv_id and deleted_at is null
   order by created_at desc limit 1;
  update conversations set
    last_message_preview = left(v_last.body, 140),
    last_message_from_photographer = v_last.from_photographer
  where id = v_conv_id;
end $$;

revoke all on function public.photographer_get_all_messages(uuid) from public, anon;
revoke all on function public.photographer_unhide_message(uuid) from public, anon;
grant execute on function public.photographer_get_all_messages(uuid) to authenticated, service_role;
grant execute on function public.photographer_unhide_message(uuid) to authenticated, service_role;

commit;

-- ── Rollback ─────────────────────────────────────────────────────────────
--   drop function if exists public.photographer_get_all_messages(uuid);
--   drop function if exists public.photographer_unhide_message(uuid);
