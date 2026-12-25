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

do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'role_id'
  ) then
    alter table public.profiles add column role_id uuid;
  end if;
end;
$$;

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'role'
  ) then
    execute $sql$
      update public.profiles p
      set role_id = r.id
      from public.roles r
      where p.role_id is null
        and r.slug = p.role::text
    $sql$;
  end if;
end;
$$;

update public.profiles p
set role_id = r.id
from public.roles r
where p.role_id is null
  and r.slug = 'consumer';

alter table public.profiles
  alter column role_id set not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_role_id_fkey'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_role_id_fkey
      foreign key (role_id) references public.roles(id);
  end if;
end;
$$;

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'role'
  ) then
    alter table public.profiles drop column role;
  end if;
end;
$$;

alter table public.roles enable row level security;

drop policy if exists "Roles are readable for account and admin flows" on public.roles;
create policy "Roles are readable for account and admin flows"
  on public.roles for select
  using (true);

create or replace view public.profile_access
with (security_invoker = true)
as
  select p.*, r.slug as role, r.name as role_name
  from public.profiles p
  join public.roles r on r.id = p.role_id;

grant select on public.roles to anon, authenticated;
grant select on public.profile_access to anon, authenticated;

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

  select id into assigned_role_id
  from public.roles
  where slug = requested_role;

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

create or replace function public.protect_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  admin_count integer;
begin
  if auth.uid() = old.id and not public.is_admin() then
    new.role_id := old.role_id;
    new.approval_status := old.approval_status;
    new.email := old.email;
  end if;

  if (
    select r.slug
    from public.roles r
    where r.id = old.role_id
  ) = 'admin'
  and (
    select r.slug
    from public.roles r
    where r.id = new.role_id
  ) <> 'admin' then
    perform pg_advisory_xact_lock(hashtext('agrotrace-admin-role-change'));
    select count(*) into admin_count
    from public.profiles p
    join public.roles r on r.id = p.role_id
    where r.slug = 'admin';
    if admin_count <= 1 then
      raise exception 'Akun admin terakhir tidak dapat diturunkan rolenya';
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.set_user_access(
  target_user_id uuid,
  new_role text,
  new_approval_status text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  existing_role text;
  new_role_id uuid;
  admin_count integer;
begin
  if not public.is_admin() then
    raise exception 'Hanya admin yang dapat mengubah role dan status akun';
  end if;

  if new_role is null or new_role not in ('farmer', 'distributor', 'consumer', 'admin') then
    raise exception 'Role tidak valid';
  end if;

  if new_approval_status is null or new_approval_status not in ('pending', 'approved', 'rejected', 'suspended') then
    raise exception 'Status persetujuan tidak valid';
  end if;

  perform pg_advisory_xact_lock(hashtext('agrotrace-admin-role-change'));

  select r.slug into existing_role
  from public.profiles p
  join public.roles r on r.id = p.role_id
  where p.id = target_user_id;

  if existing_role is null then
    raise exception 'Pengguna tidak ditemukan';
  end if;

  if existing_role = 'admin' and new_role <> 'admin' then
    select count(*) into admin_count
    from public.profiles p
    join public.roles r on r.id = p.role_id
    where r.slug = 'admin';
    if admin_count <= 1 then
      raise exception 'Akun admin terakhir tidak dapat diturunkan rolenya';
    end if;
  end if;

  select id into new_role_id
  from public.roles
  where slug = new_role;

  update public.profiles
  set role_id = new_role_id,
      approval_status = new_approval_status
  where id = target_user_id;

  insert into public.moderation_logs (actor_id, target_type, target_id, action, note)
  values (
    auth.uid(),
    'profile',
    target_user_id::text,
    'access_updated',
    format('role: %s to %s; approval: %s', existing_role, new_role, new_approval_status)
  );

  return true;
end;
$$;

revoke all on function public.set_user_access(uuid, text, text) from public;
grant execute on function public.set_user_access(uuid, text, text) to authenticated;
