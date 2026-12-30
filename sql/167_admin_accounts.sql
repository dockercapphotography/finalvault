-- 167_admin_accounts.sql
-- v1.7.2: admin account controls (Admin > Users). Run after 166_storage_check_pose_covers.sql.
--
-- 1. admin_list_accounts(): email, last sign-in, confirmed and disabled state for
--    every account. Email lives only in the sign-in table, which the app can't
--    read, so an admin-only function hands it to the Admin page. Anyone who is
--    not an admin gets an error.
-- 2. fv_admin_delete_account(): deletes one account and everything of theirs, in
--    one all-or-nothing step. Only the worker's service key can run it. It
--    refuses unless the account exists, is not you, is not an admin, is already
--    disabled, and the email passed in matches. It first clears the three things
--    that would otherwise refuse the delete: signup pages, nested gallery folders
--    and shot-list items that point at pose images. If the account is already
--    gone it says so (the worker then just finishes clearing files).
--
-- Disabling an account is done by the worker through Supabase's own account ban,
-- not here.
--
-- Rollback:
--   drop function if exists public.admin_list_accounts();
--   drop function if exists public.fv_admin_delete_account(uuid, text, uuid);

create or replace function public.admin_list_accounts()
returns table (
  id uuid,
  email text,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  email_confirmed boolean,
  banned_until timestamptz,
  clients bigint,
  sessions bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Admins only' using errcode = 'insufficient_privilege';
  end if;
  return query
  select u.id, u.email::text, u.created_at, u.last_sign_in_at,
         u.email_confirmed_at is not null, u.banned_until,
         (select count(*) from clients c where c.photographer_id = u.id),
         (select count(*) from sessions s where s.photographer_id = u.id)
    from auth.users u
   where exists (select 1 from photographers p where p.id = u.id);
end;
$$;

create or replace function public.fv_admin_delete_account(p_id uuid, p_email text, p_caller uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_banned timestamptz;
  v_is_admin boolean;
  v_gone int;
begin
  select u.email::text, u.banned_until into v_email, v_banned from auth.users u where u.id = p_id;
  if not found then
    return jsonb_build_object('status', 'gone');
  end if;

  if p_id = p_caller then
    raise exception 'You can''t delete your own account' using errcode = 'check_violation';
  end if;
  select coalesce(p.is_admin, false) into v_is_admin from photographers p where p.id = p_id;
  if coalesce(v_is_admin, false) then
    raise exception 'Admin accounts can''t be deleted here' using errcode = 'check_violation';
  end if;
  if v_banned is null or v_banned <= now() then
    raise exception 'Disable the account before deleting it' using errcode = 'check_violation';
  end if;
  if lower(btrim(coalesce(p_email, ''))) <> lower(coalesce(v_email, '')) or coalesce(v_email, '') = '' then
    raise exception 'The email you typed does not match this account' using errcode = 'check_violation';
  end if;

  -- What would refuse the delete (checked against the live database):
  -- shot-list items point at pose images with "restrict".
  delete from shot_list_items
   where library_image_id in (select i.id from pose_library_images i where i.photographer_id = p_id);
  -- ...signup pages point at the sign-in account with "no action".
  delete from signup_pages where photographer_id = p_id;
  -- ...a folder with sub-folders can't go before them ("restrict"): innermost first.
  for v_gone in 1..100 loop
    delete from gallery_folders f
     where f.photographer_id = p_id
       and not exists (select 1 from gallery_folders c where c.parent_id = f.id);
    exit when not exists (select 1 from gallery_folders where photographer_id = p_id);
  end loop;

  -- Everything else follows from the account ("cascade").
  delete from auth.users where id = p_id;
  return jsonb_build_object('status', 'deleted');
end;
$$;

revoke all on function public.admin_list_accounts() from public, anon;
grant execute on function public.admin_list_accounts() to authenticated, service_role;
revoke all on function public.fv_admin_delete_account(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.fv_admin_delete_account(uuid, text, uuid) to service_role;
