-- 197_booth_picks.sql
-- Booth screen, step 3: after picking photos at the booth, the customer scans a
-- code, fills out the event's form and pays for extra photos.
--
--   booth_picks        who picked what, with the code; one row per customer
--   booth_pick_images  small marked copies for the customer's phone
--   booth_code_misses  wrong codes typed on the order page, against guessing
--
--   Customers (no sign-in) only use find_booth_picks, get_booth_picks,
--   finish_booth_picks and booth_codes_open; they can't read any table. The code
--   on the screen leads to a long secret address. The short code can be typed
--   for 24 hours and only until the form is done.
--   The photographer's page uses save_booth_picks and reads its own rows.
--
-- Orders go through place_order and forms through submit_session_form, both
-- unchanged. Someone who only takes their free photos gets no invoice and no
-- client.
--
-- The copies are deleted after 7 days, and so are picks nobody finished
-- (purge-booth-picks, daily).
--
-- Run after: 196_questionnaire_under_18.sql, BEFORE the app update.

begin;

create table public.booth_picks (
  id uuid primary key,                               -- made by the photographer's page, so a retry is the same row
  photographer_id uuid not null references public.photographers(id) on delete cascade,
  session_id uuid not null,
  questionnaire_id uuid references public.questionnaire_templates(id) on delete set null,
  code text not null,
  token text not null unique,
  free_photos integer not null default 1,
  extra_item_id uuid references public.order_page_items(id) on delete set null, -- one more photo; null: all picks are free
  photos jsonb not null,                             -- [{ "id", "n", "name", "taken", "camera" }]
  kept jsonb,                                        -- the ids the customer wants, once done
  submission_id uuid references public.session_submissions(id) on delete set null,
  invoice_id uuid references public.invoices(id) on delete set null,
  order_number integer,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint booth_picks_session_fkey foreign key (session_id, photographer_id) references public.sessions (id, photographer_id) on delete cascade,
  constraint booth_picks_code_key unique (photographer_id, code),
  constraint booth_picks_free_check check (free_photos between 0 and 50),
  constraint booth_picks_photos_check check (jsonb_typeof(photos) = 'array' and jsonb_array_length(photos) between 1 and 40 and octet_length(photos::text) <= 20000)
);
create index booth_picks_session on public.booth_picks (session_id, photographer_id);
create index booth_picks_questionnaire on public.booth_picks (questionnaire_id);
create index booth_picks_extra_item on public.booth_picks (extra_item_id);
create index booth_picks_submission on public.booth_picks (submission_id);
create index booth_picks_invoice on public.booth_picks (invoice_id);
create index booth_picks_created on public.booth_picks (created_at);

create table public.booth_pick_images (
  pick_id uuid not null references public.booth_picks(id) on delete cascade,
  photo_id text not null,
  jpeg text not null,                                -- base64
  primary key (pick_id, photo_id),
  constraint booth_pick_images_jpeg_check check (octet_length(jpeg) <= 160000 and jpeg ~ '^[A-Za-z0-9+/]+=*$')
);

create table public.booth_code_misses (
  photographer_id uuid not null references public.photographers(id) on delete cascade,
  at timestamptz not null default now()
);
create index booth_code_misses_recent on public.booth_code_misses (photographer_id, at);

-- ── Who can do what ──────────────────────────────────────────────────────
alter table public.booth_picks enable row level security;
alter table public.booth_pick_images enable row level security;
alter table public.booth_code_misses enable row level security;

create policy "Photographers read own booth picks" on public.booth_picks
  for select to authenticated using ((select auth.uid()) = photographer_id);
create policy "Photographers read own booth pick images" on public.booth_pick_images
  for select to authenticated
  using (exists (select 1 from public.booth_picks b where b.id = pick_id and b.photographer_id = (select auth.uid())));

revoke all on public.booth_picks, public.booth_pick_images, public.booth_code_misses from public, anon, authenticated;
grant select on public.booth_picks, public.booth_pick_images to authenticated;
grant all on public.booth_picks, public.booth_pick_images, public.booth_code_misses to service_role;

-- ── Photographer ─────────────────────────────────────────────────────────

-- Saves someone's picks, and again when they change. Once the customer is done
-- the picks stay as they are; only when and with which camera a photo was taken
-- can still be filled in, which Lightroom may deliver late.
-- p_images: { photo id: base64 JPEG }
create function public.save_booth_picks(p_id uuid, p_session uuid, p_questionnaire uuid, p_free integer, p_extra uuid, p_photos jsonb, p_images jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_row booth_picks;
  v_code text;
  v_letters constant text := 'ACDEFGHJKLMNPQRTUVWXY34679'; -- nothing that looks alike
begin
  if v_uid is null then raise exception 'Not signed in.' using errcode = 'insufficient_privilege'; end if;
  if jsonb_typeof(p_photos) is distinct from 'array' or jsonb_typeof(p_images) is distinct from 'object' then
    raise exception 'The picks could not be read.' using errcode = 'check_violation';
  end if;
  perform pg_advisory_xact_lock(hashtext('booth_picks:' || v_uid::text));
  select * into v_row from booth_picks where id = p_id;
  if found and v_row.photographer_id <> v_uid then raise exception 'Not found.' using errcode = 'no_data_found'; end if;

  if v_row.done_at is not null then
    update booth_picks b set photos = (
        select jsonb_agg(o.value || jsonb_strip_nulls(jsonb_build_object('taken', n.value -> 'taken', 'camera', n.value -> 'camera')) order by o.ord)
          from jsonb_array_elements(b.photos) with ordinality o(value, ord)
          left join lateral (select x.value from jsonb_array_elements(p_photos) x where x.value ->> 'id' = o.value ->> 'id' limit 1) n on true)
     where b.id = p_id;
    return json_build_object('code', v_row.code, 'token', v_row.token, 'done', true);
  end if;

  if not exists (select 1 from sessions where id = p_session and photographer_id = v_uid) then
    raise exception 'That session no longer exists.' using errcode = 'foreign_key_violation';
  end if;
  if p_questionnaire is not null and not exists (select 1 from questionnaire_templates where id = p_questionnaire and photographer_id = v_uid) then
    raise exception 'That form no longer exists.' using errcode = 'foreign_key_violation';
  end if;
  if p_extra is not null and not exists (select 1 from order_page_items where id = p_extra and photographer_id = v_uid) then
    raise exception 'That item no longer exists.' using errcode = 'foreign_key_violation';
  end if;
  -- The form is sent through the session's own link.
  update sessions set submit_token = replace(gen_random_uuid()::text, '-', '') where id = p_session and submit_token is null;

  if v_row.id is null then
    loop
      select string_agg(substr(v_letters, 1 + (get_byte(b, i) % length(v_letters)), 1), '') into v_code
        from (select uuid_send(gen_random_uuid()) as b) u, generate_series(0, 3) i;
      exit when not exists (select 1 from booth_picks where photographer_id = v_uid and code = v_code);
    end loop;
    insert into booth_picks (id, photographer_id, session_id, questionnaire_id, code, token, free_photos, extra_item_id, photos)
    values (p_id, v_uid, p_session, p_questionnaire, v_code, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), p_free, p_extra, p_photos)
    returning * into v_row;
  else
    update booth_picks set session_id = p_session, questionnaire_id = p_questionnaire, free_photos = p_free, extra_item_id = p_extra,
           photos = p_photos, updated_at = now() where id = p_id;
    delete from booth_pick_images where pick_id = p_id;
  end if;
  insert into booth_pick_images (pick_id, photo_id, jpeg)
  select p_id, e.key, e.value #>> '{}' from jsonb_each(p_images) e
   where exists (select 1 from jsonb_array_elements(p_photos) x where x.value ->> 'id' = e.key);
  return json_build_object('code', v_row.code, 'token', v_row.token, 'done', false);
end $$;

-- ── Customer (no sign-in) ────────────────────────────────────────────────

-- Is there anyone to type a code for? The order page asks only then.
create function public.booth_codes_open(p_slug text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from order_pages p join booth_picks b on b.photographer_id = p.photographer_id
    where p.slug = lower(btrim(p_slug)) and b.done_at is null and b.updated_at > now() - interval '24 hours')
$$;

create function public.find_booth_picks(p_slug text, p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_photographer uuid;
  v_token text;
begin
  select photographer_id into v_photographer from order_pages where slug = lower(btrim(p_slug));
  if not found then return json_build_object('error', 'not_found'); end if;
  -- Trying codes one after another gets nowhere.
  if (select count(*) from booth_code_misses where photographer_id = v_photographer and at > now() - interval '10 minutes') >= 40 then
    return json_build_object('error', 'busy');
  end if;
  select token into v_token from booth_picks
   where photographer_id = v_photographer and code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'))
     and done_at is null and updated_at > now() - interval '24 hours';
  if not found then
    insert into booth_code_misses (photographer_id) values (v_photographer);
    return json_build_object('error', 'not_found');
  end if;
  return json_build_object('token', v_token);
end $$;

create function public.get_booth_picks(p_token text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'studio', coalesce(nullif(ph.business_name, ''), ph.display_name, ''),
    'logo_key', ph.logo_r2_key,
    'slug', p.slug,
    'free', b.free_photos,
    'extra_item_id', b.extra_item_id,
    'photos', (select json_agg(json_build_object('id', x.value ->> 'id', 'n', x.value -> 'n', 'jpeg', i.jpeg) order by x.ord)
                 from jsonb_array_elements(b.photos) with ordinality x(value, ord)
                 left join booth_pick_images i on i.pick_id = b.id and i.photo_id = x.value ->> 'id'),
    'page', case when p.slug is not null then get_order_page(p.slug) end,
    'form', get_submit_form_data(s.submit_token, b.questionnaire_id) -> 'questionnaire_templates',
    'done', b.done_at is not null, 'kept', b.kept, 'order_token', o.token)
  from booth_picks b
  join photographers ph on ph.id = b.photographer_id
  join sessions s on s.id = b.session_id
  left join order_pages p on p.photographer_id = b.photographer_id
  left join invoice_orders o on o.invoice_id = b.invoice_id
  where b.token = p_token
$$;

-- Everything at once: the form, the photos they want, and the order if there is
-- something to pay. Either all of it is saved or nothing is.
-- p_form: { name, email, questions, answers, agreed, under_18 }
create function public.finish_booth_picks(p_token text, p_key uuid, p_kept jsonb, p_form jsonb, p_method text, p_items jsonb, p_total numeric, p_tip numeric default 0)
returns json language plpgsql security definer set search_path = public as $$
declare
  b booth_picks;
  q questionnaire_templates;
  v_slug text;
  v_submit text;
  v_name text := left(regexp_replace(btrim(coalesce(p_form ->> 'name', '')), '\s+', ' ', 'g'), 100);
  v_email text := lower(btrim(coalesce(p_form ->> 'email', '')));
  v_under boolean := (p_form ->> 'under_18')::boolean;
  v_agreed boolean := coalesce((p_form ->> 'agreed')::boolean, false);
  v_kept integer;
  v_covered integer := 0;
  v_order json;
  v_invoice uuid;
  v_client uuid;
  v_submission uuid;
begin
  select * into b from booth_picks where token = p_token for update;
  if not found then return json_build_object('error', 'not_found'); end if;
  if b.done_at is not null then
    return json_build_object('done', true, 'order_token', (select token from invoice_orders where invoice_id = b.invoice_id));
  end if;

  -- The photographer may have changed the picks in the meantime.
  if jsonb_typeof(p_kept) is distinct from 'array' or jsonb_typeof(p_items) is distinct from 'array' then return json_build_object('error', 'changed'); end if;
  select count(*) into v_kept from jsonb_array_elements(b.photos) x where p_kept ? (x.value ->> 'id');
  if v_kept = 0 or v_kept <> jsonb_array_length(p_kept) then return json_build_object('error', 'changed'); end if;

  if v_name = '' then return json_build_object('error', 'name'); end if;
  if char_length(v_email) > 200 or v_email !~ '^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$' then return json_build_object('error', 'email'); end if;
  select * into q from questionnaire_templates where id = b.questionnaire_id;
  if found then
    if q.ask_under_18 and v_under is null then return json_build_object('error', 'under_18'); end if;
    if (q.require_agreement or (q.ask_under_18 and v_under)) and not v_agreed then return json_build_object('error', 'agree'); end if;
    if exists (select 1 from questionnaire_questions qq where qq.template_id = q.id and qq.required
                and coalesce(btrim(p_form -> 'answers' ->> qq.id::text), '') in ('', '[]')) then
      return json_build_object('error', 'answers');
    end if;
  end if;

  -- Every photo above the free ones has to be in the order.
  select slug into v_slug from order_pages where photographer_id = b.photographer_id;
  if b.extra_item_id is not null and v_kept > b.free_photos then
    if exists (select 1 from jsonb_array_elements(p_items) l where coalesce(l.value ->> 'qty', '') !~ '^[0-9]{1,2}$' or coalesce(l.value ->> 'id', '') !~ '^[0-9a-f-]{36}$') then
      return json_build_object('error', 'changed');
    end if;
    select coalesce(sum((l.value ->> 'qty')::integer * case when i.id = b.extra_item_id then 1 else coalesce(i.deal_qty, 0) end), 0) into v_covered
      from jsonb_array_elements(p_items) l
      join order_page_items i on i.id = (l.value ->> 'id')::uuid and i.photographer_id = b.photographer_id
       and (i.id = b.extra_item_id or i.deal_item_id = b.extra_item_id);
    if v_covered < v_kept - b.free_photos then return json_build_object('error', 'changed'); end if;
  end if;

  if jsonb_array_length(p_items) > 0 or coalesce(p_tip, 0) <> 0 then
    v_order := place_order(v_slug, p_key, v_name, v_email, p_method, p_items, p_total, p_tip);
    if v_order ->> 'token' is null then return v_order; end if;
    select io.invoice_id, case when io.order_number is not null then i.client_id end into v_invoice, v_client
      from invoice_orders io join invoices i on i.id = io.invoice_id where io.token = v_order ->> 'token';
    update invoice_orders set photos = (
        select left(string_agg(regexp_replace(x.value ->> 'name', '\.[^.]+$', ''), ', ' order by x.ord), 500)
          from jsonb_array_elements(b.photos) with ordinality x(value, ord) where p_kept ? (x.value ->> 'id'))
     where invoice_id = v_invoice;
  end if;

  select submit_token into v_submit from sessions where id = b.session_id;
  v_submission := submit_session_form(v_submit, jsonb_build_object(
    'email', v_email, 'credit_handle', v_name, 'questions', coalesce(p_form -> 'questions', '[]'::jsonb), 'answers', coalesce(p_form -> 'answers', '{}'::jsonb),
    'agreed_to_terms', coalesce(q.require_agreement, false) and v_agreed, 'under_18', v_under, 'questionnaire_id', b.questionnaire_id));
  if v_client is not null then update session_submissions set client_id = v_client where id = v_submission; end if;

  update booth_picks set kept = p_kept, submission_id = v_submission, invoice_id = v_invoice, order_number = (v_order ->> 'number')::integer,
         done_at = now(), updated_at = now() where id = b.id;
  return json_build_object('done', true, 'order_token', v_order ->> 'token');
end $$;

-- ── Cleaning up ──────────────────────────────────────────────────────────

create function public.purge_booth_picks() returns integer
language plpgsql security definer set search_path = public as $$
declare v_count integer;
begin
  delete from booth_picks where done_at is null and updated_at < now() - interval '7 days';
  delete from booth_pick_images i using booth_picks b where b.id = i.pick_id and b.updated_at < now() - interval '7 days';
  get diagnostics v_count = row_count;
  delete from booth_code_misses where at < now() - interval '1 day';
  return v_count;
end $$;

revoke all on function public.save_booth_picks(uuid, uuid, uuid, integer, uuid, jsonb, jsonb), public.booth_codes_open(text), public.find_booth_picks(text, text),
  public.get_booth_picks(text), public.finish_booth_picks(text, uuid, jsonb, jsonb, text, jsonb, numeric, numeric), public.purge_booth_picks() from public, anon, authenticated;
grant execute on function public.save_booth_picks(uuid, uuid, uuid, integer, uuid, jsonb, jsonb) to authenticated, service_role;
grant execute on function public.booth_codes_open(text), public.find_booth_picks(text, text), public.get_booth_picks(text),
  public.finish_booth_picks(text, uuid, jsonb, jsonb, text, jsonb, numeric, numeric) to anon, authenticated, service_role;
grant execute on function public.purge_booth_picks() to service_role;

commit;

-- Daily at 04:45 UTC (live only; skipped where pg_cron isn't installed).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'purge-booth-picks') then
      perform cron.unschedule('purge-booth-picks');
    end if;
    perform cron.schedule('purge-booth-picks', '45 4 * * *', 'select public.purge_booth_picks();');
  end if;
end $$;

-- ── Rollback ─────────────────────────────────────────────────────────────
-- select cron.unschedule('purge-booth-picks');
-- drop function public.purge_booth_picks(), public.finish_booth_picks(text, uuid, jsonb, jsonb, text, jsonb, numeric, numeric), public.get_booth_picks(text),
--   public.find_booth_picks(text, text), public.booth_codes_open(text), public.save_booth_picks(uuid, uuid, uuid, integer, uuid, jsonb, jsonb);
-- drop table public.booth_code_misses, public.booth_pick_images, public.booth_picks;
