begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(23);

-- Independent QA verification of remediation findings from the security and food-safety audits.
-- C6/C4 compound allergen aliases (food-safety H1/M5) are exercised through the real database
-- helper and through tonight_pick.
select ok(butterthumb_private.allergen_terms('gluten') && butterthumb_private.food_lexemes('Orzo'),
  'C6 compound: gluten allergy covers orzo');
select ok(butterthumb_private.allergen_terms('wheat') && butterthumb_private.food_lexemes('Soy sauce'),
  'C6 compound: wheat allergy covers soy sauce');
select ok(butterthumb_private.allergen_terms('gluten') && butterthumb_private.food_lexemes('Soy sauce'),
  'C6 compound: gluten allergy covers soy sauce');
select ok(butterthumb_private.allergen_terms('celery') && butterthumb_private.food_lexemes('Vegetable stock'),
  'C6 compound: celery allergy covers vegetable stock');
select ok(butterthumb_private.allergen_terms('fish') && butterthumb_private.food_lexemes('Worcestershire sauce'),
  'C6 compound: fish allergy covers Worcestershire sauce');
select ok(butterthumb_private.allergen_terms('sesame') && butterthumb_private.food_lexemes('Hummus'),
  'C6 compound: sesame allergy covers hummus');
select ok(butterthumb_private.allergen_terms('tree nuts') && butterthumb_private.food_lexemes('Pesto'),
  'C6 compound: tree nut allergy covers pesto');
select ok(butterthumb_private.allergen_terms('peanuts') && butterthumb_private.food_lexemes('Satay sauce'),
  'C6 compound: peanut allergy covers satay sauce');
select ok(butterthumb_private.allergen_terms('egg') && butterthumb_private.food_lexemes('Albumen powder'),
  'C6 alias: egg allergy covers albumen');
select ok(butterthumb_private.allergen_terms('dairy') && butterthumb_private.food_lexemes('Whey powder'),
  'C6 alias: dairy allergy covers whey');
select ok(butterthumb_private.allergen_terms('dairy') && butterthumb_private.food_lexemes('Casein'),
  'C6 alias: dairy allergy covers casein');
select ok(butterthumb_private.allergen_terms('gluten') && butterthumb_private.food_lexemes('Malt vinegar'),
  'C6 alias: gluten allergy covers malt vinegar');
select ok(not (butterthumb_private.allergen_terms('gluten') && butterthumb_private.food_lexemes('Tamari')),
  'C6 control: tamari stays gluten-free');
select ok(not (butterthumb_private.allergen_terms('gluten') && butterthumb_private.food_lexemes('Vinegar')),
  'C6 control: plain vinegar is not flagged as gluten');

-- Sets up one household per audit fixture and dishes whose hidden allergen is inside a compound
-- ingredient. Every tonight_pick below offers only the target dish plus a plain chicken dish.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000a0001', 'qa-food@example.test', now()),
  ('00000000-0000-0000-0000-0000000c0001', 'qa-shop-owner@example.test', now()),
  ('00000000-0000-0000-0000-0000000c0002', 'qa-shop-outsider@example.test', now());
insert into public.households (id, name) values
  ('00000000-0000-0000-0000-0000000a0002', 'QA food safety home');
insert into public.household_members (household_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000a0002', '00000000-0000-0000-0000-0000000a0001', 'owner');
insert into public.people (id, household_id, name, allergies) values
  ('00000000-0000-0000-0000-0000000b0001', '00000000-0000-0000-0000-0000000a0002', 'Gluten', array['gluten']),
  ('00000000-0000-0000-0000-0000000b0002', '00000000-0000-0000-0000-0000000a0002', 'Wheat', array['wheat']),
  ('00000000-0000-0000-0000-0000000b0003', '00000000-0000-0000-0000-0000000a0002', 'Celery', array['celery']),
  ('00000000-0000-0000-0000-0000000b0004', '00000000-0000-0000-0000-0000000a0002', 'Fish', array['fish']),
  ('00000000-0000-0000-0000-0000000b0005', '00000000-0000-0000-0000-0000000a0002', 'Sesame', array['sesame']),
  ('00000000-0000-0000-0000-0000000b0006', '00000000-0000-0000-0000-0000000a0002', 'Tree', array['tree nuts']),
  ('00000000-0000-0000-0000-0000000b0007', '00000000-0000-0000-0000-0000000a0002', 'Peanut', array['peanuts']);

select public.create_recipe(
  '00000000-0000-0000-0000-0000000a0001', '00000000-0000-0000-0000-0000000a0002',
  'Baked feta orzo', 4, 50,
  '[{"id":"orzo","name":"Orzo","quantity":300,"unit":"g","estimated":false},{"id":"feta","name":"Feta","quantity":200,"unit":"g","estimated":false}]'::jsonb,
  '[{"id":"bake","text":"Bake it."}]'::jsonb);
select public.create_recipe(
  '00000000-0000-0000-0000-0000000a0001', '00000000-0000-0000-0000-0000000a0002',
  'Beef and broccoli stir-fry', 4, 20,
  '[{"id":"beef","name":"Beef rump steak","quantity":500,"unit":"g","estimated":false},{"id":"soy","name":"Soy sauce","quantity":3,"unit":"tbsp","estimated":false}]'::jsonb,
  '[{"id":"stir","text":"Stir-fry it."}]'::jsonb);
select public.create_recipe(
  '00000000-0000-0000-0000-0000000a0001', '00000000-0000-0000-0000-0000000a0002',
  'Mushroom risotto', 4, 40,
  '[{"id":"rice","name":"Arborio rice","quantity":300,"unit":"g","estimated":false},{"id":"stock","name":"Vegetable stock","quantity":1200,"unit":"ml","estimated":false}]'::jsonb,
  '[{"id":"simmer","text":"Simmer it."}]'::jsonb);
select public.create_recipe(
  '00000000-0000-0000-0000-0000000a0001', '00000000-0000-0000-0000-0000000a0002',
  'Steak pie', 4, 60,
  '[{"id":"beef","name":"Beef","quantity":500,"unit":"g","estimated":false},{"id":"worc","name":"Worcestershire sauce","quantity":2,"unit":"tbsp","estimated":false}]'::jsonb,
  '[{"id":"braise","text":"Braise it."}]'::jsonb);
select public.create_recipe(
  '00000000-0000-0000-0000-0000000a0001', '00000000-0000-0000-0000-0000000a0002',
  'Hummus plate', 2, 10,
  '[{"id":"hummus","name":"Hummus","quantity":200,"unit":"g","estimated":false},{"id":"bread","name":"Bread","quantity":4,"unit":"piece","estimated":false}]'::jsonb,
  '[{"id":"serve","text":"Serve it."}]'::jsonb);
select public.create_recipe(
  '00000000-0000-0000-0000-0000000a0001', '00000000-0000-0000-0000-0000000a0002',
  'Pesto pasta', 4, 20,
  '[{"id":"pasta","name":"Pasta","quantity":300,"unit":"g","estimated":false},{"id":"pesto","name":"Pesto","quantity":4,"unit":"tbsp","estimated":false}]'::jsonb,
  '[{"id":"toss","text":"Toss it."}]'::jsonb);
select public.create_recipe(
  '00000000-0000-0000-0000-0000000a0001', '00000000-0000-0000-0000-0000000a0002',
  'Satay chicken', 4, 25,
  '[{"id":"chicken","name":"Chicken","quantity":500,"unit":"g","estimated":false},{"id":"satay","name":"Satay sauce","quantity":3,"unit":"tbsp","estimated":false}]'::jsonb,
  '[{"id":"cook","text":"Cook it."}]'::jsonb);
select public.create_recipe(
  '00000000-0000-0000-0000-0000000a0001', '00000000-0000-0000-0000-0000000a0002',
  'Plain chicken', 4, 30,
  '[{"id":"chicken","name":"Chicken","quantity":500,"unit":"g","estimated":false},{"id":"salt","name":"Salt","quantity":1,"unit":"tsp","estimated":false}]'::jsonb,
  '[{"id":"cook","text":"Cook it."}]'::jsonb);

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000a0001';

select ok(
  (public.tonight_pick(
    '00000000-0000-0000-0000-0000000a0002',
    array['00000000-0000-0000-0000-0000000b0001']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000a0002' and name <> 'Baked feta orzo')
  ) is null),
  'C6 Tonight: a gluten allergy no longer picks Baked feta orzo despite Orzo');
select ok(
  (public.tonight_pick(
    '00000000-0000-0000-0000-0000000a0002',
    array['00000000-0000-0000-0000-0000000b0002']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000a0002' and name <> 'Beef and broccoli stir-fry')
  ) is null),
  'C6 Tonight: a wheat allergy no longer picks Beef and broccoli stir-fry despite Soy sauce');
select ok(
  (public.tonight_pick(
    '00000000-0000-0000-0000-0000000a0002',
    array['00000000-0000-0000-0000-0000000b0003']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000a0002' and name <> 'Mushroom risotto')
  ) is null),
  'C6 Tonight: a celery allergy no longer picks Mushroom risotto despite Vegetable stock');
select ok(
  (public.tonight_pick(
    '00000000-0000-0000-0000-0000000a0002',
    array['00000000-0000-0000-0000-0000000b0004']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000a0002' and name <> 'Steak pie')
  ) is null),
  'C6 Tonight: a fish allergy no longer picks Steak pie despite Worcestershire sauce');
select ok(
  (public.tonight_pick(
    '00000000-0000-0000-0000-0000000a0002',
    array['00000000-0000-0000-0000-0000000b0005']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000a0002' and name <> 'Hummus plate')
  ) is null),
  'C6 Tonight: a sesame allergy no longer picks Hummus plate');
select ok(
  (public.tonight_pick(
    '00000000-0000-0000-0000-0000000a0002',
    array['00000000-0000-0000-0000-0000000b0006']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000a0002' and name <> 'Pesto pasta')
  ) is null),
  'C6 Tonight: a tree-nut allergy no longer picks Pesto pasta');
select ok(
  (public.tonight_pick(
    '00000000-0000-0000-0000-0000000a0002',
    array['00000000-0000-0000-0000-0000000b0007']::uuid[], 'normal',
    (select coalesce(array_agg(id), '{}'::uuid[]) from public.dishes
      where household_id = '00000000-0000-0000-0000-0000000a0002' and name <> 'Satay chicken')
  ) is null),
  'C6 Tonight: a peanut allergy no longer picks Satay chicken despite Satay sauce');

-- C8 oracle (security finding 5): an outsider sees the same error for an unknown item UUID and
-- for an existing item in another household.
select set_config('qa.home', public.create_household('QA remediation home')::text, true);
select set_config('qa.item', public.add_shopping_list_item(
  current_setting('qa.home')::uuid, 'Milk', quantity => 1000, unit => 'ml',
  mutation_id => '30000000-0000-0000-0000-000000000001')::text, true);
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000c0002';
select set_config('qa.other', public.create_household('QA outsider home')::text, true);
select throws_ok(
  $$select public.tick_shopping_item('00000000-0000-0000-0000-00000000ffff', true)$$,
  '42501', 'List item unavailable.',
  'C8 oracle: unknown item UUID reports List item unavailable');
select throws_ok(
  format('select public.tick_shopping_item(%L::uuid, true)', current_setting('qa.item')),
  '42501', 'List item unavailable.',
  'C8 oracle: foreign household item reports the same List item unavailable message');

select * from finish();
rollback;
