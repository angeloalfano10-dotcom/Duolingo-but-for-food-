
-- Release readiness: shopping and Dishlist completion.
-- 1. Scaled recipe additions create/update recipe contributions at the selected serving scale.
-- 2. Clearing ticked items deletes only ticked rows and their contributions/tick requests.
-- 3. Dishlists are persisted per household with RLS reads and security-definer writes.
-- 4. Account export includes Dishlists.

create function public.add_scaled_recipe_to_list(household uuid, dish uuid, scale numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  active_version uuid;
  ingredients jsonb;
  parsed jsonb;
  affected uuid[];
  changed integer;
  removed integer;
begin
  perform butterthumb_private.assert_actor_membership(caller, household);
  perform butterthumb_private.enforce_rpc_rate(caller::text, 'add-scaled-recipe-to-list', 60, 60);
  if scale is null or scale <= 0 or scale > 20
     or scale in ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric) then
    raise exception using errcode = '22023', message = 'Scale must be above 0 and at most 20.';
  end if;
  select d.current_version_id into active_version from public.dishes d
  where d.id = dish and d.household_id = household and d.deleted_at is null for share;
  if not found then raise exception using errcode = '42501', message = 'Dish unavailable.'; end if;
  select v.ingredients into ingredients from public.recipe_versions v
  where v.id = active_version and v.household_id = household and v.dish_id = dish;
  if not found then raise exception using errcode = '42501', message = 'Dish unavailable.'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'ingredient_id', source.value->>'id', 'name', clean.name,
    'normalized', butterthumb_private.shopping_normalize_name(clean.name),
    'unit', source.value->>'unit',
    'quantity', case when source.value->'quantity' is null or jsonb_typeof(source.value->'quantity') = 'null'
      then null else round((source.value->>'quantity')::numeric * scale, 4) end,
    'estimated', coalesce((source.value->>'estimated')::boolean, false),
    'position', source.ordinality)), '[]'::jsonb)
  into parsed
  from jsonb_array_elements(ingredients) with ordinality source(value, ordinality)
  cross join lateral (select btrim(coalesce(source.value->>'name', '')) as name) clean;
  if exists (
    select 1 from jsonb_to_recordset(parsed) p(ingredient_id text, normalized text, quantity numeric)
    where p.ingredient_id is null or btrim(p.ingredient_id) = '' or p.normalized = ''
       or (p.quantity is not null and (p.quantity <= 0 or p.quantity > 1000000))
  ) then raise exception using errcode = '22023', message = 'Invalid scaled recipe ingredient.'; end if;

  perform butterthumb_private.lock_shopping_list(household);

  insert into public.shopping_list_items(household_id, name, normalized_name, aisle)
  select distinct on (p.normalized) household, p.name, p.normalized, butterthumb_private.shopping_aisle(p.name)
  from jsonb_to_recordset(parsed) p(name text, normalized text, position bigint)
  order by p.normalized, p.position
  on conflict (household_id, normalized_name) do nothing;

  select array_agg(id) into affected from (
    select c.item_id as id from public.shopping_list_contributions c
    where c.household_id = household and c.dish_id = dish
    union
    select i.id from public.shopping_list_items i
    join jsonb_to_recordset(parsed) p(normalized text) on p.normalized = i.normalized_name
    where i.household_id = household
  ) ids;

  insert into public.shopping_list_contributions as current
    (household_id, item_id, source_kind, dish_id, ingredient_id, quantity, unit, estimated)
  select household, i.id, 'recipe', dish, p.ingredient_id, p.quantity, p.unit, p.estimated
  from jsonb_to_recordset(parsed) p(ingredient_id text, normalized text, quantity numeric, unit text, estimated boolean)
  join public.shopping_list_items i on i.household_id = household and i.normalized_name = p.normalized
  on conflict (household_id, dish_id, ingredient_id) do update set
    item_id = excluded.item_id, quantity = excluded.quantity, unit = excluded.unit, estimated = excluded.estimated
  where (current.item_id, current.quantity, current.unit, current.estimated)
    is distinct from (excluded.item_id, excluded.quantity, excluded.unit, excluded.estimated);
  get diagnostics changed = row_count;

  delete from public.shopping_list_contributions c
  where c.household_id = household and c.source_kind = 'recipe' and c.dish_id = dish
    and not exists (select 1 from jsonb_to_recordset(parsed) p(ingredient_id text) where p.ingredient_id = c.ingredient_id);
  get diagnostics removed = row_count;

  if changed = 0 and removed = 0 then return; end if;

  with inputs as materialized (
    select c.item_id, c.dish_id, c.quantity, c.estimated,
      butterthumb_private.shopping_unit_group(c.unit) as unit,
      c.quantity * butterthumb_private.shopping_unit_factor(c.unit) as normalized_quantity
    from public.shopping_list_contributions c
    where c.household_id = household and c.item_id = any(affected)
  ), attributes as (
    select item_id, bool_or(estimated) as estimated,
      coalesce(array_agg(distinct dish_id order by dish_id) filter (where dish_id is not null), '{}'::uuid[]) as dishes
    from inputs group by item_id
  ), amounts as (
    select item_id, unit, quantity is null as unknown, round(sum(normalized_quantity), 3) as quantity,
      bool_or(estimated) as estimated
    from inputs group by item_id, unit, (quantity is null)
  ), parts as (
    select item_id, jsonb_agg(jsonb_build_object('quantity', quantity, 'unit', unit, 'estimated', estimated)
      order by case unit when 'piece' then 10 when 'clove' then 20 when 'pinch' then 30
               when 'g' then 40 when 'ml' then 50 when 'to_taste' then 60 else 70 end, unknown, unit) as amount
    from amounts group by item_id
  ), rendered as (
    select p.item_id, p.amount, butterthumb_private.format_shopping_amount(p.amount) as display, a.estimated, a.dishes
    from parts p join attributes a using (item_id)
  )
  update public.shopping_list_items i set amount_parts = r.amount, amount_text = r.display,
    estimated = r.estimated, for_dishes = r.dishes, updated_at = clock_timestamp(), version = i.version + 1
  from rendered r where i.household_id = household and i.id = r.item_id
    and (i.amount_parts, i.amount_text, i.estimated, i.for_dishes) is distinct from (r.amount, r.display, r.estimated, r.dishes);
  get diagnostics changed = row_count;

  delete from public.shopping_list_items i where i.household_id = household and i.id = any(affected)
    and not exists (select 1 from public.shopping_list_contributions c where c.household_id = household and c.item_id = i.id);
  get diagnostics removed = row_count;
  if changed > 0 or removed > 0 then
    update public.shopping_lists set updated_at = clock_timestamp() where household_id = household;
  end if;
end;
$$;

create function public.clear_checked_shopping_items(household uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  deleted integer := 0;
begin
  perform butterthumb_private.assert_actor_membership(caller, household);
  perform butterthumb_private.enforce_rpc_rate(caller::text, 'clear-checked-shopping', 60, 60);
  perform butterthumb_private.lock_shopping_list(household);
  delete from public.shopping_list_items i
  where i.household_id = household and i.ticked;
  get diagnostics deleted = row_count;
  if deleted > 0 then
    update public.shopping_lists set updated_at = clock_timestamp() where household_id = household;
  end if;
  return deleted;
end;
$$;

create table public.dishlists (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (btrim(name) <> '' and char_length(name) <= 80),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, id)
);
create unique index dishlists_household_name on public.dishlists (household_id, lower(name));
create index dishlists_by_household on public.dishlists (household_id, created_at, id);

create table public.dishlist_dishes (
  household_id uuid not null,
  dishlist_id uuid not null,
  dish_id uuid not null,
  added_by uuid references auth.users(id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (dishlist_id, dish_id),
  foreign key (household_id, dishlist_id) references public.dishlists(household_id, id) on delete cascade,
  foreign key (household_id, dish_id) references public.dishes(household_id, id) on delete cascade
);
create index dishlist_dishes_by_dish on public.dishlist_dishes (household_id, dish_id);

alter table public.dishlists enable row level security;
alter table public.dishlist_dishes enable row level security;
revoke all on public.dishlists, public.dishlist_dishes from public, anon, authenticated, service_role;
grant select on public.dishlists, public.dishlist_dishes to authenticated, service_role;
create policy dishlists_read on public.dishlists for select to authenticated
  using (butterthumb_private.is_household_member(household_id));
create policy dishlist_dishes_read on public.dishlist_dishes for select to authenticated
  using (butterthumb_private.is_household_member(household_id));

create function public.get_dishlists(household uuid)
returns setof jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
begin
  if not butterthumb_private.is_household_member(household) then
    raise exception using errcode = '42501', message = 'Household unavailable.';
  end if;
  perform butterthumb_private.enforce_rpc_rate(coalesce(caller::text, ''), 'get-dishlists', 120, 60);
  return query
    select jsonb_build_object(
      'id', l.id, 'name', l.name, 'createdAt', l.created_at,
      'dishIds', coalesce((
        select jsonb_agg(dd.dish_id order by dd.added_at, dd.dish_id)
        from public.dishlist_dishes dd
        join public.dishes d on d.id = dd.dish_id and d.household_id = dd.household_id and d.deleted_at is null
        where dd.household_id = household and dd.dishlist_id = l.id
      ), '[]'::jsonb)
    )
    from public.dishlists l
    where l.household_id = household
    order by l.created_at, l.id;
end;
$$;

create function public.create_dishlist(household uuid, list_name text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  clean_name text := btrim(coalesce(list_name, ''));
  created public.dishlists;
begin
  perform butterthumb_private.assert_actor_membership(caller, household);
  perform butterthumb_private.enforce_rpc_rate(caller::text, 'create-dishlist', 60, 60);
  if clean_name = '' then
    raise exception using errcode = '22023', message = 'Dishlist name cannot be empty.';
  end if;
  if char_length(clean_name) > 80 then
    raise exception using errcode = '22023', message = 'Dishlist name is too long.';
  end if;
  if exists (
    select 1 from public.dishlists l where l.household_id = household and lower(l.name) = lower(clean_name)
  ) then
    raise exception using errcode = '23505', message = 'A Dishlist with that name already exists.';
  end if;
  insert into public.dishlists (household_id, name, created_by)
  values (household, clean_name, caller) returning * into created;
  return jsonb_build_object('id', created.id, 'name', created.name, 'createdAt', created.created_at, 'dishIds', '[]'::jsonb);
end;
$$;

create function public.delete_dishlist(household uuid, dishlist uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
begin
  perform butterthumb_private.assert_actor_membership(caller, household);
  perform butterthumb_private.enforce_rpc_rate(caller::text, 'delete-dishlist', 60, 60);
  delete from public.dishlists l where l.household_id = household and l.id = dishlist;
end;
$$;

create function public.set_dishlist_dish(household uuid, dishlist uuid, dish uuid, included boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  target_dishlist public.dishlists;
  changed integer := 0;
begin
  perform butterthumb_private.assert_actor_membership(caller, household);
  perform butterthumb_private.enforce_rpc_rate(caller::text, 'set-dishlist-dish', 120, 60);
  select * into target_dishlist from public.dishlists l
  where l.household_id = household and l.id = dishlist;
  if not found then
    raise exception using errcode = '42501', message = 'Dishlist unavailable.';
  end if;
  if included is null then
    raise exception using errcode = '22023', message = 'Choose whether the recipe is in the Dishlist.';
  end if;
  if included then
    if not exists (
      select 1 from public.dishes d where d.id = dish and d.household_id = household and d.deleted_at is null
    ) then
      raise exception using errcode = '42501', message = 'Dish unavailable.';
    end if;
    insert into public.dishlist_dishes (household_id, dishlist_id, dish_id, added_by)
    values (household, target_dishlist.id, dish, caller)
    on conflict (dishlist_id, dish_id) do nothing;
    get diagnostics changed = row_count;
  else
    delete from public.dishlist_dishes dd
    where dd.household_id = household and dd.dishlist_id = target_dishlist.id and dd.dish_id = dish;
    get diagnostics changed = row_count;
  end if;
  if changed > 0 then
    update public.dishlists set updated_at = clock_timestamp() where id = target_dishlist.id;
  end if;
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
  if to_regclass('public.dishlists') is not null then
    execute $q$
      select jsonb_build_object(
        'dishlists', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', l.id, 'householdId', l.household_id, 'name', l.name,
            'createdBy', l.created_by, 'createdAt', l.created_at, 'updatedAt', l.updated_at
          ) order by l.household_id, l.id)
          from public.dishlists l where l.household_id = any($1)
        ), '[]'::jsonb),
        'dishlistDishes', coalesce((
          select jsonb_agg(jsonb_build_object(
            'dishlistId', dd.dishlist_id, 'dishId', dd.dish_id,
            'addedBy', dd.added_by, 'addedAt', dd.added_at
          ) order by dd.dishlist_id, dd.dish_id)
          from public.dishlist_dishes dd where dd.household_id = any($1)
        ), '[]'::jsonb)
      )
    $q$ into extra using member_of;
    data := data || extra;
  end if;

  return data;
end;
$$;

revoke all on function public.add_scaled_recipe_to_list(uuid, uuid, numeric),
  public.clear_checked_shopping_items(uuid),
  public.get_dishlists(uuid), public.create_dishlist(uuid, text),
  public.delete_dishlist(uuid, uuid), public.set_dishlist_dish(uuid, uuid, uuid, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.add_scaled_recipe_to_list(uuid, uuid, numeric),
  public.clear_checked_shopping_items(uuid),
  public.get_dishlists(uuid), public.create_dishlist(uuid, text),
  public.delete_dishlist(uuid, uuid), public.set_dishlist_dish(uuid, uuid, uuid, boolean)
  to authenticated;
revoke all on function public.export_account_data(uuid) from public, anon, authenticated;
grant execute on function public.export_account_data(uuid) to service_role;
