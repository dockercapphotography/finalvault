-- v1.7.1 item 6: take the pose PIN away for good, and let the Account page
-- show where reset links go.
--
-- remove_pose_pin(pin): needs the right PIN (wrong tries count like at the
-- unlock screen). Then every locked folder and locked pose is unlocked for
-- good, the PIN, its unlocks and any reset links are deleted, and the account
-- is back to "no PIN set".
--
-- pose_pin_status() also returns pin_email: the address reset links go to.

create or replace function public.remove_pose_pin(p_pin text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare v_uid uuid := auth.uid(); v_chk json; v_n int;
begin
  if v_uid is null then raise exception 'Not signed in'; end if;
  v_chk := fv_check_pin(v_uid, p_pin);
  if not (v_chk ->> 'ok')::boolean then return v_chk; end if;
  perform set_config('fv.lock_sync', '1', true);
  update pose_folders set is_locked = false where photographer_id = v_uid and is_locked;
  get diagnostics v_n = row_count;
  update pose_library_images set is_locked = false where photographer_id = v_uid and is_locked;
  perform set_config('fv.lock_sync', '0', true);
  delete from pose_unlocks where photographer_id = v_uid;
  delete from pose_pin_resets where photographer_id = v_uid;
  delete from pose_pins where photographer_id = v_uid;
  return json_build_object('ok', true, 'unlocked_folders', v_n);
end $$;

revoke execute on function public.remove_pose_pin(text) from public, anon;
grant execute on function public.remove_pose_pin(text) to authenticated;

create or replace function public.pose_pin_status()
returns json language plpgsql stable security definer set search_path = public, extensions as $$
declare r pose_pins; v_until timestamptz; v_hdr text := (nullif(current_setting('request.headers', true), '')::jsonb) ->> 'x-pose-unlock';
begin
  select * into r from pose_pins where photographer_id = auth.uid();
  select least(u.expires_at, u.hard_expires_at) into v_until from pose_unlocks u
   where u.photographer_id = auth.uid() and coalesce(v_hdr, '') <> ''
     and u.token_hash = encode(digest(v_hdr, 'sha256'), 'hex')
     and u.expires_at > now() and u.hard_expires_at > now();
  return json_build_object(
    'has_pin', r.photographer_id is not null,
    'unlocked', v_until is not null,
    'unlocked_until', v_until,
    'wait_seconds', case when r.wait_until > now() then ceil(extract(epoch from (r.wait_until - now())))::int else 0 end,
    'locked_folders', (select count(*) from pose_folders where photographer_id = auth.uid() and is_locked),
    'pin_email', r.pin_email);
end $$;
