
-- Release readiness: recipe lifecycle completion.
-- 1. Direct recipe editing appends a new immutable version and preserves food-safety steps/timers.
-- 2. Soft deletion keeps versions, proposals, shopping contributions and cooking history while
--    removing recipes from search, Tonight and Dishlists.
-- 3. Recipe search matches dish names or current-version ingredient names (paged, same cursor).
-- 4. Cooking history has keyset pagination across all months.

alter table public.dishes
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references auth.users(id) on delete set null,
  add column if not exists created_by uuid references auth.users(id) on delete set null;

create index if not exists dishes_active_household_name
  on public.dishes (household_id, lower(name), id)
  where deleted_at is null;

create index if not exists cooks_household_timeline
  on public.cooks (household_id, cooked_at desc, id desc);

create or replace function butterthumb_private.dish_json(d public.dishes)
returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object('id', d.id, 'householdId', d.household_id, 'name', d.name,
    'sourceUrl', d.source_url, 'currentVersionId', d.current_version_id,
    'timesMade', count(c.id), 'lastMadeAt', max(c.cooked_at), 'deletedAt', d.deleted_at))
  from public.cooks c where c.dish_id = d.id;
$$;

create or replace function public.create_recipe(actor uuid, household uuid, dish_name text, serving_count integer,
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
  insert into public.dishes (id, household_id, name, photo_key, source_url, current_version_id, created_by)
  values (dish_key, household, btrim(dish_name), photo, nullif(btrim(source), ''), first_version, actor);
  insert into public.recipe_versions (id, household_id, dish_id, number, servings, minutes, ingredients, steps)
  values (first_version, household, dish_key, 1, serving_count, total_minutes, ingredient_list, step_list);
  return dish_key;
end;
$$;

create or replace function butterthumb_private.assert_recipe_edit_preserves_safety(
  base public.recipe_versions, next_steps jsonb)
returns void
language plpgsql immutable set search_path = ''
as $$
declare
  old_step jsonb;
  new_step jsonb;
begin
  for old_step in select value from jsonb_array_elements(base.steps)
  loop
    if butterthumb_private.step_is_safety_sensitive(old_step) then
      select entry.value into new_step
      from jsonb_array_elements(next_steps) entry
      where entry.value->>'id' = old_step->>'id'
      limit 1;
      if new_step is null then
        raise exception using errcode = '22023', message = 'Food-safety steps cannot be removed.';
      end if;
      if not butterthumb_private.step_is_safety_sensitive(new_step) then
        raise exception using errcode = '22023', message = 'Food-safety steps must keep their safety note or warning.';
      end if;
      if coalesce(btrim(old_step->>'safetyNote'), '') <> ''
         and coalesce(btrim(new_step->>'safetyNote'), '') = '' then
        raise exception using errcode = '22023', message = 'Food-safety notes cannot be removed.';
      end if;
      if jsonb_typeof(old_step->'timerSeconds') = 'number' then
        if jsonb_typeof(new_step->'timerSeconds') is distinct from 'number' then
          raise exception using errcode = '22023', message = 'A food-safety step must keep its timer.';
        end if;
        if (new_step->>'timerSeconds')::numeric < (old_step->>'timerSeconds')::numeric then
          raise exception using errcode = '22023', message = 'A step with a food-safety note cannot be shortened.';
        end if;
      elsif jsonb_typeof(new_step->'timerSeconds') = 'number' then
        raise exception using errcode = '22023', message = 'A food-safety step cannot have a timer added.';
      end if;
    end if;
  end loop;
end;
$$;

create function public.save_recipe_version(
  household uuid,
  dish uuid,
  base_version uuid,
  recipe_name text,
  servings integer,
  minutes integer,
  ingredients jsonb,
  steps jsonb,
  reason text default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  existing public.dishes;
  base public.recipe_versions;
  saved public.recipe_versions;
  clean_name text := btrim(coalesce(recipe_name, ''));
  clean_reason text := nullif(btrim(coalesce(reason, '')), '');
begin
  perform butterthumb_private.assert_actor_membership(caller, household);
  perform butterthumb_private.enforce_rpc_rate(caller::text, 'save-recipe-version', 60, 60);
  if clean_name = '' then
    raise exception using errcode = '22023', message = 'Recipe name cannot be empty.';
  end if;
  if length(clean_name) > 160 then
    raise exception using errcode = '22023', message = 'Recipe name is too long.';
  end if;
  if servings is null or servings < 1 or servings > 1000
     or minutes is null or minutes < 1 or minutes > 1440 then
    raise exception using errcode = '22023', message = 'Servings and minutes must be positive whole numbers.';
  end if;
  perform butterthumb_private.assert_recipe(ingredients, steps);
  if base_version is null then
    raise exception using errcode = '22023', message = 'The recipe version being edited is required.';
  end if;

  select * into existing from public.dishes d
  where d.id = dish and d.household_id = household for update;
  if not found or existing.deleted_at is not null then
    raise exception using errcode = '42501', message = 'Dish unavailable.';
  end if;
  if existing.current_version_id <> base_version then
    raise exception using errcode = '40001', message = 'This recipe changed on another device. Reload it and try again.';
  end if;
  select * into strict base from public.recipe_versions v
  where v.id = existing.current_version_id and v.dish_id = dish and v.household_id = household;
  perform butterthumb_private.assert_recipe_edit_preserves_safety(base, steps);

  insert into public.recipe_versions (household_id, dish_id, number, servings, minutes, ingredients, steps, reason)
  values (household, dish, base.number + 1, servings, minutes, ingredients, steps, coalesce(clean_reason, 'Edited recipe'))
  returning * into saved;
  update public.dishes set name = clean_name, current_version_id = saved.id where id = dish;
  return butterthumb_private.version_json(saved);
end;
$$;

create function public.delete_recipe(household uuid, dish uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  existing public.dishes;
begin
  perform butterthumb_private.assert_actor_membership(caller, household);
  perform butterthumb_private.enforce_rpc_rate(caller::text, 'delete-recipe', 30, 60);
  select * into existing from public.dishes d
  where d.id = dish and d.household_id = household for update;
  if not found then
    raise exception using errcode = '42501', message = 'Dish unavailable.';
  end if;
  if existing.deleted_at is not null then
    return;
  end if;
  if not (butterthumb_private.is_household_owner(household) or coalesce(existing.created_by = caller, false)) then
    raise exception using errcode = '42501', message = 'Only the household owner or the person who added this recipe can delete it.';
  end if;
  update public.dishes set deleted_at = clock_timestamp(), deleted_by = caller where id = dish;
end;
$$;

create or replace function butterthumb_private.recipe_search_rows(
  target_household uuid, query_text text, after_name text, after_id uuid, max_rows int
)
returns table(dish jsonb, minutes integer, photo_key text, cursor_name text, recipe_id uuid)
language sql stable set search_path = ''
as $$
  with pattern as (
    select case when btrim(coalesce(query_text, '')) = '' then null else
      '%' || replace(replace(replace(lower(btrim(query_text)), chr(92), chr(92)||chr(92)), '%', chr(92)||'%'), '_', chr(92)||'_') || '%'
    end as q
  ),
  matched as materialized (
    select d.*, lower(d.name) as sort_name
    from public.dishes d
    cross join pattern p
    where d.household_id = target_household
      and d.deleted_at is null
      and (
        p.q is null
        or lower(d.name) like p.q
        or exists (
          select 1
          from public.recipe_versions v
          cross join lateral jsonb_array_elements(v.ingredients) as ingredient(item)
          where v.id = d.current_version_id
            and v.household_id = d.household_id
            and v.dish_id = d.id
            and jsonb_typeof(ingredient.item) = 'object'
            and jsonb_typeof(ingredient.item->'name') = 'string'
            and lower(ingredient.item->>'name') like p.q
        )
      )
      and (after_name is null or (lower(d.name), d.id) > (after_name, after_id))
    order by lower(d.name), d.id
    limit max_rows
  ),
  history as (
    select c.dish_id, count(*) as times_made, max(c.cooked_at) as last_made_at
    from public.cooks c
    where c.household_id = target_household and c.dish_id = any(array(select id from matched))
    group by c.dish_id
  )
  select jsonb_strip_nulls(jsonb_build_object(
    'id', m.id, 'householdId', m.household_id, 'name', m.name, 'sourceUrl', m.source_url,
    'currentVersionId', m.current_version_id, 'timesMade', coalesce(h.times_made, 0), 'lastMadeAt', h.last_made_at
  )), v.minutes, m.photo_key, m.sort_name, m.id
  from matched m
  join public.recipe_versions v on v.id = m.current_version_id and v.household_id = m.household_id
  left join history h on h.dish_id = m.id
  order by m.sort_name, m.id;
$$;

-- __TONIGHT_PICK__

create function public.recipe_cook_history(
  household uuid,
  before_at timestamptz default null,
  before_id uuid default null,
  page_size integer default 30
)
returns setof jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
begin
  if not butterthumb_private.is_household_member(household) then
    raise exception using errcode = '42501', message = 'Household unavailable.';
  end if;
  perform butterthumb_private.enforce_rpc_rate(coalesce(caller::text, ''), 'recipe-cook-history', 120, 60);
  if (before_at is null) <> (before_id is null) then
    raise exception using errcode = '22023', message = 'Use both cook-history cursor fields together.';
  end if;
  if page_size is null or page_size not between 1 and 100 then
    raise exception using errcode = '22023', message = 'Page size must be between 1 and 100.';
  end if;
  return query
    select jsonb_strip_nulls(jsonb_build_object('id', c.id, 'dishId', c.dish_id, 'versionId', c.version_id,
      'title', c.title, 'cookedAt', c.cooked_at, 'feedback', c.feedback, 'eaterIds', c.eater_ids))
    from public.cooks c
    where c.household_id = household
      and (before_at is null or (c.cooked_at, c.id) < (before_at, before_id))
    order by c.cooked_at desc, c.id desc
    limit page_size;
end;
$$;

revoke all on function butterthumb_private.assert_recipe_edit_preserves_safety(public.recipe_versions, jsonb),
  butterthumb_private.recipe_search_rows(uuid, text, text, uuid, int)
  from public, anon, authenticated, service_role;
grant execute on function butterthumb_private.dish_json(public.dishes) to authenticated;
revoke all on function public.save_recipe_version(uuid, uuid, uuid, text, integer, integer, jsonb, jsonb, text),
  public.delete_recipe(uuid, uuid), public.recipe_cook_history(uuid, timestamptz, uuid, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.save_recipe_version(uuid, uuid, uuid, text, integer, integer, jsonb, jsonb, text),
  public.delete_recipe(uuid, uuid), public.recipe_cook_history(uuid, timestamptz, uuid, integer)
  to authenticated;
revoke all on function public.tonight_pick(uuid, uuid[], text, uuid[])
  from public, anon, authenticated, service_role;
grant execute on function public.tonight_pick(uuid, uuid[], text, uuid[]) to authenticated;
