-- v1.7.3: the studio can start a client's General conversation (write first).
--
-- Opens (or finds) the General conversation (portal, no session) for one of
-- your clients. It follows the client's Messages switch: off refuses.
-- Safe to run twice. To undo: drop function photographer_start_general_conversation(uuid).

create or replace function public.photographer_start_general_conversation(p_client_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_client clients;
  v_id uuid;
begin
  select * into v_client from clients where id = p_client_id and photographer_id = auth.uid();
  if v_client.id is null then raise exception 'Client not found'; end if;
  if not coalesce(v_client.chat_enabled, true) then raise exception 'Messages are off for this client'; end if;

  insert into conversations (photographer_id, source, session_id, client_id)
  values (v_client.photographer_id, 'portal', null, v_client.id)
  on conflict (client_id) where source = 'portal' and session_id is null do nothing;
  select id into v_id from conversations
   where client_id = v_client.id and source = 'portal' and session_id is null;
  return v_id;
end $$;

revoke all on function public.photographer_start_general_conversation(uuid) from public, anon;
grant execute on function public.photographer_start_general_conversation(uuid) to authenticated, service_role;
