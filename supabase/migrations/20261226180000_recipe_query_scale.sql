-- Store the exact existing screen lexemes with the active version, including the dish title.
create table butterthumb_private.tonight_facts (
  dish_id uuid primary key references public.dishes(id) on delete cascade,
  version_id uuid not null,
  lexemes text[] not null,
  ingredient_count integer not null,
  step_count integer not null,
  incomplete_ingredients boolean not null
);

create function butterthumb_private.tonight_lexemes(name text, ingredients jsonb, steps jsonb)
returns text[] language sql immutable set search_path = '' as $$
  select butterthumb_private.food_lexemes(concat_ws(' ', name,
    (select string_agg(i.value->>'name', ' ')
     from jsonb_array_elements(ingredients) i where jsonb_typeof(i.value->'name') = 'string'),
    (select string_agg(concat_ws(' ', s.value->>'text', s.value->>'why',
         s.value->>'lookFor', s.value->>'safetyNote'), ' ')
     from jsonb_array_elements(steps) s)
  ));
$$;

create function butterthumb_private.tonight_incomplete(ingredients jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_array_length(ingredients) = 0 or exists (
    select 1 from jsonb_array_elements(ingredients) i
    where jsonb_typeof(i.value) is distinct from 'object'
      or jsonb_typeof(i.value->'name') is distinct from 'string'
      or btrim(coalesce(i.value->>'name', '')) = ''
  );
$$;

create function butterthumb_private.refresh_tonight_facts()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  target_dish uuid;
begin
  if tg_table_name = 'dishes' then
    target_dish := new.id;
  else
    target_dish := new.dish_id;
  end if;

  insert into butterthumb_private.tonight_facts
  select d.id, v.id, butterthumb_private.tonight_lexemes(d.name, v.ingredients, v.steps),
    jsonb_array_length(v.ingredients), jsonb_array_length(v.steps),
    butterthumb_private.tonight_incomplete(v.ingredients)
  from public.dishes d
  join public.recipe_versions v on (v.household_id, v.dish_id, v.id) = (d.household_id, d.id, d.current_version_id)
  where d.id = target_dish and (tg_table_name = 'dishes' or v.id = new.id)
  on conflict (dish_id) do update set version_id = excluded.version_id,
    lexemes = excluded.lexemes, ingredient_count = excluded.ingredient_count,
    step_count = excluded.step_count, incomplete_ingredients = excluded.incomplete_ingredients;
  return null;
end;
$$;

-- An import inserts the dish before version 1. The version trigger handles that order.
create trigger tonight_facts_dish after insert or update of name, current_version_id on public.dishes
for each row execute function butterthumb_private.refresh_tonight_facts();
create trigger tonight_facts_version after insert or update of ingredients, steps on public.recipe_versions
for each row execute function butterthumb_private.refresh_tonight_facts();

insert into butterthumb_private.tonight_facts
select d.id, v.id, butterthumb_private.tonight_lexemes(d.name, v.ingredients, v.steps),
  jsonb_array_length(v.ingredients), jsonb_array_length(v.steps),
  butterthumb_private.tonight_incomplete(v.ingredients)
from public.dishes d
join public.recipe_versions v on (v.household_id, v.dish_id, v.id) = (d.household_id, d.id, d.current_version_id)
on conflict (dish_id) do nothing;

revoke all on butterthumb_private.tonight_facts from public, anon, authenticated;
revoke all on function butterthumb_private.refresh_tonight_facts() from public, anon, authenticated;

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
    select d.id, d.name, v.minutes, v.servings,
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

create extension if not exists pg_trgm with schema extensions;
-- Use the installed extension's schema (some self-hosted stacks already put it in public).
do $$
declare
  extension_schema text;
begin
  select n.nspname into strict extension_schema
  from pg_catalog.pg_extension e join pg_catalog.pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pg_trgm';
  execute format('create index dishes_name_trgm on public.dishes using gin ((lower(name)) %I.gin_trgm_ops)', extension_schema);
end;
$$;

create index dishes_household_name_cursor on public.dishes (household_id, lower(name), id);

create function butterthumb_private.recipe_search_rows(
  target_household uuid, query_text text, after_name text, after_id uuid, max_rows int
)
returns table(dish jsonb, minutes integer, photo_key text, cursor_name text, recipe_id uuid)
language sql stable as $$
  with matched as materialized (
    select d.*, lower(d.name) as sort_name from public.dishes d
    where d.household_id = target_household
      and (btrim(query_text) = '' or lower(d.name) like (
        '%' || replace(replace(replace(lower(btrim(query_text)), chr(92), chr(92)||chr(92)), '%', chr(92)||'%'), '_', chr(92)||'_') || '%'
      ))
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

revoke all on function butterthumb_private.recipe_search_rows(uuid, text, text, uuid, int) from public, anon, authenticated;

-- The original callable API, ordering and literal case-insensitive substring matching are preserved.
create or replace function public.search_recipes(household uuid, query text)
returns setof jsonb language plpgsql security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
begin
  if not butterthumb_private.is_household_member(household) then return; end if;
  perform butterthumb_private.enforce_rate_limit('search-recipes:' || auth.uid()::text, 120, 60);
  return query select r.dish from butterthumb_private.recipe_search_rows(household, query, null, null, null) r
  order by r.cursor_name, r.recipe_id;
end;
$$;

-- Internal app RPC. It includes the two lookups previously made separately by the client.
create function public.search_recipe_summaries(
  household uuid, query text, after_name text default null, after_id uuid default null, page_size int default 200
)
returns setof jsonb language plpgsql security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
begin
  if not butterthumb_private.is_household_member(household) then return; end if;
  if (after_name is null) <> (after_id is null) or page_size is null or page_size not between 1 and 250 then
    raise exception using errcode = '22023', message = 'Invalid recipe search page.';
  end if;
  perform butterthumb_private.enforce_rate_limit('search-recipes:' || auth.uid()::text, 120, 60);
  return query select jsonb_build_object(
    'dish', r.dish, 'minutes', r.minutes, 'photoKey', r.photo_key, 'cursorName', r.cursor_name
  ) from butterthumb_private.recipe_search_rows(household, query, after_name, after_id, page_size) r
  order by r.cursor_name, r.recipe_id;
end;
$$;

revoke all on function public.search_recipe_summaries(uuid, text, text, uuid, int) from public, anon;
grant execute on function public.search_recipe_summaries(uuid, text, text, uuid, int) to authenticated;

-- A proposal reads its cook, active version and household allergies in one authorized snapshot.
create function public.get_proposal_context(cook uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'dishId', c.dish_id, 'householdId', c.household_id, 'cookVersionId', c.version_id,
    'version', butterthumb_private.version_json(v),
    'allergies', coalesce((select jsonb_agg(distinct a.allergy)
      from public.people p cross join lateral unnest(p.allergies) a(allergy)
      where p.household_id = c.household_id), '[]'::jsonb)
  )
  from public.cooks c
  join public.dishes d on d.id = c.dish_id and d.household_id = c.household_id
  join public.recipe_versions v on v.id = d.current_version_id and v.household_id = c.household_id
  where c.id = cook and butterthumb_private.is_household_member(c.household_id);
$$;
revoke all on function public.get_proposal_context(uuid) from public, anon;
grant execute on function public.get_proposal_context(uuid) to authenticated;
