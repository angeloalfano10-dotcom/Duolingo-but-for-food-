-- Restore the latest C6 and C8 behaviours on top of the scaled perf/query-and-sync-scale
-- implementations: Tonight returns missing ingredients from the household's own shopping list,
-- appends the allergy label/cross-contamination reminder, and keeps the rate-limited Tonight
-- RPC behavior. add_recipe_to_list keeps its C8 rate limit from rpc_rate_limits, and the list
-- snapshot keeps C8's optional ticker display name.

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

revoke all on function public.tonight_pick(uuid, uuid[], text, uuid[])
  from public, anon, authenticated, service_role;
grant execute on function public.tonight_pick(uuid, uuid[], text, uuid[]) to authenticated;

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
  perform butterthumb_private.enforce_rpc_rate(caller::text, 'add-recipe-to-list', 60, 60);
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

create or replace function public.get_shopping_list_snapshot(household uuid, target_item uuid default null)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not butterthumb_private.is_household_member(household) then
    raise exception using errcode = '42501', message = 'Household unavailable.';
  end if;
  return query select jsonb_strip_nulls(jsonb_build_object(
    'id', i.id, 'name', i.name, 'amount', i.amount_text, 'aisle', i.aisle,
    'forDishes', to_jsonb(i.for_dishes), 'probablyHave', i.probably_have,
    'ticked', i.ticked,
    'tickedByName', case when i.ticked then coalesce(
      nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
      nullif(btrim(u.raw_user_meta_data->>'name'), ''),
      nullif(btrim(u.raw_user_meta_data->>'display_name'), '')
    ) end,
    'version', i.version
  )) from public.shopping_list_items i
  left join auth.users u on u.id = i.ticked_by
  where i.household_id = household and (target_item is null or i.id = target_item)
  order by butterthumb_private.shopping_aisle_rank(i.aisle), i.normalized_name, i.id;
end;
$$;

revoke all on function public.get_shopping_list_snapshot(uuid, uuid) from public, anon;
grant execute on function public.get_shopping_list_snapshot(uuid, uuid) to authenticated;
