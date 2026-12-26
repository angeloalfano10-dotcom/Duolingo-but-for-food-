create table butterthumb_private.photo_uploads (
  object_key text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  started_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz
);
create index photo_uploads_by_user on butterthumb_private.photo_uploads(user_id);

create table butterthumb_private.account_deletions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  retiring_households uuid[] not null default '{}',
  started_at timestamptz not null default clock_timestamp(),
  data_removed_at timestamptz
);

create table butterthumb_private.account_deletion_photos (
  user_id uuid not null references butterthumb_private.account_deletions(user_id) on delete cascade,
  object_key text not null,
  primary key (user_id, object_key)
);

create function butterthumb_private.lock_active_account(actor uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('butterthumb-account:' || actor::text, 0));
  if exists (select 1 from butterthumb_private.account_deletions where user_id = actor) then
    raise exception using errcode = '42501', message = 'This account is being deleted.';
  end if;
end;
$$;

create function butterthumb_private.check_new_membership()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform butterthumb_private.lock_active_account(new.user_id);
  perform 1 from public.households where id = new.household_id for key share;
  if exists (select 1 from butterthumb_private.account_deletions where new.household_id = any(retiring_households)) then
    raise exception using errcode = '42501', message = 'This household is being deleted.';
  end if;
  return new;
end;
$$;
create trigger check_active_household_member before insert on public.household_members
  for each row execute function butterthumb_private.check_new_membership();

create function butterthumb_private.check_cook_writer()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.cooked_by is not null then
    perform butterthumb_private.lock_active_account(new.cooked_by);
  end if;
  return new;
end;
$$;
create trigger check_active_cook_writer before insert on public.cooks
  for each row execute function butterthumb_private.check_cook_writer();

create function public.begin_private_photo(actor uuid, household uuid, upload_id uuid, digest text)
returns text language plpgsql security definer set search_path = '' as $$
declare target_key text := household::text || '/' || upload_id::text || '.jpg';
  existing butterthumb_private.photo_uploads;
begin
  perform butterthumb_private.lock_active_account(actor);
  perform butterthumb_private.assert_actor_membership(actor, household);

  select * into existing from butterthumb_private.photo_uploads where object_key = target_key;
  if found then
    if existing.user_id <> actor or existing.sha256 is distinct from digest then
      raise exception using errcode = '23505', message = 'This photo save key is already in use.';
    end if;
    if existing.completed_at is null then
      update butterthumb_private.photo_uploads set started_at = clock_timestamp() where object_key = target_key;
    elsif not exists (select 1 from storage.objects where bucket_id = 'household-photos' and name = target_key) then
      raise exception using errcode = '23505', message = 'This photo was deleted. Use a new save key.';
    end if;
  else
    if exists (select 1 from storage.objects where bucket_id = 'household-photos' and name = target_key) then
      raise exception using errcode = '23505', message = 'This photo save key is already in use.';
    end if;
    insert into butterthumb_private.photo_uploads(object_key, user_id, household_id, sha256)
    values (target_key, actor, household, digest);
  end if;
  return target_key;
end;
$$;

create function public.finish_private_photo(actor uuid, photo_key text)
returns void language sql security definer set search_path = '' as $$
  update butterthumb_private.photo_uploads set completed_at = clock_timestamp()
  where object_key = photo_key and user_id = actor and exists (
    select 1 from storage.objects where bucket_id = 'household-photos' and name = photo_key
  );
$$;

create function butterthumb_private.owns_clean_photo(photo_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from butterthumb_private.photo_uploads where object_key = photo_key and user_id = auth.uid());
$$;

-- Only the trusted server may upload new household photos. Existing rows keep their original uploader rights.
drop policy household_photo_upload on storage.objects;
alter policy household_photo_delete on storage.objects using (bucket_id = 'household-photos'
  and butterthumb_private.is_household_member(butterthumb_private.photo_household(name))
  and (owner_id = (select auth.uid())::text or butterthumb_private.owns_clean_photo(name)
    or butterthumb_private.is_household_owner(butterthumb_private.photo_household(name))));

create function public.prepare_account_deletion(actor uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare membership record;
  replacement uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('butterthumb-account:' || actor::text, 0));
  if exists (select 1 from butterthumb_private.account_deletions where user_id = actor) then return; end if;
  if exists (select 1 from butterthumb_private.photo_uploads where user_id = actor
      and completed_at is null and started_at > now() - interval '2 minutes') then
    raise exception using errcode = 'PT409', message = 'Wait for the current photo upload to finish.';
  end if;
  insert into butterthumb_private.account_deletions(user_id) values (actor);

  for membership in
    select m.household_id, m.role from public.household_members m
    join public.households h on h.id = m.household_id
    where m.user_id = actor order by m.household_id for update of h
  loop
    select user_id into replacement from public.household_members
    where household_id = membership.household_id and user_id <> actor
    order by (role = 'owner') desc, joined_at, user_id limit 1;
    if replacement is null then
      update butterthumb_private.account_deletions
      set retiring_households = array_append(retiring_households, membership.household_id)
      where user_id = actor;
    elsif membership.role = 'owner' then
      update public.household_members set role = 'owner'
      where household_id = membership.household_id and user_id = replacement;
    end if;
  end loop;

  insert into butterthumb_private.account_deletion_photos(user_id, object_key)
  select actor, s.name from storage.objects s
  join butterthumb_private.account_deletions job on job.user_id = actor
  where s.bucket_id = 'household-photos' and (s.owner_id = actor::text
    or butterthumb_private.photo_household(s.name) = any(job.retiring_households)
    or exists (select 1 from butterthumb_private.photo_uploads p where p.object_key = s.name and p.user_id = actor))
  on conflict do nothing;
  delete from public.household_members where user_id = actor;
end;
$$;

create function public.account_deletion_photos(actor uuid)
returns table (object_key text) language sql stable security definer set search_path = '' as $$
  select p.object_key from butterthumb_private.account_deletion_photos p
  join storage.objects s on s.bucket_id = 'household-photos' and s.name = p.object_key
  where p.user_id = actor order by p.object_key limit 100;
$$;

create function public.remove_account_data(actor uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare job butterthumb_private.account_deletions;
begin
  select * into job from butterthumb_private.account_deletions where user_id = actor for update;
  if not found then raise exception using errcode = '42501', message = 'Account deletion has not started.'; end if;
  if job.data_removed_at is not null then return true; end if;
  if exists (select 1 from public.account_deletion_photos(actor)) then return false; end if;

  update public.dishes d set photo_key = null where exists (
    select 1 from butterthumb_private.account_deletion_photos p where p.user_id = actor and p.object_key = d.photo_key
  );
  update public.cooks c set photo_key = null where exists (
    select 1 from butterthumb_private.account_deletion_photos p where p.user_id = actor and p.object_key = c.photo_key
  );
  delete from public.cooks where cooked_by = actor;
  delete from public.household_invites where email = (
    select lower(btrim(email)) from auth.users where id = actor
  );
  delete from public.households where id = any(job.retiring_households);
  update butterthumb_private.account_deletions set data_removed_at = clock_timestamp() where user_id = actor;
  return true;
end;
$$;

create function public.export_account_data(actor uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with member_of as (select household_id from public.household_members where user_id = actor)
  select jsonb_build_object(
    'account', (select jsonb_build_object('id', id, 'email', email, 'createdAt', created_at) from auth.users where id = actor),
    'households', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name, 'role', m.role, 'joinedAt', m.joined_at))
      from public.households h join public.household_members m on m.household_id = h.id where m.user_id = actor), '[]'),
    'dishes', coalesce((select jsonb_agg(to_jsonb(d)) from public.dishes d join member_of m using (household_id)), '[]'),
    'versions', coalesce((select jsonb_agg(butterthumb_private.version_json(v)) from public.recipe_versions v join member_of m using (household_id)), '[]'),
    'cooks', coalesce((select jsonb_agg(to_jsonb(c) - 'client_mutation_id') from public.cooks c where c.cooked_by = actor), '[]'),
    'photoKeys', coalesce((select jsonb_agg(s.name) from storage.objects s join member_of m
      on m.household_id = butterthumb_private.photo_household(s.name)
      where s.bucket_id = 'household-photos'), '[]')
  );
$$;

revoke all on function butterthumb_private.lock_active_account(uuid), butterthumb_private.check_new_membership(),
  butterthumb_private.check_cook_writer(), butterthumb_private.owns_clean_photo(text)
  from public, anon, authenticated;
grant execute on function butterthumb_private.owns_clean_photo(text) to authenticated;

revoke all on function public.begin_private_photo(uuid, uuid, uuid, text), public.finish_private_photo(uuid, text),
  public.prepare_account_deletion(uuid), public.account_deletion_photos(uuid),
  public.remove_account_data(uuid), public.export_account_data(uuid) from public, anon, authenticated;
grant execute on function public.begin_private_photo(uuid, uuid, uuid, text), public.finish_private_photo(uuid, text),
  public.prepare_account_deletion(uuid), public.account_deletion_photos(uuid),
  public.remove_account_data(uuid), public.export_account_data(uuid) to service_role;
