create table public.dishes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  photo_key text,
  source_url text,
  current_version_id uuid not null,
  unique (household_id, id)
);

create table public.recipe_versions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  dish_id uuid not null,
  number integer not null check (number > 0),
  servings integer not null check (servings > 0),
  minutes integer not null check (minutes > 0),
  ingredients jsonb not null check (jsonb_typeof(ingredients) = 'array'),
  steps jsonb not null check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) > 0),
  reason text,
  created_at timestamptz not null default now(),
  foreign key (household_id, dish_id) references public.dishes(household_id, id) on delete cascade,
  unique (household_id, dish_id, id),
  unique (dish_id, number)
);

alter table public.dishes add constraint dishes_current_version_fk
  foreign key (household_id, id, current_version_id)
  references public.recipe_versions(household_id, dish_id, id) deferrable initially deferred;

create table public.cooks (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  dish_id uuid,
  version_id uuid,
  cooked_by uuid references auth.users(id) on delete set null,
  title text not null check (btrim(title) <> ''),
  cooked_at timestamptz not null check (isfinite(cooked_at)),
  photo_key text,
  feedback text,
  eater_ids uuid[] not null default '{}',
  client_mutation_id uuid,
  foreign key (household_id, dish_id) references public.dishes(household_id, id) on delete cascade,
  foreign key (household_id, dish_id, version_id)
    references public.recipe_versions(household_id, dish_id, id),
  check (version_id is null or dish_id is not null),
  unique (household_id, cooked_by, client_mutation_id)
);
create index cooks_by_household_date on public.cooks (household_id, cooked_at desc, id);
create index cooks_by_dish_date on public.cooks (dish_id, cooked_at desc);

create table public.recipe_proposals (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  dish_id uuid not null,
  base_version_id uuid not null,
  cook_id uuid not null references public.cooks(id) on delete cascade,
  changes jsonb not null check (jsonb_typeof(changes) = 'array'),
  reason text not null check (btrim(reason) <> ''),
  confidence text not null check (confidence in ('high', 'low')),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  foreign key (household_id, dish_id, base_version_id)
    references public.recipe_versions(household_id, dish_id, id) on delete cascade
);
create index recipe_proposals_by_household on public.recipe_proposals (household_id, id);
create index recipe_proposals_by_cook on public.recipe_proposals (cook_id);

alter table public.dishes enable row level security;
alter table public.recipe_versions enable row level security;
alter table public.cooks enable row level security;
alter table public.recipe_proposals enable row level security;

revoke all on public.dishes, public.recipe_versions, public.cooks, public.recipe_proposals
  from public, anon, authenticated, service_role;
grant select on public.dishes, public.recipe_versions, public.cooks, public.recipe_proposals
  to authenticated, service_role;

create policy dishes_read on public.dishes for select to authenticated
  using (butterthumb_private.is_household_member(household_id));
create policy versions_read on public.recipe_versions for select to authenticated
  using (butterthumb_private.is_household_member(household_id));
create policy cooks_read on public.cooks for select to authenticated
  using (butterthumb_private.is_household_member(household_id));
create policy proposals_read on public.recipe_proposals for select to authenticated
  using (butterthumb_private.is_household_member(household_id));

create function butterthumb_private.assert_actor_membership(actor uuid, household uuid)
returns void
language plpgsql stable set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.household_members where household_id = household and user_id = actor
  ) then
    raise exception using errcode = '42501', message = 'Household unavailable.';
  end if;
end;
$$;

create function butterthumb_private.assert_photo(household uuid, object_key text)
returns void
language plpgsql stable set search_path = ''
as $$
begin
  if object_key is not null and (
    butterthumb_private.photo_household(object_key) is distinct from household
    or not exists (
      select 1 from storage.objects where bucket_id = 'household-photos' and name = object_key
    )
  ) then
    raise exception using errcode = '22023', message = 'Photo unavailable for this household.';
  end if;
end;
$$;

create function butterthumb_private.assert_recipe(ingredient_list jsonb, step_list jsonb)
returns void
language plpgsql immutable set search_path = ''
as $$
begin
  if jsonb_typeof(ingredient_list) is distinct from 'array'
     or jsonb_typeof(step_list) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Recipe ingredients and steps must be arrays.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(ingredient_list) as ingredient(item)
    where jsonb_typeof(item->'id') is distinct from 'string' or btrim(item->>'id') = ''
      or jsonb_typeof(item->'name') is distinct from 'string' or btrim(item->>'name') = ''
      or not coalesce(item->>'unit' in ('g','ml','tsp','tbsp','piece','clove','pinch','to_taste'), false)
      or jsonb_typeof(item->'estimated') is distinct from 'boolean'
      or case jsonb_typeof(item->'quantity')
        when 'null' then false
        when 'number' then (item->>'quantity')::numeric <= 0 or item->>'unit' = 'to_taste'
        else true
      end
      or item - array['id','name','quantity','unit','estimated'] <> '{}'::jsonb
  ) or exists (
    select 1 from jsonb_array_elements(ingredient_list) as ingredient(item)
    group by item->>'id' having count(*) > 1
  ) then
    raise exception using errcode = '22023', message = 'Invalid recipe ingredients.';
  end if;
  if jsonb_array_length(step_list) = 0 or exists (
    select 1 from jsonb_array_elements(step_list) as step(item)
    where jsonb_typeof(item->'id') is distinct from 'string' or btrim(item->>'id') = ''
      or jsonb_typeof(item->'text') is distinct from 'string' or btrim(item->>'text') = ''
      or exists (
        select 1 from unnest(array['why','lookFor','safetyNote']) as optional(field)
        where item ? field and (jsonb_typeof(item->field) <> 'string' or btrim(item->>field) = '')
      )
      or case
        when not item ? 'timerSeconds' then false
        when jsonb_typeof(item->'timerSeconds') <> 'number' then true
        else (item->>'timerSeconds')::numeric < 1 or (item->>'timerSeconds')::numeric % 1 <> 0
      end
      or item - array['id','text','why','timerSeconds','lookFor','safetyNote'] <> '{}'::jsonb
  ) or exists (
    select 1 from jsonb_array_elements(step_list) as step(item)
    group by item->>'id' having count(*) > 1
  ) then
    raise exception using errcode = '22023', message = 'Invalid recipe steps.';
  end if;
end;
$$;

create function butterthumb_private.version_json(v public.recipe_versions)
returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object('id', v.id, 'dishId', v.dish_id, 'number', v.number, 'servings', v.servings,
    'minutes', v.minutes, 'ingredients', v.ingredients, 'steps', v.steps, 'createdAt', v.created_at)
    || case when v.reason is not null then jsonb_build_object('reason', v.reason) else '{}'::jsonb end;
$$;

create function butterthumb_private.dish_json(d public.dishes)
returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object('id', d.id, 'householdId', d.household_id, 'name', d.name,
    'sourceUrl', d.source_url, 'currentVersionId', d.current_version_id,
    'timesMade', count(c.id), 'lastMadeAt', max(c.cooked_at)))
  from public.cooks c where c.dish_id = d.id;
$$;

create function public.create_recipe(actor uuid, household uuid, dish_name text, serving_count integer,
  total_minutes integer, ingredient_list jsonb, step_list jsonb, source text default null, photo text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  dish_key uuid := gen_random_uuid();
  first_version uuid := gen_random_uuid();
begin
  perform butterthumb_private.assert_actor_membership(actor, household);
  perform butterthumb_private.assert_recipe(ingredient_list, step_list);
  perform butterthumb_private.assert_photo(household, photo);
  insert into public.dishes (id, household_id, name, photo_key, source_url, current_version_id)
  values (dish_key, household, btrim(dish_name), photo, nullif(btrim(source), ''), first_version);
  insert into public.recipe_versions (id, household_id, dish_id, number, servings, minutes, ingredients, steps)
  values (first_version, household, dish_key, 1, serving_count, total_minutes, ingredient_list, step_list);
  return dish_key;
end;
$$;

create function public.get_recipe(dish uuid)
returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  existing public.dishes;
  current_version public.recipe_versions;
  previous_version public.recipe_versions;
  result jsonb;
begin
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

create function public.search_recipes(household uuid, query text)
returns setof jsonb
language sql stable set search_path = ''
as $$
  select butterthumb_private.dish_json(d)
  from public.dishes d
  where d.household_id = household and strpos(lower(d.name), lower(btrim(query))) > 0
  order by lower(d.name), d.id;
$$;

create function public.save_recipe_cook(household uuid, cook_title text, cook_time timestamptz,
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

create function public.recipe_cooks(household uuid, month text)
returns setof jsonb
language plpgsql stable set search_path = ''
as $$
declare
  month_start date;
begin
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

create function butterthumb_private.apply_recipe_changes(base public.recipe_versions, edits jsonb)
returns public.recipe_versions
language plpgsql immutable set search_path = ''
as $$
declare
  change jsonb;
  target_list jsonb;
  position integer;
  field text;
  current_value jsonb;
  next_value jsonb;
begin
  if jsonb_typeof(edits) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Recipe changes must be an array.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(edits) as edit(item)
    group by item->>'target', item->>'targetId', item->>'field' having count(*) > 1
  ) then
    raise exception using errcode = '22023', message = 'Edit each recipe field at most once.';
  end if;

  for change in select value from jsonb_array_elements(edits) loop
    field := change->>'field';
    if change->>'target' = 'ingredient' and field = 'quantity' then
      target_list := base.ingredients;
    elsif change->>'target' = 'step' and field in ('timerSeconds', 'text') then
      target_list := base.steps;
    else
      raise exception using errcode = '22023', message = 'Unsupported recipe change.';
    end if;
    select ordinal::integer - 1 into position
    from jsonb_array_elements(target_list) with ordinality as entry(item, ordinal)
    where item->>'id' = change->>'targetId' and jsonb_typeof(change->'targetId') = 'string';
    if not found then
      raise exception using errcode = '22023', message = 'Recipe change target does not exist.';
    end if;

    current_value := coalesce(target_list->position->field, 'null'::jsonb);
    if change->'from' is distinct from current_value then
      raise exception using errcode = '22023', message = 'Recipe change does not match the base value.';
    end if;
    next_value := change->'to';
    if field <> 'text' and jsonb_typeof(next_value) = 'string' and change->>'to' ~ '^[0-9]+([.][0-9]+)?$' then
      next_value := to_jsonb((change->>'to')::numeric);
    end if;
    if next_value is null then
      raise exception using errcode = '22023', message = 'Recipe change needs a replacement value.';
    end if;

    target_list := jsonb_set(target_list, array[position::text, field], next_value);
    if change->>'target' = 'ingredient' then
      base.ingredients := target_list;
    else
      base.steps := target_list;
    end if;
  end loop;
  perform butterthumb_private.assert_recipe(base.ingredients, base.steps);
  return base;
end;
$$;

create function public.create_recipe_proposal(actor uuid, cook uuid, expected_base uuid, edits jsonb, explanation text, confidence_level text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  logged public.cooks;
  base public.recipe_versions;
  proposed uuid;
begin
  select * into logged from public.cooks where id = cook;
  if not found then
    raise exception using errcode = '42501', message = 'Cook unavailable.';
  end if;
  perform butterthumb_private.assert_actor_membership(actor, logged.household_id);
  if logged.dish_id is null then
    raise exception using errcode = '22023', message = 'This cook has no linked dish.';
  end if;
  select v.* into strict base
  from public.dishes d join public.recipe_versions v on v.id = d.current_version_id
  where d.id = logged.dish_id for share of d;
  if base.id is distinct from expected_base or (logged.version_id is not null and logged.version_id <> base.id) then
    raise exception using errcode = '40001', message = 'The proposal is based on a recipe that is no longer current.';
  end if;
  perform butterthumb_private.apply_recipe_changes(base, edits);
  if confidence_level = 'high' and jsonb_array_length(edits) = 0 then
    raise exception using errcode = '22023', message = 'A high-confidence proposal needs a change.';
  end if;
  insert into public.recipe_proposals (household_id, dish_id, base_version_id, cook_id, changes, reason, confidence)
  values (logged.household_id, logged.dish_id, base.id, cook, edits, btrim(explanation), confidence_level)
  returning id into proposed;
  return jsonb_build_object('id', proposed, 'dishId', logged.dish_id, 'baseVersionId', base.id,
    'changes', edits, 'reason', btrim(explanation), 'confidence', confidence_level);
end;
$$;

-- The caller holds the dish row lock while assigning the next version and switching the pointer.
create function butterthumb_private.append_recipe_version(base public.recipe_versions, next_number integer, explanation text)
returns jsonb
language plpgsql set search_path = ''
as $$
declare
  saved public.recipe_versions;
begin
  insert into public.recipe_versions (household_id, dish_id, number, servings, minutes, ingredients, steps, reason)
  values (base.household_id, base.dish_id, next_number, base.servings, base.minutes, base.ingredients, base.steps, explanation)
  returning * into saved;
  update public.dishes set current_version_id = saved.id where id = saved.dish_id;
  return butterthumb_private.version_json(saved);
end;
$$;

create function public.accept_recipe_proposal(proposal uuid, edits jsonb default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  pending public.recipe_proposals;
  active_id uuid;
  base public.recipe_versions;
  saved jsonb;
begin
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

create function public.reject_recipe_proposal(proposal uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  pending public.recipe_proposals;
begin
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

create function public.restore_recipe_version(dish uuid, version uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  active_id uuid;
  active_number integer;
  restored public.recipe_versions;
begin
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

revoke all on function butterthumb_private.assert_actor_membership(uuid, uuid),
  butterthumb_private.assert_photo(uuid, text), butterthumb_private.assert_recipe(jsonb, jsonb),
  butterthumb_private.version_json(public.recipe_versions), butterthumb_private.dish_json(public.dishes),
  butterthumb_private.apply_recipe_changes(public.recipe_versions, jsonb),
  butterthumb_private.append_recipe_version(public.recipe_versions, integer, text)
  from public, anon, authenticated, service_role;
grant execute on function butterthumb_private.version_json(public.recipe_versions),
  butterthumb_private.dish_json(public.dishes) to authenticated;

revoke all on function public.create_recipe(uuid, uuid, text, integer, integer, jsonb, jsonb, text, text),
  public.create_recipe_proposal(uuid, uuid, uuid, jsonb, text, text),
  public.get_recipe(uuid), public.search_recipes(uuid, text),
  public.save_recipe_cook(uuid, text, timestamptz, uuid, uuid, text, text, uuid[], uuid),
  public.recipe_cooks(uuid, text), public.accept_recipe_proposal(uuid, jsonb),
  public.reject_recipe_proposal(uuid), public.restore_recipe_version(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.create_recipe(uuid, uuid, text, integer, integer, jsonb, jsonb, text, text),
  public.create_recipe_proposal(uuid, uuid, uuid, jsonb, text, text) to service_role;
grant execute on function public.get_recipe(uuid), public.search_recipes(uuid, text),
  public.save_recipe_cook(uuid, text, timestamptz, uuid, uuid, text, text, uuid[], uuid),
  public.recipe_cooks(uuid, text), public.accept_recipe_proposal(uuid, jsonb),
  public.reject_recipe_proposal(uuid), public.restore_recipe_version(uuid, uuid) to authenticated;
