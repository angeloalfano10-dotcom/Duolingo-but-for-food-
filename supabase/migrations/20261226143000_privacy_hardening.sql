-- C11 follow-up: harden account deletion, shared-household ownership, export scope and
-- photo cleanup races without rewriting the earlier privacy migration.

-- Current photo keys that must be removed for an account. This is evaluated at cleanup time so
-- a photo that finished uploading after deletion started is still included.
create function butterthumb_private.account_photo_keys(actor uuid)
returns setof text
language sql stable security definer set search_path = '' as $$
  select distinct photos.name
  from storage.objects photos
  join butterthumb_private.account_deletions job on job.user_id = actor
  where photos.bucket_id = 'household-photos'
    and (
      photos.owner_id = actor::text
      or exists (
        select 1 from butterthumb_private.photo_uploads upload
        where upload.object_key = photos.name and upload.user_id = actor
      )
      or butterthumb_private.photo_household(photos.name) = any(job.retiring_households)
      or exists (
        select 1 from butterthumb_private.account_deletion_photos queued
        where queued.user_id = actor and queued.object_key = photos.name
      )
    );
$$;

-- Lock the departing member's households before reading remaining members. The membership
-- trigger takes FOR KEY SHARE on households, so this prevents a concurrent invitation from
-- joining a household that is about to be retired.
create or replace function public.prepare_account_deletion(actor uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  household_ids uuid[];
  household_id_value uuid;
  departing_role text;
  replacement uuid;
  retiring uuid[] := '{}';
begin
  perform pg_advisory_xact_lock(hashtextextended('butterthumb-account:' || actor::text, 0));
  if exists (select 1 from butterthumb_private.account_deletions where user_id = actor) then
    return;
  end if;
  if exists (
    select 1 from butterthumb_private.photo_uploads
    where user_id = actor and completed_at is null and started_at > now() - interval '10 minutes'
  ) then
    raise exception using errcode = 'PT409', message = 'Wait for the current photo upload to finish.';
  end if;

  insert into butterthumb_private.account_deletions(user_id) values (actor);

  select coalesce(array_agg(m.household_id order by m.household_id), '{}'::uuid[])
  into household_ids
  from public.household_members m
  where m.user_id = actor;

  foreach household_id_value in array household_ids loop
    perform 1 from public.households h where h.id = household_id_value for update;
  end loop;

  foreach household_id_value in array household_ids loop
    select m.role into departing_role
    from public.household_members m
    where m.household_id = household_id_value and m.user_id = actor;
    if not found then
      continue;
    end if;

    select m.user_id into replacement
    from public.household_members m
    where m.household_id = household_id_value and m.user_id <> actor
    order by (m.role = 'owner') desc, m.joined_at, m.user_id
    limit 1;

    if replacement is null then
      retiring := array_append(retiring, household_id_value);
    elsif departing_role = 'owner' or not exists (
      select 1 from public.household_members m
      where m.household_id = household_id_value and m.role = 'owner'
    ) then
      update public.household_members m
      set role = 'owner'
      where m.household_id = household_id_value and m.user_id = replacement;
    end if;
  end loop;

  if cardinality(retiring) > 0 then
    update butterthumb_private.account_deletions
    set retiring_households = retiring
    where user_id = actor;
  end if;

  insert into butterthumb_private.account_deletion_photos(user_id, object_key)
  select actor, photos.name
  from storage.objects photos
  where photos.bucket_id = 'household-photos'
    and (
      photos.owner_id = actor::text
      or exists (
        select 1 from butterthumb_private.photo_uploads upload
        where upload.object_key = photos.name and upload.user_id = actor
      )
      or butterthumb_private.photo_household(photos.name) = any(retiring)
    )
  on conflict do nothing;

  delete from public.household_members m where m.user_id = actor;
end;
$$;

create or replace function public.account_deletion_photos(actor uuid)
returns table (object_key text)
language sql stable security definer set search_path = '' as $$
  select photos.key as object_key
  from butterthumb_private.account_photo_keys(actor) as photos(key)
  order by photos.key
  limit 100;
$$;

create or replace function public.remove_account_data(actor uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  job butterthumb_private.account_deletions;
begin
  select * into job from butterthumb_private.account_deletions where user_id = actor for update;
  if not found then
    raise exception using errcode = '42501', message = 'Account deletion has not started.';
  end if;
  if job.data_removed_at is not null then
    return true;
  end if;
  if exists (select 1 from public.account_deletion_photos(actor)) then
    return false;
  end if;

  with doomed as (
    select queued.object_key from butterthumb_private.account_deletion_photos queued
    where queued.user_id = actor
    union
    select upload.object_key from butterthumb_private.photo_uploads upload
    where upload.user_id = actor
  )
  update public.dishes d
  set photo_key = null
  from doomed where d.photo_key = doomed.object_key;

  with doomed as (
    select queued.object_key from butterthumb_private.account_deletion_photos queued
    where queued.user_id = actor
    union
    select upload.object_key from butterthumb_private.photo_uploads upload
    where upload.user_id = actor
  )
  update public.cooks c
  set photo_key = null
  from doomed where c.photo_key = doomed.object_key;

  -- The queue and upload ledger are only needed until the photo objects are gone; clear
  -- them with the rest of the account's personal records instead of waiting for Auth cascade.
  delete from butterthumb_private.account_deletion_photos where user_id = actor;
  delete from butterthumb_private.photo_uploads where user_id = actor;

  -- Authored cooks, their proposals and their attached personal data go with the account.
  delete from public.cooks where cooked_by = actor;

  -- Invitations addressed to this account's email contain its personal data.
  delete from public.household_invites
  where email = (select lower(btrim(u.email)) from auth.users u where u.id = actor);

  -- C8 shopping list rows live with the household. Keep shared items and amounts, but
  -- remove the departing member's attribution and personal tick requests.
  if to_regclass('public.shopping_list_contributions') is not null then
    execute 'update public.shopping_list_contributions set created_by = null where created_by = $1'
      using actor;
  end if;
  if to_regclass('public.shopping_list_items') is not null then
    execute 'update public.shopping_list_items set ticked_by = null where ticked_by = $1'
      using actor;
  end if;
  if to_regclass('public.shopping_list_tick_requests') is not null then
    execute 'delete from public.shopping_list_tick_requests where actor_id = $1'
      using actor;
  end if;

  -- C10 records are personal usage and billing data.
  if to_regclass('butterthumb_private.ai_requests') is not null then
    execute 'delete from butterthumb_private.ai_requests where user_id = $1'
      using actor;
  end if;
  if to_regclass('butterthumb_private.entitlement_snapshots') is not null then
    execute 'delete from butterthumb_private.entitlement_snapshots where user_id = $1'
      using actor;
  end if;
  if to_regclass('butterthumb_private.household_subscriptions') is not null then
    execute 'delete from butterthumb_private.household_subscriptions where sponsor_id = $1'
      using actor;
  end if;

  -- Only retire a household if it is genuinely empty of members at cleanup time.
  delete from public.households h
  where h.id = any(job.retiring_households)
    and not exists (
      select 1 from public.household_members m where m.household_id = h.id
    );

  update butterthumb_private.account_deletions
  set data_removed_at = clock_timestamp()
  where user_id = actor;
  return true;
end;
$$;

create or replace function public.export_account_data(actor uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  member_of uuid[];
  actor_email text;
  data jsonb;
  extra jsonb;
begin
  select coalesce(array_agg(m.household_id order by m.household_id), '{}'::uuid[])
  into member_of
  from public.household_members m
  where m.user_id = actor;

  select lower(btrim(u.email)) into actor_email
  from auth.users u where u.id = actor;

  data := jsonb_build_object(
    'account', (
      select jsonb_build_object('id', u.id, 'email', u.email, 'phone', u.phone,
        'createdAt', u.created_at, 'emailConfirmedAt', u.email_confirmed_at,
        'phoneConfirmedAt', u.phone_confirmed_at, 'lastSignInAt', u.last_sign_in_at,
        'userMetadata', u.raw_user_meta_data)
      from auth.users u where u.id = actor
    ),
    'households', coalesce((
      select jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name, 'role', m.role,
          'joinedAt', m.joined_at, 'createdAt', h.created_at)
        order by m.joined_at, h.id)
      from public.households h
      join public.household_members m on m.household_id = h.id
      where m.user_id = actor
    ), '[]'::jsonb),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'householdId', p.household_id,
          'name', p.name, 'allergies', p.allergies, 'dislikes', p.dislikes, 'loves', p.loves)
        order by p.household_id, p.id)
      from public.people p
      where p.household_id = any(member_of)
    ), '[]'::jsonb),
    'dishes', coalesce((
      select jsonb_agg(to_jsonb(d) order by d.id)
      from public.dishes d
      where d.household_id = any(member_of)
    ), '[]'::jsonb),
    'versions', coalesce((
      select jsonb_agg(butterthumb_private.version_json(v) order by v.dish_id, v.number)
      from public.recipe_versions v
      where v.household_id = any(member_of)
    ), '[]'::jsonb),
    'proposals', coalesce((
      select jsonb_agg(to_jsonb(p) order by p.id)
      from public.recipe_proposals p
      where p.household_id = any(member_of)
    ), '[]'::jsonb),
    'cooks', coalesce((
      select jsonb_agg(to_jsonb(c) - 'client_mutation_id' order by c.cooked_at, c.id)
      from public.cooks c
      where c.cooked_by = actor
    ), '[]'::jsonb),
    'invites', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'householdId', i.household_id,
          'email', i.email, 'createdAt', i.created_at, 'expiresAt', i.expires_at,
          'acceptedAt', i.accepted_at, 'revokedAt', i.revoked_at)
        order by i.created_at, i.id)
      from public.household_invites i
      where i.email = actor_email
        or exists (
          select 1 from public.household_members m
          where m.household_id = i.household_id and m.user_id = actor and m.role = 'owner'
        )
    ), '[]'::jsonb),
    'photoKeys', coalesce((
      select jsonb_agg(photos.name order by photos.name)
      from storage.objects photos
      where photos.bucket_id = 'household-photos'
        and butterthumb_private.photo_household(photos.name) = any(member_of)
    ), '[]'::jsonb),
    'photoUploads', coalesce((
      select jsonb_agg(jsonb_build_object('objectKey', upload.object_key,
          'householdId', upload.household_id, 'startedAt', upload.started_at,
          'completedAt', upload.completed_at) order by upload.started_at, upload.object_key)
      from butterthumb_private.photo_uploads upload
      where upload.user_id = actor
    ), '[]'::jsonb)
  );

  if to_regclass('butterthumb_private.ai_requests') is not null then
    execute $q$
      select jsonb_build_object('aiRequests', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', r.id, 'householdId', r.household_id, 'feature', r.feature,
          'dishId', r.dish_id, 'model', r.model, 'createdAt', r.created_at,
          'finishedAt', r.finished_at, 'outcome', r.outcome,
          'inputTokens', r.input_tokens, 'outputTokens', r.output_tokens,
          'costUsd', r.cost_usd
        ) order by r.created_at, r.id)
        from butterthumb_private.ai_requests r where r.user_id = $1
      ), '[]'::jsonb))
    $q$ into extra using actor;
    data := data || extra;
  end if;

  if to_regclass('butterthumb_private.entitlement_snapshots') is not null then
    execute $q$
      select jsonb_build_object(
        'entitlements', coalesce((
          select jsonb_agg(jsonb_build_object(
            'plusActive', e.plus_active, 'plusUntil', e.plus_until,
            'householdActive', e.household_active, 'householdUntil', e.household_until,
            'observedAt', e.observed_at
          ))
          from butterthumb_private.entitlement_snapshots e where e.user_id = $1
        ), '[]'::jsonb),
        'householdSubscriptions', coalesce((
          select jsonb_agg(jsonb_build_object('householdId', s.household_id) order by s.household_id)
          from butterthumb_private.household_subscriptions s where s.sponsor_id = $1
        ), '[]'::jsonb),
        'sponsoredHouseholds', coalesce((
          select jsonb_agg(jsonb_build_object('householdId', s.household_id) order by s.household_id)
          from butterthumb_private.household_subscriptions s
          where s.sponsor_id <> $1 and s.household_id = any($2)
        ), '[]'::jsonb)
      )
    $q$ into extra using actor, member_of;
    data := data || extra;
  end if;

  if to_regclass('public.shopping_list_items') is not null then
    execute $q$
      select jsonb_build_object('shoppingList', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', i.id, 'householdId', i.household_id, 'name', i.name,
          'amount', i.amount_text, 'aisle', i.aisle, 'forDishes', to_jsonb(i.for_dishes),
          'probablyHave', i.probably_have, 'ticked', i.ticked, 'version', i.version,
          'tickedBy', i.ticked_by, 'tickedAt', i.ticked_at
        ) order by i.household_id, i.id)
        from public.shopping_list_items i where i.household_id = any($1)
      ), '[]'::jsonb))
    $q$ into extra using member_of;
    data := data || extra;
  end if;

  if to_regclass('public.shopping_list_contributions') is not null then
    execute $q$
      select jsonb_build_object('shoppingContributions', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', c.id, 'householdId', c.household_id, 'itemId', c.item_id,
          'sourceKind', c.source_kind, 'dishId', c.dish_id, 'ingredientId', c.ingredient_id,
          'quantity', c.quantity, 'unit', c.unit, 'estimated', c.estimated,
          'createdAt', c.created_at, 'clientMutationId', c.client_mutation_id
        ) order by c.created_at, c.id)
        from public.shopping_list_contributions c where c.created_by = $1
      ), '[]'::jsonb))
    $q$ into extra using actor;
    data := data || extra;
  end if;

  if to_regclass('public.shopping_list_tick_requests') is not null then
    execute $q$
      select jsonb_build_object('shoppingTicks', coalesce((
        select jsonb_agg(jsonb_build_object(
          'householdId', r.household_id, 'mutationId', r.mutation_id,
          'itemId', r.item_id, 'ticked', r.ticked,
          'resultingVersion', r.resulting_version, 'createdAt', r.created_at
        ) order by r.created_at, r.mutation_id)
        from public.shopping_list_tick_requests r where r.actor_id = $1
      ), '[]'::jsonb))
    $q$ into extra using actor;
    data := data || extra;
  end if;

  return data;
end;
$$;

revoke all on function butterthumb_private.account_photo_keys(uuid)
  from public, anon, authenticated, service_role;

revoke all on function public.prepare_account_deletion(uuid), public.account_deletion_photos(uuid),
  public.remove_account_data(uuid), public.export_account_data(uuid)
  from public, anon, authenticated;
grant execute on function public.prepare_account_deletion(uuid), public.account_deletion_photos(uuid),
  public.remove_account_data(uuid), public.export_account_data(uuid) to service_role;
