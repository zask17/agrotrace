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

  if (select r.slug from public.roles r where r.id = old.role_id) = 'admin'
     and (select r.slug from public.roles r where r.id = new.role_id) <> 'admin' then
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
  existing_role_id uuid;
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

  select r.slug, r.id into existing_role, existing_role_id
  from public.profiles p
  join public.roles r on r.id = p.role_id
  where p.id = target_user_id;

  if not found then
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

  select id into new_role_id from public.roles where slug = new_role;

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
