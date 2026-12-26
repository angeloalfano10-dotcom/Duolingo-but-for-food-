create schema butterthumb_private;
revoke all on schema butterthumb_private from public;
grant usage on schema butterthumb_private to authenticated;

create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  created_at timestamptz not null default now()
);

create table public.household_members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id)
);
create index household_members_by_user on public.household_members (user_id, household_id);

create table public.household_invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and strpos(email, '@') > 1),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  revoked_at timestamptz,
  check (expires_at > created_at),
  check (accepted_at is null or revoked_at is null)
);
create index household_invites_by_household on public.household_invites (household_id);

create table public.people (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  allergies text[] not null default '{}',
  dislikes text[] not null default '{}',
  loves text[] not null default '{}',
  unique (household_id, id)
);

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invites enable row level security;
alter table public.people enable row level security;

revoke all on public.households, public.household_members, public.household_invites, public.people
  from public, anon, authenticated;
grant select on public.households, public.household_members, public.household_invites, public.people
  to authenticated;

-- Run as the table owner to avoid recursion through the membership policy.
create function butterthumb_private.is_household_member(household uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.household_members
    where household_id = household and user_id = (select auth.uid())
  );
$$;

create function butterthumb_private.is_household_owner(household uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.household_members
    where household_id = household and user_id = (select auth.uid()) and role = 'owner'
  );
$$;

create policy household_read on public.households for select to authenticated
  using (butterthumb_private.is_household_member(id));
create policy membership_read on public.household_members for select to authenticated
  using (butterthumb_private.is_household_member(household_id));
create policy invite_read on public.household_invites for select to authenticated
  using (butterthumb_private.is_household_owner(household_id));
create policy people_read on public.people for select to authenticated
  using (butterthumb_private.is_household_member(household_id));

create function public.create_household(household_name text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  household uuid;
begin
  if caller is null then
    raise exception using errcode = '42501', message = 'Sign in to create a household.';
  end if;
  insert into public.households (name) values (btrim(household_name)) returning id into household;
  insert into public.household_members (household_id, user_id, role) values (household, caller, 'owner');
  return household;
end;
$$;

create function public.create_household_invite(household uuid, invite_email text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  invite uuid;
begin
  if not butterthumb_private.is_household_owner(household) then
    raise exception using errcode = '42501', message = 'Only a household owner can invite someone.';
  end if;
  insert into public.household_invites (household_id, email)
  values (household, lower(btrim(invite_email))) returning id into invite;
  return invite;
end;
$$;

create function public.accept_household_invite(invite uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  caller_email text;
  invitation public.household_invites%rowtype;
begin
  select lower(btrim(email)) into caller_email
  from auth.users
  where id = caller and email_confirmed_at is not null;

  if caller_email is null then
    raise exception using errcode = '42501', message = 'Sign in with the confirmed email on this invite.';
  end if;

  select * into invitation from public.household_invites where id = invite for update;
  if not found or invitation.email <> caller_email or invitation.expires_at <= clock_timestamp()
       or invitation.accepted_at is not null or invitation.revoked_at is not null then
    raise exception using errcode = '42501', message = 'This household invite is unavailable.';
  end if;

  insert into public.household_members (household_id, user_id, role)
  values (invitation.household_id, caller, 'member')
  on conflict (household_id, user_id) do nothing;

  update public.household_invites set accepted_at = clock_timestamp() where id = invite;
  return invitation.household_id;
end;
$$;

create function public.revoke_household_invite(household uuid, invite uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not butterthumb_private.is_household_owner(household) then
    raise exception using errcode = '42501', message = 'Only a household owner can revoke an invite.';
  end if;

  update public.household_invites set revoked_at = clock_timestamp()
  where id = invite and household_id = household and accepted_at is null and revoked_at is null;
end;
$$;

create function public.save_household_person(
  household uuid, person_name text, person_allergies text[], person_dislikes text[],
  person_loves text[], person uuid default null
)
returns public.people
language plpgsql security definer set search_path = ''
as $$
declare
  saved public.people;
begin
  if not butterthumb_private.is_household_member(household) then
    raise exception using errcode = '42501', message = 'Household unavailable.';
  end if;

  if exists (
    select 1 from unnest(person_allergies || person_dislikes || person_loves) as preference(value)
    where value is null or btrim(value) = ''
  ) then
    raise exception using errcode = '22023', message = 'Preferences must be non-empty strings.';
  end if;

  if person is null then
    insert into public.people (household_id, name, allergies, dislikes, loves)
    values (household, btrim(person_name), person_allergies, person_dislikes, person_loves)
    returning * into saved;
  else
    update public.people
    set name = btrim(person_name), allergies = person_allergies, dislikes = person_dislikes, loves = person_loves
    where id = person and household_id = household
    returning * into saved;

    if not found then
      raise exception using errcode = '42501', message = 'Person unavailable.';
    end if;
  end if;
  return saved;
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('household-photos', 'household-photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']);

-- One immutable object key per upload. Validate before casting user-controlled paths.
create function butterthumb_private.photo_household(object_name text)
returns uuid
language sql immutable set search_path = ''
as $$
  select case
    when object_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$'
      then split_part(object_name, '/', 1)::uuid
  end;
$$;

create policy household_photo_read on storage.objects for select to authenticated
  using (bucket_id = 'household-photos'
    and butterthumb_private.is_household_member(butterthumb_private.photo_household(name)));
create policy household_photo_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'household-photos'
    and butterthumb_private.is_household_member(butterthumb_private.photo_household(name)));
create policy household_photo_delete on storage.objects for delete to authenticated
  using (bucket_id = 'household-photos'
    and butterthumb_private.is_household_member(butterthumb_private.photo_household(name))
    and (owner_id = (select auth.uid())::text
      or butterthumb_private.is_household_owner(butterthumb_private.photo_household(name))));

revoke all on all functions in schema butterthumb_private from public, anon, authenticated;
grant execute on function butterthumb_private.is_household_member(uuid),
  butterthumb_private.is_household_owner(uuid), butterthumb_private.photo_household(text) to authenticated;

revoke all on function public.create_household(text), public.create_household_invite(uuid, text),
  public.accept_household_invite(uuid), public.revoke_household_invite(uuid, uuid),
  public.save_household_person(uuid, text, text[], text[], text[], uuid) from public, anon, authenticated;
grant execute on function public.create_household(text), public.create_household_invite(uuid, text),
  public.accept_household_invite(uuid), public.revoke_household_invite(uuid, uuid),
  public.save_household_person(uuid, text, text[], text[], text[], uuid) to authenticated;
