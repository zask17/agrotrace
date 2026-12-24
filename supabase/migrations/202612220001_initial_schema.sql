create extension if not exists pgcrypto with schema extensions;

create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug in ('farmer', 'distributor', 'consumer', 'admin')),
  name text not null,
  description text,
  created_at timestamptz not null default now()
);

insert into public.roles (slug, name, description) values
  ('farmer', 'Petani', 'Input dan pelacakan hulu'),
  ('distributor', 'Distributor', 'Layanan logistik dan distribusi'),
  ('consumer', 'Konsumen', 'Scan QR, transparansi, dan ulasan'),
  ('admin', 'Admin Website', 'Verifikasi, audit, moderasi, dan administrasi')
on conflict (slug) do update set
  name = excluded.name,
  description = excluded.description;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  role_id uuid not null references public.roles(id),
  approval_status text not null default 'approved'
    check (approval_status in ('pending', 'approved', 'rejected', 'suspended')),
  created_at timestamptz not null default now()
);

create table if not exists public.farms (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  group_name text,
  location text not null,
  latitude double precision,
  longitude double precision,
  area_hectares numeric(12, 2),
  certifications text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists public.batches (
  id text primary key,
  created_by uuid not null references public.profiles(id),
  product_name text not null,
  commodity text not null,
  variety text,
  category text not null,
  volume numeric(12, 2) not null check (volume > 0),
  volume_unit text not null default 'kg',
  farmer_name text not null,
  farmer_group text,
  origin text not null,
  planted_at date,
  harvested_at date,
  cultivation text,
  processing text,
  packaging text,
  distribution text,
  status text not null default 'Menunggu verifikasi',
  is_public boolean not null default true,
  locked_at timestamptz,
  expires_at date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.trace_events (
  id uuid primary key default gen_random_uuid(),
  batch_id text not null references public.batches(id) on delete cascade,
  actor_id uuid references public.profiles(id),
  event_type text not null,
  title text not null,
  description text,
  location text,
  temperature_c numeric(5, 2),
  metadata jsonb not null default '{}',
  occurred_at timestamptz not null default now(),
  previous_hash text,
  event_hash text not null default ''
);

create table if not exists public.distributor_services (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  vehicle_type text not null,
  capacity_kg numeric(12, 2) not null check (capacity_kg > 0),
  service_area text not null,
  price numeric(12, 2) not null check (price >= 0),
  price_unit text not null default 'per rit',
  sla_hours integer,
  special_handling text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.shipments (
  id uuid primary key default gen_random_uuid(),
  batch_id text not null references public.batches(id),
  farmer_id uuid not null references public.profiles(id),
  distributor_id uuid references public.profiles(id),
  status text not null default 'Menunggu penawaran',
  pickup_location text not null,
  destination text not null,
  requested_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists public.shipment_checkpoints (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments(id) on delete cascade,
  actor_id uuid not null references public.profiles(id),
  status text not null,
  location text,
  temperature_c numeric(5, 2),
  notes text,
  evidence_path text,
  created_at timestamptz not null default now()
);

create table if not exists public.qr_codes (
  id uuid primary key default gen_random_uuid(),
  batch_id text not null unique references public.batches(id),
  created_by uuid not null references public.profiles(id),
  is_revoked boolean not null default false,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  batch_id text not null references public.batches(id) on delete cascade,
  author_id uuid references public.profiles(id),
  author_name text not null,
  rating integer not null check (rating between 1 and 5),
  comment text not null,
  status text not null default 'published'
    check (status in ('published', 'hidden', 'reported')),
  created_at timestamptz not null default now()
);

create table if not exists public.scan_logs (
  id uuid primary key default gen_random_uuid(),
  batch_id text references public.batches(id) on delete set null,
  user_id uuid references public.profiles(id) on delete set null,
  scanned_at timestamptz not null default now()
);

create table if not exists public.saved_batches (
  user_id uuid not null references public.profiles(id) on delete cascade,
  batch_id text not null references public.batches(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, batch_id)
);

create table if not exists public.moderation_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id),
  target_type text not null,
  target_id text not null,
  action text not null,
  note text,
  created_at timestamptz not null default now()
);

create or replace view public.profile_access
with (security_invoker = true)
as
  select p.*, r.slug as role, r.name as role_name
  from public.profiles p
  join public.roles r on r.id = p.role_id;

create index if not exists batches_created_by_idx on public.batches(created_by);
create index if not exists batches_public_status_idx on public.batches(is_public, status);
create index if not exists trace_events_batch_time_idx on public.trace_events(batch_id, occurred_at);
create index if not exists shipments_participants_idx on public.shipments(farmer_id, distributor_id);
create index if not exists reviews_batch_status_idx on public.reviews(batch_id, status);

create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select r.slug
  from public.profiles p
  join public.roles r on r.id = p.role_id
  where p.id = (select auth.uid())
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_user_role() = 'admin', false)
$$;

create or replace function public.is_approved_business_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    join public.roles r on r.id = p.role_id
    where p.id = (select auth.uid())
      and r.slug in ('farmer', 'distributor', 'admin')
      and p.approval_status = 'approved'
  )
$$;

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_role text := new.raw_user_meta_data ->> 'role';
  assigned_role_id uuid;
begin
  if requested_role is null or requested_role not in ('farmer', 'distributor', 'consumer') then
    requested_role := 'consumer';
  end if;

  select id into assigned_role_id from public.roles where slug = requested_role;
  insert into public.profiles (id, full_name, email, role_id, approval_status)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.email, ''),
    assigned_role_id,
    case when requested_role in ('farmer', 'distributor') then 'pending' else 'approved' end
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.create_profile_for_new_user();

create or replace function public.protect_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() = old.id and not public.is_admin() then
    new.role_id := old.role_id;
    new.approval_status := old.approval_status;
    new.email := old.email;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_role_update on public.profiles;
create trigger protect_profile_role_update
  before update on public.profiles
  for each row execute procedure public.protect_profile_role();

create or replace function public.hash_trace_event()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform pg_advisory_xact_lock(hashtext(new.batch_id));
  select event_hash into new.previous_hash
  from public.trace_events
  where batch_id = new.batch_id
  order by occurred_at desc, id desc
  limit 1;

  new.event_hash := encode(
    extensions.digest(
      coalesce(new.previous_hash, '') || jsonb_build_object(
        'batch_id', new.batch_id,
        'event_type', new.event_type,
        'title', new.title,
        'description', new.description,
        'location', new.location,
        'temperature_c', new.temperature_c,
        'occurred_at', new.occurred_at
      )::text,
      'sha256'
    ),
    'hex'
  );
  return new;
end;
$$;

drop trigger if exists hash_trace_event_before_insert on public.trace_events;
create trigger hash_trace_event_before_insert
  before insert on public.trace_events
  for each row execute procedure public.hash_trace_event();

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.protect_batch_verification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.status := 'Menunggu verifikasi';
    new.is_public := false;
    new.locked_at := null;
  elsif auth.uid() = old.created_by and not public.is_admin() then
    new.status := old.status;
    new.is_public := old.is_public;
    new.locked_at := old.locked_at;
  end if;
  return new;
end;
$$;

create or replace function public.protect_shipment_assignment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.status := 'Menunggu penawaran';
    new.distributor_id := null;
  elsif auth.uid() = old.farmer_id and not public.is_admin() then
    new.distributor_id := old.distributor_id;
    new.status := old.status;
    new.completed_at := old.completed_at;
  elsif auth.uid() = old.distributor_id and not public.is_admin() then
    new.distributor_id := old.distributor_id;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_shipment_assignment_before_update on public.shipments;
create trigger protect_shipment_assignment_before_update
  before insert or update on public.shipments
  for each row execute procedure public.protect_shipment_assignment();

drop trigger if exists protect_batch_verification_before_write on public.batches;
create trigger protect_batch_verification_before_write
  before insert or update on public.batches
  for each row execute procedure public.protect_batch_verification();

drop trigger if exists batches_touch_updated_at on public.batches;
create trigger batches_touch_updated_at
  before update on public.batches
  for each row execute procedure public.touch_updated_at();

alter table public.profiles enable row level security;
alter table public.roles enable row level security;
alter table public.farms enable row level security;
alter table public.batches enable row level security;
alter table public.trace_events enable row level security;
alter table public.distributor_services enable row level security;
alter table public.shipments enable row level security;
alter table public.shipment_checkpoints enable row level security;
alter table public.qr_codes enable row level security;
alter table public.reviews enable row level security;
alter table public.scan_logs enable row level security;
alter table public.saved_batches enable row level security;
alter table public.moderation_logs enable row level security;

create policy "Roles are readable for account and admin flows"
  on public.roles for select
  using (true);

create policy "Profiles are visible to their owner and admins"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.is_admin());
create policy "Users may update their own basic profile"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()) or public.is_admin())
  with check (id = (select auth.uid()) or public.is_admin());

create policy "Farm owners and admins read farms"
  on public.farms for select to authenticated
  using (owner_id = (select auth.uid()) or public.is_admin());
create policy "Approved farmers manage their farms"
  on public.farms for all to authenticated
  using (owner_id = (select auth.uid()) and public.current_user_role() = 'farmer' and public.is_approved_business_user())
  with check (owner_id = (select auth.uid()) and public.current_user_role() = 'farmer' and public.is_approved_business_user());

create policy "Public and permitted users read batches"
  on public.batches for select
  using (
    (is_public and status <> 'Dibekukan' and (expires_at is null or expires_at >= current_date))
    or created_by = (select auth.uid())
    or public.is_admin()
    or exists (
      select 1 from public.shipments s
      where s.batch_id = batches.id
        and (s.farmer_id = (select auth.uid()) or s.distributor_id = (select auth.uid()))
    )
  );
create policy "Approved farmers create batches"
  on public.batches for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and public.current_user_role() = 'farmer'
    and public.is_approved_business_user()
  );
create policy "Owners edit unlocked batches and admins manage all"
  on public.batches for update to authenticated
  using (
    public.is_admin()
    or (created_by = (select auth.uid()) and locked_at is null and public.current_user_role() = 'farmer')
  )
  with check (
    public.is_admin()
    or (created_by = (select auth.uid()) and locked_at is null and public.current_user_role() = 'farmer')
  );
create policy "Admins delete batches"
  on public.batches for delete to authenticated
  using (public.is_admin());

create policy "Trace events follow batch visibility"
  on public.trace_events for select
  using (
    exists (select 1 from public.batches b where b.id = batch_id)
    and (
      exists (select 1 from public.batches b where b.id = batch_id and b.is_public and b.status <> 'Dibekukan')
      or actor_id = (select auth.uid())
      or public.is_admin()
    )
  );
create policy "Approved supply-chain actors append trace events"
  on public.trace_events for insert to authenticated
  with check (
    actor_id = (select auth.uid())
    and public.is_approved_business_user()
    and exists (
      select 1 from public.batches b
      where b.id = batch_id
        and (b.created_by = (select auth.uid()) or public.is_admin()
          or exists (select 1 from public.shipments s where s.batch_id = b.id and s.distributor_id = (select auth.uid())))
    )
  );

create policy "Active services are public"
  on public.distributor_services for select
  using (is_active or owner_id = (select auth.uid()) or public.is_admin());
create policy "Approved distributors manage own services"
  on public.distributor_services for all to authenticated
  using (owner_id = (select auth.uid()) and public.current_user_role() = 'distributor' and public.is_approved_business_user())
  with check (owner_id = (select auth.uid()) and public.current_user_role() = 'distributor' and public.is_approved_business_user());

create policy "Shipment participants and admins read shipments"
  on public.shipments for select to authenticated
  using (farmer_id = (select auth.uid()) or distributor_id = (select auth.uid()) or public.is_admin());
create policy "Approved distributors view open shipment requests"
  on public.shipments for select to authenticated
  using (
    distributor_id is null
    and status = 'Menunggu penawaran'
    and public.current_user_role() = 'distributor'
    and public.is_approved_business_user()
  );
create policy "Farmers create shipment requests"
  on public.shipments for insert to authenticated
  with check (farmer_id = (select auth.uid()) and public.current_user_role() = 'farmer' and public.is_approved_business_user());
create policy "Participants update shipments"
  on public.shipments for update to authenticated
  using (farmer_id = (select auth.uid()) or distributor_id = (select auth.uid()) or public.is_admin())
  with check (farmer_id = (select auth.uid()) or distributor_id = (select auth.uid()) or public.is_admin());
create policy "Approved distributors may claim open shipment requests"
  on public.shipments for update to authenticated
  using (
    distributor_id is null
    and status = 'Menunggu penawaran'
    and public.current_user_role() = 'distributor'
    and public.is_approved_business_user()
  )
  with check (distributor_id = (select auth.uid()));

create policy "Shipment participants read checkpoints"
  on public.shipment_checkpoints for select to authenticated
  using (
    exists (select 1 from public.shipments s where s.id = shipment_id and
      (s.farmer_id = (select auth.uid()) or s.distributor_id = (select auth.uid())))
    or public.is_admin()
  );
create policy "Approved shipment actors add checkpoints"
  on public.shipment_checkpoints for insert to authenticated
  with check (
    actor_id = (select auth.uid()) and public.is_approved_business_user()
    and exists (select 1 from public.shipments s where s.id = shipment_id and
      (s.farmer_id = (select auth.uid()) or s.distributor_id = (select auth.uid())))
  );

create policy "QR codes visible with public or owned batches"
  on public.qr_codes for select
  using (
    not is_revoked and exists (select 1 from public.batches b where b.id = batch_id and b.is_public)
    or created_by = (select auth.uid()) or public.is_admin()
  );
create policy "Batch owners create QR codes"
  on public.qr_codes for insert to authenticated
  with check (created_by = (select auth.uid()) and exists (
    select 1 from public.batches b where b.id = batch_id and b.created_by = (select auth.uid())
  ));
create policy "Admins revoke QR codes"
  on public.qr_codes for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "Published reviews are public"
  on public.reviews for select
  using (status = 'published' or author_id = (select auth.uid()) or public.is_admin());
create policy "Consumers review public batches"
  on public.reviews for insert
  with check (
    author_id = (select auth.uid())
    and exists (select 1 from public.batches b where b.id = batch_id and b.is_public)
    and public.current_user_role() = 'consumer'
  );
create policy "Admins moderate reviews"
  on public.reviews for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "Anyone may add a scan log for a known batch"
  on public.scan_logs for insert
  with check (
    (user_id is null or user_id = (select auth.uid()))
    and (batch_id is null or exists (select 1 from public.batches b where b.id = batch_id and b.is_public))
  );
create policy "Only admins read scan logs"
  on public.scan_logs for select to authenticated using (public.is_admin());
create policy "Consumers read their own scan history"
  on public.scan_logs for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Consumers save their own public batches"
  on public.saved_batches for all to authenticated
  using (
    user_id = (select auth.uid())
    and public.current_user_role() = 'consumer'
    and exists (select 1 from public.batches b where b.id = batch_id and b.is_public)
  )
  with check (
    user_id = (select auth.uid())
    and public.current_user_role() = 'consumer'
    and exists (select 1 from public.batches b where b.id = batch_id and b.is_public)
  );

create policy "Admins read moderation logs"
  on public.moderation_logs for select to authenticated using (public.is_admin());
create policy "Admins append moderation logs"
  on public.moderation_logs for insert to authenticated with check (public.is_admin() and actor_id = (select auth.uid()));

grant usage on schema public to anon, authenticated;
grant select on public.batches, public.trace_events, public.reviews to anon, authenticated;
grant select on public.roles to anon, authenticated;
grant select on public.profile_access to anon, authenticated;
grant insert on public.reviews, public.scan_logs to anon, authenticated;
grant select, insert, update, delete on public.profiles, public.farms, public.batches,
  public.trace_events, public.distributor_services, public.shipments,
  public.shipment_checkpoints, public.qr_codes, public.reviews,
  public.scan_logs, public.saved_batches, public.moderation_logs to authenticated;
grant select on public.distributor_services to anon;
