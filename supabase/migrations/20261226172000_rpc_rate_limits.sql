-- Launch-critical rate-limit coverage for the remaining client-facing RPCs.
-- Edge Functions enforce their own per-user limits; this migration covers the RPCs the app can
-- call directly with an authenticated session so every exposed endpoint has a proportionate
-- per-user throttle. Keys use the rpc:<actor>:<endpoint> shape and are cleared by the
-- account-deletion trigger below. 429 responses carry Retry-After through the API mapping.

create or replace function butterthumb_private.enforce_rpc_rate(
  actor_key text,
  endpoint text,
  max_requests integer,
  window_seconds integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform butterthumb_private.enforce_rate_limit(
    'rpc:' || coalesce(nullif(actor_key, ''), 'service') || ':' || endpoint,
    max_requests,
    window_seconds
  );
end;
$$;

revoke all on function butterthumb_private.enforce_rpc_rate(text, text, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function butterthumb_private.enforce_rpc_rate(text, text, integer, integer)
  to authenticated, service_role;

create or replace function butterthumb_private.clear_rpc_rate_limits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.data_removed_at is not null and old.data_removed_at is distinct from new.data_removed_at then
    delete from butterthumb_private.rate_limit_buckets
    where bucket like 'rpc:' || new.user_id::text || ':%'
       or bucket = any(array[
         'ai-burst:look:' || new.user_id::text,
         'ai-burst:living_recipe:' || new.user_id::text,
         'ai-burst:import:' || new.user_id::text
       ]);
  end if;
  return new;
end;
$$;

revoke all on function butterthumb_private.clear_rpc_rate_limits()
  from public, anon, authenticated, service_role;

drop trigger if exists clear_rpc_rate_limits on butterthumb_private.account_deletions;
create trigger clear_rpc_rate_limits
  after update on butterthumb_private.account_deletions
  for each row execute function butterthumb_private.clear_rpc_rate_limits();

-- Households and people -------------------------------------------------------------
create or replace function public.create_household(household_name text)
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
  perform butterthumb_private.enforce_rpc_rate(caller::text, 'create-household', 20, 60);
  insert into public.households (name) values (btrim(household_name)) returning id into household;
  insert into public.household_members (household_id, user_id, role) values (household, caller, 'owner');
  return household;
end;
$$;

create or replace function public.create_household_invite(household uuid, invite_email text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  invite uuid;
begin
  perform butterthumb_private.enforce_rpc_rate(coalesce(caller::text, ''), 'create-household-invite', 30, 60);
  if not butterthumb_private.is_household_owner(household) then
    raise exception using errcode = '42501', message = 'Only a household owner can invite someone.';
  end if;
  insert into public.household_invites (household_id, email)
  values (household, lower(btrim(invite_email))) returning id into invite;
  return invite;
end;
$$;

create or replace function public.accept_household_invite(invite uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  caller_email text;
  invitation public.household_invites%rowtype;
begin
  perform butterthumb_private.enforce_rpc_rate(coalesce(caller::text, ''), 'accept-household-invite', 30, 60);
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

create or replace function public.revoke_household_invite(household uuid, invite uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
begin
  perform butterthumb_private.enforce_rpc_rate(coalesce(caller::text, ''), 'revoke-household-invite', 30, 60);
  if not butterthumb_private.is_household_owner(household) then
    raise exception using errcode = '42501', message = 'Only a household owner can revoke an invite.';
  end if;

  update public.household_invites set revoked_at = clock_timestamp()
  where id = invite and household_id = household and accepted_at is null and revoked_at is null;
end;
$$;

create or replace function public.save_household_person(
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
  perform butterthumb_private.enforce_rpc_rate(
    coalesce((select auth.uid())::text, ''), 'save-household-person', 60, 60
  );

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

create or replace function public.remove_household_person(household uuid, person uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not butterthumb_private.is_household_member(household) then
    raise exception using errcode = '42501', message = 'Household unavailable.';
  end if;
  perform butterthumb_private.enforce_rpc_rate(
    coalesce((select auth.uid())::text, ''), 'remove-household-person', 60, 60
  );

  delete from public.people
  where id = person and household_id = household;

  if not found then
    raise exception using errcode = '42501', message = 'Person unavailable.';
  end if;
end;
$$;

-- Recipes and proposals -------------------------------------------------------------
create or replace function public.get_recipe(dish uuid)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
  existing public.dishes;
  current_version public.recipe_versions;
  previous_version public.recipe_versions;
  result jsonb;
begin
  perform butterthumb_private.enforce_rpc_rate(
    coalesce((select auth.uid())::text, ''), 'get-recipe', 120, 60
  );
  select * into existing from public.dishes where id = dish;
  if not found then
    raise exception using errcode = '42501', message = 'Dish unavailable.';
  end if;
  select * into strict current_version from public.recipe_versions where id = existing.current_version_id;
  result := jsonb_build_object('dish', butterthumb_private.dish_json(existing),
    'version', butterthumb_private.version_json(current_version));
  select * into previous_version from public.recipe_versions
  where dish_id = dish and number = current_version.number - 1;
  if found then
    result := result || jsonb_build_object('previous', butterthumb_private.version_json(previous_version));
  end if;
  return result;
end;
$$;

create or replace function public.save_recipe_cook(household uuid, cook_title text, cook_time timestamptz,
  dish uuid default null, version uuid default null, photo text default null,
  notes text default null, eaters uuid[] default '{}', mutation_id uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  saved uuid;
  prior public.cooks;
begin
  perform butterthumb_private.assert_actor_membership(caller, household);
  perform butterthumb_private.enforce_rpc_rate(caller::text, 'save-recipe-cook', 120, 60);

  -- A completed retry depends on the saved payload, even if its photo has since been removed.
  select * into prior from public.cooks
  where household_id = household and cooked_by = caller and client_mutation_id = mutation_id;

  if not found then
    if eaters is null or exists (
      select 1 from unnest(eaters) as eater(id)
      where not exists (select 1 from public.people p where p.household_id = household and p.id = eater.id)
    ) then
      raise exception using errcode = '22023', message = 'Every eater must belong to this household.';
    end if;
    perform butterthumb_private.assert_photo(household, photo);
    if (dish is not null and not exists (select 1 from public.dishes where id = dish and household_id = household))
       or (version is not null and not exists (
         select 1 from public.recipe_versions where id = version and dish_id = dish and household_id = household
       )) then
      raise exception using errcode = '22023', message = 'This recipe version is unavailable for the cook.';
    end if;

    insert into public.cooks (household_id, dish_id, version_id, cooked_by, title, cooked_at, photo_key,
      feedback, eater_ids, client_mutation_id)
    values (household, dish, version, caller, btrim(cook_title), cook_time, photo, nullif(btrim(notes), ''), eaters, mutation_id)
    on conflict (household_id, cooked_by, client_mutation_id) do nothing
    returning id into saved;
    if found then
      return saved;
    end if;

    -- Another transaction may have saved this mutation after the first lookup.
    select * into strict prior from public.cooks
    where household_id = household and cooked_by = caller and client_mutation_id = mutation_id;
  end if;

  if row(prior.dish_id, prior.version_id, prior.title, prior.cooked_at, prior.photo_key, prior.feedback, prior.eater_ids)
     is distinct from row(dish, version, btrim(cook_title), cook_time, photo, nullif(btrim(notes), ''), eaters) then
    raise exception using errcode = '23505', message = 'This cook was already saved with different data.';
  end if;
  return prior.id;
end;
$$;

create or replace function public.recipe_cooks(household uuid, month text)
returns setof jsonb
language plpgsql set search_path = ''
as $$
declare
  month_start date;
begin
  perform butterthumb_private.enforce_rpc_rate(
    coalesce((select auth.uid())::text, ''), 'recipe-cooks', 120, 60
  );
  if month is null or month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
    raise exception using errcode = '22023', message = 'Use a month in YYYY-MM format.';
  end if;
  month_start := (month || '-01')::date;
  return query
    select jsonb_strip_nulls(jsonb_build_object('id', c.id, 'dishId', c.dish_id, 'versionId', c.version_id,
      'title', c.title, 'cookedAt', c.cooked_at, 'feedback', c.feedback, 'eaterIds', c.eater_ids))
    from public.cooks c
    where c.household_id = household and c.cooked_at >= (month_start::timestamp at time zone 'UTC')
      and c.cooked_at < ((month_start + interval '1 month') at time zone 'UTC')
    order by c.cooked_at desc, c.id;
end;
$$;

create or replace function public.accept_recipe_proposal(proposal uuid, edits jsonb default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  pending public.recipe_proposals;
  active_id uuid;
  base public.recipe_versions;
  saved jsonb;
begin
  perform butterthumb_private.enforce_rpc_rate(
    coalesce((select auth.uid())::text, ''), 'accept-recipe-proposal', 60, 60
  );
  select p.* into pending from public.recipe_proposals p
  where p.id = proposal and butterthumb_private.is_household_member(p.household_id) for update;
  if not found then
    raise exception using errcode = '42501', message = 'Proposal unavailable.';
  end if;
  if pending.status <> 'pending' then
    raise exception using errcode = '40001', message = 'This proposal was already decided.';
  end if;
  select current_version_id into strict active_id from public.dishes where id = pending.dish_id for update;
  if active_id <> pending.base_version_id then
    raise exception using errcode = '40001', message = 'This proposal is based on an earlier version.';
  end if;
  select * into strict base from public.recipe_versions where id = active_id;
  base := butterthumb_private.apply_recipe_changes(base, coalesce(edits, pending.changes));
  saved := butterthumb_private.append_recipe_version(base, base.number + 1, pending.reason);
  update public.recipe_proposals set status = 'accepted' where id = proposal;
  return saved;
end;
$$;

create or replace function public.reject_recipe_proposal(proposal uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  pending public.recipe_proposals;
begin
  perform butterthumb_private.enforce_rpc_rate(
    coalesce((select auth.uid())::text, ''), 'reject-recipe-proposal', 60, 60
  );
  select p.* into pending from public.recipe_proposals p
  where p.id = proposal and butterthumb_private.is_household_member(p.household_id) for update;
  if not found then
    raise exception using errcode = '42501', message = 'Proposal unavailable.';
  end if;
  if pending.status = 'accepted' then
    raise exception using errcode = '40001', message = 'This proposal was already accepted.';
  end if;
  update public.recipe_proposals set status = 'rejected' where id = proposal;
end;
$$;

create or replace function public.restore_recipe_version(dish uuid, version uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  active_id uuid;
  active_number integer;
  restored public.recipe_versions;
begin
  perform butterthumb_private.enforce_rpc_rate(
    coalesce((select auth.uid())::text, ''), 'restore-recipe-version', 30, 60
  );
  select d.current_version_id into active_id from public.dishes d
  where d.id = dish and butterthumb_private.is_household_member(d.household_id) for update;
  if not found then
    raise exception using errcode = '42501', message = 'Dish unavailable.';
  end if;
  select * into restored from public.recipe_versions where id = version and dish_id = dish;
  if not found then
    raise exception using errcode = '42501', message = 'Version unavailable.';
  end if;
  select number into strict active_number from public.recipe_versions where id = active_id;
  return butterthumb_private.append_recipe_version(restored, active_number + 1, 'Restored version ' || restored.number);
end;
$$;

-- Shopping list ---------------------------------------------------------------------
create or replace function public.get_shopping_list(household uuid)
returns setof jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if not butterthumb_private.is_household_member(household) then
    raise exception using errcode = '42501', message = 'Household unavailable.';
  end if;
  perform butterthumb_private.enforce_rpc_rate(
    coalesce((select auth.uid())::text, ''), 'get-shopping-list', 120, 60
  );

  return query
    select jsonb_strip_nulls(jsonb_build_object(
      'id', i.id,
      'name', i.name,
      'amount', i.amount_text,
      'aisle', i.aisle,
      'forDishes', to_jsonb(i.for_dishes),
      'probablyHave', i.probably_have,
      'ticked', i.ticked,
      -- Only the ticker's chosen display name is shared, never their email or account id.
      'tickedByName', case when i.ticked then coalesce(
        nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
        nullif(btrim(u.raw_user_meta_data->>'name'), ''),
        nullif(btrim(u.raw_user_meta_data->>'display_name'), '')
      ) end
    ))
    from public.shopping_list_items i
    left join auth.users u on u.id = i.ticked_by
    where i.household_id = household
    order by butterthumb_private.shopping_aisle_rank(i.aisle),
      butterthumb_private.shopping_normalize_name(i.name), i.id;
end;
$$;

create or replace function public.add_recipe_to_list(household uuid, dish uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  active_version uuid;
  ingredient_list jsonb;
  ingredient_entry record;
  ingredient_json jsonb;
  ingredient_id_value text;
  ingredient_name text;
  normalized text;
  ingredient_unit text;
  ingredient_quantity numeric;
  ingredient_estimated boolean;
  item_id uuid;
  prior_item_id uuid;
  affected uuid[] := '{}';
  current_ingredient_ids text[] := '{}';
  removed record;
begin
  perform butterthumb_private.assert_actor_membership(caller, household);
  perform butterthumb_private.enforce_rpc_rate(caller::text, 'add-recipe-to-list', 60, 60);

  select d.current_version_id into active_version
  from public.dishes d
  where d.id = dish and d.household_id = household
  for share;
  if not found then
    raise exception using errcode = '42501', message = 'Dish unavailable.';
  end if;

  select v.ingredients into ingredient_list
  from public.recipe_versions v
  where v.id = active_version and v.household_id = household and v.dish_id = dish;
  if not found then
    raise exception using errcode = '42501', message = 'Dish unavailable.';
  end if;

  perform butterthumb_private.lock_shopping_list(household);

  for ingredient_entry in
    select value as item from jsonb_array_elements(ingredient_list)
  loop
    ingredient_json := ingredient_entry.item;
    ingredient_id_value := ingredient_json->>'id';
    ingredient_name := btrim(coalesce(ingredient_json->>'name', ''));
    ingredient_unit := ingredient_json->>'unit';
    ingredient_quantity := (ingredient_json->>'quantity')::numeric;
    ingredient_estimated := coalesce((ingredient_json->>'estimated')::boolean, false);

    if ingredient_id_value is null or btrim(ingredient_id_value) = ''
       or ingredient_name = '' then
      raise exception using errcode = '22023', message = 'Invalid recipe ingredient.';
    end if;
    normalized := butterthumb_private.shopping_normalize_name(ingredient_name);
    if normalized = '' then
      raise exception using errcode = '22023', message = 'Invalid recipe ingredient.';
    end if;

    current_ingredient_ids := array_append(current_ingredient_ids, ingredient_id_value);

    select i.id into item_id
    from public.shopping_list_items i
    where i.household_id = household and i.normalized_name = normalized;

    if item_id is null then
      insert into public.shopping_list_items (household_id, name, normalized_name, aisle)
      values (household, ingredient_name, normalized,
        butterthumb_private.shopping_aisle(ingredient_name))
      on conflict (household_id, normalized_name) do nothing
      returning id into item_id;

      if item_id is null then
        select i.id into item_id
        from public.shopping_list_items i
        where i.household_id = household and i.normalized_name = normalized;
      end if;
    end if;

    select c.item_id into prior_item_id
    from public.shopping_list_contributions c
    where c.household_id = household and c.dish_id = dish
      and c.ingredient_id = ingredient_id_value;

    if prior_item_id is not null and prior_item_id <> item_id
       and not (prior_item_id = any(affected)) then
      affected := array_append(affected, prior_item_id);
    end if;

    insert into public.shopping_list_contributions
      (household_id, item_id, source_kind, dish_id, ingredient_id, quantity, unit, estimated)
    values (household, item_id, 'recipe', dish, ingredient_id_value, ingredient_quantity,
      ingredient_unit, ingredient_estimated)
    on conflict (household_id, dish_id, ingredient_id) do update
    set item_id = excluded.item_id,
        quantity = excluded.quantity,
        unit = excluded.unit,
        estimated = excluded.estimated;

    if not (item_id = any(affected)) then
      affected := array_append(affected, item_id);
    end if;
  end loop;

  for removed in
    delete from public.shopping_list_contributions c
    where c.household_id = household and c.source_kind = 'recipe' and c.dish_id = dish
      and not (c.ingredient_id = any(current_ingredient_ids))
    returning c.item_id
  loop
    if not (removed.item_id = any(affected)) then
      affected := array_append(affected, removed.item_id);
    end if;
  end loop;

  foreach item_id in array affected loop
    perform butterthumb_private.refresh_shopping_item(item_id);
  end loop;
end;
$$;

create or replace function public.add_shopping_list_item(
  household uuid,
  item_name text,
  quantity numeric default null,
  unit text default 'piece',
  estimated boolean default false,
  probably_have boolean default false,
  mutation_id uuid default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  clean_name text;
  normalized text;
  clean_unit text;
  qty numeric := quantity;
  is_estimated boolean := coalesce(estimated, false);
  has_it boolean := coalesce(probably_have, false);
  request_id uuid := mutation_id;
  prior public.shopping_list_contributions;
  prior_item public.shopping_list_items;
  item_row public.shopping_list_items;
  item_id uuid;
begin
  perform butterthumb_private.assert_actor_membership(caller, household);
  perform butterthumb_private.enforce_rpc_rate(caller::text, 'add-shopping-list-item', 120, 60);

  clean_name := btrim(coalesce(item_name, ''));
  if clean_name = '' then
    raise exception using errcode = '22023', message = 'Item name cannot be empty.';
  end if;

  clean_unit := coalesce(unit, 'piece');
  if clean_unit not in ('g','ml','tsp','tbsp','piece','clove','pinch','to_taste') then
    raise exception using errcode = '22023', message = 'Unknown unit.';
  end if;
  if qty is not null and (qty <= 0
      or qty in ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)) then
    raise exception using errcode = '22023', message = 'Quantity must be positive.';
  end if;
  if clean_unit = 'to_taste' and qty is not null then
    raise exception using errcode = '22023', message = 'to_taste takes no quantity.';
  end if;

  normalized := butterthumb_private.shopping_normalize_name(clean_name);
  if normalized = '' then
    raise exception using errcode = '22023', message = 'Item name cannot be empty.';
  end if;

  perform butterthumb_private.lock_shopping_list(household);

  if request_id is not null then
    select c.* into prior
    from public.shopping_list_contributions c
    where c.household_id = household and c.source_kind = 'manual'
      and c.created_by = caller and c.client_mutation_id = request_id;
    if found then
      select * into strict prior_item
      from public.shopping_list_items i
      where i.household_id = household and i.id = prior.item_id;
      if prior_item.normalized_name is distinct from normalized
         or prior.quantity is distinct from qty
         or prior.unit is distinct from clean_unit
         or prior.estimated is distinct from is_estimated then
        raise exception using errcode = '23505',
          message = 'This list item was already added with different data.';
      end if;
      return prior.item_id;
    end if;
  end if;

  select * into item_row
  from public.shopping_list_items i
  where i.household_id = household and i.normalized_name = normalized;
  if found then
    item_id := item_row.id;
    if has_it and not item_row.probably_have then
      update public.shopping_list_items
      set probably_have = true, updated_at = clock_timestamp(), version = version + 1
      where id = item_id;
    end if;
  else
    insert into public.shopping_list_items
      (household_id, name, normalized_name, aisle, probably_have)
    values (household, clean_name, normalized,
      butterthumb_private.shopping_aisle(clean_name), has_it)
    on conflict (household_id, normalized_name) do nothing
    returning id into item_id;

    if item_id is null then
      select i.* into strict item_row
      from public.shopping_list_items i
      where i.household_id = household and i.normalized_name = normalized;
      item_id := item_row.id;
      if has_it and not item_row.probably_have then
        update public.shopping_list_items
        set probably_have = true, updated_at = clock_timestamp(), version = version + 1
        where id = item_id;
      end if;
    end if;
  end if;

  insert into public.shopping_list_contributions
    (household_id, item_id, source_kind, quantity, unit, estimated, created_by,
      client_mutation_id)
  values (household, item_id, 'manual', qty, clean_unit, is_estimated, caller, request_id);

  perform butterthumb_private.refresh_shopping_item(item_id);
  return item_id;
end;
$$;

create or replace function public.tick_shopping_item(
  item uuid,
  ticked boolean,
  expected_version integer default null,
  mutation_id uuid default null
)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  desired boolean := ticked;
  request_id uuid := mutation_id;
  existing public.shopping_list_items;
  recorded public.shopping_list_tick_requests;
  resulting_version integer;
begin
  if desired is null then
    raise exception using errcode = '22023', message = 'Tick state is required.';
  end if;
  perform butterthumb_private.enforce_rpc_rate(
    coalesce(caller::text, ''), 'tick-shopping-item', 120, 60
  );

  select * into existing from public.shopping_list_items where id = item;
  if not found or not exists (
    select 1 from public.household_members m
    where m.household_id = existing.household_id and m.user_id = caller
  ) then
    raise exception using errcode = '42501', message = 'List item unavailable.';
  end if;

  perform butterthumb_private.lock_shopping_list(existing.household_id);
  select * into existing
  from public.shopping_list_items
  where id = item and household_id = existing.household_id
  for update;
  if not found then
    raise exception using errcode = '42501', message = 'List item unavailable.';
  end if;

  if request_id is not null then
    select * into recorded
    from public.shopping_list_tick_requests r
    where r.household_id = existing.household_id and r.actor_id = caller
      and r.mutation_id = request_id;
    if found then
      if recorded.item_id <> item or recorded.ticked <> desired then
        raise exception using errcode = '23505',
          message = 'This tick was already sent with different data.';
      end if;
      return recorded.resulting_version;
    end if;
  end if;

  if expected_version is not null and existing.version <> expected_version then
    raise exception using errcode = '40001',
      message = 'The list item changed on another phone.';
  end if;

  if existing.ticked = desired then
    resulting_version := existing.version;
  else
    update public.shopping_list_items
    set ticked = desired,
        ticked_by = case when desired then caller else null end,
        ticked_at = case when desired then clock_timestamp() else null end,
        version = version + 1,
        updated_at = clock_timestamp()
    where id = item
    returning version into resulting_version;

    update public.shopping_lists set updated_at = clock_timestamp()
    where household_id = existing.household_id;
  end if;

  if request_id is not null then
    insert into public.shopping_list_tick_requests
      (household_id, actor_id, mutation_id, item_id, ticked, resulting_version)
    values (existing.household_id, caller, request_id, item, desired, resulting_version);
  end if;

  return resulting_version;
end;
$$;

-- Plans and subscriptions -----------------------------------------------------------
create or replace function public.household_plan(target uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  settings butterthumb_private.ai_settings;
  chosen_plan text;
  plus_active_v boolean;
  plus_until_v timestamptz;
  household_active_v boolean;
  household_until_v timestamptz;
begin
  if not butterthumb_private.is_household_member(target) then
    raise exception using errcode = '42501', message = 'Household unavailable.';
  end if;
  perform butterthumb_private.enforce_rpc_rate(
    coalesce(caller::text, ''), 'household-plan', 120, 60
  );
  select * into strict settings from butterthumb_private.ai_settings where singleton;
  chosen_plan := case when butterthumb_private.paid_access(caller, target) then 'plus' else 'free' end;
  select e.plus_active, e.plus_until, e.household_active, e.household_until
    into plus_active_v, plus_until_v, household_active_v, household_until_v
    from butterthumb_private.entitlement_snapshots e where e.user_id = caller;

  return jsonb_build_object(
    'plan', chosen_plan,
    'aiEnabled', settings.enabled,
    'plusUntil', case
      when coalesce(plus_active_v, false) and (plus_until_v is null or plus_until_v > now())
        then plus_until_v
    end,
    'householdUntil', case
      when coalesce(household_active_v, false) and (household_until_v is null or household_until_v > now())
        then household_until_v
    end,
    'limits', (
      select coalesce(jsonb_object_agg(l.feature, jsonb_build_object(
        'period', l.period,
        'allowance', l.allowance,
        'used', case
          when l.feature = 'living_recipe' then (
            select count(distinct r.dish_id) from butterthumb_private.ai_requests r
            where r.user_id = caller and r.feature = 'living_recipe'
          )
          else (
            select count(*) from butterthumb_private.ai_requests r
            where r.user_id = caller and r.feature = l.feature
              and r.created_at >= case l.period
                when 'lifetime' then '-infinity'::timestamptz
                when 'day' then date_trunc('day', now(), 'UTC')
                else date_trunc('month', now(), 'UTC')
              end
          )
        end
      )), '{}'::jsonb)
      from butterthumb_private.plan_limits l where l.plan = chosen_plan
    )
  );
end;
$$;

create or replace function public.link_household_subscription(household uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare caller uuid := auth.uid();
begin
  perform butterthumb_private.enforce_rpc_rate(
    coalesce(caller::text, ''), 'link-household-subscription', 20, 60
  );
  if not butterthumb_private.is_household_owner(household) or not exists (
    select 1 from butterthumb_private.entitlement_snapshots
    where user_id = caller and household_active and (household_until is null or household_until > now())
  ) then
    raise exception using errcode = '42501', message = 'An active household subscription and ownership are required.';
  end if;
  insert into butterthumb_private.household_subscriptions(sponsor_id, household_id)
  values (caller, household) on conflict (sponsor_id) do nothing;
  if not exists (select 1 from butterthumb_private.household_subscriptions where sponsor_id = caller and household_id = household) then
    raise exception using errcode = '23505', message = 'This subscription already supports another household.';
  end if;
end;
$$;

-- The C6 migration supplies the current tonight_pick definition with a guarded rate-limit
-- call; make it volatile so the limiter write is allowed under PostgreSQL's SPI rules.
alter function public.tonight_pick(uuid, uuid[], text, uuid[]) volatile;
