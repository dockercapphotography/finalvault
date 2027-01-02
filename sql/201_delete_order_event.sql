-- 201_delete_order_event.sql
--
-- Lets a photographer delete an event of the order page that has no orders.
--
--   delete_order_event(event, next): when the deleted event is the one that
--   takes orders, the page goes to `next` first. Returns false, and changes
--   nothing, when the event has orders, doesn't exist, is someone else's, or is
--   the one in use and `next` isn't another event of the same photographer.
--
-- A function and not a delete right, because deleting an event also deletes its
-- orders. Safe to run again. Undo:
--   drop function public.delete_order_event(uuid, uuid);

begin;

create or replace function public.delete_order_event(p_event_id uuid, p_next_id uuid default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Not signed in.' using errcode = 'insufficient_privilege'; end if;
  -- The same lock as place_order, so no order can arrive in between.
  perform pg_advisory_xact_lock(hashtext('order:' || v_uid::text));
  if not exists (select 1 from order_events where id = p_event_id and photographer_id = v_uid)
     or exists (select 1 from invoice_orders where event_id = p_event_id) then
    return false;
  end if;
  if exists (select 1 from order_pages where photographer_id = v_uid and event_id = p_event_id) then
    if p_next_id is null or p_next_id = p_event_id
       or not exists (select 1 from order_events where id = p_next_id and photographer_id = v_uid) then
      return false;
    end if;
    update order_pages set event_id = p_next_id where photographer_id = v_uid;
  end if;
  delete from order_events where id = p_event_id and photographer_id = v_uid;
  return true;
end $$;

revoke all on function public.delete_order_event(uuid, uuid) from public, anon, authenticated;
grant execute on function public.delete_order_event(uuid, uuid) to authenticated;

commit;

notify pgrst, 'reload schema';
