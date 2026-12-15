-- Local stand-in for the parts of the live Supabase schema migrations 107–110 touch.
-- Columns, policies and FKs copied from the Oct 31 schema checks.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
grant usage on schema public to anon, authenticated, service_role;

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
