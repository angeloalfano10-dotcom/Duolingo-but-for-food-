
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

create or replace function public.tonight_pick(
  p_household uuid,
  p_eater_ids uuid[],
  p_mode text,
  p_exclude_dishes uuid[] default '{}'::uuid[]
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  allergy_terms text[];
  allergy_unverifiable boolean;
  any_allergy boolean;
  choice record;
  detail text;
  minute_label text;
  reason text;
  missing jsonb := '[]'::jsonb;
begin
  if not butterthumb_private.is_household_member(p_household) then
    raise exception using errcode = '42501', message = 'Household unavailable.';
  end if;

  -- Keep the performance-remediation rate limit when that migration is present.
  if to_regprocedure('butterthumb_private.enforce_rate_limit(text,integer,integer)') is not null then
    execute 'select butterthumb_private.enforce_rate_limit($1, $2, $3)'
      using 'tonight:' || coalesce((select auth.uid())::text, 'service'), 120, 60;
  end if;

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

  with typed_allergies as materialized (
    select distinct a.value
    from public.people p
    cross join lateral unnest(p.allergies) a(value)
    where p.household_id = p_household and p.id = any(p_eater_ids)
  ), expanded as materialized (
    select value, butterthumb_private.allergen_terms(value) as terms
    from typed_allergies
  )
  select coalesce(array_agg(distinct term) filter (where term is not null), '{}'::text[]),
    coalesce(bool_or(value is null or btrim(value) = '' or cardinality(terms) = 0), false)
  into allergy_terms, allergy_unverifiable
  from expanded left join lateral unnest(terms) allergy(term) on true;
  any_allergy := cardinality(allergy_terms) > 0;

  -- A typed allergy we cannot turn into food words cannot be checked safely.
  if allergy_unverifiable then
    return null;
  end if;

  with selected_eaters as materialized (
    select p.id, p.name, p.loves, p.dislikes
    from public.people p
    where p.household_id = p_household and p.id = any(p_eater_ids)
  ),
  loved as materialized (
    select distinct p.name, word as trait, butterthumb_private.food_lexemes(word) as terms
    from selected_eaters p cross join lateral unnest(p.loves) love(word)
  ),
  disliked as materialized (
    select distinct p.id, word as trait, butterthumb_private.food_lexemes(word) as terms
    from selected_eaters p cross join lateral unnest(p.dislikes) dislike(word)
  ),
  history as (
    select c.dish_id, count(*)::integer as times_made, max(c.cooked_at) as last_made_at,
      max(c.cooked_at) filter (where c.eater_ids && p_eater_ids) as last_eater_cook
    from public.cooks c where c.household_id = p_household and c.dish_id is not null
    group by c.dish_id
  ),
  dish_rows as (
    select d.id, d.name, v.minutes, v.servings, v.ingredients,
      coalesce(f.ingredient_count, jsonb_array_length(v.ingredients)) as ingredient_count,
      coalesce(f.step_count, jsonb_array_length(v.steps)) as step_count,
      coalesce(h.times_made, 0) as times_made, h.last_made_at, h.last_eater_cook,
      coalesce(f.lexemes, butterthumb_private.tonight_lexemes(d.name, v.ingredients, v.steps)) as target_terms,
      coalesce(f.incomplete_ingredients, butterthumb_private.tonight_incomplete(v.ingredients)) as incomplete_ingredients
    from public.dishes d
    join public.recipe_versions v on (v.household_id, v.dish_id, v.id) = (d.household_id, d.id, d.current_version_id)
    left join butterthumb_private.tonight_facts f on f.dish_id = d.id and f.version_id = v.id
    left join history h on h.dish_id = d.id
    where d.household_id = p_household
      and d.deleted_at is null
      and not (d.id = any(coalesce(p_exclude_dishes, '{}'::uuid[])))
      and (p_mode <> 'quick' or v.minutes <= 30)
  ),
  candidates as (
    select dr.* from dish_rows dr
    where not any_allergy or (not dr.incomplete_ingredients and not (dr.target_terms && allergy_terms))
  ),
  trait_matches as (
    select c.id,
      coalesce((
        select jsonb_agg(jsonb_build_object('eater', l.name, 'trait', l.trait) order by l.name, l.trait)
        from loved l where cardinality(l.terms) > 0 and l.terms <@ c.target_terms
      ), '[]'::jsonb) as matched_loves,
      (select count(*) from disliked d
        where cardinality(d.terms) > 0 and d.terms <@ c.target_terms) as dislike_count,
      (select count(*)::integer from selected_eaters) as eater_count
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
    s.ingredients,
    s.matched_loves -> 0 as matched_love
  into choice
  from scored s
  order by s.score desc, lower(s.name), s.id
  limit 1;

  if not found then
    return null;
  end if;

  -- Missing ingredients come from the household's own C8 shopping list when that migration
  -- is present: unchecked and not probably-have items whose name overlaps a recipe
  -- ingredient either way, case-insensitively. Returned values are recipe ingredient names.
  if to_regclass('public.shopping_list_items') is not null then
    execute $query$
      select coalesce(jsonb_agg(to_jsonb(m.name) order by m.first_ord), '[]'::jsonb)
      from (
        select distinct on (lower(btrim(ing->>'name')))
          lower(btrim(ing->>'name')) as name,
          ord as first_ord
        from jsonb_array_elements($2::jsonb) with ordinality as e(ing, ord)
        where jsonb_typeof(ing->'name') = 'string'
          and btrim(coalesce(ing->>'name', '')) <> ''
          and exists (
            select 1
            from public.shopping_list_items i
            where i.household_id = $1
              and not i.ticked
              and not i.probably_have
              and (
                position(lower(btrim(i.name)) in lower(btrim(ing->>'name'))) > 0
                or position(lower(btrim(ing->>'name')) in lower(btrim(i.name))) > 0
              )
          )
        order by lower(btrim(ing->>'name')), ord
      ) m
    $query$ into missing using p_household, choice.ingredients;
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

  if any_allergy then
    reason := reason || ' Check product labels for hidden allergens and avoid cross-contamination.';
  end if;

  return jsonb_build_object(
    'dishId', choice.dish_id,
    'reason', reason,
    'missing', missing,
    'minutes', choice.minutes
  );
end;
$$;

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
