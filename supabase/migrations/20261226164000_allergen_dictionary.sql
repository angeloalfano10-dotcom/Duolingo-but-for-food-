-- Food-safety remediation (C6 + C4 shared dictionary, 2026-12-26):
-- One maintained allergen dictionary generated from
-- supabase/functions/_shared/allergen-dictionary.mjs. It covers compound and brand-dependent
-- ingredients (orzo, soy sauce, stock, pesto, hummus, satay, Worcestershire sauce, whey,
-- albumen, marzipan, malt vinegar, sausages, dried fruit and more). Tonight excludes every
-- dish whose text matches any expanded term, so uncertain compound dishes are conservative.
-- When any selected eater has an allergy, the pick reason also reminds the cook to check
-- product labels and avoid cross-contamination; keyword matching is a filter, not a guarantee.
--
-- This migration sorts after 20261226163000_performance_indexes.sql (when present), keeps its
-- Tonight rate limiter call if that function exists, and replaces the earlier alias helpers.

create or replace function butterthumb_private.food_lexemes(raw text)
returns text[]
language sql immutable set search_path = ''
as $$
  with accent_clean(text) as (
    select translate(
      lower(coalesce(raw, '')),
      'àáâãäåèéêëìíîïòóôõöùúûüçñýÿœæß',
      'aaaaaaeeeeiiiiooooouuuucnyyoas'
    )
  ),
  alias_seafood(text) as (
    select regexp_replace(accent_clean.text, '\m(?:seafoods?|sea[^[:alnum:]]+foods?)\M', ' seafood ', 'g')
    from accent_clean
  ),
  alias_shellfish(text) as (
    select regexp_replace(alias_seafood.text, '\mshellfish(?:es)?\M', ' shellfish ', 'g')
    from alias_seafood
  ),
  alias_shell_fish(text) as (
    select regexp_replace(alias_shellfish.text, '\mshell[^[:alnum:]]+fish(?:es)?\M', ' shellfish fish ', 'g')
    from alias_shellfish
  ),
  alias_groundnut(text) as (
    select regexp_replace(alias_shell_fish.text, '\mground[^[:alnum:]]+nuts?\M', ' groundnut ', 'g')
    from alias_shell_fish
  ),
  alias_soybean(text) as (
    select regexp_replace(alias_groundnut.text, '\m(?:soy|soya)[^[:alnum:]]*beans?\M', ' soybean ', 'g')
    from alias_groundnut
  ),
  normalised(text) as (
    select regexp_replace(alias_soybean.text, '\mza[^[:alnum:]]?atar\M', ' zaatar ', 'g')
    from alias_soybean
  ),
  compounds(token, pattern) as (
    select token,
      '\m' || regexp_replace(token, '_', '[^[:alnum:]]+', 'g') || '(?:es|s)?\M' as pattern
    from unnest(array[
-- BEGIN GENERATED COMPOUND TOKENS
      'almond_flour',
      'almond_meal',
      'almond_milk',
      'anchovy_essence',
      'barley_malt',
      'bean_curd',
      'blue_cheese',
      'brazil_nut',
      'caesar_dressing',
      'celery_salt',
      'celery_seed',
      'cider_vinegar',
      'condensed_milk',
      'corn_syrup',
      'corn_tortilla',
      'cous_cous',
      'crab_stick',
      'cream_cheese',
      'creme_fraiche',
      'dried_apricot',
      'dried_fruit',
      'dried_tomato',
      'egg_noodle',
      'egg_pasta',
      'egg_wash',
      'egg_white',
      'egg_yolk',
      'english_mustard',
      'evaporated_milk',
      'fish_cake',
      'fish_finger',
      'fish_sauce',
      'fish_stock',
      'fresh_pasta',
      'fromage_frais',
      'goat_cheese',
      'gravy_granules',
      'hoisin_sauce',
      'honey_mustard',
      'ice_cream',
      'lemon_curd',
      'lemon_sole',
      'lupin_bean',
      'lupin_flour',
      'malt_extract',
      'malt_vinegar',
      'milk_chocolate',
      'milk_powder',
      'mixed_nut',
      'monkey_nut',
      'mustard_oil',
      'mustard_powder',
      'mustard_sauce',
      'mustard_seed',
      'nut_butter',
      'oyster_sauce',
      'peanut_butter',
      'peanut_flour',
      'peanut_oil',
      'pine_nut',
      'prawn_paste',
      'red_mullet',
      'sausage_meat',
      'seafood_stick',
      'sesame_oil',
      'sesame_paste',
      'sesame_seed',
      'shrimp_paste',
      'soy_bean',
      'soy_lecithin',
      'soy_protein',
      'soy_sauce',
      'soya_lecithin',
      'soya_sauce',
      'stock_cube',
      'stock_pot',
      'sulfur_dioxide',
      'sulphur_dioxide',
      'sun_dried_tomato',
      'teriyaki_sauce',
      'textured_vegetable_protein',
      'tree_nut',
      'wheat_flour',
      'white_fish',
      'wholegrain_mustard',
      'worcestershire_sauce'
-- END GENERATED COMPOUND TOKENS
    ]::text[]) as c(token)
  ),
  base as (
    select coalesce(
      tsvector_to_array(to_tsvector('english'::regconfig, normalised.text)),
      '{}'::text[]
    ) as terms
    from normalised
  )
  select base.terms || coalesce((
    select array_agg(c.token order by c.token)
    from compounds c
    cross join normalised
    where normalised.text ~ c.pattern
  ), '{}'::text[])
  from base;
$$;

-- Expand a typed allergy through common food names, aliases and compound ingredients.
-- The English text-search dictionary handles plurals; the word lists also carry common
-- spelling variants and brand-dependent dishes. Keyword matching is a filter only.
create or replace function butterthumb_private.allergen_terms(allergy text)
returns text[]
language sql immutable set search_path = ''
as $$
  with direct(terms) as (
    select butterthumb_private.food_lexemes(allergy)
  ),
  groups(group_name, terms) as (
    values
-- BEGIN GENERATED GROUP VALUES
      ('peanut', butterthumb_private.food_lexemes('peanut groundnut nut satay') || array['monkey_nut', 'peanut_butter', 'peanut_flour', 'peanut_oil']::text[]),
      ('dairy', butterthumb_private.food_lexemes('milk dairy butter cheese cream yoghurt yogurt ghee buttermilk paneer lactose whey casein caseinate custard buttercream kefir quark curd labneh mozzarella parmesan cheddar feta ricotta mascarpone halloumi brie camembert stilton gorgonzola roquefort pecorino romano gruyere emmental gouda edam manchego raclette burrata bechamel tzatziki pesto') || array['blue_cheese', 'condensed_milk', 'cream_cheese', 'creme_fraiche', 'evaporated_milk', 'fromage_frais', 'goat_cheese', 'ice_cream', 'milk_chocolate', 'milk_powder']::text[]),
      ('egg', butterthumb_private.food_lexemes('egg mayonnaise mayo meringue aioli albumen albumin hollandaise custard nougat batter battered breaded') || array['egg_noodle', 'egg_pasta', 'egg_wash', 'egg_white', 'egg_yolk', 'fresh_pasta', 'lemon_curd']::text[]),
      ('gluten', butterthumb_private.food_lexemes('wheat gluten flour bread pasta spaghetti noodle couscous barley rye semolina breadcrumb pastry dough batter battered breaded tortilla panko bulgur farro spelt seitan orzo penne fusilli macaroni tagliatelle lasagne lasagna gnocchi udon ramen vermicelli teriyaki hoisin malt beer ale lager stout stock broth bouillon gravy wholemeal wholewheat sourdough crouton stuffing sausage cake biscuit cookie') || array['barley_malt', 'cous_cous', 'gravy_granules', 'hoisin_sauce', 'malt_extract', 'malt_vinegar', 'oyster_sauce', 'sausage_meat', 'soy_sauce', 'soya_sauce', 'stock_cube', 'teriyaki_sauce', 'wheat_flour']::text[]),
      ('fish', butterthumb_private.food_lexemes('fish seafood whitefish herring pilchard tilapia turbot monkfish catfish eel kipper whitebait salmon tuna cod haddock anchovy sardine mackerel trout bass bream sole halibut hake pollock snapper swordfish coley saithe plaice dab gurnard mullet roe caviar worcestershire caesar puttanesca surimi dashi bonito') || array['anchovy_essence', 'caesar_dressing', 'crab_stick', 'fish_cake', 'fish_finger', 'fish_sauce', 'fish_stock', 'lemon_sole', 'red_mullet', 'seafood_stick', 'white_fish', 'worcestershire_sauce']::text[]),
      ('shellfish', butterthumb_private.food_lexemes('shellfish seafood crustacean mollusc mollusk prawn shrimp crab lobster mussel clam oyster scallop squid calamari octopus crayfish crawfish langoustine scampi krill cuttlefish cockle whelk barnacle belacan') || array['crab_stick', 'oyster_sauce', 'prawn_paste', 'seafood_stick', 'shrimp_paste']::text[]),
      ('soy', butterthumb_private.food_lexemes('soy soya soybean tofu edamame tempeh miso tamari teriyaki hoisin natto okara tvp') || array['bean_curd', 'hoisin_sauce', 'soy_bean', 'soy_lecithin', 'soy_protein', 'soy_sauce', 'soya_lecithin', 'soya_sauce', 'teriyaki_sauce', 'textured_vegetable_protein']::text[]),
      ('sesame', butterthumb_private.food_lexemes('sesame tahini hummus houmous humus halva halvah gomasio zaatar dukkah duqqa benne') || array['sesame_oil', 'sesame_paste', 'sesame_seed']::text[]),
      ('tree_nut', butterthumb_private.food_lexemes('almond cashew walnut pecan pistachio hazelnut macadamia brazil chestnut treenut nut pesto romesco marzipan praline frangipane nougat baklava amaretto gianduja dacquoise nutella') || array['almond_flour', 'almond_meal', 'almond_milk', 'brazil_nut', 'mixed_nut', 'nut_butter', 'pine_nut', 'tree_nut']::text[]),
      ('mustard', butterthumb_private.food_lexemes('mustard dijon') || array['english_mustard', 'honey_mustard', 'mustard_oil', 'mustard_powder', 'mustard_sauce', 'mustard_seed', 'wholegrain_mustard']::text[]),
      ('celery', butterthumb_private.food_lexemes('celery celeriac stock broth bouillon') || array['celery_salt', 'celery_seed', 'stock_cube', 'stock_pot']::text[]),
      ('sulphite', butterthumb_private.food_lexemes('sulphite sulfite sulphur sulfur wine vinegar sausage chorizo salami bacon ham prosciutto pancetta pepperoni raisin sultana currant prune pickle cider beer') || array['cider_vinegar', 'dried_apricot', 'dried_fruit', 'dried_tomato', 'malt_vinegar', 'sausage_meat', 'sulfur_dioxide', 'sulphur_dioxide', 'sun_dried_tomato']::text[]),
      ('corn', butterthumb_private.food_lexemes('corn maize polenta popcorn cornflour cornstarch cornmeal sweetcorn') || array['corn_syrup', 'corn_tortilla']::text[]),
      ('lupin', butterthumb_private.food_lexemes('lupin lupini') || array['lupin_bean', 'lupin_flour']::text[])
-- END GENERATED GROUP VALUES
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

create or replace function public.tonight_pick(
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

  if any_allergy then
    reason := reason || ' Check product labels for hidden allergens and avoid cross-contamination.';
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
