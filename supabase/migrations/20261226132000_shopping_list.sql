-- C8: household shopping list. Lists are shared per household. Recipes add ingredient
-- contributions keyed by (dish, ingredient), so retrying an add cannot double amounts.
-- Manual items are idempotent through client mutation IDs. Every write locks the household's
-- list row, serializing concurrent edits from two phones.

create table public.shopping_lists (
  household_id uuid primary key references public.households(id) on delete cascade,
  updated_at timestamptz not null default now()
);

create table public.shopping_list_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  normalized_name text not null check (normalized_name <> ''),
  aisle text not null check (btrim(aisle) <> ''),
  amount_text text not null default '',
  amount_parts jsonb not null default '[]' check (jsonb_typeof(amount_parts) = 'array'),
  estimated boolean not null default false,
  for_dishes uuid[] not null default '{}',
  probably_have boolean not null default false,
  ticked boolean not null default false,
  ticked_by uuid references auth.users(id) on delete set null,
  ticked_at timestamptz,
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, id),
  unique (household_id, normalized_name)
);

create index shopping_list_items_by_household
  on public.shopping_list_items (household_id, ticked, id);

create table public.shopping_list_contributions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  item_id uuid not null,
  source_kind text not null check (source_kind in ('recipe', 'manual')),
  dish_id uuid,
  ingredient_id text,
  quantity numeric,
  unit text not null check (unit in ('g','ml','tsp','tbsp','piece','clove','pinch','to_taste')),
  estimated boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  client_mutation_id uuid,
  created_at timestamptz not null default now(),
  foreign key (household_id, item_id)
    references public.shopping_list_items(household_id, id) on delete cascade,
  foreign key (household_id, dish_id)
    references public.dishes(household_id, id) on delete cascade,
  unique (household_id, dish_id, ingredient_id),
  check (quantity is null or quantity > 0),
  check (not (unit = 'to_taste' and quantity is not null)),
  check (
    (source_kind = 'recipe' and dish_id is not null and ingredient_id is not null
      and created_by is null and client_mutation_id is null)
    or
    (source_kind = 'manual' and dish_id is null and ingredient_id is null)
  )
);

create unique index shopping_contributions_manual_mutation
  on public.shopping_list_contributions (household_id, created_by, client_mutation_id)
  where source_kind = 'manual' and client_mutation_id is not null;

create index shopping_contributions_by_item
  on public.shopping_list_contributions (household_id, item_id);

create table public.shopping_list_tick_requests (
  household_id uuid not null references public.households(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  mutation_id uuid not null,
  item_id uuid not null,
  ticked boolean not null,
  resulting_version integer not null,
  created_at timestamptz not null default now(),
  primary key (household_id, actor_id, mutation_id),
  foreign key (household_id, item_id)
    references public.shopping_list_items(household_id, id) on delete cascade
);

alter table public.shopping_lists enable row level security;
alter table public.shopping_list_items enable row level security;
alter table public.shopping_list_contributions enable row level security;
alter table public.shopping_list_tick_requests enable row level security;

revoke all on public.shopping_lists, public.shopping_list_items,
  public.shopping_list_contributions, public.shopping_list_tick_requests
  from public, anon, authenticated, service_role;
grant select on public.shopping_lists, public.shopping_list_items,
  public.shopping_list_contributions, public.shopping_list_tick_requests
  to authenticated, service_role;

create policy shopping_lists_read on public.shopping_lists for select to authenticated
  using (butterthumb_private.is_household_member(household_id));
create policy shopping_list_items_read on public.shopping_list_items for select to authenticated
  using (butterthumb_private.is_household_member(household_id));
create policy shopping_list_contributions_read on public.shopping_list_contributions
  for select to authenticated
  using (butterthumb_private.is_household_member(household_id));
create policy shopping_list_tick_requests_read on public.shopping_list_tick_requests
  for select to authenticated
  using (butterthumb_private.is_household_member(household_id));

-- Realtime sends row changes for the item table. Subscribers filter by household_id=eq.<uuid>
-- and reload through get_shopping_list; every write touches the item row on a real change.
alter table public.shopping_list_items replica identity full;

do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    execute 'create publication supabase_realtime';
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public'
      and tablename = 'shopping_list_items'
  ) then
    execute 'alter publication supabase_realtime add table public.shopping_list_items';
  end if;
end;
$$;

-- Matching key: case-insensitive, whitespace-collapsed, trailing punctuation ignored and simple
-- English plurals folded so "Onions" and "onion" are one shopping-list line.
create function butterthumb_private.shopping_normalize_name(raw text)
returns text
language plpgsql immutable set search_path = ''
as $$
declare
  name text := lower(btrim(coalesce(raw, '')));
begin
  name := regexp_replace(name, '[[:space:]]+', ' ', 'g');
  name := regexp_replace(name, '[.,;:]+$', '');
  if length(name) > 3 and name ~ 'ies$' then
    name := left(name, length(name) - 3) || 'y';
  elsif length(name) > 3 and name ~ 'oes$' then
    name := left(name, length(name) - 2);
  elsif length(name) > 3 and name ~ '[^s]s$' and name !~ '(ss|us|is)$' then
    name := left(name, length(name) - 1);
  end if;
  return name;
end;
$$;

-- Simple store-aisle classifier. Words in the name pick an aisle; unknown items go to Other.
create function butterthumb_private.shopping_aisle(item_name text)
returns text
language plpgsql immutable set search_path = ''
as $$
declare
  name text := lower(btrim(coalesce(item_name, '')));
begin
  if name ~ '\m(frozen|ice cream|frozen peas)\M' then
    return 'Frozen';
  end if;
  if name ~ '\m(juice|wine|beer|cider|water|cola|lemonade|soda|coffee|tea)\M' then
    return 'Drinks';
  end if;
  if name ~ '\m(bread|bun|buns|roll|rolls|baguette|pitta|pita|tortilla|wrap|wraps|sourdough|bagel)\M' then
    return 'Bakery';
  end if;
  if name ~ '\m(prawn|prawns|fish|salmon|tuna|cod|haddock|shrimp|mussel|mussels|squid|crab|anchovy|anchovies|seafood|trout|mackerel)\M' then
    return 'Fish';
  end if;
  if name ~ '\m(coconut milk|coconut cream|peanut butter|nut butter)\M'
     or name ~ '\m(salt|pepper|peppercorn|peppercorns|spice|spices|cumin|paprika|cinnamon|nutmeg|oregano|thyme|rosemary|bay leaf|bay leaves|garam masala|curry powder|chilli flakes|chili flakes|fennel seeds|oil|olive oil|vinegar|stock|stock cube|flour|sugar|baking powder|baking soda|yeast)\M'
     or name ~ '\m(spaghetti|pasta|penne|fusilli|macaroni|noodles|rice|risotto|chickpea|chickpeas|bean|beans|lentil|lentils|oat|oats|cereal|couscous|bulgur|quinoa)\M' then
    return 'Dry goods';
  end if;
  if name ~ '\m(chicken|pork|beef|lamb|turkey|duck|mince|sausage|sausages|bacon|ham|steak|meat|ribs|brisket|shoulder)\M' then
    return 'Meat';
  end if;
  if name ~ '\m(milk|butter|cheese|cheddar|mozzarella|parmesan|feta|cream|yoghurt|yogurt|egg|eggs)\M' then
    return 'Dairy';
  end if;
  if name ~ '\m(onion|onions|garlic|tomato|tomatoes|lemon|lemons|lime|limes|parsley|coriander|basil|mint|dill|herb|herbs|potato|potatoes|carrot|carrots|celery|cucumber|lettuce|spinach|kale|broccoli|cauliflower|mushroom|mushrooms|courgette|zucchini|aubergine|eggplant|apple|apples|banana|bananas|berry|berries|orange|oranges|avocado|ginger|chilli|chillies|pepper|peppers|spring onion|spring onions|leek|leeks|cabbage|beetroot|fennel|radish|shallot|shallots|sweetcorn|peas|green bean|green beans)\M' then
    return 'Produce';
  end if;
  return 'Other';
end;
$$;

create function butterthumb_private.shopping_aisle_rank(aisle text)
returns integer
language sql immutable set search_path = ''
as $$
  select case aisle
    when 'Produce' then 10
    when 'Meat' then 20
    when 'Fish' then 30
    when 'Dairy' then 40
    when 'Bakery' then 50
    when 'Dry goods' then 60
    when 'Frozen' then 70
    when 'Drinks' then 80
    else 90
  end;
$$;

-- Compatible units share one canonical bucket. Volume is converted exactly to millilitres;
-- mass, counts and pinches stay separate so incompatible amounts are never invented away.
create function butterthumb_private.shopping_unit_group(unit text)
returns text
language sql immutable set search_path = ''
as $$
  select case unit
    when 'tsp' then 'ml'
    when 'tbsp' then 'ml'
    else unit
  end;
$$;

create function butterthumb_private.shopping_unit_factor(unit text)
returns numeric
language sql immutable set search_path = ''
as $$
  select case unit
    when 'tsp' then 5::numeric
    when 'tbsp' then 15::numeric
    else 1::numeric
  end;
$$;

create function butterthumb_private.format_shopping_number(value numeric)
returns text
language sql immutable set search_path = ''
as $$
  select trim_scale(round(value, 3))::text;
$$;

create function butterthumb_private.format_shopping_quantity(value numeric, unit text)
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
    else butterthumb_private.format_shopping_number(value) || ' ' || unit
  end;
$$;

create function butterthumb_private.shopping_amount_parts(target_household uuid, target_item uuid)
returns jsonb
language sql stable set search_path = ''
as $$
  with grouped as (
    select
      butterthumb_private.shopping_unit_group(c.unit) as unit,
      (c.quantity is null) as quantity_is_null,
      case
        when c.quantity is null then null
        when butterthumb_private.shopping_unit_group(c.unit) = 'ml'
          then sum(c.quantity * butterthumb_private.shopping_unit_factor(c.unit))
        else sum(c.quantity)
      end as quantity,
      bool_or(c.estimated) as estimated
    from public.shopping_list_contributions c
    where c.household_id = target_household and c.item_id = target_item
    group by 1, 2
  )
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'quantity', case when g.quantity is null then null else round(g.quantity, 3) end,
      'unit', g.unit,
      'estimated', g.estimated
    )
    order by
      case g.unit
        when 'piece' then 10
        when 'clove' then 20
        when 'pinch' then 30
        when 'g' then 40
        when 'ml' then 50
        when 'to_taste' then 60
        else 70
      end,
      case when g.quantity_is_null then 1 else 0 end,
      g.unit
  ), '[]'::jsonb)
  from grouped g;
$$;

create function butterthumb_private.format_shopping_amount(parts jsonb)
returns text
language sql immutable set search_path = ''
as $$
  select coalesce(string_agg(
    case
      when (part->>'quantity') is null then
        case when part->>'unit' = 'to_taste' then 'to taste' else 'a bit' end
      else
        (case when (part->>'estimated')::boolean then 'about ' else '' end)
        || butterthumb_private.format_shopping_quantity((part->>'quantity')::numeric, part->>'unit')
    end,
    ' + '
    order by ordinal
  ), '')
  from jsonb_array_elements(parts) with ordinality as entry(part, ordinal);
$$;

create function butterthumb_private.lock_shopping_list(household uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.shopping_lists (household_id)
  values (household)
  on conflict (household_id) do nothing;
  perform 1 from public.shopping_lists where household_id = household for update;
end;
$$;

-- Recomputes one item from its contributions. An item with no contributions left is removed.
-- Unchanged recomputations leave the row and its version alone, keeping retries idempotent.
create function butterthumb_private.refresh_shopping_item(target_item uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  existing public.shopping_list_items;
  parts jsonb;
  rendered text;
  dishes uuid[];
  any_estimated boolean;
  contribution_count integer;
begin
  select * into existing from public.shopping_list_items where id = target_item for update;
  if not found then
    return;
  end if;

  select count(*) into contribution_count
  from public.shopping_list_contributions c
  where c.household_id = existing.household_id and c.item_id = existing.id;

  if contribution_count = 0 then
    delete from public.shopping_list_items where id = existing.id;
    update public.shopping_lists set updated_at = clock_timestamp()
    where household_id = existing.household_id;
    return;
  end if;

  parts := butterthumb_private.shopping_amount_parts(existing.household_id, existing.id);
  rendered := butterthumb_private.format_shopping_amount(parts);

  select coalesce(array_agg(distinct c.dish_id order by c.dish_id), '{}'::uuid[])
    into dishes
  from public.shopping_list_contributions c
  where c.household_id = existing.household_id and c.item_id = existing.id
    and c.dish_id is not null;

  select coalesce(bool_or(c.estimated), false) into any_estimated
  from public.shopping_list_contributions c
  where c.household_id = existing.household_id and c.item_id = existing.id;

  if existing.amount_parts is distinct from parts
     or existing.amount_text is distinct from rendered
     or existing.estimated is distinct from any_estimated
     or existing.for_dishes is distinct from dishes then
    update public.shopping_list_items
    set amount_parts = parts,
        amount_text = rendered,
        estimated = any_estimated,
        for_dishes = dishes,
        updated_at = clock_timestamp(),
        version = version + 1
    where id = existing.id;

    update public.shopping_lists set updated_at = clock_timestamp()
    where household_id = existing.household_id;
  end if;
end;
$$;

create function public.get_shopping_list(household uuid)
returns setof jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not butterthumb_private.is_household_member(household) then
    raise exception using errcode = '42501', message = 'Household unavailable.';
  end if;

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

create function public.add_recipe_to_list(household uuid, dish uuid)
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

create function public.add_shopping_list_item(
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

-- Calls with the same (household, actor, mutation_id) replay the original result without
-- changing the item again. Without a mutation ID, the latest tick wins under the list lock;
-- passing expected_version rejects a stale edit with SQLSTATE 40001.
create function public.tick_shopping_item(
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

revoke all on function butterthumb_private.shopping_normalize_name(text),
  butterthumb_private.shopping_aisle(text),
  butterthumb_private.shopping_aisle_rank(text),
  butterthumb_private.shopping_unit_group(text),
  butterthumb_private.shopping_unit_factor(text),
  butterthumb_private.format_shopping_number(numeric),
  butterthumb_private.format_shopping_quantity(numeric, text),
  butterthumb_private.shopping_amount_parts(uuid, uuid),
  butterthumb_private.format_shopping_amount(jsonb),
  butterthumb_private.lock_shopping_list(uuid),
  butterthumb_private.refresh_shopping_item(uuid)
  from public, anon, authenticated, service_role;

revoke all on function public.get_shopping_list(uuid),
  public.add_recipe_to_list(uuid, uuid),
  public.add_shopping_list_item(uuid, text, numeric, text, boolean, boolean, uuid),
  public.tick_shopping_item(uuid, boolean, integer, uuid)
  from public, anon, authenticated, service_role;

grant execute on function butterthumb_private.shopping_aisle_rank(text),
  butterthumb_private.shopping_normalize_name(text) to authenticated;

grant execute on function public.get_shopping_list(uuid),
  public.add_recipe_to_list(uuid, uuid),
  public.add_shopping_list_item(uuid, text, numeric, text, boolean, boolean, uuid),
  public.tick_shopping_item(uuid, boolean, integer, uuid)
  to authenticated;
