-- Performance remediation follow-up:
-- 1. Indexes for account-deletion/export predicates, FK cascade columns, photo uploads by
--    household and AI usage by household.
-- 2. Account photo lookup/export using the existing storage.objects (bucket_id, name) index
--    and prefix ranges instead of scanning the whole bucket.
-- 3. A small Postgres-backed fixed-window rate limiter shared by unmetered Edge endpoints and
--    the CPU-heavy read RPCs.

-- 1. Missing indexes ----------------------------------------------------------------
create index if not exists cooks_by_user on public.cooks (cooked_by);
create index if not exists household_invites_by_email on public.household_invites (email);
create index if not exists shopping_contributions_by_creator
  on public.shopping_list_contributions (created_by);
create index if not exists shopping_tick_requests_by_actor
  on public.shopping_list_tick_requests (actor_id);
create index if not exists shopping_list_items_by_ticker
  on public.shopping_list_items (ticked_by);
create index if not exists photo_uploads_by_household
  on butterthumb_private.photo_uploads (household_id);
create index if not exists ai_requests_by_household
  on butterthumb_private.ai_requests (household_id);
create index if not exists ai_requests_by_created
  on butterthumb_private.ai_requests (created_at desc);

-- Best effort: hosted Supabase may not let the migration user own storage.objects. If the
-- index cannot be created, the legacy owner_id photo branch still works with a bounded bucket
-- scan while server-uploaded photos use the indexed photo_uploads ledger.
do $$
begin
  if to_regclass('storage.objects') is not null then
    begin
      execute 'create index if not exists household_photos_owner_idx '
        'on storage.objects (owner_id) where bucket_id = ''household-photos''';
    exception
      when insufficient_privilege then
        raise notice 'Skipping storage.objects owner index: %', sqlerrm;
    end;
  end if;
end;
$$;

-- 2. Rate limiter -------------------------------------------------------------------
-- Counters are stored per action + actor bucket and reset when their fixed window expires, so
-- the table is bounded by active actors x actions rather than by request volume.
create table if not exists butterthumb_private.rate_limit_buckets (
  bucket text primary key,
  window_start timestamptz not null,
  request_count integer not null check (request_count > 0)
);
revoke all on table butterthumb_private.rate_limit_buckets
  from public, anon, authenticated, service_role;

create or replace function butterthumb_private.consume_rate_limit(
  rate_bucket text,
  max_requests integer,
  window_seconds integer
)
returns table (allowed boolean, retry_after integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  now_ts timestamptz := clock_timestamp();
  current_start timestamptz;
  current_count integer;
begin
  if rate_bucket is null or btrim(rate_bucket) = '' then
    raise exception using errcode = '22023', message = 'A rate limit bucket is required.';
  end if;
  if max_requests is null or max_requests < 1 or window_seconds is null or window_seconds < 1 then
    raise exception using errcode = '22023', message = 'Rate limit values must be positive.';
  end if;

  insert into butterthumb_private.rate_limit_buckets as buckets
    (bucket, window_start, request_count)
  values (rate_bucket, now_ts, 1)
  on conflict (bucket) do update set
    window_start = case
      when buckets.window_start <= now_ts - make_interval(secs => window_seconds::double precision)
        then now_ts
      else buckets.window_start
    end,
    request_count = case
      when buckets.window_start <= now_ts - make_interval(secs => window_seconds::double precision)
        then 1
      else buckets.request_count + 1
    end
  returning window_start, request_count into current_start, current_count;

  allowed := current_count <= max_requests;
  retry_after := case when allowed then 0 else greatest(
    1,
    ceil(extract(epoch from (
      current_start + make_interval(secs => window_seconds::double precision) - now_ts
    )))::integer
  ) end;
  return next;
end;
$$;

create or replace function butterthumb_private.enforce_rate_limit(
  rate_bucket text,
  max_requests integer,
  window_seconds integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  decision record;
begin
  select * into decision
  from butterthumb_private.consume_rate_limit(rate_bucket, max_requests, window_seconds);
  if not decision.allowed then
    raise exception using
      errcode = 'PT429',
      message = format('Too many requests. Try again in %s seconds.', decision.retry_after),
      hint = decision.retry_after::text;
  end if;
end;
$$;

create or replace function public.consume_rate_limit(
  rate_bucket text,
  max_requests integer,
  window_seconds integer
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select jsonb_build_object('allowed', decision.allowed, 'retryAfter', decision.retry_after)
  from butterthumb_private.consume_rate_limit(rate_bucket, max_requests, window_seconds) decision;
$$;

revoke all on function butterthumb_private.consume_rate_limit(text, integer, integer),
  butterthumb_private.enforce_rate_limit(text, integer, integer)
  from public, anon, authenticated, service_role;
grant usage on schema butterthumb_private to service_role;
grant execute on function butterthumb_private.enforce_rate_limit(text, integer, integer)
  to authenticated, service_role;

revoke all on function public.consume_rate_limit(text, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;

-- 3. C11 photo lookup/export indexed paths ------------------------------------------
create or replace function butterthumb_private.account_photo_keys(actor uuid)
returns setof text
language sql stable security definer set search_path = ''
as $$
  with job as (
    select retiring_households
    from butterthumb_private.account_deletions
    where user_id = actor
  ),
  candidates(object_key) as (
    select upload.object_key
    from butterthumb_private.photo_uploads upload
    where upload.user_id = actor
    union
    select queued.object_key
    from butterthumb_private.account_deletion_photos queued
    where queued.user_id = actor
    union
    select photos.name
    from storage.objects photos
    where photos.bucket_id = 'household-photos'
      and photos.owner_id = actor::text
    union
    select photos.name
    from job
    cross join lateral unnest(job.retiring_households) as retiring(household_id)
    join storage.objects photos
      on photos.bucket_id = 'household-photos'
     and photos.name COLLATE "C" >= (retiring.household_id::text || '/')
     and photos.name COLLATE "C" < (retiring.household_id::text || '0')
  )
  select photos.name
  from candidates c
  join storage.objects photos
    on photos.bucket_id = 'household-photos' and photos.name = c.object_key;
$$;

create or replace function public.prepare_account_deletion(actor uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  household_ids uuid[];
  household_id_value uuid;
  departing_role text;
  replacement uuid;
  retiring uuid[] := '{}';
begin
  perform pg_advisory_xact_lock(hashtextextended('butterthumb-account:' || actor::text, 0));
  perform butterthumb_private.enforce_rate_limit('account-delete:' || actor::text, 10, 60);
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
  select actor, photos.object_key
  from butterthumb_private.account_photo_keys(actor) as photos(object_key)
  on conflict do nothing;

  delete from public.household_members m where m.user_id = actor;
end;
$$;

create or replace function public.export_account_data(actor uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  member_of uuid[];
  actor_email text;
  data jsonb;
  extra jsonb;
begin
  perform butterthumb_private.enforce_rate_limit('account-export:' || actor::text, 10, 60);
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
      from unnest(member_of) as member_household(household_id)
      join storage.objects photos
        on photos.bucket_id = 'household-photos'
       and photos.name COLLATE "C" >= (member_household.household_id::text || '/')
       and photos.name COLLATE "C" < (member_household.household_id::text || '0')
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

-- 4. Rate limited public RPCs --------------------------------------------------------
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

  delete from butterthumb_private.account_deletion_photos where user_id = actor;
  delete from butterthumb_private.photo_uploads where user_id = actor;

  delete from public.cooks where cooked_by = actor;

  delete from public.household_invites
  where email = (select lower(btrim(u.email)) from auth.users u where u.id = actor);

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

  -- Rate-limit buckets contain the user id, window and count only; clear them with the rest of
  -- the departing account's activity records instead of waiting for the row to be reused.
  delete from butterthumb_private.rate_limit_buckets
  where bucket = any(array[
    'photo-upload:' || actor::text,
    'photo-upload-rpc:' || actor::text,
    'account-delete:' || actor::text,
    'account-export:' || actor::text,
    'tonight:' || actor::text,
    'search-recipes:' || actor::text,
    'edge:import:' || actor::text,
    'edge:import-url:' || actor::text,
    'edge:import-photo:' || actor::text
  ]);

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

create or replace function public.begin_private_photo(actor uuid, household uuid, upload_id uuid, digest text)
returns text language plpgsql security definer set search_path = '' as $$
declare target_key text := household::text || '/' || upload_id::text || '.jpg';
  existing butterthumb_private.photo_uploads;
begin
  perform butterthumb_private.lock_active_account(actor);
  perform butterthumb_private.assert_actor_membership(actor, household);
  perform butterthumb_private.enforce_rate_limit('photo-upload-rpc:' || actor::text, 30, 60);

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

create or replace function public.search_recipes(household uuid, query text)
returns setof jsonb
language plpgsql set search_path = ''
as $$
begin
  perform butterthumb_private.enforce_rate_limit(
    'search-recipes:' || coalesce((select auth.uid())::text, 'service'), 120, 60
  );
  return query
    select butterthumb_private.dish_json(d)
    from public.dishes d
    where d.household_id = household and strpos(lower(d.name), lower(btrim(query))) > 0
    order by lower(d.name), d.id;
end;
$$;

create or replace function public.tonight_pick(
  p_household uuid,
  p_eater_ids uuid[],
  p_mode text,
  p_exclude_dishes uuid[] default '{}'::uuid[]
)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
  allergy_terms text[];
  allergy_unverifiable boolean;
  any_allergy boolean;
  choice record;
  detail text;
  minute_label text;
  reason text;
begin
  if not butterthumb_private.is_household_member(p_household) then
    raise exception using errcode = '42501', message = 'Household unavailable.';
  end if;

  perform butterthumb_private.enforce_rate_limit(
    'tonight:' || coalesce((select auth.uid())::text, 'service'), 120, 60
  );

  if p_mode is null or p_mode not in ('normal', 'quick', 'cant_be_bothered') then
    raise exception using errcode = '22023', message = 'Use normal, quick or cant_be_bothered mode.';
  end if;

  if p_exclude_dishes is not null and exists (
    select 1 from unnest(p_exclude_dishes) as excluded(id) where excluded.id is null
  ) then
    raise exception using errcode = '22023', message = 'Excluded dish IDs must not include null.';
  end if;

  -- Without knowing who is eating, allergies cannot be screened.
  if p_eater_ids is null or cardinality(p_eater_ids) = 0 then
    return null;
  end if;

  if exists (
    select 1 from unnest(p_eater_ids) as eater(id) where eater.id is null
  ) or exists (
    select 1 from unnest(p_eater_ids) as eater(id)
    where not exists (
      select 1 from public.people p
      where p.household_id = p_household and p.id = eater.id
    )
  ) then
    raise exception using errcode = '22023', message = 'Every eater must belong to this household.';
  end if;

  with selected_eaters as (
    select p.id, p.name, p.allergies, p.loves, p.dislikes
    from public.people p
    where p.household_id = p_household and p.id = any(p_eater_ids)
  ),
  allergen_data as (
    select s.id,
      coalesce(expanded.terms, '{}'::text[]) as terms,
      exists (
        select 1
        from unnest(coalesce(s.allergies, '{}'::text[])) as a(value)
        where a.value is null
          or btrim(a.value) = ''
          or cardinality(butterthumb_private.allergen_terms(a.value)) = 0
      ) as unverifiable
    from selected_eaters s
    left join lateral (
      select array_agg(distinct term.value) as terms
      from unnest(coalesce(s.allergies, '{}'::text[])) as a(value)
      cross join lateral unnest(butterthumb_private.allergen_terms(a.value)) as term(value)
    ) expanded on true
  ),
  allergy_summary as (
    select
      coalesce((
        select array_agg(distinct t.value)
        from allergen_data ad
        cross join lateral unnest(ad.terms) as t(value)
      ), '{}'::text[]) as terms,
      coalesce(bool_or(ad.unverifiable), false) as unverifiable,
      coalesce(bool_or(cardinality(ad.terms) > 0), false) as has_allergy
    from allergen_data ad
  )
  select terms, unverifiable, has_allergy
  into allergy_terms, allergy_unverifiable, any_allergy
  from allergy_summary;

  -- A typed allergy we cannot turn into food words cannot be checked safely.
  if allergy_unverifiable then
    return null;
  end if;

  with selected_eaters as (
    select p.id, p.name, p.allergies, p.loves, p.dislikes
    from public.people p
    where p.household_id = p_household and p.id = any(p_eater_ids)
  ),
  dish_rows as (
    select
      d.id,
      d.name,
      v.minutes,
      v.servings,
      jsonb_array_length(v.ingredients) as ingredient_count,
      jsonb_array_length(v.steps) as step_count,
      coalesce(h.times_made, 0) as times_made,
      h.last_made_at,
      butterthumb_private.food_lexemes(
        concat_ws(
          ' ',
          d.name,
          (
            select string_agg(i.value->>'name', ' ')
            from jsonb_array_elements(v.ingredients) as i(value)
            where jsonb_typeof(i.value->'name') = 'string'
          ),
          (
            select string_agg(
              concat_ws(' ', s.value->>'text', s.value->>'why',
                s.value->>'lookFor', s.value->>'safetyNote'),
              ' '
            )
            from jsonb_array_elements(v.steps) as s(value)
          )
        )
      ) as target_terms,
      (
        jsonb_array_length(v.ingredients) = 0
        or exists (
          select 1
          from jsonb_array_elements(v.ingredients) as i(value)
          where jsonb_typeof(i.value) is distinct from 'object'
            or jsonb_typeof(i.value->'name') is distinct from 'string'
            or btrim(coalesce(i.value->>'name', '')) = ''
        )
      ) as incomplete_ingredients
    from public.dishes d
    join public.recipe_versions v
      on v.id = d.current_version_id and v.household_id = d.household_id
    left join lateral (
      select count(*)::integer as times_made, max(c.cooked_at) as last_made_at
      from public.cooks c
      where c.household_id = p_household and c.dish_id = d.id
    ) h on true
    where d.household_id = p_household
      and not (d.id = any(coalesce(p_exclude_dishes, '{}'::uuid[])))
  ),
  eater_history as (
    select
      c.dish_id,
      count(*)::integer as eater_cooks,
      max(c.cooked_at) as last_eater_cook
    from public.cooks c
    where c.household_id = p_household
      and c.dish_id is not null
      and c.eater_ids && p_eater_ids
    group by c.dish_id
  ),
  candidates as (
    select dr.*, eh.eater_cooks, eh.last_eater_cook
    from dish_rows dr
    left join eater_history eh on eh.dish_id = dr.id
    where (
        not any_allergy
        or (
          not dr.incomplete_ingredients
          and not (dr.target_terms && allergy_terms)
        )
      )
      and (p_mode <> 'quick' or dr.minutes <= 30)
  ),
  trait_matches as (
    select
      c.id,
      coalesce((
        select jsonb_agg(
          jsonb_build_object('eater', m.name, 'trait', m.trait)
          order by m.name, m.trait
        )
        from (
          select distinct se.name, t.value as trait
          from selected_eaters se
          cross join lateral unnest(coalesce(se.loves, '{}'::text[])) as t(value)
          where cardinality(butterthumb_private.food_lexemes(t.value)) > 0
            and butterthumb_private.food_lexemes(t.value) <@ c.target_terms
        ) m
      ), '[]'::jsonb) as matched_loves,
      (
        select count(*)
        from (
          select distinct se.id, t.value as trait
          from selected_eaters se
          cross join lateral unnest(coalesce(se.dislikes, '{}'::text[])) as t(value)
          where cardinality(butterthumb_private.food_lexemes(t.value)) > 0
            and butterthumb_private.food_lexemes(t.value) <@ c.target_terms
        ) m
      ) as dislike_count,
      (select count(distinct se.id)::integer from selected_eaters se) as eater_count
    from candidates c
  ),
  scored as (
    select
      c.*,
      tm.matched_loves,
      (
        (
          case
            when c.last_made_at is null then 50
            when c.last_made_at < now() - interval '14 days' then 25
            when c.last_made_at < now() - interval '7 days' then 10
            when c.last_made_at < now() - interval '3 days' then 0
            else -30
          end
        )
        - least(c.times_made, 5) * 2
        + (
          case
            when c.last_eater_cook is null then 10
            when c.last_eater_cook < now() - interval '7 days' then 5
            when c.last_eater_cook < now() - interval '2 days' then 0
            else -20
          end
        )
        + (
          case p_mode
            when 'quick' then 31 - c.minutes
            when 'cant_be_bothered' then
              (
                case
                  when c.minutes <= 15 then 25
                  when c.minutes <= 30 then 15
                  when c.minutes <= 45 then 5
                  else -10
                end
              )
              + (
                case
                  when c.step_count <= 3 then 20
                  when c.step_count <= 5 then 10
                  else 0
                end
              )
              - c.step_count * 2
              - least(c.ingredient_count, 10)
            else
              (
                case
                  when c.minutes <= 20 then 15
                  when c.minutes <= 30 then 10
                  when c.minutes <= 45 then 5
                  when c.minutes > 90 then -10
                  else 0
                end
              )
          end
        )
        + least(jsonb_array_length(tm.matched_loves), 2) * 25
        - least(tm.dislike_count, 2) * 30
        + (
          case
            when c.servings >= tm.eater_count then 10
            else -5 * least(tm.eater_count - c.servings, 4)
          end
        )
      ) as score
    from candidates c
    join trait_matches tm on tm.id = c.id
  )
  select
    s.id as dish_id,
    s.minutes,
    s.step_count,
    s.times_made,
    s.last_made_at,
    s.matched_loves -> 0 as matched_love
  into choice
  from scored s
  order by s.score desc, lower(s.name), s.id
  limit 1;

  if not found then
    return null;
  end if;

  if choice.matched_love is not null then
    detail := format(
      '%s loves %s.',
      choice.matched_love->>'eater',
      choice.matched_love->>'trait'
    );
  elsif choice.times_made = 0 then
    detail := 'You''ve never made this one.';
  else
    detail := format(
      'Last made on %s.',
      to_char(choice.last_made_at at time zone 'UTC', 'YYYY-MM-DD')
    );
  end if;

  minute_label := case
    when choice.minutes = 1 then '1 minute'
    else format('%s minutes', choice.minutes)
  end;

  if p_mode = 'quick' then
    reason := format(
      '%s. Quick enough for tonight. %s',
      minute_label, detail
    );
  elsif p_mode = 'cant_be_bothered' then
    reason := format(
      '%s, %s %s. %s',
      minute_label,
      choice.step_count,
      case when choice.step_count = 1 then 'step' else 'steps' end,
      detail
    );
  else
    reason := format('%s. %s', minute_label, detail);
  end if;

  return jsonb_build_object(
    'dishId', choice.dish_id,
    'reason', reason,
    'missing', '[]'::jsonb,
    'minutes', choice.minutes
  );
end;
$$;
