create or replace function public.add_recipe_to_list(household uuid, dish uuid)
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
  select d.current_version_id into active_version from public.dishes d
  where d.id = dish and d.household_id = household for share;
  if not found then raise exception using errcode = '42501', message = 'Dish unavailable.'; end if;
  select v.ingredients into ingredients from public.recipe_versions v
  where v.id = active_version and v.household_id = household and v.dish_id = dish;
  if not found then raise exception using errcode = '42501', message = 'Dish unavailable.'; end if;

  -- Normalize and validate before taking the household list lock.
  select coalesce(jsonb_agg(jsonb_build_object(
    'ingredient_id', source.value->>'id', 'name', clean.name,
    'normalized', butterthumb_private.shopping_normalize_name(clean.name),
    'unit', source.value->>'unit', 'quantity', (source.value->>'quantity')::numeric,
    'estimated', coalesce((source.value->>'estimated')::boolean, false),
    'position', source.ordinality)), '[]'::jsonb)
  into parsed
  from jsonb_array_elements(ingredients) with ordinality source(value, ordinality)
  cross join lateral (select btrim(coalesce(source.value->>'name', '')) as name) clean;
  if exists (
    select 1 from jsonb_to_recordset(parsed) p(ingredient_id text, normalized text)
    where p.ingredient_id is null or btrim(p.ingredient_id) = '' or p.normalized = ''
  ) then raise exception using errcode = '22023', message = 'Invalid recipe ingredient.'; end if;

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

  -- Refresh all affected items from one contributions scan. The lock and versions
  -- still serialize edits for the same household, including offline ticks.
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

-- A list snapshot binds each item to its revision in the same database snapshot.
create function public.get_shopping_list_snapshot(household uuid, target_item uuid default null)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not butterthumb_private.is_household_member(household) then
    raise exception using errcode = '42501', message = 'Household unavailable.';
  end if;
  return query select jsonb_build_object(
    'id', i.id, 'name', i.name, 'amount', i.amount_text, 'aisle', i.aisle,
    'forDishes', to_jsonb(i.for_dishes), 'probablyHave', i.probably_have,
    'ticked', i.ticked, 'version', i.version
  ) from public.shopping_list_items i
  where i.household_id = household and (target_item is null or i.id = target_item)
  order by butterthumb_private.shopping_aisle_rank(i.aisle), i.normalized_name, i.id;
end;
$$;

revoke all on function public.get_shopping_list_snapshot(uuid, uuid) from public, anon;
grant execute on function public.get_shopping_list_snapshot(uuid, uuid) to authenticated;
