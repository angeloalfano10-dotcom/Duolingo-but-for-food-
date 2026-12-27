-- Smart grocery autocomplete support (backward-compatible C8 extension).
--
-- 1. Extends the shopping-list contribution unit check with practical grocery container/count
--    units (cans, packs, bottles, bunches, dozen, ...). Recipe units and RPC signatures for
--    existing clients are unchanged.
-- 2. add_shopping_list_item gains optional trailing parameters (aisle override and alias
--    match names) so the local catalogue can merge regional aliases (aubergine/eggplant) and
--    preserve Butterthumb's UI aisle sections. Re-adding a ticked item restores it to active.
-- 3. New undo_shopping_list_add removes the exact manual contribution created by a mutation
--    (and restores a revived ticked state), so Undo works for optimistic, offline and synced adds.
-- 4. New set_shopping_list_item_amount edits the manual portion of an item's amount with
--    durable mutation ids, used for offline quantity edits.
-- All functions authenticate the caller, verify household membership, bound inputs and keep
-- the household list lock + C8 rate limiting.

alter table public.shopping_list_contributions
  drop constraint if exists shopping_list_contributions_unit_check;

alter table public.shopping_list_contributions
  add constraint shopping_list_contributions_unit_check check (unit in (
    'g', 'ml', 'tsp', 'tbsp', 'piece', 'clove', 'pinch', 'to_taste',
    'bunch', 'can', 'pack', 'packet', 'bottle', 'jar', 'bag', 'box', 'carton',
    'punnet', 'loaf', 'head', 'dozen', 'tin', 'roll', 'slice', 'sprig'
  ));

create or replace function butterthumb_private.format_shopping_quantity(value numeric, unit text)
returns text
language sql immutable set search_path = ''
as $$
  select case unit
    when 'g' then case
      when value >= 1000 then butterthumb_private.format_shopping_number(value / 1000) || ' kg'
      else butterthumb_private.format_shopping_number(value) || ' g'
    end
    when 'ml' then case
      when value >= 1000 then butterthumb_private.format_shopping_number(value / 1000) || ' L'
      else butterthumb_private.format_shopping_number(value) || ' ml'
    end
    when 'piece' then butterthumb_private.format_shopping_number(value)
    when 'clove' then butterthumb_private.format_shopping_number(value)
      || case when value = 1 then ' clove' else ' cloves' end
    when 'pinch' then case
      when value = 1 then 'a pinch'
      else butterthumb_private.format_shopping_number(value) || ' pinches'
    end
    when 'to_taste' then 'to taste'
    when 'bunch' then butterthumb_private.format_shopping_number(value)
      || case when value = 1 then ' bunch' else ' bunches' end
    when 'can' then butterthumb_private.format_shopping_number(value)
      || case when value = 1 then ' can' else ' cans' end
    when 'tin' then butterthumb_private.format_shopping_number(value)
      || case when value = 1 then ' tin' else ' tins' end
    when 'pack' then butterthumb_private.format_shopping_number(value)
      || case when value = 1 then ' pack' else ' packs' end
    when 'packet' then butterthumb_private.format_shopping_number(value)
      || case when value = 1 then ' packet' else ' packets' end
    when 'bottle' then butterthumb_private.format_shopping_number(value)
      || case when value = 1 then ' bottle' else ' bottles' end
    when 'jar' then butterthumb_private.format_shopping_number(value)
      || case when value = 1 then ' jar' else ' jars' end
    when 'bag' then butterthumb_private.format_shopping_number(value)
      || case when value = 1 then ' bag' else ' bags' end
    when 'box' then butterthumb_private.format_shopping_number(value)
      || case when value = 1 then ' box' else ' boxes' end
    when 'carton' then butterthumb_private.format_shopping_number(value)
      || case when value = 1 then ' carton' else ' cartons' end
    when 'punnet' then butterthumb_private.format_shopping_number(value)
      || case when value = 1 then ' punnet' else ' punnets' end
    when 'loaf' then butterthumb_private.format_shopping_number(value)
      || case when value = 1 then ' loaf' else ' loaves' end
    when 'head' then butterthumb_private.format_shopping_number(value)
      || case when value = 1 then ' head' else ' heads' end
    when 'dozen' then butterthumb_private.format_shopping_number(value) || ' dozen'
    when 'roll' then butterthumb_private.format_shopping_number(value)
      || case when value = 1 then ' roll' else ' rolls' end
    when 'slice' then butterthumb_private.format_shopping_number(value)
      || case when value = 1 then ' slice' else ' slices' end
    when 'sprig' then butterthumb_private.format_shopping_number(value)
      || case when value = 1 then ' sprig' else ' sprigs' end
    else butterthumb_private.format_shopping_number(value) || ' ' || unit
  end;
$$;

create or replace function butterthumb_private.shopping_valid_unit(unit text)
returns boolean
language sql immutable set search_path = ''
as $$
  select coalesce(unit, '') in (
    'g', 'ml', 'tsp', 'tbsp', 'piece', 'clove', 'pinch', 'to_taste',
    'bunch', 'can', 'pack', 'packet', 'bottle', 'jar', 'bag', 'box', 'carton',
    'punnet', 'loaf', 'head', 'dozen', 'tin', 'roll', 'slice', 'sprig'
  );
$$;

create or replace function butterthumb_private.shopping_valid_aisle(aisle text)
returns boolean
language sql immutable set search_path = ''
as $$
  select coalesce(aisle, '') in (
    'Produce', 'Veg & herbs', 'Protein', 'Fish & meat', 'Dairy', 'Bakery', 'Pantry',
    'Cupboard', 'Spice', 'Frozen', 'Drinks', 'Household', 'Other', 'Added'
  );
$$;

revoke all on function butterthumb_private.shopping_valid_unit(text),
  butterthumb_private.shopping_valid_aisle(text)
  from public, anon, authenticated, service_role;

-- The old 7-argument signature is replaced by one with optional trailing parameters. Existing
-- named-argument RPC calls keep working because the new parameters have defaults.
drop function public.add_shopping_list_item(uuid, text, numeric, text, boolean, boolean, uuid);

create function public.add_shopping_list_item(
  household uuid,
  item_name text,
  quantity numeric default null,
  unit text default 'piece',
  estimated boolean default false,
  probably_have boolean default false,
  mutation_id uuid default null,
  item_aisle text default null,
  match_names text[] default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  clean_name text;
  normalized text;
  clean_unit text;
  clean_aisle text;
  qty numeric := quantity;
  is_estimated boolean := coalesce(estimated, false);
  has_it boolean := coalesce(probably_have, false);
  request_id uuid := mutation_id;
  candidate_names text[] := '{}';
  clean_match text;
  prior public.shopping_list_contributions;
  prior_item public.shopping_list_items;
  item_row public.shopping_list_items;
  item_id uuid;
  revived boolean := false;
begin
  perform butterthumb_private.assert_actor_membership(caller, household);
  perform butterthumb_private.enforce_rpc_rate(caller::text, 'add-shopping-list-item', 120, 60);

  clean_name := btrim(coalesce(item_name, ''));
  if clean_name = '' then
    raise exception using errcode = '22023', message = 'Item name cannot be empty.';
  end if;
  if length(clean_name) > 120 then
    raise exception using errcode = '22023', message = 'Item name is too long.';
  end if;

  clean_unit := coalesce(unit, 'piece');
  if not butterthumb_private.shopping_valid_unit(clean_unit) then
    raise exception using errcode = '22023', message = 'Unknown unit.';
  end if;
  if qty is not null and (qty <= 0
      or qty in ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)) then
    raise exception using errcode = '22023', message = 'Quantity must be positive.';
  end if;
  if qty is not null and qty > 1000000 then
    raise exception using errcode = '22023', message = 'Quantity is too large.';
  end if;
  if clean_unit = 'to_taste' and qty is not null then
    raise exception using errcode = '22023', message = 'to_taste takes no quantity.';
  end if;

  clean_aisle := nullif(btrim(coalesce(item_aisle, '')), '');
  if clean_aisle is not null and not butterthumb_private.shopping_valid_aisle(clean_aisle) then
    raise exception using errcode = '22023', message = 'Unknown aisle.';
  end if;

  normalized := butterthumb_private.shopping_normalize_name(clean_name);
  if normalized = '' then
    raise exception using errcode = '22023', message = 'Item name cannot be empty.';
  end if;

  candidate_names := array_append(candidate_names, normalized);
  if match_names is not null then
    if cardinality(match_names) > 30 then
      raise exception using errcode = '22023', message = 'Too many alternative names.';
    end if;
    foreach clean_match in array match_names loop
      if clean_match is not null and length(btrim(clean_match)) <= 120 then
        clean_match := butterthumb_private.shopping_normalize_name(clean_match);
        if clean_match <> '' and not (clean_match = any(candidate_names)) then
          candidate_names := array_append(candidate_names, clean_match);
        end if;
      end if;
    end loop;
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
      if not (prior_item.normalized_name = any(candidate_names))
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
  where i.household_id = household and i.normalized_name = any(candidate_names)
  order by (i.normalized_name = normalized) desc, i.created_at asc, i.id asc
  limit 1;

  if found then
    item_id := item_row.id;
    if item_row.ticked then
      revived := true;
    end if;
    if (has_it and not item_row.probably_have) or revived then
      update public.shopping_list_items
      set probably_have = item_row.probably_have or has_it,
          ticked = case when revived then false else item_row.ticked end,
          ticked_by = case when revived then null else item_row.ticked_by end,
          ticked_at = case when revived then null else item_row.ticked_at end,
          updated_at = clock_timestamp(),
          version = item_row.version + 1
      where id = item_id;
    end if;
  else
    insert into public.shopping_list_items
      (household_id, name, normalized_name, aisle, probably_have)
    values (household, clean_name, normalized,
      coalesce(clean_aisle, butterthumb_private.shopping_aisle(clean_name)), has_it)
    on conflict (household_id, normalized_name) do nothing
    returning id into item_id;

    if item_id is null then
      select i.* into strict item_row
      from public.shopping_list_items i
      where i.household_id = household and i.normalized_name = any(candidate_names)
      order by (i.normalized_name = normalized) desc, i.created_at asc, i.id asc
      limit 1;
      item_id := item_row.id;
      if item_row.ticked then
        revived := true;
      end if;
      if (has_it and not item_row.probably_have) or revived then
        update public.shopping_list_items
        set probably_have = item_row.probably_have or has_it,
            ticked = case when revived then false else item_row.ticked end,
            ticked_by = case when revived then null else item_row.ticked_by end,
            ticked_at = case when revived then null else item_row.ticked_at end,
            updated_at = clock_timestamp(),
            version = item_row.version + 1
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

-- Removes the manual contribution created by one add mutation and refreshes the item.
-- Missing items/contributions are an idempotent no-op. When the add revived a ticked item,
-- the caller can pass restore_ticked = true to put the ticked state back. Any member of the
-- household can undo a shared addition, but only via the exact item/mutation pair.
create function public.undo_shopping_list_add(
  household uuid,
  item uuid,
  mutation_id uuid,
  restore_ticked boolean default false
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  existing public.shopping_list_items;
  removed integer := 0;
begin
  perform butterthumb_private.assert_actor_membership(caller, household);
  perform butterthumb_private.enforce_rpc_rate(caller::text, 'undo-shopping-list-add', 120, 60);
  if item is null or mutation_id is null then
    raise exception using errcode = '22023', message = 'An item and mutation id are required.';
  end if;

  perform butterthumb_private.lock_shopping_list(household);
  select * into existing
  from public.shopping_list_items i
  where i.household_id = household and i.id = item
  for update;
  if not found then
    return;
  end if;

  delete from public.shopping_list_contributions c
  where c.household_id = household and c.item_id = item and c.source_kind = 'manual'
    and c.client_mutation_id = mutation_id;
  get diagnostics removed = row_count;

  if removed > 0 and coalesce(restore_ticked, false)
     and exists (
       select 1 from public.shopping_list_contributions c
       where c.household_id = household and c.item_id = item
     )
     and not existing.ticked then
    update public.shopping_list_items
    set ticked = true,
        ticked_by = caller,
        ticked_at = clock_timestamp(),
        updated_at = clock_timestamp(),
        version = version + 1
    where id = item;
  end if;

  if removed > 0 then
    perform butterthumb_private.refresh_shopping_item(item);
  end if;
end;
$$;

-- Replaces the manual portion of an item's amount with a new quantity/unit. Recipe
-- contributions stay intact so recipe needs are never overwritten by manual edits. Reusing a
-- mutation id with the same payload is idempotent; reusing it with different data is 23505.
create function public.set_shopping_list_item_amount(
  household uuid,
  item uuid,
  quantity numeric,
  unit text default 'piece',
  estimated boolean default false,
  mutation_id uuid default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  clean_unit text := coalesce(unit, 'piece');
  qty numeric := quantity;
  is_estimated boolean := coalesce(estimated, false);
  request_id uuid := mutation_id;
  existing public.shopping_list_items;
  prior public.shopping_list_contributions;
  prior_item_id uuid;
begin
  perform butterthumb_private.assert_actor_membership(caller, household);
  perform butterthumb_private.enforce_rpc_rate(caller::text, 'set-shopping-item-amount', 120, 60);
  if item is null then
    raise exception using errcode = '22023', message = 'Choose a list item first.';
  end if;
  if not butterthumb_private.shopping_valid_unit(clean_unit) then
    raise exception using errcode = '22023', message = 'Unknown unit.';
  end if;
  if qty is not null and (qty <= 0
      or qty in ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)) then
    raise exception using errcode = '22023', message = 'Quantity must be positive.';
  end if;
  if qty is not null and qty > 1000000 then
    raise exception using errcode = '22023', message = 'Quantity is too large.';
  end if;
  if clean_unit = 'to_taste' and qty is not null then
    raise exception using errcode = '22023', message = 'to_taste takes no quantity.';
  end if;

  perform butterthumb_private.lock_shopping_list(household);
  select * into existing
  from public.shopping_list_items i
  where i.household_id = household and i.id = item
  for update;
  if not found then
    raise exception using errcode = '42501', message = 'List item unavailable.';
  end if;

  if request_id is not null then
    select c.* into prior
    from public.shopping_list_contributions c
    where c.household_id = household and c.source_kind = 'manual'
      and c.created_by = caller and c.client_mutation_id = request_id;
    if found then
      if prior.item_id = item
         and prior.quantity is not distinct from qty
         and prior.unit = clean_unit
         and prior.estimated = is_estimated then
        return item;
      end if;
      raise exception using errcode = '23505',
        message = 'This list edit was already sent with different data.';
    end if;
  end if;

  delete from public.shopping_list_contributions c
  where c.household_id = household and c.item_id = item and c.source_kind = 'manual';

  insert into public.shopping_list_contributions
    (household_id, item_id, source_kind, quantity, unit, estimated, created_by,
      client_mutation_id)
  values (household, item, 'manual', qty, clean_unit, is_estimated, caller, request_id);

  perform butterthumb_private.refresh_shopping_item(item);
  return item;
end;
$$;

revoke all on function public.add_shopping_list_item(
    uuid, text, numeric, text, boolean, boolean, uuid, text, text[])
  from public, anon, authenticated, service_role;
revoke all on function public.undo_shopping_list_add(uuid, uuid, uuid, boolean)
  from public, anon, authenticated, service_role;
revoke all on function public.set_shopping_list_item_amount(uuid, uuid, numeric, text, boolean, uuid)
  from public, anon, authenticated, service_role;

grant execute on function public.add_shopping_list_item(
    uuid, text, numeric, text, boolean, boolean, uuid, text, text[]) to authenticated;
grant execute on function public.undo_shopping_list_add(uuid, uuid, uuid, boolean) to authenticated;
grant execute on function public.set_shopping_list_item_amount(uuid, uuid, numeric, text, boolean, uuid)
  to authenticated;
