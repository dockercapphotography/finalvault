-- v1.7.1 item 6: look at a "Forgot PIN?" link without using it.
--
-- The reset page asks this as soon as it opens, so a link that is expired,
-- already used or from another account shows the error straight away instead
-- of after a new PIN has been typed. Only says yes or no; it changes nothing.

create or replace function public.check_pose_pin_reset(p_token text)
returns boolean language plpgsql stable security definer set search_path = public, extensions as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return false; end if;
  return exists (
    select 1 from pose_pin_resets
     where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex')
       and photographer_id = v_uid
       and expires_at > now());
end $$;

revoke execute on function public.check_pose_pin_reset(text) from public, anon;
grant execute on function public.check_pose_pin_reset(text) to authenticated;
