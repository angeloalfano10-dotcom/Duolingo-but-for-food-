-- C6: Tonight recommendation engine.
-- Allergy screening happens before ranking. Ranking and reasons use only stored recipe,
-- preference and cooking-history facts. There is no shopping-list source here, so missing
-- stays empty until C8 supplies it.

create function butterthumb_private.food_lexemes(raw text)
returns text[]
language sql immutable set search_path = ''
as $$
  select coalesce(
    tsvector_to_array(to_tsvector('english'::regconfig, coalesce(raw, ''))),
    '{}'::text[]
  );
$$;

-- Expand a typed allergy through common food names so "dairy" catches butter and
-- "shellfish" catches prawns. The English text-search dictionary handles plurals.
create function butterthumb_private.allergen_terms(allergy text)
returns text[]
language sql immutable set search_path = ''
as $$
  with direct(terms) as (
    select butterthumb_private.food_lexemes(allergy)
  ),
  groups(group_name, terms) as (
    values
      ('peanut', butterthumb_private.food_lexemes('peanut peanuts groundnut groundnuts nut nuts')),
      ('dairy', butterthumb_private.food_lexemes('milk dairy butter cheese cream yoghurt yogurt ghee buttermilk paneer mozzarella parmesan cheddar feta ricotta mascarpone creme fraiche')),
      ('egg', butterthumb_private.food_lexemes('egg eggs mayonnaise mayo meringue aioli')),
      ('gluten', butterthumb_private.food_lexemes('wheat gluten flour bread pasta spaghetti noodle noodles couscous barley rye semolina breadcrumb breadcrumbs batter pastry dough cracker crackers tortilla panko bulgur farro spelt seitan')),
      ('fish', butterthumb_private.food_lexemes('fish salmon tuna cod haddock anchovy anchovies sardine sardines mackerel trout bass bream sole halibut hake pollock snapper swordfish')),
      ('shellfish', butterthumb_private.food_lexemes('shellfish prawn prawns shrimp shrimps crab lobster mussel mussels clam clams oyster oysters scallop scallops squid calamari octopus crayfish langoustine cockle cockles whelk whelks')),
      ('soy', butterthumb_private.food_lexemes('soy soya soybean soybeans tofu edamame tempeh miso tamari')),
      ('sesame', butterthumb_private.food_lexemes('sesame tahini')),
      ('tree_nut', butterthumb_private.food_lexemes('almond almonds cashew cashews walnut walnuts pecan pecans pistachio pistachios hazelnut hazelnuts macadamia macadamias brazil chestnut chestnuts pine nut nuts')),
      ('mustard', butterthumb_private.food_lexemes('mustard dijon')),
      ('celery', butterthumb_private.food_lexemes('celery celeriac')),
      ('sulphite', butterthumb_private.food_lexemes('sulphite sulphites sulfite sulfites sulphur sulfur dioxide wine wines vinegar')),
      ('corn', butterthumb_private.food_lexemes('corn maize polenta popcorn')),
      ('lupin', butterthumb_private.food_lexemes('lupin lupini'))
  )
  select coalesce(array_agg(distinct term), '{}'::text[])
  from (
    select unnest(direct.terms) as term from direct
    union
    select unnest(g.terms)
    from groups g
    cross join direct d
    where g.terms && d.terms
  ) expanded;
$$;

create function public.tonight_pick(
  p_household uuid,
  p_eater_ids uuid[],
  p_mode text,
  p_exclude_dishes uuid[] default '{}'::uuid[]
)
returns jsonb
language plpgsql stable set search_path = ''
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

  with selected_eaters as (
    select p.id, p.name, p.allergies, p.loves, p.dislikes
    from public.people p
    where p.household_id = p_household and p.id = any(p_eater_ids)
  ),
  allergen_data as (
    select s.id,
      coalesce(expanded.terms, '{}'::text[]) as terms,
      exists (
        select 1
        from unnest(coalesce(s.allergies, '{}'::text[])) as a(value)
        where a.value is null
          or btrim(a.value) = ''
          or cardinality(butterthumb_private.allergen_terms(a.value)) = 0
      ) as unverifiable
    from selected_eaters s
    left join lateral (
      select array_agg(distinct term.value) as terms
      from unnest(coalesce(s.allergies, '{}'::text[])) as a(value)
      cross join lateral unnest(butterthumb_private.allergen_terms(a.value)) as term(value)
    ) expanded on true
  ),
  allergy_summary as (
    select
      coalesce((
        select array_agg(distinct t.value)
        from allergen_data ad
        cross join lateral unnest(ad.terms) as t(value)
      ), '{}'::text[]) as terms,
      coalesce(bool_or(ad.unverifiable), false) as unverifiable,
      coalesce(bool_or(cardinality(ad.terms) > 0), false) as has_allergy
    from allergen_data ad
  )
  select terms, unverifiable, has_allergy
  into allergy_terms, allergy_unverifiable, any_allergy
  from allergy_summary;

  -- A typed allergy we cannot turn into food words cannot be checked safely.
  if allergy_unverifiable then
    return null;
  end if;

  with selected_eaters as (
    select p.id, p.name, p.allergies, p.loves, p.dislikes
    from public.people p
    where p.household_id = p_household and p.id = any(p_eater_ids)
  ),
  dish_rows as (
    select
      d.id,
      d.name,
      v.minutes,
      v.servings,
      jsonb_array_length(v.ingredients) as ingredient_count,
      jsonb_array_length(v.steps) as step_count,
      coalesce(h.times_made, 0) as times_made,
      h.last_made_at,
      butterthumb_private.food_lexemes(
        concat_ws(
          ' ',
          d.name,
          (
            select string_agg(i.value->>'name', ' ')
            from jsonb_array_elements(v.ingredients) as i(value)
            where jsonb_typeof(i.value->'name') = 'string'
          ),
          (
            select string_agg(
              concat_ws(' ', s.value->>'text', s.value->>'why',
                s.value->>'lookFor', s.value->>'safetyNote'),
              ' '
            )
            from jsonb_array_elements(v.steps) as s(value)
          )
        )
      ) as target_terms,
      (
        jsonb_array_length(v.ingredients) = 0
        or exists (
          select 1
          from jsonb_array_elements(v.ingredients) as i(value)
          where jsonb_typeof(i.value) is distinct from 'object'
            or jsonb_typeof(i.value->'name') is distinct from 'string'
            or btrim(coalesce(i.value->>'name', '')) = ''
        )
      ) as incomplete_ingredients
    from public.dishes d
    join public.recipe_versions v
      on v.id = d.current_version_id and v.household_id = d.household_id
    left join lateral (
      select count(*)::integer as times_made, max(c.cooked_at) as last_made_at
      from public.cooks c
      where c.household_id = p_household and c.dish_id = d.id
    ) h on true
    where d.household_id = p_household
      and not (d.id = any(coalesce(p_exclude_dishes, '{}'::uuid[])))
  ),
  eater_history as (
    select
      c.dish_id,
      count(*)::integer as eater_cooks,
      max(c.cooked_at) as last_eater_cook
    from public.cooks c
    where c.household_id = p_household
      and c.dish_id is not null
      and c.eater_ids && p_eater_ids
    group by c.dish_id
  ),
  candidates as (
    select dr.*, eh.eater_cooks, eh.last_eater_cook
    from dish_rows dr
    left join eater_history eh on eh.dish_id = dr.id
    where (
        not any_allergy
        or (
          not dr.incomplete_ingredients
          and not (dr.target_terms && allergy_terms)
        )
      )
      and (p_mode <> 'quick' or dr.minutes <= 30)
  ),
  trait_matches as (
    select
      c.id,
      coalesce((
        select jsonb_agg(
          jsonb_build_object('eater', m.name, 'trait', m.trait)
          order by m.name, m.trait
        )
        from (
          select distinct se.name, t.value as trait
          from selected_eaters se
          cross join lateral unnest(coalesce(se.loves, '{}'::text[])) as t(value)
          where cardinality(butterthumb_private.food_lexemes(t.value)) > 0
            and butterthumb_private.food_lexemes(t.value) <@ c.target_terms
        ) m
      ), '[]'::jsonb) as matched_loves,
      (
        select count(*)
        from (
          select distinct se.id, t.value as trait
          from selected_eaters se
          cross join lateral unnest(coalesce(se.dislikes, '{}'::text[])) as t(value)
          where cardinality(butterthumb_private.food_lexemes(t.value)) > 0
            and butterthumb_private.food_lexemes(t.value) <@ c.target_terms
        ) m
      ) as dislike_count,
      (select count(distinct se.id)::integer from selected_eaters se) as eater_count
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

revoke all on function butterthumb_private.food_lexemes(text),
  butterthumb_private.allergen_terms(text),
  public.tonight_pick(uuid, uuid[], text, uuid[])
  from public, anon, authenticated, service_role;

grant execute on function butterthumb_private.food_lexemes(text),
  butterthumb_private.allergen_terms(text) to authenticated;
grant execute on function public.tonight_pick(uuid, uuid[], text, uuid[]) to authenticated;
