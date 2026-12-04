-- =====================================================================
-- Okumkom Data Dashboard — Step 1: users, roles and approval
-- Run this once in Supabase: Dashboard > SQL Editor > New query > Run
-- =====================================================================
--
-- How access works
--   1. Anyone signs in with Google. A profile is created with status 'pending'.
--   2. A pending user sees only the "waiting for approval" screen and
--      cannot read any data (enforced here by Row Level Security).
--   3. An admin approves the user and gives them a role.
--   4. A role is a list of permissions, e.g. 'bsf.view', 'ffaa.edit'.
--
-- Permission keys used by the app
--   bsf.view      see the Okumkom BSF Farm workspace and its reports
--   bsf.edit      add and edit BSF records
--   bsf.import    import BSF spreadsheets
--   ffaa.view     see the FFAA workspace and its reports
--   ffaa.edit     add and edit FFAA records
--   ffaa.import   import FFAA spreadsheets
--   admin.manage  approve users, assign roles, manage roles (implies everything)
-- =====================================================================

-- ---------- Roles ----------
create table if not exists public.roles (
  id           uuid primary key default gen_random_uuid(),
  name         text not null unique,
  description  text,
  permissions  text[] not null default '{}',
  is_system    boolean not null default false,  -- system roles cannot be deleted
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- ---------- Profiles (one per signed-in Google account) ----------
create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  email         text not null,
  full_name     text,
  avatar_url    text,
  status        text not null default 'pending'
                check (status in ('pending', 'approved', 'rejected', 'disabled')),
  role_id       uuid references public.roles(id) on delete set null,
  approved_by   uuid references public.profiles(id) on delete set null,
  approved_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint approved_needs_role check (status <> 'approved' or role_id is not null)
);

create index if not exists profiles_status_idx on public.profiles(status);

-- ---------- Create a pending profile when someone signs in for the first time ----------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Permission helpers (used by RLS here and in later steps) ----------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from profiles p
    join roles r on r.id = p.role_id
    where p.id = auth.uid()
      and p.status = 'approved'
      and 'admin.manage' = any (r.permissions)
  );
$$;

create or replace function public.has_permission(perm text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from profiles p
    join roles r on r.id = p.role_id
    where p.id = auth.uid()
      and p.status = 'approved'
      and (perm = any (r.permissions) or 'admin.manage' = any (r.permissions))
  );
$$;

-- ---------- Keep updated_at current ----------
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists roles_touch on public.roles;
create trigger roles_touch before update on public.roles
  for each row execute function public.touch_updated_at();

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

-- ---------- Safety rules ----------
-- 1. Users cannot change their own status or role (only an admin can, and not on themselves).
-- 2. There must always be at least one approved admin.
-- 3. The Admin role must keep 'admin.manage'.
create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  remaining_admins int;
begin
  -- Changes made from the SQL editor (no signed-in user) are allowed, e.g. bootstrapping the first admin.
  if auth.uid() is null then
    return new;
  end if;

  if new.id = auth.uid()
     and (new.status is distinct from old.status or new.role_id is distinct from old.role_id) then
    raise exception 'You cannot change your own status or role. Ask another admin.';
  end if;

  -- Only check when this change could remove an admin (the row was an approved admin before).
  if (new.status is distinct from old.status or new.role_id is distinct from old.role_id)
     and old.status = 'approved'
     and exists (select 1 from roles r where r.id = old.role_id and 'admin.manage' = any (r.permissions)) then
    -- Count admins as they would be after this change.
    select count(*) into remaining_admins
    from (
      select case when p.id = new.id then new.status  else p.status  end as st,
             case when p.id = new.id then new.role_id else p.role_id end as rid
      from profiles p
    ) x
    join roles r on r.id = x.rid
    where x.st = 'approved'
      and 'admin.manage' = any (r.permissions);
    if remaining_admins = 0 then
      raise exception 'There must always be at least one approved admin.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile_update();

create or replace function public.guard_role_change()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    if old.is_system then
      raise exception 'System roles cannot be deleted.';
    end if;
    return old;
  end if;

  if old.name = 'Admin' and old.is_system and not ('admin.manage' = any (new.permissions)) then
    raise exception 'The Admin role must keep the admin.manage permission.';
  end if;
  if old.is_system and new.name is distinct from old.name then
    raise exception 'System roles cannot be renamed.';
  end if;
  return new;
end;
$$;

drop trigger if exists roles_guard on public.roles;
create trigger roles_guard before update or delete on public.roles
  for each row execute function public.guard_role_change();

-- ---------- Row Level Security ----------
alter table public.roles    enable row level security;
alter table public.profiles enable row level security;

-- Profiles: you can read your own profile; admins can read and update everyone.
drop policy if exists "profiles: read own or admin" on public.profiles;
create policy "profiles: read own or admin" on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_admin());

drop policy if exists "profiles: admin update" on public.profiles;
create policy "profiles: admin update" on public.profiles
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "profiles: admin delete" on public.profiles;
create policy "profiles: admin delete" on public.profiles
  for delete to authenticated
  using (public.is_admin() and id <> auth.uid());

-- Roles: any signed-in user can read role names and permissions (needed to load their own access);
-- only admins can create, change or delete roles.
drop policy if exists "roles: read" on public.roles;
create policy "roles: read" on public.roles
  for select to authenticated
  using (true);

drop policy if exists "roles: admin insert" on public.roles;
create policy "roles: admin insert" on public.roles
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists "roles: admin update" on public.roles;
create policy "roles: admin update" on public.roles
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "roles: admin delete" on public.roles;
create policy "roles: admin delete" on public.roles
  for delete to authenticated
  using (public.is_admin());

-- ---------- Starting roles ----------
insert into public.roles (name, description, permissions, is_system) values
  ('Admin',
   'Full access. Approves users and manages roles.',
   array['admin.manage','bsf.view','bsf.edit','bsf.import','ffaa.view','ffaa.edit','ffaa.import'],
   true),
  ('Stock Data Officer',
   'Enters and imports BSF and FFAA records; sees all reports.',
   array['bsf.view','bsf.edit','bsf.import','ffaa.view','ffaa.edit','ffaa.import'],
   true),
  ('Viewer',
   'Read-only access to both workspaces and their reports.',
   array['bsf.view','ffaa.view'],
   false)
on conflict (name) do nothing;
