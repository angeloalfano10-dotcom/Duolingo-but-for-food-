-- C6 security follow-up (allergy safety): normalize common allergen spellings and aliases
-- before lexeme lookup, and widen the fish/shellfish expansion so "seafood", "sea food",
-- "shell fish" and "shell-fish" catch prawns, shrimp, crab and fish dishes.
-- Replaces the helper functions from 20261226133000_tonight.sql without changing tonight_pick.

create or replace function butterthumb_private.food_lexemes(raw text)
returns text[]
language sql immutable set search_path = ''
as $$
  with normalised(text) as (
    select regexp_replace(
      regexp_replace(
        regexp_replace(
          regexp_replace(
            regexp_replace(
              regexp_replace(
                regexp_replace(
              regexp_replace(
                regexp_replace(
                  lower(coalesce(raw, '')),
                  '\m(?:seafoods?|sea[^[:alnum:]]+foods?)\M', ' seafood ', 'g'),
                '\m(?:shellfish(?:es)?)\M', ' shellfish ', 'g'),
              '\mshell[^[:alnum:]]+fish(?:es)?\M', ' shellfish fish ', 'g'),
            '\m(?:soy|soya)[^[:alnum:]]+sauce\M', ' soysauce soy ', 'g'),
          '\mteriyaki\M', ' teriyaki soy ', 'g'),
        '\m(?:vegetable|veg)[^[:alnum:]]+stock\M', ' vegstock ', 'g'),
      '\mmalt[^[:alnum:]]+vinegar\M', ' maltvinegar vinegar ', 'g') as text
  )
  select coalesce(
    tsvector_to_array(to_tsvector('english'::regconfig, normalised.text)),
    '{}'::text[]
  )
  from normalised;
$$;

-- Expand a typed allergy through common food names so "dairy" catches butter,
-- "shellfish" catches prawns and "seafood" catches both shellfish and fish.
-- The English text-search dictionary handles plurals; the word lists also carry
-- common spelling variants and aliases.
create or replace function butterthumb_private.allergen_terms(allergy text)
returns text[]
language sql immutable set search_path = ''
as $$
  with direct(terms) as (
    select butterthumb_private.food_lexemes(allergy)
  ),
  groups(group_name, terms) as (
    values
      ('peanut', butterthumb_private.food_lexemes('peanut peanuts groundnut groundnuts nut nuts monkey nut satay')),
      ('dairy', butterthumb_private.food_lexemes('milk dairy butter cheese cream yoghurt yogurt ghee buttermilk paneer mozzarella parmesan cheddar feta ricotta mascarpone creme fraiche lactose whey casein')),
      ('egg', butterthumb_private.food_lexemes('egg eggs mayonnaise mayo meringue aioli albumen')),
      ('gluten', butterthumb_private.food_lexemes('wheat gluten flour bread pasta spaghetti noodle noodles orzo couscous barley rye semolina breadcrumb breadcrumbs batter pastry dough cracker crackers tortilla panko bulgur farro spelt seitan soysauce teriyaki maltvinegar')),
      ('fish', butterthumb_private.food_lexemes('fish fishes seafood whitefish white fish herring pilchard tilapia turbot monkfish catfish eel kipper whitebait salmon tuna cod haddock anchovy anchovies sardine sardines mackerel trout bass bream sole halibut hake pollock snapper swordfish worcestershire')),
      ('shellfish', butterthumb_private.food_lexemes('shellfish seafood crustacean crustaceans mollusc molluscs mollusk mollusks prawn prawns shrimp shrimps crab crabs lobster lobsters mussel mussels clam clams oyster oysters scallop scallops squid squids calamari octopus octopuses crayfish crawfish langoustine scampi krill cuttlefish cockle cockles whelk whelks')),
      ('soy', butterthumb_private.food_lexemes('soy soya soybean soybeans soy bean soy beans tofu edamame tempeh miso tamari soysauce teriyaki')),
      ('sesame', butterthumb_private.food_lexemes('sesame tahini hummus sesame seed sesame seeds')),
      ('tree_nut', butterthumb_private.food_lexemes('almond almonds cashew cashews walnut walnuts pecan pecans pistachio pistachios hazelnut hazelnuts macadamia macadamias brazil chestnut chestnuts pine nut pine nuts treenut treenuts nuts pesto marzipan')),
      ('mustard', butterthumb_private.food_lexemes('mustard dijon')),
      ('celery', butterthumb_private.food_lexemes('celery celeriac vegstock')),
      ('sulphite', butterthumb_private.food_lexemes('sulphite sulphites sulfite sulfites sulphur sulfur dioxide wine wines vinegar maltvinegar')),
      ('corn', butterthumb_private.food_lexemes('corn maize polenta popcorn cornflour cornstarch cornmeal sweetcorn')),
      ('lupin', butterthumb_private.food_lexemes('lupin lupins lupini'))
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
