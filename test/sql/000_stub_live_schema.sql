-- Local stand-in for the parts of the live Supabase schema migrations 107–110 touch.
-- Columns, policies and FKs copied from the Oct 31 schema checks.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
grant usage on schema public to anon, authenticated, service_role;
-- Live Supabase has this publication (Realtime); 139 adds tables to it.
do $$ begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end $$;
-- Live defaults (Dec 14 sweep): new tables, views and sequences made by
-- postgres are open to everyone until 135 closes them.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

create schema auth;
grant usage on schema auth to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select nullif(current_setting('request.jwt.claim.role', true), '')
$$;

create or replace function public.set_updated_at()
 returns trigger language plpgsql set search_path to 'public'
as $function$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$function$;

create table photographers (
  id uuid primary key,
  display_name text,
  business_name text,
  logo_r2_key text,
  avatar_r2_key text,
  payment_links jsonb default '{}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table photographers enable row level security;
create policy "Photographers can read own profile" on photographers for select using (auth.uid() = id);
create policy "Photographers can update own profile" on photographers for update using (auth.uid() = id);
create policy "Photographers can insert own profile" on photographers for insert with check (auth.uid() = id);
grant all on photographers to anon, authenticated, service_role;

-- Microsite branding columns read by public pages (sql/091, 133).
create table microsites (
  id uuid primary key default gen_random_uuid(),
  photographer_id uuid references photographers(id) on delete cascade,
  enabled boolean default false,
  studio_name text, logo_r2_key text, logo_dark_r2_key text, theme text, accent_color text,
  font_pairing text, custom_display_font text, custom_body_font text, radius text
);
grant all on microsites to service_role;

create table clients (
  id uuid primary key default gen_random_uuid(),
  photographer_id uuid references photographers(id) on delete cascade,
  first_name text, last_name text, email text,
  avatar_r2_key text,
  portal_token text unique,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
alter table clients enable row level security;
create policy "Photographers manage own clients" on clients using (photographer_id = auth.uid()) with check (photographer_id = auth.uid());
grant all on clients to anon, authenticated, service_role;

create table sessions (
  id uuid primary key default gen_random_uuid(),
  photographer_id uuid references photographers(id) on delete cascade,
  client_id uuid references clients(id) on delete set null,
  name text, type text, mode text, session_date date,
  session_fee numeric, retainer_amount numeric, retainer_paid boolean default false,
  balance_due numeric, balance_due_date date, payment_status text default 'unpaid',
  created_at timestamptz default now(), updated_at timestamptz default now()
);
alter table sessions enable row level security;
create policy "photographers manage own sessions" on sessions using (photographer_id = auth.uid()) with check (photographer_id = auth.uid());
grant all on sessions to anon, authenticated, service_role;

-- Emulate Supabase's post-Oct-30 behaviour: no automatic grants on new tables.
alter default privileges in schema public revoke all on tables from public;

-- Booking shoot types (needed by 120).
create table signup_shoot_types (
  id uuid primary key default gen_random_uuid(),
  signup_page_id uuid, name text not null, duration_minutes integer, session_type text,
  description text, sort_order integer default 0, created_at timestamptz default now(),
  price numeric, retainer_amount numeric
);

-- Contract templates (needed by 119).
create table contract_templates (
  id uuid primary key default gen_random_uuid(), photographer_id uuid, name text, body text,
  created_at timestamptz default now(), updated_at timestamptz default now()
);

-- Row types used by the booking functions recreated in 120 (shape only).
create table signup_pages (id uuid primary key default gen_random_uuid(), photographer_id uuid, title text, timezone text,
  venue_address text, venue_lat numeric, venue_lng numeric);
create table signup_slots (id uuid primary key default gen_random_uuid(), signup_page_id uuid, shoot_type_id uuid,
  start_time timestamptz, end_time timestamptz, claimed_at timestamptz, session_id uuid);
create table signup_inquiry_windows (id uuid primary key default gen_random_uuid(), signup_page_id uuid);
-- v1.7.0 (122–124): admin flag, is_admin() and photographer_storage, copied
-- from the Nov 14–15 schema checks. photographer_storage.photographer_id is
-- unique live (assign_default_storage_tier upserts ON CONFLICT on it).
alter table photographers add column is_admin boolean default false;
CREATE OR REPLACE FUNCTION public.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(is_admin, false) FROM photographers WHERE id = auth.uid()
$function$;
grant execute on function public.is_admin() to anon, authenticated, service_role;
-- photographer_has_premium_access is defined after photographer_storage below.
-- v1.7.0 (128): plans. storage_tiers columns and
-- photographer_has_premium_access() copied from the Dec 13 schema check.
create table storage_tiers (
  id uuid primary key default gen_random_uuid(),
  name text,
  storage_gb integer,
  price_monthly numeric,
  is_active boolean default true,
  created_at timestamptz default now(),
  is_default boolean default false,
  allow_premium_features boolean default false
);
create table photographer_storage (
  id uuid primary key default gen_random_uuid(),
  photographer_id uuid not null unique references photographers(id) on delete cascade,
  tier_id uuid,
  bytes_used bigint default 0,
  updated_at timestamptz default now()
);

-- v1.7.0 (128): copied from live (Dec 13).
CREATE OR REPLACE FUNCTION public.photographer_has_premium_access(p_photographer_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(
    (SELECT st.allow_premium_features
     FROM photographer_storage ps
     JOIN storage_tiers st ON st.id = ps.tier_id
     WHERE ps.photographer_id = p_photographer_id),
    false
  );
$function$;

-- v1.7.0 (135): the gallery, folder and submission tables the security
-- lockdown touches. Columns as live (Dec 14 checks); grants as Supabase's old
-- defaults left them (everything to anon), so 135 has something to remove.
create extension if not exists ltree;
-- v1.7.1 (151): live Supabase keeps pgcrypto in the extensions schema.
create schema if not exists extensions;
create extension if not exists pgcrypto schema extensions;
create table if not exists auth.users (id uuid primary key, email text);
create table gallery_folders (
  id uuid primary key default gen_random_uuid(),
  photographer_id uuid references photographers(id) on delete cascade,
  parent_id uuid, name text, path ltree, updated_at timestamptz default now()
);
create table galleries (
  id uuid primary key default gen_random_uuid(),
  photographer_id uuid references photographers(id) on delete cascade,
  folder_id uuid references gallery_folders(id) on delete set null,
  title text, share_token text unique, is_active boolean default true, expires_at timestamptz,
  require_password boolean default false, plain_password text, password_hash text,
  require_download_pin boolean default false, plain_download_pin text, download_pin_hash text
);
create table watermarks (id uuid primary key default gen_random_uuid(), photographer_id uuid, r2_key text, opacity numeric, position text, scale numeric);
create table gallery_images (
  id uuid primary key default gen_random_uuid(), gallery_id uuid references galleries(id) on delete cascade,
  preview_r2_key text, original_r2_key text, web_r2_key text, file_name text, file_size bigint,
  width int, height int, sort_order int, set_id uuid, watermark_id uuid, updated_at timestamptz default now(), deleted_at timestamptz
);
create table gallery_sets (id uuid primary key default gen_random_uuid(), gallery_id uuid references galleries(id) on delete cascade, name text, sort_order int);
-- Gallery templates (for 145), as live (checked Dec 20).
create table gallery_templates (id uuid primary key default gen_random_uuid(), photographer_id uuid, name text, sets jsonb, watermark_id uuid);
grant select, insert, update, delete on gallery_templates to authenticated;
-- What points at a photo (for 144), as live (checked Dec 20).
alter table galleries add column cover_image_id uuid references gallery_images(id) on delete set null,
  add column cover_r2_key text, add column cover_focus_x double precision default 0.5, add column cover_focus_y double precision default 0.5;
alter table gallery_folders add column cover_r2_key text, add column cover_focus_x double precision default 0.5, add column cover_focus_y double precision default 0.5;
create table gallery_favorites (id uuid primary key default gen_random_uuid(), gallery_id uuid, viewer_id uuid, image_id uuid not null references gallery_images(id) on delete cascade, created_at timestamptz default now());
create table pinned_images (id uuid primary key default gen_random_uuid(), photographer_id uuid, image_id uuid references gallery_images(id) on delete cascade);
create table gallery_selections (id uuid primary key default gen_random_uuid(), gallery_id uuid, image_ids uuid[]);
create table testimonial_requests (id uuid primary key default gen_random_uuid(), photographer_id uuid, suggested_photo_key text);
create table testimonial_submissions (id uuid primary key default gen_random_uuid(), photographer_id uuid, gallery_image_id uuid references gallery_images(id) on delete set null, photo_r2_key text);
alter table microsites add column hero_image_key text, add column about_photo_key text,
  add column gallery_source_type text, add column gallery_source_gallery_id uuid,
  add column gallery_source_image_keys text[], add column hero_cycle_image_keys text[],
  add column hero_mosaic_image_keys text[], add column testimonials jsonb default '[]'::jsonb;
create table questionnaire_templates (id uuid primary key default gen_random_uuid(), photographer_id uuid, name text);
alter table sessions add column if not exists submit_token text unique;
alter table sessions add column if not exists status text, add column if not exists start_time time,
  add column if not exists end_time time, add column if not exists location text;
create table session_submissions (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references sessions(id) on delete cascade,
  client_id uuid, email text, credit_handle text, questions jsonb, answers jsonb,
  agreed_to_terms boolean default false, agreed_at timestamptz, submitted_at timestamptz,
  questionnaire_id uuid
);
alter table gallery_folders enable row level security;
alter table galleries enable row level security;
alter table gallery_images enable row level security;
alter table gallery_sets enable row level security;
alter table watermarks enable row level security;
alter table questionnaire_templates enable row level security;
alter table session_submissions enable row level security;
create policy "Photographers can manage their own folders" on gallery_folders using (photographer_id = auth.uid()) with check (photographer_id = auth.uid());
create policy "Photographers can manage own galleries" on galleries using (auth.uid() = photographer_id);
create policy "public can submit to sessions" on session_submissions for insert with check (true);
create policy "photographers read own session submissions" on session_submissions for select
  using (session_id in (select id from sessions where photographer_id = auth.uid()));
grant all on gallery_folders, galleries, gallery_images, gallery_sets, watermarks, questionnaire_templates, session_submissions
  to anon, authenticated, service_role;

-- Notifications (columns from the Dec 15 check, for 141). Vault and pg_net
-- are stand-ins: secrets are a plain table, and net.http_post records each
-- call in net.calls so tests can see what would have been sent.
create table notifications (
  id uuid primary key default gen_random_uuid(),
  photographer_id uuid not null references photographers(id) on delete cascade,
  type text not null, title text not null, body text, url text,
  read_at timestamptz, created_at timestamptz not null default now()
);
alter table notifications enable row level security;
create policy "Photographers read own notifications" on notifications for select using (photographer_id = auth.uid());
create table bell_notification_preferences (
  photographer_id uuid primary key references photographers(id) on delete cascade,
  claim boolean not null default true, contract_signed boolean not null default true,
  questionnaire_response boolean not null default true, inquiry boolean not null default true,
  view boolean not null default true, favorite boolean not null default true,
  comment boolean not null default true, download boolean not null default true,
  updated_at timestamptz not null default now(), enabled boolean not null default true,
  visible_since jsonb not null default '{}'::jsonb, testimonial boolean not null default true
);
create table push_notification_preferences (
  photographer_id uuid primary key references photographers(id) on delete cascade,
  claim boolean not null default true, contract_signed boolean not null default true,
  questionnaire_response boolean not null default true, comment boolean not null default false,
  favorite boolean not null default false, download boolean not null default false,
  updated_at timestamptz not null default now(), inquiry boolean not null default true,
  activity_batch_minutes integer not null default 5 constraint activity_batch_minutes_positive check (activity_batch_minutes >= 1),
  testimonial boolean not null default true
);
alter table bell_notification_preferences enable row level security;
alter table push_notification_preferences enable row level security;
create schema vault;
create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
create schema net;
create table net.calls (id serial primary key, url text, headers jsonb, body jsonb, at timestamptz default now());
create function net.http_post(url text, headers jsonb default '{}', body jsonb default '{}') returns bigint
  language sql as $$ insert into net.calls (url, headers, body) values (url, headers, body) returning id $$;
